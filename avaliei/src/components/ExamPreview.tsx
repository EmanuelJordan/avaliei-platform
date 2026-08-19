import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { QrCode } from "lucide-react";
import LatexRenderer from "@/components/LatexRenderer";
import { cn } from "@/lib/utils";

/** Subconjunto de LocalQuestion (de ExamCreate) necessário à pré-visualização.
 * Estruturalmente compatível — recebe os mesmos objetos de questão sem cópia. */
interface PreviewItem {
  item_label: string;
  question_type: string;
  statement: string;
  options: string[];
  points?: number;
  answer_space_lines?: number;
}
interface PreviewQuestion {
  number: number;
  kind: "simple" | "composite";
  question_type: string;
  statement: string;
  options: string[];
  points?: number;
  image_url?: string;
  group_context: string;
  items: PreviewItem[];
  answer_space_lines?: number;
}

interface ExamPreviewProps {
  schoolName?: string;
  className?: string; // nome da turma (texto livre)
  title: string;
  questions: PreviewQuestion[];
  activeIdx: number;
  onSelectQuestion?: (idx: number) => void;
}

const LETTERS = "ABCDEFGH";
const FONT_STACK = "Helvetica, Arial, sans-serif"; // espelha a Helvetica do PDF impresso

// ── Geometria A4 (em pontos), espelhando Avaliei_AI/pipeline/print_pdfs.py ──
// A4 = 595.27 × 841.89 pt; margem 1.8cm; QR 2.4cm; quadro de resposta = n×22+14.
const PT = {
  PAGE_W: 595.27,
  PAGE_H: 841.89,
  MARGIN: 51.02, // 1.8 cm
  CONTENT_W: 493.23, // PAGE_W - 2*MARGIN
  HEADER_ZONE: 118, // (PAGE_H - MARGIN) - content_top → só na 1ª página
  FIRST_CONTENT: 539.82, // altura útil da 1ª página (com cabeçalho)
  OTHER_CONTENT: 657.82, // altura útil das demais (sem cabeçalho)
  FOOTER: 133.05, // margem inferior + QR + 14 (reservado em toda página)
  QR: 68.03, // 2.4 cm
};
const ANSWER_UNIT = 22; // pt por "linha" do quadro de resposta (print: _ANSWER_LINE_GAP)
const ANSWER_TOP = 6; // top_pad do quadro impresso
const ANSWER_BOTTOM = 8; // bottom_pad do quadro impresso
const ANSWER_PAD = ANSWER_TOP + ANSWER_BOTTOM; // 14

// Espaçamentos verticais (spaceAfter / leading) espelhando os ParagraphStyle do
// print_pdfs.py. Tudo em pt; na tela vira px multiplicando pela escala `s`.
const SA_STATEMENT = 4; // q_style.spaceAfter (enunciado simples / contexto)
const SA_OPTION = 2; // opt_style.spaceAfter
const SA_NOTE = 10; // spacer_style.spaceAfter (nota "Preencha…", trailing da MC)
const SA_ITEM = 3; // item_style.spaceAfter (cabeçalho do item a/b/c)
const LH_STATEMENT = 16; // leading do enunciado/contexto/cabeçalho de item
const LH_OPTION = 15; // leading da alternativa
const LH_NOTE = 12; // leading da nota
const FS_BODY = 10; // fonte do enunciado/alternativas/itens
const FS_NOTE = 9; // fonte da nota
const OPT_INDENT_SIMPLE = 18; // opt_style.leftIndent
const OPT_INDENT_ITEM = 34; // item_opt_style.leftIndent (absoluto a partir da margem)
const ITEM_INDENT = 14; // item_style.leftIndent

const isMcType = (t: string) => t === "multiple_choice" || t === "multiple_select" || t === "true_false";

/** Pontos formatados como o `%g` do Python (sem zeros à direita). */
const fmtPts = (p?: number) => String(Math.round((Number(p) || 0) * 100) / 100);

/** Espaçador vertical de altura exata (em pt·escala). Entra no offsetHeight da
 * unidade medida — por isso usamos divs reais em vez de margin (que poderia
 * colapsar e não ser contabilizada). */
