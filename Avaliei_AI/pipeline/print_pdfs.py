"""Geração dos PDFs para impressão de provas físicas com QR code por aluno.

Cada aluno recebe um PDF com a prova completa para ser respondida na própria
folha (não há mais folhas de resposta anexas):
  - Cabeçalho (escola/turma/aluno) + enunciado das questões.
  - MC: cada alternativa com marcador para preencher (círculo = resposta única,
    quadrado = checkbox de múltiplas respostas).
  - Discursivas: um quadro com borda (vazio) para o aluno responder, com tamanho
    ajustável pelo professor (`answer_space_lines`).
  - QR no rodapé de TODAS as páginas (capa e eventuais páginas extras de
    enunciado/resposta por overflow).

O QR carrega `{"s": student_id, "a": application_id}` em JSON minificado para que
o pipeline de scan identifique cada página independentemente da ordem.

Impressão frente e verso: o PDF da aplicação é montado para que cada aluno ocupe
FOLHAS INTEIRAS — se a prova de um aluno termina numa página ímpar, é inserida
uma página totalmente EM BRANCO (sem QR e sem texto) para fechar a folha. Assim,
ao imprimir frente e verso, a prova de um aluno nunca cai no verso da folha de
outro.
"""

from __future__ import annotations

import io
import json
import logging
import os
import re
import tempfile
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import matplotlib
matplotlib.use("Agg")  # headless backend antes de qualquer import de pyplot
from matplotlib.font_manager import FontProperties
from matplotlib.mathtext import math_to_image

import qrcode
from PIL import Image as PILImage, ImageDraw
from reportlab.lib.colors import HexColor, black, grey
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm, mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import Flowable, Frame, Image as RLImage, Paragraph

logger = logging.getLogger(__name__)

PAGE_W, PAGE_H = A4
MARGIN = 1.8 * cm
QR_SIZE = 2.4 * cm


@dataclass
class PrintItem:
    """Sub-item (a, b, c...) de uma questão composta."""
    label: str
    statement: str
    answer_key: Optional[str]
    points: float
    answer_space_lines: Optional[int] = None  # discursiva: nº de linhas pautadas no quadro


@dataclass
class PrintQuestion:
    number: int
    statement: str           # questão simples: o enunciado; composta: o contexto compartilhado
    answer_key: Optional[str]
    points: float            # questão simples: valor próprio; composta: soma dos itens
    items: List["PrintItem"] = field(default_factory=list)  # vazio = questão simples
    image_url: Optional[str] = None      # imagem do enunciado (URL pública do Storage)
    image_bytes: Optional[bytes] = None  # bytes da imagem, baixados antes de gerar o PDF
    answer_space_lines: Optional[int] = None  # discursiva simples: nº de linhas pautadas


@dataclass
class PrintStudent:
    student_id: str
    name: str


@dataclass
class PrintExam:
    application_id: str
    school_name: str
    class_name: str
    exam_title: str
    questions: List[PrintQuestion]


_LATEX_BLOCK_RE = re.compile(r"\$\$(.+?)\$\$", re.DOTALL)
_HTML_ESCAPE_RE = re.compile(r"[<>&]")
_MATH_DPI = 300
_MARKER_DPI = 300
# Altura (pt) de cada "unidade" de tamanho do quadro de resposta e folgas verticais.
_ANSWER_LINE_GAP = 22.0
_ANSWER_LINE_DEFAULT = 6   # tamanho padrão do quadro quando o professor não definiu


def _escape(text: str) -> str:
    return _HTML_ESCAPE_RE.sub(
        lambda m: {"<": "&lt;", ">": "&gt;", "&": "&amp;"}[m.group(0)],
        text,
    )


