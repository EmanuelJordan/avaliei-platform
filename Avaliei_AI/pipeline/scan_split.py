"""Split de um PDF escaneado em sub-PDFs por aluno, usando o QR de cada página.

Para cada página:
  1. Renderiza como imagem (pypdfium2 a 3x).
  2. Decoda o(s) QR(s) com pyzbar.
  3. Lê o payload `{"s": student_id, "a": application_id}`.
  4. Agrupa páginas pelo student_id (ignora ordem).

Páginas sem QR legível, JSON inválido, ou cujo `application_id` não bate com o
esperado são reportadas como `unidentified`. O conjunto identificado vira um
sub-PDF por aluno via pypdfium2.import_pages.
"""

from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

import pypdfium2 as pdfium
from PIL import Image, ImageEnhance, ImageOps
from pyzbar import pyzbar

logger = logging.getLogger(__name__)

_DEFAULT_SCALE = 3.0  # mesma escala usada na transcrição IA — boa para QR também


@dataclass
class StudentGroup:
    student_id: str
    pages: List[int] = field(default_factory=list)  # 1-based para reportar ao usuário
    pdf_bytes: Optional[bytes] = None


@dataclass
class SplitResult:
    identified: Dict[str, StudentGroup]  # student_id → grupo
    unidentified_pages: List[int]  # 1-based
    total_pages: int


def _extract_payload(decoded) -> Optional[dict]:
    for d in decoded:
        if d.type != "QRCODE":
            continue
        try:
            raw = d.data.decode("utf-8", errors="ignore")
            payload = json.loads(raw)
            if isinstance(payload, dict) and payload.get("s") and payload.get("a"):
                return {"s": str(payload["s"]), "a": str(payload["a"])}
        except (ValueError, UnicodeDecodeError):
            continue
    return None


def _qr_variants(img: Image.Image):
    """Gera variantes da imagem para aumentar a chance do pyzbar achar o QR.
    Scans imperfeitos (baixo contraste, papel amassado, leve rotação) podem
    falhar na decodificação direta — testamos pré-processamentos e rotações."""
    base_rgb = img.convert("RGB") if img.mode != "RGB" else img

    # 1. Tons de cinza simples
    gray = ImageOps.grayscale(base_rgb)

    # 2. Autocontrast agressivo em cima do cinza (recupera scans claros/escuros)
    auto = ImageOps.autocontrast(gray, cutoff=2)

    # 3. Contraste turbinado
    boosted = ImageEnhance.Contrast(auto).enhance(1.8)

    # 4. Binarização simples (preto/branco puro) — útil quando há sombra/fundo
    binarized = auto.point(lambda px: 0 if px < 128 else 255, mode="L")

    yield base_rgb
    yield gray
    yield auto
    yield boosted
    yield binarized

    # 5. Rotações em 90° (scans virados acidentalmente)
    for angle in (90, 180, 270):
        yield boosted.rotate(angle, expand=True)


def _decode_qr_from_pil(img: Image.Image) -> Optional[dict]:
    """Tenta decodificar o primeiro QR válido da imagem. Retorna payload dict
    ou None. Testa variantes (grayscale, contraste, binarização, rotação) para
    aumentar a tolerância a scans ruins."""
    for variant in _qr_variants(img):
        payload = _extract_payload(pyzbar.decode(variant))
        if payload:
            return payload
    return None


def _render_page_to_pil(page: pdfium.PdfPage, scale: float) -> Image.Image:
    pil = page.render(scale=scale).to_pil()
    if pil.mode != "RGB":
        pil = pil.convert("RGB")
    return pil


def split_scanned_pdf(
    pdf_bytes: bytes,
    expected_application_id: str,
    scale: float = _DEFAULT_SCALE,
) -> SplitResult:
    """Separa as páginas do PDF escaneado em grupos por aluno.

    Páginas cujo QR não decodifique, tenha payload inválido ou pertença a
    outra `application_id` são consideradas não identificadas."""
    src = pdfium.PdfDocument(pdf_bytes)
    total = len(src)

    # student_id → lista de índices 0-based no PDF original
    groups_idx: Dict[str, List[int]] = {}
    unidentified: List[int] = []

    for idx in range(total):
        page = src[idx]
        try:
            img = _render_page_to_pil(page, scale)
            payload = _decode_qr_from_pil(img)
        finally:
            page.close()

        if not payload:
            unidentified.append(idx + 1)
            continue
        if payload["a"] != expected_application_id:
            logger.info(
                "Página %d: QR pertence a outra aplicação (%s ≠ %s) — ignorada.",
                idx + 1, payload["a"], expected_application_id,
            )
            unidentified.append(idx + 1)
            continue

        student_id = payload["s"]
        groups_idx.setdefault(student_id, []).append(idx)

    # Monta sub-PDFs preservando a ordem original das páginas no scan
    identified: Dict[str, StudentGroup] = {}
    for student_id, page_indices in groups_idx.items():
        page_indices_sorted = sorted(page_indices)
        try:
            sub = pdfium.PdfDocument.new()
            sub.import_pages(src, page_indices_sorted)
            buf = io.BytesIO()
            sub.save(buf)
            sub_bytes = buf.getvalue()
            sub.close()
        except Exception as exc:
            logger.exception(
                "Falha ao montar sub-PDF do aluno %s — páginas %s vão para 'não identificadas'",
                student_id, page_indices_sorted,
            )
            for p in page_indices_sorted:
                unidentified.append(p + 1)
            continue

        identified[student_id] = StudentGroup(
            student_id=student_id,
            pages=[p + 1 for p in page_indices_sorted],
            pdf_bytes=sub_bytes,
        )

    src.close()
    unidentified.sort()
    return SplitResult(
        identified=identified,
        unidentified_pages=unidentified,
        total_pages=total,
    )