function Gap({ h, s }: { h: number; s: number }) {
  return h > 0 ? <div style={{ height: h * s }} /> : null;
}

/** Imagem do enunciado dimensionada IGUAL ao PDF: escala = min(360/iw, 230/ih),
 * podendo inclusive ampliar imagens pequenas (como faz `_image_flowable`). */
function ScaledImage({ url, s }: { url: string; s: number }) {
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const style =
    dim && dim.w && dim.h
      ? (() => {
          const scale = Math.min(360 / dim.w, 230 / dim.h);
          return { width: dim.w * scale * s, height: dim.h * scale * s };
        })()
      : { maxWidth: 360 * s, maxHeight: 230 * s };
  return (
    <img
      src={url}
      alt=""
      onLoad={(e) => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      style={{ objectFit: "contain", ...style }}
      className="rounded border border-neutral-200"
    />
  );
}

/** Quadro de resposta vazio, idêntico ao AnswerBox impresso: altura total
 * n×22+14, com a borda recuada 6pt do topo e 8pt da base. */
function AnswerBox({ n, s }: { n?: number; s: number }) {
  const units = Math.min(20, Math.max(1, n ?? 6));
  const total = (units * ANSWER_UNIT + ANSWER_PAD) * s;
  const boxH = units * ANSWER_UNIT * s;
  return (
    <div style={{ height: total, position: "relative" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: ANSWER_TOP * s, height: boxH, border: "1px solid #bbbbbb", borderRadius: 2 }} />
    </div>
  );
}

/** Alternativas de MC com marcador (círculo = única, quadrado = checkbox) e a
 * nota "Preencha…" ao final — exatamente como o PDF impresso. O espaço (SA_NOTE)
 * após a nota é o trailing da unidade e é adicionado por quem chama. */
function McBody({ options, multi, indentPt, s }: { options: string[]; multi: boolean; indentPt: number; s: number }) {
  const filled = (options || []).filter((o) => o?.trim());
  const mk = 9 * s;
  return (
    <>
      {filled.map((opt, i) => (
        <Fragment key={i}>
          <div style={{ paddingLeft: indentPt * s, display: "flex", alignItems: "flex-start", gap: 4 * s, fontSize: FS_BODY * s, lineHeight: `${LH_OPTION * s}px`, color: "#262626" }}>
            <span style={{ width: mk, height: mk, marginTop: Math.max(0, (LH_OPTION * s - mk) / 2), flexShrink: 0, border: "1px solid #737373", borderRadius: multi ? 2 : "50%" }} />
            <span style={{ fontWeight: 600, flexShrink: 0 }}>{LETTERS[i]})</span>
            <span style={{ minWidth: 0 }}>
              <LatexRenderer text={opt} inline />
            </span>
          </div>
          <Gap h={SA_OPTION} s={s} />
        </Fragment>
      ))}
      <div style={{ fontSize: FS_NOTE * s, lineHeight: `${LH_NOTE * s}px`, color: "#888888" }}>
        {multi ? "Preencha os quadrados de TODAS as alternativas corretas." : "Preencha o círculo da alternativa correta."}
      </div>
    </>
  );
}

/** Uma UNIDADE de paginação (espelha as "unidades" de print_pdfs.py):
 *  - questão simples → 1 unidade (enunciado + alternativas/quadro);
 *  - questão composta → unidade 0 = contexto+imagem+item a; demais = um item.
 * Cada unidade JAMAIS se divide entre páginas. */
interface Unit {
  qIdx: number; // índice da questão na lista (para seleção/realce)
  firstOfQ: boolean; // primeira unidade da sua questão (recebe o ref de scroll)
  q: PreviewQuestion;
  item?: PreviewItem; // presente nas unidades de questão composta
  withContext?: boolean; // unidade 0 da composta: renderiza contexto+imagem
}

/** Conteúdo de UMA unidade, dimensionado em px = pt·escala. Usado tanto na camada
 * oculta de medição quanto nas páginas visíveis, garantindo alturas idênticas. */