def _normalize_mathtext(expr: str) -> str:
    """matplotlib.mathtext aceita um subconjunto do LaTeX. Aqui normalizamos
    comandos TeX que não são reconhecidos mas têm equivalentes triviais."""
    # \tfrac não é suportado; \frac e \dfrac sim. Renderiza igual visualmente.
    expr = re.sub(r"\\tfrac\b", r"\\frac", expr)
    # \overrightarrow{...} não é suportado pelo mathtext, mas \vec{...} sim e
    # produz a seta sobre o conteúdo. Garante que vetores impressos (ex.: AB)
    # não caiam no fallback de texto bruto. (No frontend, KaTeX renderiza ambos.)
    expr = re.sub(r"\\overrightarrow\b", r"\\vec", expr)
    return expr


def _render_math_png(expr: str, tmp_dir: str, font_size_pt: float) -> Tuple[str, float, float]:
    """Renderiza uma expressão LaTeX matemática (sem `$`) para PNG transparente
    em `tmp_dir`. Retorna `(caminho, largura_pt, altura_pt)` para embutir como
    `<img/>` inline em um `Paragraph` do reportlab.

    Usa `matplotlib.mathtext` — não precisa de LaTeX instalado no sistema."""
    expr = _normalize_mathtext(expr)
    safe_name = f"m_{abs(hash((expr, font_size_pt))) & 0xFFFFFFFF:08x}.png"
    path = os.path.join(tmp_dir, safe_name)
    if not os.path.exists(path):
        prop = FontProperties(size=font_size_pt)
        # math_to_image aceita `$...$` ou apenas a expressão; padronizamos com `$`.
        math_to_image(f"${expr}$", path, prop=prop, dpi=_MATH_DPI, format="png")
    with PILImage.open(path) as im:
        w_px, h_px = im.size
    w_pt = w_px * 72.0 / _MATH_DPI
    h_pt = h_px * 72.0 / _MATH_DPI
    return path, w_pt, h_pt


def _format_inline_math(text: str, tmp_dir: str, font_size_pt: float = 10) -> str:
    """Converte texto com blocos `$$...$$` em markup pronto para `Paragraph`:
    - texto fora de blocos é HTML-escapado e quebras viram `<br/>`;
    - cada bloco vira um `<img/>` apontando para o PNG renderizado, com
      `valign` para alinhar à linha-base."""
    if not text:
        return ""

    parts: List[Tuple[str, str]] = []
    last = 0
    for m in _LATEX_BLOCK_RE.finditer(text):
        if m.start() > last:
            parts.append(("text", text[last:m.start()]))
        parts.append(("math", m.group(1).strip()))
        last = m.end()
    if last < len(text):
        parts.append(("text", text[last:]))

    out: List[str] = []
    for kind, content in parts:
        if kind == "text":
            out.append(_escape(content).replace("\n", "<br/>"))
            continue
        try:
            path, w_pt, h_pt = _render_math_png(content, tmp_dir, font_size_pt)
        except Exception as exc:
            logger.warning("Falha ao renderizar LaTeX %r: %s — usando texto bruto.", content, exc)
            out.append(_escape(content))
            continue
        # valign='-2' empurra a imagem ~2pt abaixo do topo da linha para alinhar baselines.
        out.append(
            f'<img src="{_escape(path)}" width="{w_pt:.2f}" height="{h_pt:.2f}" valign="-2"/>'
        )
    return "".join(out)


def _marker_png(shape: str, tmp_dir: str, size_pt: float = 9.0) -> Tuple[str, float, float]:
    """Desenha um marcador vazio (círculo ou quadrado) para o aluno preencher e
    retorna `(caminho, largura_pt, altura_pt)` para embutir inline num `Paragraph`.

    Usa PIL em vez de glyphs de fonte porque ○/☐ não existem na codificação
    WinAnsi das fontes padrão do reportlab (Helvetica)."""
    safe = f"mk_{shape}_{int(size_pt * 10)}.png"
    path = os.path.join(tmp_dir, safe)
    if not os.path.exists(path):
        px = max(8, int(round(size_pt * _MARKER_DPI / 72.0)))
        img = PILImage.new("RGBA", (px, px), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        lw = max(2, px // 14)
        box = [lw, lw, px - 1 - lw, px - 1 - lw]
        if shape == "square":
            draw.rectangle(box, outline=(0, 0, 0, 255), width=lw)
        else:  # circle
            draw.ellipse(box, outline=(0, 0, 0, 255), width=lw)
        img.save(path, "PNG")
    return path, size_pt, size_pt


def _is_multi_correct(correta: Optional[str]) -> bool:
    """MC com múltiplas respostas certas é codificado como `CORRETA:a,c` — a
    vírgula sinaliza checkbox (quadrado) em vez de bolinha (círculo). Não revela
    quais são corretas: serve apenas para escolher o estilo do marcador."""
    return bool(correta) and "," in correta


class AnswerBox(Flowable):
    """Quadro de resposta para questões discursivas: um retângulo com borda e
    interior vazio, onde o aluno escreve. O tamanho é dado por `n_units` (cada
    unidade ≈ uma linha de altura), ajustável pelo professor. Participa do fluxo
    do `Frame` (migra inteiro para a próxima página em caso de overflow)."""

    def __init__(self, width: float, n_units: int, unit_h: float = _ANSWER_LINE_GAP,
                 top_pad: float = 6.0, bottom_pad: float = 8.0):
        super().__init__()
        self.width = width
        self.n_units = max(1, int(n_units))
        self.unit_h = unit_h
        self.top_pad = top_pad
        self.bottom_pad = bottom_pad
        self.box_h = self.n_units * unit_h
        self.height = top_pad + self.box_h + bottom_pad

    def wrap(self, avail_w: float, avail_h: float) -> Tuple[float, float]:
        self.width = avail_w
        return self.width, self.height

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        c.setStrokeColor(HexColor("#bbbbbb"))
        c.setLineWidth(0.6)
        # Retângulo vazio: base em `bottom_pad`, topo em `bottom_pad + box_h`.
        c.rect(0, self.bottom_pad, self.width, self.box_h, stroke=1, fill=0)
        c.restoreState()


def _parse_mc_options(answer_key: Optional[str]) -> Tuple[Optional[str], List[str]]:
    """O frontend grava MC em `answer_key` no formato:

        CORRETA:a
        A) opção 1
        B) opção 2
        ...

    Retorna (letra_correta, lista_opcoes). Se não for MC, retorna (None, []).

    IMPORTANTE: uma questão só é considerada múltipla escolha quando o
    `answer_key` começa com o marcador `CORRETA:` — a MESMA convenção usada em
    `corrector._is_mc_question` e `main._is_mc`. Em questões discursivas o
    `answer_key` é o gabarito (resposta esperada), que NÃO pode ser impresso na
    prova do aluno; sem essa trava, linhas do gabarito como "a) ..." / "b. ..."
    eram interpretadas como alternativas e vazavam na capa."""
    if not answer_key:
        return None, []
    lines = [ln.strip() for ln in answer_key.split("\n") if ln.strip()]
    if not lines or not lines[0].upper().startswith("CORRETA:"):
        return None, []
    correta: Optional[str] = None
    options: List[str] = []
    for line in lines:
        if line.upper().startswith("CORRETA:"):
            correta = line.split(":", 1)[1].strip()
            continue
        if len(line) >= 2 and line[1] in (")", ".") and line[0].isalpha():
            options.append(line)
    return (correta if options else None), options


def _make_qr(payload: dict) -> ImageReader:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return ImageReader(buf)


def _draw_qr(c: rl_canvas.Canvas, qr_image: ImageReader) -> None:
    x = PAGE_W - MARGIN - QR_SIZE
    y = MARGIN * 0.4
    c.drawImage(qr_image, x, y, width=QR_SIZE, height=QR_SIZE, mask="auto")


def _draw_page_footer(c: rl_canvas.Canvas, qr_image: Optional[ImageReader], label: str) -> None:
    c.setFont("Helvetica", 7)
    c.setFillColor(grey)
    c.drawString(MARGIN, MARGIN * 0.55, label)
    c.setFillColor(black)
    # No gabarito do professor não há QR (o upload é separado, sem split por QR).
    if qr_image is not None:
        _draw_qr(c, qr_image)


def _draw_header(
    c: rl_canvas.Canvas, exam: PrintExam, student: PrintStudent, is_gabarito: bool = False,
) -> float:
    """Desenha o cabeçalho na capa e retorna o `y` onde começa o conteúdo."""
    y = PAGE_H - MARGIN

    c.setFont("Helvetica-Bold", 14)
    c.drawString(MARGIN, y - 4, _escape(exam.school_name)[:80])
    y -= 18

    c.setFont("Helvetica-Bold", 11)
    c.drawString(MARGIN, y - 4, _escape(exam.exam_title)[:100])
    y -= 14

    c.setFont("Helvetica", 9)
    c.setFillColor(HexColor("#555555"))
    c.drawString(MARGIN, y - 4, f"Turma: {_escape(exam.class_name)}")
    c.setFillColor(black)
    y -= 24

    # Caixa de aluno — ou cabeçalho de GABARITO (cópia do professor)
    c.setStrokeColor(HexColor("#cccccc"))
    c.setLineWidth(0.8)
    box_h = 32
    c.rect(MARGIN, y - box_h, PAGE_W - 2 * MARGIN, box_h, stroke=1, fill=0)
    if is_gabarito:
        c.setFont("Helvetica-Bold", 9)
        c.drawString(MARGIN + 6, y - 12, "GABARITO")
        c.setFont("Helvetica", 9)
        c.setFillColor(HexColor("#555555"))
        c.drawString(MARGIN + 6, y - 26, "Cópia do professor — preencha as respostas corretas")
        c.setFillColor(black)
    else:
        c.setFont("Helvetica-Bold", 9)
        c.drawString(MARGIN + 6, y - 12, "ALUNO")
        c.setFont("Helvetica", 11)
        c.drawString(MARGIN + 6, y - 26, _escape(student.name)[:100])
    y -= box_h + 16

    # Linha separadora
    c.setStrokeColor(HexColor("#dddddd"))
    c.line(MARGIN, y, PAGE_W - MARGIN, y)
    y -= 14
    return y


def _image_flowable(img_bytes: bytes, max_w: float, max_h: float = 230.0):
    """Cria um flowable de imagem dimensionado para caber em (max_w, max_h),
    preservando a proporção. Retorna None se os bytes não forem imagem válida."""
    try:
        with PILImage.open(io.BytesIO(img_bytes)) as im:
            iw, ih = im.size
    except Exception as exc:
        logger.warning("Imagem do enunciado inválida, ignorada: %s", exc)
        return None
    if not iw or not ih:
        return None
    scale = min(max_w / iw, max_h / ih)
    img = RLImage(io.BytesIO(img_bytes), width=iw * scale, height=ih * scale)
    img.hAlign = "LEFT"
    return img


def _build_question_paragraphs(
    questions: List[PrintQuestion], tmp_dir: str,
) -> List:
    styles = getSampleStyleSheet()
    q_style = ParagraphStyle(
        "Question",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10,
        leading=16,        # mais espaço entre linhas para acomodar imagens de fórmulas
        spaceAfter=4,
    )
    opt_style = ParagraphStyle(
        "Option",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10,
        leading=15,
        leftIndent=18,
        spaceAfter=2,
    )
    spacer_style = ParagraphStyle(
        "Spacer",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=9,
        leading=12,
        leftIndent=0,
        textColor=HexColor("#888888"),
        spaceAfter=10,
    )
    # Estilos para questões compostas: enunciado dos itens (a, b, c) e suas
    # alternativas ficam recuados sob o contexto compartilhado.
    item_style = ParagraphStyle(
        "Item",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10,
        leading=16,
        leftIndent=14,
        spaceAfter=3,
    )
    item_opt_style = ParagraphStyle(
        "ItemOption",
        parent=styles["BodyText"],
        fontName="Helvetica",
        fontSize=10,
        leading=15,
        leftIndent=34,
        spaceAfter=2,
    )

    def _render_options(answer_key: Optional[str], opt_para_style: ParagraphStyle, target: List) -> bool:
        """Renderiza as alternativas de MC (se houver) com o estilo dado, cada
        uma precedida por um marcador para o aluno preencher: círculo (resposta
        única) ou quadrado (checkbox — múltiplas respostas certas).
        Retorna True se a questão/item era múltipla escolha."""
        correta, options = _parse_mc_options(answer_key)
        if not options:
            return False
        multi = _is_multi_correct(correta)
        mk_path, mk_w, mk_h = _marker_png("square" if multi else "circle", tmp_dir)
        marker = (
            f'<img src="{_escape(mk_path)}" width="{mk_w:.1f}" '
            f'height="{mk_h:.1f}" valign="-1"/>&nbsp;&nbsp;'
        )
        for opt in options:
            opt_markup = marker + _format_inline_math(opt, tmp_dir, font_size_pt=10)
            target.append(Paragraph(opt_markup, opt_para_style))
        nota = (
            "Preencha os quadrados de TODAS as alternativas corretas." if multi
            else "Preencha o círculo da alternativa correta."
        )
        target.append(Paragraph(nota, spacer_style))
        return True

    # Retorna UMA LISTA DE QUESTÕES; cada questão é uma lista de UNIDADES, e cada
    # unidade é uma lista de flowables que NUNCA podem se separar entre páginas.
    # - Questão simples → 1 unidade (enunciado + quadro/alternativas).
    # - Questão composta → contexto+1º item formam a 1ª unidade; cada item seguinte
    #   é uma unidade. Assim a questão inteira fica junta quando cabe; se for maior
    #   que a página, ela quebra apenas ENTRE itens — o enunciado de um item nunca
    #   se separa do seu quadro de resposta.
    questions_units: List[List[List]] = []
    for q in questions:
        statement_markup = _format_inline_math(q.statement or "", tmp_dir, font_size_pt=10)
        head = f"<b>Q{q.number}.</b> ({q.points:g} pt) {statement_markup}"
        head_flows: List = [Paragraph(head, q_style)]
        if q.image_bytes:
            img = _image_flowable(q.image_bytes, min(PAGE_W - 2 * MARGIN, 360))
            if img is not None:
                head_flows.append(img)

        if q.items:
            units: List[List] = []
            for i, it in enumerate(q.items):
                unit: List = list(head_flows) if i == 0 else []  # contexto junto do 1º item
                it_markup = _format_inline_math(it.statement or "", tmp_dir, font_size_pt=10)
                it_head = f"<b>{_escape(it.label)})</b> ({it.points:g} pt) {it_markup}"
                unit.append(Paragraph(it_head, item_style))
                if not _render_options(it.answer_key, item_opt_style, unit):
                    n_units = it.answer_space_lines or _ANSWER_LINE_DEFAULT
                    unit.append(AnswerBox(PAGE_W - 2 * MARGIN, n_units))
                units.append(unit)
            questions_units.append(units)
            continue

        # Questão simples: uma única unidade (enunciado + quadro/alternativas).
        unit = list(head_flows)
        if not _render_options(q.answer_key, opt_style, unit):
            n_units = q.answer_space_lines or _ANSWER_LINE_DEFAULT
            unit.append(AnswerBox(PAGE_W - 2 * MARGIN, n_units))
        questions_units.append([unit])
    return questions_units


def _new_frame(bottom: float, height: float) -> Frame:
    """Frame sem padding interno: a área útil é exatamente `height`, casando com
    a geometria usada na prévia A4 do editor."""
    return Frame(
        MARGIN, bottom, PAGE_W - 2 * MARGIN, height,
        leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0,
        showBoundary=0,
    )


def _flows_height(c: rl_canvas.Canvas, flows: List, avail_w: float) -> float:
    """Altura total de uma lista de flowables na largura dada."""
    total = 0.0
    for f in flows:
        _, fh = f.wrapOn(c, avail_w, PAGE_H)
        total += fh
        style = getattr(f, "style", None)
        if style is not None:
            total += getattr(style, "spaceAfter", 0) or 0
    return total


def _add_flows(frame: Frame, flows: List, c: rl_canvas.Canvas) -> None:
    for f in flows:
        frame.add(f, c, trySplit=0)


def _fill_frame(frame: Frame, questions: List[List[List]], c: rl_canvas.Canvas, avail_w: float) -> None:
    """Coloca questões no frame. Uma questão inteira é colocada quando cabe; se for
    maior que a página, quebra apenas ENTRE itens (unidades) — uma UNIDADE (item:
    enunciado + quadro/alternativas) NUNCA se divide entre páginas. Remove de
    `questions` (e das suas unidades) o que foi colocado; para quando o próximo
    item/questão não cabe (o chamador abre nova página)."""
    init_avail = frame._y - frame._y1p
    while questions:
        q = questions[0]  # lista de unidades
        avail = frame._y - frame._y1p
        frame_empty = avail >= init_avail - 0.5
        qh = sum(_flows_height(c, u, avail_w) for u in q)
        if qh <= avail:
            # Questão inteira cabe → coloca todas as unidades.
            for unit in q:
                _add_flows(frame, unit, c)
            questions.pop(0)
            continue
        if not frame_empty:
            return  # tenta a questão inteira na próxima página
        # Frame vazio e questão maior que a página: coloca UNIDADE por unidade.
        while q:
            unit = q[0]
            avail = frame._y - frame._y1p
            empty_now = avail >= init_avail - 0.5
            uh = _flows_height(c, unit, avail_w)
            if uh > avail and not empty_now:
                return  # itens restantes vão para a próxima página
            _add_flows(frame, unit, c)
            q.pop(0)
        questions.pop(0)


def _draw_student(
    c: rl_canvas.Canvas,
    exam: PrintExam,
    student: PrintStudent,
    tmp_dir: str,
    is_gabarito: bool = False,
) -> None:
    """Desenha as páginas de UM aluno (capa + eventuais páginas extras por
    overflow do enunciado/quadros de resposta) no canvas `c`, SEM iniciar a
    primeira página nem chamar `c.save()` — quem chama controla o `showPage()`
    entre alunos. Isso permite tanto um PDF por aluno quanto um PDF único com
    todos. A prova é respondida na própria folha; não há folhas anexas.

    Com `is_gabarito=True` gera a cópia do professor: cabeçalho "GABARITO",
    SEM QR (o upload do gabarito é separado, sem split por QR) e com o espaço do
    QR reaproveitado para o conteúdo."""
    if is_gabarito:
        qr_image = None
        frame_bottom = MARGIN + 14
    else:
        qr_payload = {"s": student.student_id, "a": exam.application_id}
        qr_image = _make_qr(qr_payload)
        frame_bottom = MARGIN + QR_SIZE + 14
    avail_w = PAGE_W - 2 * MARGIN

    # === Capa === (questão inteira por vez; só quebra ENTRE itens se for grande)
    content_top = _draw_header(c, exam, student, is_gabarito)
    questions = _build_question_paragraphs(exam.questions, tmp_dir)

    frame = _new_frame(frame_bottom, content_top - frame_bottom)
    _fill_frame(frame, questions, c, avail_w)
    _draw_page_footer(c, qr_image, f"{exam.exam_title} · Capa · {student.name}")

    # Páginas extras de enunciado, enquanto sobrarem questões/itens.
    # O "progresso" é medido pelo total de flowables restantes (não pelo nº de
    # questões/itens): uma questão grande é dividida entre itens e o RESTO continua
    # na lista — o nº de itens pode não mudar numa página, mas flowables foram
    # colocados. Medir por flowables evita descartar as questões seguintes.
    _remaining = lambda: sum(len(u) for q in questions for u in q if u)
    while questions:
        c.showPage()
        extra_frame = _new_frame(frame_bottom, (PAGE_H - MARGIN) - frame_bottom)
        before = _remaining()
        _fill_frame(extra_frame, questions, c, avail_w)
        _draw_page_footer(c, qr_image, f"{exam.exam_title} · Enunciado · {student.name}")
        # safety: só aborta se NADA coube nesta página (evita loop infinito).
        if _remaining() == before:
            break


def build_student_pdf(
    exam: PrintExam,
    student: PrintStudent,
    is_gabarito: bool = False,
) -> bytes:
    """Gera o PDF de impressão de um aluno (prova respondida na própria folha).

    `is_gabarito=True` gera a cópia do professor (cabeçalho "GABARITO", sem QR)."""
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"{exam.exam_title} — {student.name}")

    # Diretório temporário para os PNGs das fórmulas. Reportlab carrega as
    # imagens durante `c.save()` (dentro do `with`), então a limpeza só
    # acontece depois que o PDF já está totalmente serializado em `buf`.
    with tempfile.TemporaryDirectory(prefix="avaliei_math_") as tmp_dir:
        _draw_student(c, exam, student, tmp_dir, is_gabarito)
        c.save()
    return buf.getvalue()


def build_application_pdf(
    exam: PrintExam,
    students: List[PrintStudent],
    is_gabarito: bool = False,
) -> bytes:
    """Gera um ÚNICO PDF com as provas de todos os alunos, em sequência.

    Cada aluno ocupa suas próprias páginas, com o QR de identificação em cada
    uma — então o arquivo pode ser impresso de uma vez e, depois de aplicado,
    escaneado todo junto: o split por QR continua separando aluno a aluno
    independentemente da ordem. A prova é respondida na própria folha.

    Frente e verso: cada aluno é completado até um número PAR de páginas — quando
    termina em página ímpar, é inserida uma página totalmente EM BRANCO (sem QR e
    sem texto) — para que cada aluno ocupe folhas inteiras e a prova de um nunca
    caia no verso da folha de outro."""
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"{exam.exam_title} — {exam.class_name}")

    # Um único tempdir de PNGs de fórmulas para toda a aplicação: as imagens das
    # equações são compartilhadas entre os alunos (mesmas questões), aproveitando
    # o cache de `_render_math_png`.
    with tempfile.TemporaryDirectory(prefix="avaliei_math_") as tmp_dir:
        last_needs_blank = False
        for i, st in enumerate(students):
            if i > 0:
                c.showPage()  # fecha a última página do aluno anterior
            start_page = c.getPageNumber()
            _draw_student(c, exam, st, tmp_dir, is_gabarito)
            # Frente e verso: se o aluno terminou em nº ímpar de páginas, abre uma
            # página em branco (sem desenhar nada) para fechar a folha, de modo que
            # o próximo aluno comece sempre na FRENTE de uma folha nova.
            pages_used = c.getPageNumber() - start_page + 1
            last_needs_blank = pages_used % 2 == 1
            if last_needs_blank:
                c.showPage()
        # A página em branco de um aluno é emitida pelo showPage() do próximo. Para
        # o ÚLTIMO aluno não há "próximo", e save() descarta uma página vazia no
        # fim — então forçamos a emissão com um showPage() extra (a página que ele
        # abre, essa sim vazia, é descartada no save()).
        if last_needs_blank:
            c.showPage()
        c.save()
    return buf.getvalue()