function UnitBlock({ unit, s }: { unit: Unit; s: number }) {
  const base = { fontFamily: FONT_STACK, color: "#171717", wordBreak: "break-word", overflowWrap: "anywhere" } as const;

  // Questão simples ----------------------------------------------------------
  if (!unit.item) {
    const q = unit.q;
    const mc = isMcType(q.question_type);
    return (
      <div style={base}>
        <div style={{ fontSize: FS_BODY * s, lineHeight: `${LH_STATEMENT * s}px` }}>
          <span style={{ fontWeight: 700 }}>Q{q.number}. </span>
          <span>({fmtPts(q.points)} pt) </span>
          <LatexRenderer text={q.statement || "(enunciado vazio)"} inline />
        </div>
        <Gap h={SA_STATEMENT} s={s} />
        {q.image_url && <ScaledImage url={q.image_url} s={s} />}
        {mc ? (
          <>
            <McBody options={q.options} multi={q.question_type === "multiple_select"} indentPt={OPT_INDENT_SIMPLE} s={s} />
            <Gap h={SA_NOTE} s={s} />
          </>
        ) : (
          <AnswerBox n={q.answer_space_lines} s={s} />
        )}
      </div>
    );
  }

  // Unidade de questão composta (um item, eventualmente com o contexto) -------
  const { q, item } = unit;
  const mc = isMcType(item.question_type);
  const compPoints = q.items.reduce((acc, it) => acc + (Number(it.points) || 0), 0);
  return (
    <div style={base}>
      {unit.withContext && (
        <>
          <div style={{ fontSize: FS_BODY * s, lineHeight: `${LH_STATEMENT * s}px` }}>
            <span style={{ fontWeight: 700 }}>Q{q.number}. </span>
            <span>({fmtPts(compPoints)} pt) </span>
            <LatexRenderer text={q.group_context || "(contexto vazio)"} inline />
          </div>
          <Gap h={SA_STATEMENT} s={s} />
          {q.image_url && <ScaledImage url={q.image_url} s={s} />}
        </>
      )}
      <div style={{ paddingLeft: ITEM_INDENT * s, fontSize: FS_BODY * s, lineHeight: `${LH_STATEMENT * s}px` }}>
        <span style={{ fontWeight: 700 }}>{item.item_label}) </span>
        <span>({fmtPts(item.points)} pt) </span>
        <LatexRenderer text={item.statement || "(item vazio)"} inline />
      </div>
      <Gap h={SA_ITEM} s={s} />
      {mc ? (
        <>
          <McBody options={item.options} multi={item.question_type === "multiple_select"} indentPt={OPT_INDENT_ITEM} s={s} />
          <Gap h={SA_NOTE} s={s} />
        </>
      ) : (
        <AnswerBox n={item.answer_space_lines} s={s} />
      )}
    </div>
  );
}

/** Cabeçalho da prova (escola, título, turma, ALUNO/DATA) — só na 1ª página. */
function ExamHeader({ schoolName, turma, title, s }: { schoolName?: string; turma?: string; title: string; s: number }) {
  return (
    <div style={{ overflow: "hidden", color: "#171717", fontFamily: FONT_STACK }}>
      <div style={{ fontSize: 14 * s, fontWeight: 700, textAlign: "center", lineHeight: 1.1 }}>{schoolName || "Escola"}</div>
      <div style={{ fontSize: 11 * s, fontWeight: 600, textAlign: "center", marginTop: 2 * s, lineHeight: 1.1 }}>{title || "Avaliação"}</div>
      {turma && <div style={{ fontSize: 9 * s, textAlign: "center", color: "#737373", marginTop: 2 * s }}>Turma: {turma}</div>}
      <div style={{ marginTop: 10 * s, display: "flex", alignItems: "center", gap: 6 * s, border: "1px solid #9ca3af", borderRadius: 3, padding: `${5 * s}px ${7 * s}px`, fontSize: 9 * s, color: "#525252" }}>
        <span style={{ fontWeight: 600 }}>ALUNO:</span>
        <span style={{ flex: 1, borderBottom: "1px dotted #9ca3af" }}>&nbsp;</span>
        <span style={{ fontWeight: 600 }}>DATA:</span>
        <span style={{ width: 60 * s, borderBottom: "1px dotted #9ca3af" }}>&nbsp;</span>
      </div>
    </div>
  );
}

/**
 * Pré-visualização A4 multi-página e fiel ao PDF impresso (print_pdfs.py): cada
 * QUESTÃO é medida e paginada inteira — quando não cabe no espaço restante da
 * página, "passa" para a próxima, exatamente como sairá impresso. Se uma questão
 * for maior que a página, ela quebra apenas ENTRE itens (a/b/c), nunca no meio de
 * um item — idêntico a `_fill_frame`. O espaçamento entre questões/itens replica
 * os `spaceAfter` dos estilos do PDF. Atualiza em tempo real. Não mostra o
 * gabarito — é a folha do aluno.
 */
export default function ExamPreview({
  schoolName, className: turma, title, questions, activeIdx, onSelectQuestion,
}: ExamPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRefs = useRef<(HTMLDivElement | null)[]>([]);
  const visRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [pageWidth, setPageWidth] = useState(0);
  const [heights, setHeights] = useState<number[]>([]);

  // Lista plana de unidades de paginação (questão simples = 1; composta = 1 por item).
  const units = useMemo<Unit[]>(() => {
    const out: Unit[] = [];
    questions.forEach((q, qIdx) => {
      if (q.kind === "composite" && q.items?.length) {
        q.items.forEach((item, i) => out.push({ qIdx, firstOfQ: i === 0, q, item, withContext: i === 0 }));
      } else {
        out.push({ qIdx, firstOfQ: true, q });
      }
    });
    return out;
  }, [questions]);

  // Agrupa os índices das unidades por questão (para tentar paginar a questão inteira).
  const groups = useMemo<number[][]>(() => {
    const g: number[][] = [];
    units.forEach((u, idx) => {
      if (u.firstOfQ) g.push([idx]);
      else g[g.length - 1].push(idx);
    });
    return g;
  }, [units]);

  // Largura da "folha" = largura interna da coluna (menos o padding do scroller).
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth - 24; // p-3 (12px) de cada lado
      setPageWidth(w > 0 ? w : 0);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const s = pageWidth > 0 ? pageWidth / PT.PAGE_W : 0;
  const contentWidthPx = PT.CONTENT_W * s;

  // Mede a altura real de cada unidade (na largura de conteúdo) e repagina quando
  // muda — inclui re-render de KaTeX e carregamento de imagens (ResizeObserver).
  useLayoutEffect(() => {
    if (!s) return;
    const read = () => setHeights(units.map((_, i) => measureRefs.current[i]?.getBoundingClientRect().height ?? 0));
    read();
    const ro = new ResizeObserver(read);
    measureRefs.current.slice(0, units.length).forEach((el) => el && ro.observe(el));
    return () => ro.disconnect();
  }, [s, units]);

  // Empacotamento espelhando `_fill_frame`: tenta a QUESTÃO inteira; se não couber
  // e a página não estiver vazia, vai inteira para a próxima; se a página estiver
  // vazia e a questão for maior que ela, coloca UNIDADE por unidade (quebra só
  // entre itens). Cada página é uma lista de índices de unidade.
  const pages = useMemo<number[][] | null>(() => {
    if (!s || heights.length !== units.length || heights.some((h) => !h)) return null;
    const firstH = PT.FIRST_CONTENT * s;
    const otherH = PT.OTHER_CONTENT * s;
    const result: number[][] = [];
    let gi = 0; // questão atual
    let placed = 0; // unidades já colocadas da questão atual (em páginas anteriores)
    let pageIdx = 0;
    let guard = 0;
    while (gi < groups.length && guard++ < 1000) {
      const cap = pageIdx === 0 ? firstH : otherH;
      const page: number[] = [];
      let used = 0;
      // Preenche a página corrente.
      while (gi < groups.length) {
        const remaining = groups[gi].slice(placed);
        const avail = cap - used;
        const frameEmpty = used <= 0.5;
        const qh = remaining.reduce((acc, idx) => acc + heights[idx], 0);
        if (qh <= avail) {
          remaining.forEach((idx) => page.push(idx));
          used += qh;
          gi++;
          placed = 0;
          continue;
        }
        if (!frameEmpty) break; // questão inteira tenta na próxima página
        // Página vazia e questão maior que ela: coloca unidade por unidade.
        let i = 0;
        while (i < remaining.length) {
          const idx = remaining[i];
          const uh = heights[idx];
          const emptyNow = used <= 0.5;
          if (uh > cap - used && !emptyNow) break;
          page.push(idx);
          used += uh;
          i++;
        }
        placed += i;
        if (placed >= groups[gi].length) {
          gi++;
          placed = 0;
        }
        break; // página cheia
      }
      result.push(page);
      pageIdx++;
    }
    return result;
  }, [heights, s, units, groups]);

  // Rola até a questão ativa (sua primeira unidade, dentro da sua página).
  useEffect(() => {
    const el = visRefs.current[activeIdx];
    if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIdx, pages]);

  // minHeight (não height): páginas normais ficam exatamente A4; uma questão
  // rara maior que a página faz aquela folha crescer em vez de vazar pra fora.
  const pageStyle = { width: pageWidth, minHeight: PT.PAGE_H * s } as const;
  const padX = PT.MARGIN * s;

  return (
    <div ref={containerRef} className="relative h-full overflow-y-auto rounded-xl bg-muted/40 p-3 [scrollbar-width:thin]">
      {/* Camada de medição (oculta) — mesma render das páginas visíveis */}
      {s > 0 && (
        <div aria-hidden style={{ position: "absolute", left: 0, top: 0, width: contentWidthPx, visibility: "hidden", pointerEvents: "none", zIndex: -1 }}>
          {units.map((u, i) => (
            <div key={i} ref={(el) => { measureRefs.current[i] = el; }}>
              <UnitBlock unit={u} s={s} />
            </div>
          ))}
        </div>
      )}

      {/* Páginas A4 */}
      {pages && s > 0 ? (
        <div className="flex flex-col items-center gap-4">
          {pages.map((pageUnits, p) => (
            <div key={p} className="w-full">
              <div className="mx-auto bg-white text-neutral-900 shadow-md ring-1 ring-black/5" style={{ ...pageStyle, borderRadius: 6 }}>
                <div style={{ minHeight: PT.PAGE_H * s, paddingLeft: padX, paddingRight: padX, display: "flex", flexDirection: "column" }}>
                  <div style={{ height: PT.MARGIN * s, flexShrink: 0 }} />
                  {p === 0 && (
                    <div style={{ height: PT.HEADER_ZONE * s, flexShrink: 0 }}>
                      <ExamHeader schoolName={schoolName} turma={turma} title={title} s={s} />
                    </div>
                  )}
                  {/* Área de conteúdo (altura útil da página; cresce se uma questão exceder) */}
                  <div style={{ minHeight: (p === 0 ? PT.FIRST_CONTENT : PT.OTHER_CONTENT) * s, display: "flex", flexDirection: "column" }}>
                    {pageUnits.map((uidx) => {
                      const u = units[uidx];
                      const isActive = u.qIdx === activeIdx;
                      return (
                        <div
                          key={uidx}
                          ref={(el) => { if (u.firstOfQ) visRefs.current[u.qIdx] = el; }}
                          onClick={() => onSelectQuestion?.(u.qIdx)}
                          className={cn("rounded-md transition-colors", onSelectQuestion && "cursor-pointer", isActive && "bg-primary/5 ring-2 ring-primary/60")}
                        >
                          <UnitBlock unit={u} s={s} />
                        </div>
                      );
                    })}
                  </div>
                  {/* Rodapé: zona reservada do QR (em toda página) */}
                  <div style={{ height: PT.FOOTER * s, flexShrink: 0, position: "relative" }}>
                    <div style={{ position: "absolute", right: 0, bottom: PT.MARGIN * 0.4 * s, width: PT.QR * s, height: PT.QR * s, border: "1px solid #d4d4d4", borderRadius: 3, display: "flex", alignItems: "center", justifyContent: "center", color: "#cbd5e1" }}>
                      <QrCode style={{ width: PT.QR * s * 0.62, height: PT.QR * s * 0.62 }} />
                    </div>
                  </div>
                </div>
              </div>
              <p className="mt-1.5 text-center text-[11px] text-muted-foreground">Página {p + 1} de {pages.length}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-10 text-center text-xs text-muted-foreground">Montando prévia…</p>
      )}
    </div>
  );
}
