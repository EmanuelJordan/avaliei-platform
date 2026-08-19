import { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { getTeacherClasses, getClassStudents } from "@/services/queries";
import { QuestionType } from "@/types/school";
import { Plus, Trash2, Save, FileText, ListChecks, AlignLeft, Paperclip, X, Loader2, Sigma, Upload, KeyRound, Layers, ChevronLeft, ChevronRight, CheckSquare, CopyCheck, Eye, EyeOff, Sparkles, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import LatexDialog from "@/components/LatexDialog";
import LatexEditor from "@/components/LatexEditor";
import ExamPreview from "@/components/ExamPreview";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

/** Tamanho padrão (em unidades de altura) do quadro de resposta de uma discursiva. */
const DEFAULT_ANSWER_LINES = 6;

/** Um item (a, b, c…) dentro de uma questão composta. */
interface LocalItem {
  item_label: string;
  question_type: QuestionType;
  statement: string;
  answer_key: string;
  options: string[];
  points: number;
  // Discursiva: nº de linhas pautadas no quadro de resposta impresso.
  answer_space_lines?: number;
  // Imagem opcional do gabarito do item (não impressa; usada na correção/revisão).
  answer_key_image_url?: string;
  answer_key_image_file?: File;
}

interface LocalQuestion {
  number: number;
  kind: "simple" | "composite";
  // — campos de questão simples —
  question_type: QuestionType;
  statement: string;
  answer_key: string;
  options: string[];
  points: number;
  image_url?: string;
  image_file?: File;
  // Discursiva: nº de linhas pautadas no quadro de resposta impresso.
  answer_space_lines?: number;
  // Imagem opcional do gabarito (não impressa; usada na correção/revisão).
  answer_key_image_url?: string;
  answer_key_image_file?: File;
  // — compartilhados —
  skill_tags: string[];
  // — campos de questão composta —
  group_context: string;
  items: LocalItem[];
}

function newItem(label: string): LocalItem {
  return { item_label: label, question_type: "essay", statement: "", answer_key: "", options: [], points: 1, answer_space_lines: DEFAULT_ANSWER_LINES };
}

function newSimple(number: number): LocalQuestion {
  return {
    number, kind: "simple",
    question_type: "essay", statement: "", answer_key: "", options: [], points: 1,
    answer_space_lines: DEFAULT_ANSWER_LINES,
    skill_tags: [], group_context: "", items: [],
  };
}

function newComposite(number: number): LocalQuestion {
  return {
    number, kind: "composite",
    question_type: "essay", statement: "", answer_key: "", options: [], points: 0,
    skill_tags: [], group_context: "", items: [newItem("a"), newItem("b")],
  };
}

/** MC (resposta única ou múltipla) — ambos usam o editor de alternativas. */
function isMcLike(type: QuestionType): boolean {
  return type === "multiple_choice" || type === "multiple_select";
}

/** Letras corretas marcadas (lista, a partir do `answer_key` "A" ou "A,C"). */
function correctLetters(answerKey: string): string[] {
  return (answerKey || "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Valida as alternativas de uma questão MC/checkbox. Retorna msg de erro ou null. */
function mcOptionsError(type: QuestionType, options: string[], answerKey: string): string | null {
  if (!isMcLike(type)) return null;
  if ((options || []).filter((o) => o.trim()).length < 2) return "Mínimo 2 alternativas preenchidas";
  // O gabarito (alternativa correta) pode ser preenchido depois — só validamos a
  // regra "≥2 corretas" do checkbox quando o professor de fato marcou algo.
  if (type === "multiple_select" && correctLetters(answerKey).length > 0 && correctLetters(answerKey).length < 2) {
    return "Marque ao menos 2 alternativas corretas";
  }
  return null;
}

const itemLabel = (i: number) => String.fromCharCode(97 + i); // a, b, c…

/** Alternativas fixas de uma questão Verdadeiro/Falso. */
const TRUE_FALSE_OPTIONS = ["Verdadeiro", "Falso"];

/** Uma questão V/F é gravada como MC com exatamente estas duas opções. */
function isTrueFalseOptions(options: string[]): boolean {
  return (
    options.length === 2 &&
    options[0]?.trim().toLowerCase() === "verdadeiro" &&
    options[1]?.trim().toLowerCase() === "falso"
  );
}

/** Monta o `answer_key` salvo: MC/VF vira `CORRETA:x\nA) …`; discursiva é o texto.
 * Verdadeiro/Falso reaproveita o formato de múltipla escolha (A) Verdadeiro / B) Falso),
 * de modo que toda a máquina do backend (impressão, leitura por QR/Vision e correção
 * automática) funciona sem alterações. */
function buildAnswerKey(type: QuestionType, answerKey: string, options: string[]): string | null {
  const effectiveOptions = type === "true_false" ? TRUE_FALSE_OPTIONS : options;
  // `multiple_select` reaproveita o formato MC; `answerKey` traz as letras
  // corretas separadas por vírgula (ex.: "A,C") — a vírgula sinaliza checkbox.
  if ((isMcLike(type) || type === "true_false") && effectiveOptions?.length) {
    const optionsStr = effectiveOptions
      .map((opt, i) => `${String.fromCharCode(65 + i)}) ${opt}`)
      .filter((_, i) => effectiveOptions[i]?.trim())
      .join("\n");
    // Gabarito pode ser preenchido depois: quando ainda não há letra correta,
    // gravamos `CORRETA:` vazio (opções preservadas p/ impressão). Para checkbox
    // sem resposta, mantemos uma vírgula sentinela para o reload reconhecer o
    // tipo `multiple_select` (parseRowAnswer testa `correct.includes(",")`).
    let correta = answerKey || "";
    if (!correta && type === "multiple_select") correta = ",";
    return `CORRETA:${correta}\n${optionsStr}`;
  }
  return answerKey || null;
}

/** Lê tipo/gabarito/opções de uma linha de exam_questions (MC/VF = prefixo `CORRETA:`). */
function parseRowAnswer(row: any): { question_type: QuestionType; answer_key: string; options: string[] } {
  const answerKey: string = row.answer_key ?? "";
  const lines = answerKey.split("\n").map((l: string) => l.trim()).filter(Boolean);
  const isMC = lines.length > 0 && lines[0].toUpperCase().startsWith("CORRETA:");
  if (isMC) {
    const correct = lines[0].slice(lines[0].indexOf(":") + 1).trim().toUpperCase();
    const options = lines.slice(1).map((l) => l.replace(/^[A-Za-z]\s*[).]\s*/, ""));
    if (isTrueFalseOptions(options)) {
      return { question_type: "true_false", answer_key: correct, options: [...TRUE_FALSE_OPTIONS] };
    }
    // Vírgula nas letras corretas → múltiplas respostas (checkbox).
    const type: QuestionType = correct.includes(",") ? "multiple_select" : "multiple_choice";
    return { question_type: type, answer_key: correct, options: options.length ? options : ["", "", "", ""] };
  }
  return { question_type: "essay", answer_key: answerKey, options: [] };
}

function rowToSimple(row: any, index: number): LocalQuestion {
  const parsed = parseRowAnswer(row);
  return {
    number: row.number ?? index + 1,
    kind: "simple",
    question_type: parsed.question_type,
    statement: row.statement ?? "",
    answer_key: parsed.answer_key,
    options: parsed.options,
    points: Number(row.points ?? 1),
    answer_space_lines: row.answer_space_lines ?? DEFAULT_ANSWER_LINES,
    image_url: row.image_url ?? undefined,
    answer_key_image_url: row.answer_key_image_url ?? undefined,
    skill_tags: row.skill_tags ?? [],
    group_context: "",
    items: [],
  };
}

function rowToItem(row: any): LocalItem {
  const parsed = parseRowAnswer(row);
  return {
    item_label: row.item_label ?? "",
    question_type: parsed.question_type,
    statement: row.statement ?? "",
    answer_key: parsed.answer_key,
    options: parsed.options,
    answer_space_lines: row.answer_space_lines ?? DEFAULT_ANSWER_LINES,
    points: Number(row.points ?? 1),
    answer_key_image_url: row.answer_key_image_url ?? undefined,
  };
}

/** Agrupa as linhas de exam_questions: linhas com o mesmo `group_id` viram uma
 * questão composta; sem group_id, uma questão simples. Renumera por posição. */
function rowsToQuestions(rows: any[]): LocalQuestion[] {
  const out: LocalQuestion[] = [];
  const groupIndex = new Map<string, number>();
  for (const row of rows) {
    const gid = row.group_id;
    if (gid) {
      let idx = groupIndex.get(gid);
      if (idx === undefined) {
        const q = newComposite(out.length + 1);
        q.items = [];
        q.group_context = row.group_context ?? "";
        q.skill_tags = row.skill_tags ?? [];
        q.image_url = row.image_url ?? undefined;
        idx = out.push(q) - 1;
        groupIndex.set(gid, idx);
      }
      out[idx].items.push(rowToItem(row));
    } else {
      out.push(rowToSimple(row, out.length));
    }
  }
  return out.map((q, i) => ({ ...q, number: i + 1 }));
}

interface LatexTarget {
  qIdx: number;
  itemIdx?: number;
  field: "statement" | "answer_key" | "option" | "group_context";
  optIdx?: number;
  editIndex?: number;
}

export default function ExamCreate() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { templateId } = useParams<{ templateId?: string }>();
  const isEditing = !!templateId;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [questions, setQuestions] = useState<LocalQuestion[]>([newSimple(1)]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState("");
  const [importingKey, setImportingKey] = useState(false);
  const [latexDialogOpen, setLatexDialogOpen] = useState(false);
  const [latexInitialValue, setLatexInitialValue] = useState("");
  const [latexInitialTab, setLatexInitialTab] = useState<"symbols" | "ai">("symbols");
  const [latexTarget, setLatexTarget] = useState<LatexTarget | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  // Modal inicial de detalhes: abre numa prova nova; pulado no modo edição.
  const [setupOpen, setSetupOpen] = useState(!isEditing);
  const [hasSetup, setHasSetup] = useState(isEditing);

  const openLatexDialog = (target: LatexTarget, initialValue: string = "", initialTab: "symbols" | "ai" = "symbols") => {
    setLatexTarget(target);
    setLatexInitialValue(initialValue);
    setLatexInitialTab(initialTab);
    setLatexDialogOpen(true);
  };

  // ── Barra de fórmulas contextual (estilo barra do teclado iOS) ─────────────
  // Aparece ancorada ao campo de texto em foco. Concentra Σ (fórmula), IA e
  // imagem, removendo os botõezinhos espalhados por cada campo. `activeField`
  // guarda o último campo focado; um pequeno atraso no blur evita piscar quando
  // o foco passa para um botão da barra.
  const [activeField, setActiveField] = useState<LatexTarget | null>(null);
  const blurTimer = useRef<number | null>(null);
  const focusField = (t: LatexTarget) => {
    if (blurTimer.current) { window.clearTimeout(blurTimer.current); blurTimer.current = null; }
    setActiveField(t);
  };
  const blurField = () => {
    if (blurTimer.current) window.clearTimeout(blurTimer.current);
    blurTimer.current = window.setTimeout(() => setActiveField(null), 200);
  };

  // ── Carrossel horizontal de questões ──────────────────────────────────────
  // Em vez de empilhar verticalmente, cada questão é um "slide" de largura
  // total; o usuário rola para o lado (ou clica no número) para navegar.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  // Índice para o qual rolar após uma mudança no array (add/remover/importar/erro).
  const [pendingScroll, setPendingScroll] = useState<number | null>(null);

  const goTo = (idx: number) => {
    const scroller = scrollerRef.current;
    const card = cardRefs.current[idx];
    if (!scroller || !card) return;
    scroller.scrollTo({ left: card.offsetLeft, behavior: "smooth" });
  };

  // Atualiza o número ativo conforme o usuário rola: o slide mais centralizado vence.
  const handleScrollerScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const mid = scroller.scrollLeft + scroller.clientWidth / 2;
    let best = 0, bestDist = Infinity;
    cardRefs.current.forEach((c, i) => {
      if (!c) return;
      const center = c.offsetLeft + c.offsetWidth / 2;
      const dist = Math.abs(center - mid);
      if (dist < bestDist) { bestDist = dist; best = i; }
    });
    setActiveIdx(best);
  };

  // Rola para o slide pendente depois que o DOM reflete o novo array.
  useEffect(() => {
    if (pendingScroll == null) return;
    const id = requestAnimationFrame(() => {
      goTo(pendingScroll);
      setActiveIdx(Math.min(pendingScroll, Math.max(0, questions.length - 1)));
      setPendingScroll(null);
    });
    return () => cancelAnimationFrame(id);
  }, [pendingScroll]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mantém o índice ativo dentro dos limites quando o total de questões muda.
  useEffect(() => {
    setActiveIdx((a) => Math.min(a, Math.max(0, questions.length - 1)));
  }, [questions.length]);

  // Uma questão tem erro? (versão que recebe o objeto de erros, p/ usar no validate
  // antes do setState propagar; e um wrapper que usa o estado atual.)
  const questionHasErrorIn = (idx: number, q: LocalQuestion, errs: Record<string, string>): boolean =>
    q.kind === "composite"
      ? !!(errs[`q${idx}_group_context`] ||
          q.items.some((_, j) => errs[`q${idx}_i${j}_statement`] || errs[`q${idx}_i${j}_answer_key`] || errs[`q${idx}_i${j}_points`] || errs[`q${idx}_i${j}_options`]))
      : !!(errs[`q${idx}_statement`] || errs[`q${idx}_answer_key`] || errs[`q${idx}_points`] || errs[`q${idx}_options`]);
  const questionHasError = (idx: number, q: LocalQuestion) => questionHasErrorIn(idx, q, errors);

  const [classes, setClasses] = useState<any[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingTemplate, setLoadingTemplate] = useState(isEditing);

  useEffect(() => {
    if (!user) return;
    getTeacherClasses(user.id).then((data) => {
      setClasses(data ?? []);
      setLoadingClasses(false);
    }).catch(() => setLoadingClasses(false));
  }, [user]);

  // Modo edição: carrega o template + questões existentes para o formulário.
  useEffect(() => {
    if (!templateId || !user) return;
    setLoadingTemplate(true);
    (async () => {
      try {
        const { data: tpl, error: tErr } = await supabase
          .from("exam_templates")
          .select("id, title, description, class_id, subject_id")
          .eq("id", templateId)
          .single();
        if (tErr) throw tErr;

        const { data: qs, error: qErr } = await supabase
          .from("exam_questions")
          .select("number, statement, answer_key, points, skill_tags, image_url, answer_key_image_url, group_id, item_label, group_context, answer_space_lines")
          .eq("exam_template_id", templateId)
          .order("number", { ascending: true })
          .order("item_label", { ascending: true, nullsFirst: true });
        if (qErr) throw qErr;

        setTitle(tpl.title ?? "");
        setDescription(tpl.description ?? "");
        setClassId(tpl.class_id ?? "");
        setSubjectId(tpl.subject_id ?? "");
        const local = rowsToQuestions(qs ?? []);
        setQuestions(local.length ? local : [newSimple(1)]);
      } catch (err: any) {
        console.error("Error loading template:", err);
        toast.error("Erro ao carregar a avaliação para edição.");
        navigate("/teacher/exams/applied");
      } finally {
        setLoadingTemplate(false);
      }
    })();
  }, [templateId, user, navigate]);

  // Sincroniza o seletor de turma/matéria (assignmentId) após carregar o template.
  useEffect(() => {
    if (!isEditing || !classId || !subjectId || assignmentId || classes.length === 0) return;
    const match = classes.find((a) => a.class?.id === classId && a.subject?.id === subjectId);
    if (match) setAssignmentId(match.id);
  }, [classes, classId, subjectId, isEditing, assignmentId]);

  // O `value` da opção é o id da ATRIBUIÇÃO (teacher_assignment), não o da turma:
  // um professor pode lecionar várias matérias para a mesma turma, e duas opções
  // com o mesmo class.id eram indistinguíveis (a matéria saía errada).
  const handleClassChange = (value: string) => {
    setAssignmentId(value);
    const assignment = classes.find(a => a.id === value);
    setClassId(assignment?.class?.id ?? "");
    setSubjectId(assignment?.subject?.id ?? "");
    setErrors(p => { const n = {...p}; delete n.classId; return n; });
  };

  // Modal inicial: exige turma + título (descrição opcional) antes de construir.
  const confirmSetup = () => {
    const e: Record<string, string> = {};
    if (!classId) e.classId = "Selecione uma turma";
    if (!title.trim()) e.title = "Título é obrigatório";
    if (Object.keys(e).length) { setErrors((p) => ({ ...p, ...e })); return; }
    setHasSetup(true);
    setSetupOpen(false);
  };
  // Fechar o modal: se ainda não confirmou os detalhes, desiste da criação.
  const cancelSetup = () => {
    setSetupOpen(false);
    if (!hasSetup) navigate("/teacher/exams/applied");
  };

  const addQuestion = () => {
    setQuestions([...questions, newSimple(questions.length + 1)]);
    setPendingScroll(questions.length); // novo índice = tamanho atual
  };

  const handleFileExtract = async (file: File) => {
    setExtracting(true);
    setExtractProgress("Enviando documento para análise...");

    const formData = new FormData();
    formData.append("file", file);

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90_000);

      setExtractProgress("Extraindo questões com IA... Isso pode levar até 1 minuto.");

      const res = await fetch(`${API_BASE}/extract-questions`, {
        method: "POST",
        headers: {
          "ngrok-skip-browser-warning": "true",
          ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
        },
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Erro ${res.status}`);
      }

      const data = await res.json();
      const extracted: LocalQuestion[] = await Promise.all(
        (data.questions || []).map(async (q: any, idx: number) => {
          let image_url: string | undefined;
          let image_file: File | undefined;

          // Converter image_data base64 em File + object URL
          if (q.image_data) {
            try {
              const dataUrl: string = q.image_data;
              const resp = await fetch(dataUrl);
              const blob = await resp.blob();
              const ext = blob.type.includes("png") ? "png" : "jpg";
              image_file = new File([blob], `questao-${idx + 1}.${ext}`, { type: blob.type });
              image_url = URL.createObjectURL(image_file);
            } catch {
              // Ignora erro na conversão de imagem
            }
          }

          // Questão com sub-itens → questão composta (contexto + itens a, b, c).
          if (Array.isArray(q.items) && q.items.length > 0) {
            const comp = newComposite(idx + 1);
            comp.group_context = q.statement || "";
            comp.skill_tags = q.skill_tags || [];
            comp.image_url = image_url;
            comp.image_file = image_file;
            comp.items = q.items.map((it: any, j: number) => {
              const isMC = it.question_type === "multiple_choice";
              return {
                item_label: itemLabel(j),
                question_type: (isMC ? "multiple_choice" : "essay") as QuestionType,
                statement: it.statement || "",
                answer_key: isMC ? String(it.answer_key || "").toUpperCase() : (it.answer_key || ""),
                options: (it.options && it.options.length) ? it.options : (isMC ? ["", "", "", ""] : []),
                points: it.points || 1,
              } as LocalItem;
            });
            return comp;
          }

          const base = newSimple(idx + 1);
          return {
            ...base,
            question_type: q.question_type === "multiple_choice" ? "multiple_choice" : "essay" as QuestionType,
            statement: q.statement || "",
            answer_key: q.answer_key || "",
            skill_tags: q.skill_tags || [],
            points: q.points || 1,
            options: q.options || (q.question_type === "multiple_choice" ? ["", "", "", ""] : []),
            image_url,
            image_file,
          };
        })
      );

      if (extracted.length === 0) {
        toast.error("Nenhuma questão encontrada no documento.");
        return;
      }

      const isBlank = questions.length === 1 && questions[0].kind === "simple" && !questions[0].statement.trim();
      if (isBlank) {
        setQuestions(extracted);
        setPendingScroll(0);
      } else {
        const confirmed = window.confirm(
          `Foram encontradas ${extracted.length} questões. Deseja substituir as questões atuais?\n\nOK = Substituir\nCancelar = Adicionar ao final`
        );
        if (confirmed) {
          setQuestions(extracted);
          setPendingScroll(0);
        } else {
          setPendingScroll(questions.length); // 1ª questão importada (após as atuais)
          setQuestions(prev => [
            ...prev,
            ...extracted.map((q, i) => ({ ...q, number: prev.length + i + 1 })),
          ]);
        }
      }

      toast.success(`${extracted.length} questões extraídas com sucesso! Revise antes de salvar.`);
    } catch (err: any) {
      if (err.name === "AbortError") {
        toast.error("Tempo limite excedido. Tente com um documento menor.");
      } else {
        toast.error("Erro ao extrair questões: " + (err.message || "Tente novamente."));
      }
    } finally {
      setExtracting(false);
      setExtractProgress("");
    }
  };

  // Importa um PDF de gabarito e preenche o answer_key das questões já listadas,
  // casando por um id string: "1" para simples e "3a"/"3b" para itens compostos.
  const handleAnswerKeyExtract = async (file: File) => {
    if (questions.length === 0) {
      toast.error("Adicione ao menos uma questão antes de importar o gabarito.");
      return;
    }
    setImportingKey(true);
    try {
      const payload: { id: string; tipo: string; enunciado: string }[] = [];
      for (const q of questions) {
        if (q.kind === "composite") {
          for (const it of q.items) {
            payload.push({
              id: `${q.number}${it.item_label}`,
              tipo: it.question_type,
              enunciado: `${q.group_context ? q.group_context + " — " : ""}${it.item_label}) ${it.statement}`,
            });
          }
        } else {
          payload.push({ id: String(q.number), tipo: q.question_type, enunciado: q.statement });
        }
      }
      const formData = new FormData();
      formData.append("file", file);
      formData.append("questions", JSON.stringify(payload));

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90_000);

      const res = await fetch(`${API_BASE}/extract-answer-key`, {
        method: "POST",
        headers: {
          "ngrok-skip-browser-warning": "true",
          ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
        },
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Erro ${res.status}`);
      }

      const data = await res.json();
      const byId = new Map<string, string>();
      for (const r of data.respostas || []) {
        const id = r.id != null ? String(r.id) : (r.numero != null ? String(r.numero) : "");
        if (id) byId.set(id, String(r.gabarito || ""));
      }
      const applyGab = (type: QuestionType, gab: string) => {
        if (type === "multiple_choice" || type === "true_false") return gab.trim().charAt(0).toUpperCase();
        if (type === "multiple_select") {
          // Extrai as letras corretas (A–F) do gabarito, ex.: "A, C" → "A,C".
          const letters = [...new Set((gab.toUpperCase().match(/[A-F]/g) || []))].sort();
          return letters.join(",");
        }
        return gab;
      };

      let filled = 0;
      const updated = questions.map((q) => {
        if (q.kind === "composite") {
          let changed = false;
          const items = q.items.map((it) => {
            const gab = byId.get(`${q.number}${it.item_label}`);
            if (!gab) return it;
            changed = true;
            filled++;
            return { ...it, answer_key: applyGab(it.question_type, gab) };
          });
          return changed ? { ...q, items } : q;
        }
        const gab = byId.get(String(q.number));
        if (!gab) return q;
        filled++;
        return { ...q, answer_key: applyGab(q.question_type, gab) };
      });

      if (filled === 0) {
        toast.error("Não foi possível identificar respostas no gabarito.");
        return;
      }
      setQuestions(updated);
      toast.success(`Gabarito preenchido em ${filled} ${filled === 1 ? "resposta" : "respostas"}. Revise antes de salvar.`);
    } catch (err: any) {
      if (err.name === "AbortError") {
        toast.error("Tempo limite excedido. Tente com um PDF menor.");
      } else {
        toast.error("Erro ao importar gabarito: " + (err.message || "Tente novamente."));
      }
    } finally {
      setImportingKey(false);
    }
  };

  const removeQuestion = (idx: number) => {
    if (questions.length <= 1) {
      toast.error("A avaliação precisa ter pelo menos uma questão.");
      return;
    }
    setQuestions(questions.filter((_, i) => i !== idx).map((q, i) => ({ ...q, number: i + 1 })));
    setPendingScroll(Math.max(0, Math.min(idx, questions.length - 2))); // foca a vizinha
  };

  const updateQuestion = (idx: number, field: string, value: any) => {
    setQuestions(questions.map((q, i) => i === idx ? { ...q, [field]: value } : q));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[`q${idx}_${field}`];
      return next;
    });
  };

  /** Opções (alternativas) iniciais ao trocar para um dado tipo de questão. */
  const optionsForType = (newType: QuestionType, prev: string[]): string[] => {
    if (newType === "true_false") return [...TRUE_FALSE_OPTIONS];
    if (isMcLike(newType)) {
      // Vindo de V/F (ou vazio), começa com 4 alternativas em branco.
      return prev?.length && !isTrueFalseOptions(prev) ? prev : ["", "", "", ""];
    }
    return [];
  };

  // Troca o tipo da questão pelo seletor segmentado. "composite" = questão com
  // itens (a, b, c). Converter de/para composta preserva número, temas e imagem;
  // o enunciado vira o contexto compartilhado (e vice-versa).
  const convertQuestionKind = (idx: number, value: QuestionType | "composite") => {
    const q = questions[idx];
    if (!q) return;
    if (value === "composite" && q.kind === "composite") return;
    if (value !== "composite" && q.kind === "composite" && q.items.some((it) => it.statement.trim())) {
      if (!window.confirm("Converter para questão simples vai remover os itens (a, b, c). Continuar?")) return;
    }
    setQuestions((prev) => prev.map((qq, i) => {
      if (i !== idx) return qq;
      if (value === "composite") {
        const comp = newComposite(qq.number);
        comp.skill_tags = qq.skill_tags;
        comp.group_context = qq.statement || "";
        comp.image_url = qq.image_url;
        comp.image_file = qq.image_file;
        return comp;
      }
      if (qq.kind === "composite") {
        const s = newSimple(qq.number);
        s.skill_tags = qq.skill_tags;
        s.statement = qq.group_context || "";
        s.image_url = qq.image_url;
        s.image_file = qq.image_file;
        s.question_type = value;
        s.options = optionsForType(value, []);
        return s;
      }
      return { ...qq, question_type: value, options: optionsForType(value, qq.options), answer_key: "" };
    }));
  };

  const handlePasteImage = (idx: number, e: React.ClipboardEvent<HTMLElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (!file) continue;
        e.preventDefault();
        const ext = file.type.split("/")[1] || "png";
        const namedFile = file.name
          ? file
          : new File([file], `colado-${Date.now()}.${ext}`, { type: file.type });
        const url = URL.createObjectURL(namedFile);
        setQuestions((prev) =>
          prev.map((q, i) => (i === idx ? { ...q, image_url: url, image_file: namedFile } : q))
        );
        toast.success("Imagem anexada da área de transferência.");
        return;
      }
    }
  };

  // Imagem do enunciado (questão simples) / contexto (questão composta).
  const setQuestionImage = (idx: number, file: File) => {
    const url = URL.createObjectURL(file);
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, image_url: url, image_file: file } : q)));
  };

  // ── Imagem do gabarito (não impressa; usada na correção/revisão) ──────────
  const setAnswerKeyImage = (idx: number, file: File) => {
    const url = URL.createObjectURL(file);
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, answer_key_image_url: url, answer_key_image_file: file } : q)));
  };
  const clearAnswerKeyImage = (idx: number) =>
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, answer_key_image_url: undefined, answer_key_image_file: undefined } : q)));

  const setItemAnswerKeyImage = (qIdx: number, itemIdx: number, file: File) => {
    const url = URL.createObjectURL(file);
    mapItems(qIdx, (items) => items.map((it, j) => (j === itemIdx ? { ...it, answer_key_image_url: url, answer_key_image_file: file } : it)));
  };
  const clearItemAnswerKeyImage = (qIdx: number, itemIdx: number) =>
    mapItems(qIdx, (items) => items.map((it, j) => (j === itemIdx ? { ...it, answer_key_image_url: undefined, answer_key_image_file: undefined } : it)));

  /** Extrai o primeiro arquivo de imagem de um evento de colar; chama `onFile`. */
  const pasteImageFile = (e: React.ClipboardEvent<HTMLElement>, onFile: (file: File) => void): boolean => {
    const items = e.clipboardData?.items;
    if (!items) return false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (!file) continue;
        e.preventDefault();
        const ext = file.type.split("/")[1] || "png";
        const named = file.name ? file : new File([file], `colado-${Date.now()}.${ext}`, { type: file.type });
        onFile(named);
        toast.success("Imagem anexada da área de transferência.");
        return true;
      }
    }
    return false;
  };

  const updateOption = (qIdx: number, optIdx: number, value: string) => {
    const q = questions[qIdx];
    const newOptions = [...(q.options || [])];
    newOptions[optIdx] = value;
    updateQuestion(qIdx, "options", newOptions);
  };

  const addOption = (qIdx: number) => {
    const q = questions[qIdx];
    if ((q.options?.length ?? 0) >= 6) return;
    updateQuestion(qIdx, "options", [...(q.options || []), ""]);
  };

  const removeOption = (qIdx: number, optIdx: number) => {
    const q = questions[qIdx];
    if ((q.options?.length ?? 0) <= 2) return;
    const newOptions = (q.options || []).filter((_, i) => i !== optIdx);
    const removedLabel = String.fromCharCode(65 + optIdx);
    if (q.answer_key === removedLabel) {
      updateQuestion(qIdx, "answer_key", "");
    }
    updateQuestion(qIdx, "options", newOptions);
  };

  // ── Handlers de questão composta (itens) ──────────────────────────────────
  const mapItems = (qIdx: number, fn: (items: LocalItem[]) => LocalItem[]) =>
    setQuestions((qs) => qs.map((q, i) => (i === qIdx ? { ...q, items: fn(q.items) } : q)));

  const updateItem = (qIdx: number, itemIdx: number, field: keyof LocalItem, value: any) => {
    mapItems(qIdx, (items) => items.map((it, j) => (j === itemIdx ? { ...it, [field]: value } : it)));
    setErrors((prev) => { const n = { ...prev }; delete n[`q${qIdx}_i${itemIdx}_${field}`]; return n; });
  };

  const addItem = (qIdx: number) =>
    mapItems(qIdx, (items) => (items.length >= 8 ? items : [...items, newItem(itemLabel(items.length))]));

  const removeItem = (qIdx: number, itemIdx: number) =>
    mapItems(qIdx, (items) =>
      items.length <= 1
        ? items
        : items.filter((_, j) => j !== itemIdx).map((it, j) => ({ ...it, item_label: itemLabel(j) }))
    );

  const setItemType = (qIdx: number, itemIdx: number, newType: QuestionType) =>
    mapItems(qIdx, (items) =>
      items.map((it, j) =>
        j === itemIdx
          ? { ...it, question_type: newType, options: optionsForType(newType, it.options), answer_key: "" }
          : it
      )
    );

  const updateItemOption = (qIdx: number, itemIdx: number, optIdx: number, value: string) =>
    mapItems(qIdx, (items) =>
      items.map((it, j) => (j === itemIdx ? { ...it, options: it.options.map((o, k) => (k === optIdx ? value : o)) } : it))
    );

  const addItemOption = (qIdx: number, itemIdx: number) =>
    mapItems(qIdx, (items) =>
      items.map((it, j) => (j === itemIdx && it.options.length < 6 ? { ...it, options: [...it.options, ""] } : it))
    );

  const removeItemOption = (qIdx: number, itemIdx: number, optIdx: number) =>
    mapItems(qIdx, (items) =>
      items.map((it, j) => {
        if (j !== itemIdx || it.options.length <= 2) return it;
        const newOpts = it.options.filter((_, k) => k !== optIdx);
        const removedLabel = String.fromCharCode(65 + optIdx);
        return { ...it, options: newOpts, answer_key: it.answer_key === removedLabel ? "" : it.answer_key };
      })
    );

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!title.trim()) newErrors.title = "Título é obrigatório";
    if (!classId) newErrors.classId = "Selecione uma turma";

    questions.forEach((q, idx) => {
      if (q.kind === "composite") {
        if (!q.group_context?.trim()) newErrors[`q${idx}_group_context`] = "Enunciado/contexto obrigatório";
        q.items.forEach((it, j) => {
          if (!it.statement?.trim()) newErrors[`q${idx}_i${j}_statement`] = "Enunciado do item obrigatório";
          // Gabarito é opcional na criação — o professor pode subi-lo depois.
          if (!it.points || it.points <= 0) newErrors[`q${idx}_i${j}_points`] = "Pontos > 0";
          const itOptErr = mcOptionsError(it.question_type, it.options, it.answer_key);
          if (itOptErr) newErrors[`q${idx}_i${j}_options`] = itOptErr;
        });
        return;
      }
      if (!q.statement?.trim()) newErrors[`q${idx}_statement`] = "Enunciado obrigatório";
      // Gabarito é opcional na criação — o professor pode subi-lo depois.
      if (!q.points || q.points <= 0) newErrors[`q${idx}_points`] = "Pontos > 0";
      const optErr = mcOptionsError(q.question_type, q.options, q.answer_key);
      if (optErr) newErrors[`q${idx}_options`] = optErr;
    });

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      // Erros podem estar em slides fora de vista — traz o primeiro para o centro.
      const firstIdx = questions.findIndex((q, idx) => questionHasErrorIn(idx, q, newErrors));
      if (firstIdx >= 0) setPendingScroll(firstIdx);
    }
    return Object.keys(newErrors).length === 0;
  };

  const questionPoints = (q: LocalQuestion) =>
    q.kind === "composite" ? q.items.reduce((s, it) => s + (it.points || 0), 0) : (q.points || 0);
  const totalPoints = questions.reduce((sum, q) => sum + questionPoints(q), 0);

  // Dados para o cabeçalho da pré-visualização (nome da turma / escola).
  const activeAssignment = classes.find((a) => a.id === assignmentId);
  const previewTurma = activeAssignment
    ? [activeAssignment.class?.name, activeAssignment.subject?.name].filter(Boolean).join(" – ")
    : "";
  const previewSchool = activeAssignment?.class?.school?.name || activeAssignment?.school?.name || "";

  // Unidades corrigíveis (cada item de uma composta conta como uma) p/ o resumo.
  const gradableTypes = questions.flatMap((q) =>
    q.kind === "composite" ? q.items.map((it) => it.question_type) : [q.question_type]
  );

  const handleSave = async (draft: boolean) => {
    if (!draft && !validate()) {
      toast.error("Corrija os erros antes de publicar.");
      return;
    }
    if (!user) return;

    setSaving(true);
    try {
      const status = draft ? "draft" : "published";
      let tplId = templateId as string | undefined;

      if (isEditing) {
        const { error: updErr } = await supabase
          .from("exam_templates")
          .update({
            title: title.trim(),
            description: description.trim() || null,
            class_id: classId,
            subject_id: subjectId,
            status,
          })
          .eq("id", tplId);
        if (updErr) throw updErr;
      } else {
        const { data: template, error: templateError } = await supabase
          .from("exam_templates")
          .insert({
            title: title.trim(),
            description: description.trim() || null,
            class_id: classId,
            subject_id: subjectId,
            created_by_teacher_id: user.id,
            status,
          })
          .select("id")
          .single();
        if (templateError) throw templateError;
        tplId = template.id;
      }

      // Sobe a imagem (se houver arquivo novo) para o `path` dado; preserva a URL
      // http já existente. Genérico: serve para enunciado e gabarito, de questões
      // simples e de itens. `basePath` é montado pelo chamador para evitar colisão
      // (enunciado: `${tpl}/N`; gabarito: `${tpl}/N_gabarito`).
      const uploadImage = async (
        url: string | undefined, file: File | undefined, basePath: string,
      ): Promise<string | null> => {
        let imageUrl: string | null = url && !url.startsWith("blob:") ? url : null;
        if (file) {
          const ext = file.name.split(".").pop() || "png";
          const path = `${basePath}.${ext}`;
          const { error: uploadErr } = await supabase.storage
            .from("question-images")
            .upload(path, file, { upsert: true });
          if (uploadErr) {
            console.error("Image upload error:", uploadErr);
          } else {
            const { data: urlData } = supabase.storage.from("question-images").getPublicUrl(path);
            imageUrl = urlData.publicUrl;
          }
        }
        return imageUrl;
      };

      const rows: any[] = [];
      for (let idx = 0; idx < questions.length; idx++) {
        const q = questions[idx];
        const number = idx + 1; // numeração estável por posição
        if (q.kind === "composite") {
          const groupId = crypto.randomUUID();
          const sharedImage = await uploadImage(q.image_url, q.image_file, `${tplId}/${number}`);
          for (const it of q.items) {
            const itemKeyImage = await uploadImage(
              it.answer_key_image_url, it.answer_key_image_file,
              `${tplId}/${number}${it.item_label}_gabarito`,
            );
            rows.push({
              exam_template_id: tplId,
              number,
              item_label: it.item_label,
              group_id: groupId,
              group_context: q.group_context,
              statement: it.statement,
              answer_key: buildAnswerKey(it.question_type, it.answer_key, it.options),
              skill_tags: q.skill_tags,
              points: it.points,
              answer_space_lines: it.question_type === "essay" ? (it.answer_space_lines ?? DEFAULT_ANSWER_LINES) : null,
              image_url: sharedImage,
              answer_key_image_url: itemKeyImage,
            });
          }
        } else {
          const imageUrl = await uploadImage(q.image_url, q.image_file, `${tplId}/${number}`);
          const answerKeyImage = await uploadImage(
            q.answer_key_image_url, q.answer_key_image_file, `${tplId}/${number}_gabarito`,
          );
          rows.push({
            exam_template_id: tplId,
            number,
            item_label: null,
            group_id: null,
            group_context: null,
            statement: q.statement,
            answer_key: buildAnswerKey(q.question_type, q.answer_key, q.options),
            skill_tags: q.skill_tags,
            points: q.points,
            answer_space_lines: q.question_type === "essay" ? (q.answer_space_lines ?? DEFAULT_ANSWER_LINES) : null,
            image_url: imageUrl,
            answer_key_image_url: answerKeyImage,
          });
        }
      }

      // Em edição, substitui as questões (o template ainda não tem dependências
      // além dele próprio, então delete+insert é seguro).
      if (isEditing) {
        const { error: delErr } = await supabase
          .from("exam_questions")
          .delete()
          .eq("exam_template_id", tplId);
        if (delErr) throw delErr;
      }

      const { error: questionsError } = await supabase
        .from("exam_questions")
        .insert(rows);

      if (questionsError) throw questionsError;

      // Publicar (prova nova) já LIBERA a avaliação para a turma escolhida no
      // início: cria a aplicação + uma instância por aluno da turma. Assim a
      // prova aparece direto em "Avaliações" (não há mais etapa "Aplicar").
      if (!draft && !isEditing) {
        try {
          const { data: application, error: appErr } = await supabase
            .from("exam_applications")
            .insert({
              exam_template_id: tplId,
              applied_by_teacher_id: user.id,
              status: "open",
            })
            .select("id")
            .single();
          if (appErr) throw appErr;

          const classStudents = await getClassStudents(classId);
          const instances = (classStudents ?? [])
            .map((cs: { student?: { id?: string } | null }) => ({
              exam_application_id: application.id,
              student_id: cs.student?.id,
              status: "open" as const,
            }))
            .filter((i: { student_id?: string }) => i.student_id);
          if (instances.length) {
            const { error: instErr } = await supabase.from("exam_instances").insert(instances);
            if (instErr) throw instErr;
          }
        } catch (applyErr) {
          console.error("Erro ao liberar avaliação para a turma:", applyErr);
          toast.warning("Avaliação publicada, mas houve um erro ao liberar para a turma. Tente reabrir e publicar novamente.");
        }
      }

      toast.success(
        isEditing
          ? "Avaliação atualizada!"
          : draft
          ? "Rascunho salvo!"
          : "Avaliação publicada e liberada para a turma!"
      );
      navigate("/teacher/exams/applied");
    } catch (err: any) {
      console.error("Error saving exam:", err);
      toast.error("Erro ao salvar avaliação: " + (err.message || "Tente novamente."));
    } finally {
      setSaving(false);
    }
  };

  if (loadingTemplate) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // ── Editor de alternativas de MC (reutilizado por questão simples e item) ──
  // `multi` = checkbox (várias corretas): clicar alterna a letra no conjunto e o
  // marcador vira um quadrado; resposta única usa círculo (escolha exclusiva).
  // `onSetAnswer` recebe o NOVO valor de `answer_key` (letra única ou "A,C").
  const renderMcOptions = (
    opts: string[],
    answerKey: string,
    multi: boolean,
    onSetAnswer: (value: string) => void,
    onChangeOpt: (optIdx: number, val: string) => void,
    onEditOptLatex: (optIdx: number, latex: string, editIndex?: number) => void,
    onFocusOpt: (optIdx: number) => void,
    onAddOpt: () => void,
    onRemoveOpt: (optIdx: number) => void,
    errorMsg?: string,
  ) => {
    const selected = correctLetters(answerKey);
    const pick = (letter: string) => {
      if (!multi) { onSetAnswer(letter); return; }
      const next = selected.includes(letter)
        ? selected.filter((l) => l !== letter)
        : [...selected, letter];
      next.sort();
      onSetAnswer(next.join(","));
    };
    return (
    <div className="space-y-2">
      {(opts || []).map((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        const isCorrect = multi ? selected.includes(letter) : answerKey === letter;
        return (
          <div key={optIdx} className="group flex items-center gap-2">
            <button
              type="button"
              onClick={() => pick(letter)}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold border transition-colors",
                multi ? "rounded-md" : "rounded-full",
                isCorrect ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary/50"
              )}
              title={isCorrect ? "Resposta correta" : (multi ? "Marcar como correta" : "Marcar como única correta")}
            >
              {letter}
            </button>
            <LatexEditor
              value={opt}
              onChange={(val) => onChangeOpt(optIdx, val)}
              onEditLatex={(latex, editIndex) => onEditOptLatex(optIdx, latex, editIndex)}
              onFocus={() => onFocusOpt(optIdx)}
              onBlur={blurField}
              placeholder={`Alternativa ${letter}`}
              className="flex-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm focus:ring-2 focus:ring-ring"
            />
            {(opts?.length ?? 0) > 2 && (
              <button
                type="button"
                onClick={() => onRemoveOpt(optIdx)}
                className="shrink-0 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus:opacity-100"
                title="Remover alternativa"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
      {(opts?.length ?? 0) < 6 && (
        <button type="button" onClick={onAddOpt} className="text-xs text-primary font-medium hover:underline">
          + Adicionar alternativa
        </button>
      )}
      {errorMsg && <p className="text-xs text-destructive">{errorMsg}</p>}
      {!selected.length && (
        <p className="text-xs text-muted-foreground">
          {multi
            ? "Toque nas letras para marcar todas as corretas."
            : "Toque na letra da resposta correta."}
        </p>
      )}
    </div>
    );
  };

  // Seletor de tipo de questão: Discursiva · Múltipla escolha · Verdadeiro/Falso.
  const QUESTION_TYPE_OPTIONS: { value: QuestionType; label: string; Icon: typeof AlignLeft }[] = [
    { value: "essay", label: "Discursiva", Icon: AlignLeft },
    { value: "multiple_choice", label: "Objetiva (única)", Icon: ListChecks },
    { value: "multiple_select", label: "Objetiva (múltipla)", Icon: CopyCheck },
    { value: "true_false", label: "Verdadeiro ou Falso", Icon: CheckSquare },
  ];
  // No nível da questão, "Questão composta" entra como mais uma opção de tipo.
  const QUESTION_KIND_OPTIONS: { value: string; label: string; Icon: typeof AlignLeft }[] = [
    ...QUESTION_TYPE_OPTIONS,
    { value: "composite", label: "Questão composta", Icon: Layers },
  ];

  // Controle segmentado (estilo iOS) de largura total. Usado para o tipo da
  // questão (5 opções, com "Com itens") e dos itens (4 opções).
  const renderSegmented = (
    options: { value: string; label: string; Icon: typeof AlignLeft }[],
    current: string,
    onSelect: (value: string) => void,
  ) => (
    <div className="flex w-full gap-1 rounded-xl bg-muted p-1">
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => onSelect(value)}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-all",
            current === value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
          title={label}
        >
          <Icon className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );

  const typeSelector = (current: QuestionType, onSelect: (type: QuestionType) => void) =>
    renderSegmented(QUESTION_TYPE_OPTIONS, current, (v) => onSelect(v as QuestionType));

  const kindSelector = (current: QuestionType | "composite", onSelect: (value: QuestionType | "composite") => void) =>
    renderSegmented(QUESTION_KIND_OPTIONS, current, (v) => onSelect(v as QuestionType | "composite"));

  // Barra de fórmulas contextual: Σ (símbolos) · IA. Os botões usam
  // onMouseDown→preventDefault para não roubar o foco do campo antes do clique.
  // (Imagem fica no botão fixo do cabeçalho da questão, não aqui — o diálogo de
  // arquivo desmontaria a barra ao perder o foco e a imagem não era anexada.)
  const renderFormulaBar = () => {
    const t = activeField;
    if (!t) return null;
    const keepFocus = (e: React.MouseEvent) => e.preventDefault();
    return (
      <div className="sticky bottom-0 z-10 -mx-1 px-1 pb-1 animate-fade-in">
        <div className="flex items-center gap-1.5 rounded-2xl border border-border bg-card/95 px-2 py-1.5 shadow-lg backdrop-blur">
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={() => openLatexDialog(t)}
            className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            title="Inserir fórmula (LaTeX)"
          >
            <Sigma className="h-4 w-4 text-primary" /> Fórmula
          </button>
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={() => openLatexDialog(t, "", "ai")}
            className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            title="Gerar equação com IA"
          >
            <Sparkles className="h-4 w-4 text-primary" /> IA
          </button>
          <span className="ml-auto pr-1 text-[11px] text-muted-foreground hidden sm:block">
            campo em edição
          </span>
        </div>
      </div>
    );
  };

  // Seletor de gabarito Verdadeiro/Falso (A = Verdadeiro, B = Falso).
  const renderTrueFalse = (answerKey: string, onPick: (letter: string) => void) => (
    <div className="space-y-2">
      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Resposta correta</label>
      <div className="flex gap-2">
        {[["A", "Verdadeiro"], ["B", "Falso"]].map(([letter, label]) => (
          <button
            key={letter}
            type="button"
            onClick={() => onPick(letter)}
            className={cn(
              "flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
              answerKey === letter
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-muted/30 text-foreground hover:border-primary/50"
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {!answerKey && <p className="text-xs text-muted-foreground">Selecione Verdadeiro ou Falso como gabarito.</p>}
    </div>
  );

  // Controle compacto de imagem do gabarito: chip "Imagem" quando vazio,
  // miniatura com botão de remover quando preenchido. A imagem NÃO é impressa
  // na prova do aluno — serve à correção pela IA e à revisão do professor.
  const keyImageButton = (onPick: (file: File) => void, label = "Imagem") => (
    <label className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer transition-colors" title="Anexar imagem ao gabarito (não aparece na prova)">
      <Paperclip className="h-3 w-3" /> {label}
      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
    </label>
  );

  const keyImageThumb = (imageUrl: string, onRemove: () => void) => (
    <div className="mt-2 relative inline-block">
      <img src={imageUrl} alt="Imagem do gabarito" className="max-h-32 rounded-lg border border-border object-contain" />
      <span className="absolute bottom-1 left-1 rounded bg-background/80 px-1 text-[9px] font-medium text-muted-foreground">gabarito</span>
      <button type="button" onClick={onRemove} className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:opacity-90 transition-opacity">
        <X className="h-3 w-3" />
      </button>
    </div>
  );

  /** Bloco "Gabarito (imagem opcional)" autônomo — usado em MC/V-F, que não têm
   * campo de texto de gabarito mas ainda podem anexar uma resolução/diagrama. */
  const keyImageStandalone = (imageUrl: string | undefined, onPick: (file: File) => void, onRemove: () => void) => (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Gabarito (imagem opcional)</span>
      {!imageUrl ? keyImageButton(onPick, "Anexar") : keyImageThumb(imageUrl, onRemove)}
    </div>
  );

  /** Controle do tamanho do quadro de resposta impresso (discursivas). */
  const answerLinesControl = (value: number | undefined, onChange: (n: number) => void) => {
    const n = value ?? DEFAULT_ANSWER_LINES;
    const clamp = (v: number) => Math.min(20, Math.max(1, v));
    const btn = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground transition-colors";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Tamanho do quadro</label>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onChange(clamp(n - 1))} className={btn} title="Diminuir o quadro">−</button>
          <input
            type="number" min={1} max={20} value={n}
            onChange={(e) => { const v = parseInt(e.target.value, 10); onChange(Number.isFinite(v) ? clamp(v) : 1); }}
            className="w-14 rounded-lg border border-input bg-background px-2 py-1 text-sm text-center focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <button type="button" onClick={() => onChange(clamp(n + 1))} className={btn} title="Aumentar o quadro">+</button>
        </div>
        <span className="text-[11px] text-muted-foreground">tamanho do quadro de resposta na prova</span>
      </div>
    );
  };

  // ── Card de questão SIMPLES ───────────────────────────────────────────────
  const renderSimpleQuestion = (q: LocalQuestion, idx: number) => {
    const isMc = isMcLike(q.question_type);
    const isMultiSelect = q.question_type === "multiple_select";
    const isTrueFalse = q.question_type === "true_false";
    const isEssay = q.question_type === "essay";
    return (
      <>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-bold">{q.number}</span>
            <span className="font-display text-sm font-semibold text-foreground">Questão {q.number}</span>
          </div>
          <div className="flex items-center gap-1">
            <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" title="Anexar imagem ao enunciado">
              <Paperclip className="h-4 w-4" />
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setQuestionImage(idx, f); e.target.value = ""; }} />
            </label>
            <button onClick={() => removeQuestion(idx)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive transition-colors" title="Remover questão">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {kindSelector(q.question_type, (v) => convertQuestionKind(idx, v))}

          <div>
            <LatexEditor
              value={q.statement}
              onChange={(val) => updateQuestion(idx, "statement", val)}
              onPaste={(e) => handlePasteImage(idx, e)}
              onEditLatex={(latex, editIndex) => openLatexDialog({ qIdx: idx, field: "statement", editIndex }, latex)}
              onFocus={() => focusField({ qIdx: idx, field: "statement" })}
              onBlur={blurField}
              multiline
              placeholder="Escreva o enunciado…"
              className={cn("w-full rounded-xl border bg-muted/30 p-3.5 text-sm min-h-[96px] focus:ring-2 focus:ring-ring", errors[`q${idx}_statement`] ? "border-destructive" : "border-border")}
            />
            {errors[`q${idx}_statement`] && <p className="text-xs text-destructive mt-1">{errors[`q${idx}_statement`]}</p>}
            {q.image_url && (
              <div className="mt-2 relative inline-block">
                <img src={q.image_url} alt="Anexo da questão" className="max-h-40 rounded-lg border border-border object-contain" />
                <button type="button" onClick={() => updateQuestion(idx, "image_url", undefined)} className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:opacity-90 transition-opacity">
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {isMc && renderMcOptions(
            q.options, q.answer_key, isMultiSelect,
            (value) => updateQuestion(idx, "answer_key", value),
            (optIdx, val) => updateOption(idx, optIdx, val),
            (optIdx, latex, editIndex) => openLatexDialog({ qIdx: idx, field: "option", optIdx, editIndex }, latex),
            (optIdx) => focusField({ qIdx: idx, field: "option", optIdx }),
            () => addOption(idx),
            (optIdx) => removeOption(idx, optIdx),
            errors[`q${idx}_options`],
          )}

          {isTrueFalse && renderTrueFalse(q.answer_key, (letter) => updateQuestion(idx, "answer_key", letter))}

          {(isMc || isTrueFalse) &&
            keyImageStandalone(q.answer_key_image_url, (f) => setAnswerKeyImage(idx, f), () => clearAnswerKeyImage(idx))}

          {isEssay && answerLinesControl(q.answer_space_lines, (n) => updateQuestion(idx, "answer_space_lines", n))}

          {isEssay && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Gabarito / Resolução <span className="text-muted-foreground/70">— opcional; resolução comentada + resposta final</span></label>
              <LatexEditor
                value={q.answer_key}
                onChange={(val) => updateQuestion(idx, "answer_key", val)}
                onPaste={(e) => pasteImageFile(e, (f) => setAnswerKeyImage(idx, f))}
                onEditLatex={(latex, editIndex) => openLatexDialog({ qIdx: idx, field: "answer_key", editIndex }, latex)}
                onFocus={() => focusField({ qIdx: idx, field: "answer_key" })}
                onBlur={blurField}
                placeholder="Resolução passo a passo, terminando na resposta final"
                className={cn("w-full rounded-xl border bg-muted/30 px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-ring", errors[`q${idx}_answer_key`] ? "border-destructive" : "border-border")}
              />
              {q.answer_key_image_url && keyImageThumb(q.answer_key_image_url, () => clearAnswerKeyImage(idx))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Pontos</label>
              <input type="number" value={q.points} onChange={(e) => updateQuestion(idx, "points", parseFloat(e.target.value))} className={cn("w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring", errors[`q${idx}_points`] ? "border-destructive" : "border-input")} min={0.5} step={0.5} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Temas</label>
              <input type="text" value={q.skill_tags?.join(", ")} onChange={(e) => updateQuestion(idx, "skill_tags", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring" placeholder="Álgebra, Lógica…" />
            </div>
          </div>
        </div>
      </>
    );
  };

  // ── Card de questão COMPOSTA (contexto + itens a, b, c) ───────────────────
  const renderCompositeQuestion = (q: LocalQuestion, idx: number) => (
    <>
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
        <div className="flex items-center gap-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-primary text-xs font-bold">{q.number}</span>
          <span className="font-display text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-primary" /> Questão {q.number} · com itens
          </span>
        </div>
        <div className="flex items-center gap-1">
          <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors" title="Anexar imagem ao contexto">
            <Paperclip className="h-4 w-4" />
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setQuestionImage(idx, f); e.target.value = ""; }} />
          </label>
          <button onClick={() => removeQuestion(idx)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive transition-colors" title="Remover questão">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {kindSelector("composite", (v) => convertQuestionKind(idx, v))}

        {/* Contexto compartilhado */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Enunciado / contexto (compartilhado)</label>
          <LatexEditor
            value={q.group_context}
            onChange={(val) => updateQuestion(idx, "group_context", val)}
            onPaste={(e) => handlePasteImage(idx, e)}
            onEditLatex={(latex, editIndex) => openLatexDialog({ qIdx: idx, field: "group_context", editIndex }, latex)}
            onFocus={() => focusField({ qIdx: idx, field: "group_context" })}
            onBlur={blurField}
            multiline
            placeholder="Contexto comum a todos os itens"
            className={cn("w-full rounded-xl border bg-muted/30 p-3.5 text-sm min-h-[80px] focus:ring-2 focus:ring-ring", errors[`q${idx}_group_context`] ? "border-destructive" : "border-border")}
          />
          {errors[`q${idx}_group_context`] && <p className="text-xs text-destructive mt-1">{errors[`q${idx}_group_context`]}</p>}
          {q.image_url && (
            <div className="mt-2 relative inline-block">
              <img src={q.image_url} alt="Anexo do contexto" className="max-h-40 rounded-lg border border-border object-contain" />
              <button type="button" onClick={() => updateQuestion(idx, "image_url", undefined)} className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:opacity-90 transition-opacity">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* Itens — cada um num cartão próprio, com fundo alternado (2 cores)
            para separar visualmente item a / item b / … entre si e do restante. */}
        <div className="space-y-3">
          {q.items.map((it, j) => {
            const isMC = isMcLike(it.question_type);
            const isMultiSelect = it.question_type === "multiple_select";
            const isTF = it.question_type === "true_false";
            const isEssay = it.question_type === "essay";
            return (
              <div key={j} className={cn("space-y-3 rounded-xl border p-4", j % 2 === 0 ? "border-primary/30 bg-primary/20" : "border-border bg-card")}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-card text-xs font-bold text-foreground shadow-sm">{it.item_label}</span>
                    Item {it.item_label})
                  </span>
                  {q.items.length > 1 && (
                    <button onClick={() => removeItem(idx, j)} className="p-1 text-muted-foreground hover:text-destructive transition-colors" title="Remover item">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {typeSelector(it.question_type, (t) => setItemType(idx, j, t))}

                <div>
                  <LatexEditor
                    value={it.statement}
                    onChange={(val) => updateItem(idx, j, "statement", val)}
                    onEditLatex={(latex, editIndex) => openLatexDialog({ qIdx: idx, itemIdx: j, field: "statement", editIndex }, latex)}
                    onFocus={() => focusField({ qIdx: idx, itemIdx: j, field: "statement" })}
                    onBlur={blurField}
                    multiline
                    placeholder={`Enunciado do item ${it.item_label})`}
                    className={cn("w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm min-h-[64px] focus:ring-2 focus:ring-ring", errors[`q${idx}_i${j}_statement`] ? "border-destructive" : "border-border")}
                  />
                  {errors[`q${idx}_i${j}_statement`] && <p className="text-xs text-destructive mt-1">{errors[`q${idx}_i${j}_statement`]}</p>}
                </div>

                {isMC && renderMcOptions(
                  it.options, it.answer_key, isMultiSelect,
                  (value) => updateItem(idx, j, "answer_key", value),
                  (optIdx, val) => updateItemOption(idx, j, optIdx, val),
                  (optIdx, latex, editIndex) => openLatexDialog({ qIdx: idx, itemIdx: j, field: "option", optIdx, editIndex }, latex),
                  (optIdx) => focusField({ qIdx: idx, itemIdx: j, field: "option", optIdx }),
                  () => addItemOption(idx, j),
                  (optIdx) => removeItemOption(idx, j, optIdx),
                  errors[`q${idx}_i${j}_options`],
                )}

                {isTF && renderTrueFalse(it.answer_key, (letter) => updateItem(idx, j, "answer_key", letter))}

                {(isMC || isTF) &&
                  keyImageStandalone(it.answer_key_image_url, (f) => setItemAnswerKeyImage(idx, j, f), () => clearItemAnswerKeyImage(idx, j))}

                {isEssay && answerLinesControl(it.answer_space_lines, (n) => updateItem(idx, j, "answer_space_lines", n))}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {isEssay && (
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Gabarito / Resolução <span className="text-muted-foreground/70">— opcional; resolução comentada + resposta final</span></label>
                      <LatexEditor
                        value={it.answer_key}
                        onChange={(val) => updateItem(idx, j, "answer_key", val)}
                        onPaste={(e) => pasteImageFile(e, (f) => setItemAnswerKeyImage(idx, j, f))}
                        onEditLatex={(latex, editIndex) => openLatexDialog({ qIdx: idx, itemIdx: j, field: "answer_key", editIndex }, latex)}
                        onFocus={() => focusField({ qIdx: idx, itemIdx: j, field: "answer_key" })}
                        onBlur={blurField}
                        placeholder="Resolução do item (passo a passo + resposta final)"
                        className={cn("w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm focus:ring-2 focus:ring-ring", errors[`q${idx}_i${j}_answer_key`] ? "border-destructive" : "border-border")}
                      />
                      {it.answer_key_image_url && keyImageThumb(it.answer_key_image_url, () => clearItemAnswerKeyImage(idx, j))}
                    </div>
                  )}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Pontos</label>
                    <input type="number" value={it.points} onChange={(e) => updateItem(idx, j, "points", parseFloat(e.target.value))} className={cn("w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring", errors[`q${idx}_i${j}_points`] ? "border-destructive" : "border-input")} min={0.5} step={0.5} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between">
          <button type="button" onClick={() => addItem(idx)} className="flex items-center gap-1 text-sm text-primary font-medium hover:underline">
            <Plus className="h-4 w-4" /> Adicionar item
          </button>
          <span className="text-xs text-muted-foreground">Total: {questionPoints(q)} pt{questionPoints(q) !== 1 ? "s" : ""}</span>
        </div>

        {/* Temas (compartilhados) */}
        <div className="pt-1 border-t border-border">
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Temas</label>
          <input type="text" value={q.skill_tags?.join(", ")} onChange={(e) => updateQuestion(idx, "skill_tags", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring" placeholder="Álgebra, Lógica…" />
        </div>
      </div>
    </>
  );

  return (
    <div className="max-w-6xl xl:max-w-[1600px] mx-auto animate-fade-in pb-10">
      {/* Cabeçalho: título da prova + ações quietas */}
      <div className="flex items-start justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-foreground truncate">{title.trim() || "Nova avaliação"}</h1>
          <p className="text-sm text-muted-foreground mt-0.5 truncate">
            {[previewTurma].filter(Boolean).join("")}{previewTurma ? " · " : ""}{questions.length} questão{questions.length !== 1 ? "ões" : ""} · {totalPoints} ponto{totalPoints !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => setSetupOpen(true)}
            className="flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            title="Editar turma, título e descrição"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden md:inline">Editar detalhes</span>
          </button>
          <button
            onClick={() => setShowPreview((v) => !v)}
            className="flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            title={showPreview ? "Ocultar a prévia ao vivo" : "Mostrar a prévia ao vivo"}
          >
            {showPreview ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span className="hidden sm:inline">{showPreview ? "Ocultar" : "Pré-visualizar"}</span>
          </button>
          <button
            onClick={() => handleSave(true)}
            disabled={saving || extracting || importingKey}
            className="flex h-11 items-center gap-2 rounded-xl border border-input bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
            <span className="hidden sm:inline">Rascunho</span>
          </button>
          <button
            onClick={() => handleSave(false)}
            disabled={saving || extracting || importingKey}
            className="flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Publicar
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Questões — coluna principal (~60% quando a prévia está visível) */}
        <div className={cn("w-full lg:min-w-0 space-y-4", showPreview ? "lg:flex-[3]" : "lg:flex-1")}>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="section-heading">Questões</h2>
            <div className="flex items-center gap-1">
              <label
                className={cn("flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer", (extracting || saving || importingKey) && "opacity-50 cursor-not-allowed")}
                title="Importar questões de um PDF/DOCX"
              >
                {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                <span className="hidden lg:inline">{extracting ? "Extraindo…" : "Importar prova"}</span>
                <input type="file" accept=".pdf,.docx" className="hidden" disabled={extracting || saving || importingKey} onChange={(e) => { const file = e.target.files?.[0]; if (file) handleFileExtract(file); e.target.value = ""; }} />
              </label>
              <label
                className={cn("flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer", (extracting || saving || importingKey) && "opacity-50 cursor-not-allowed")}
                title="Importar um PDF de gabarito para preencher as respostas das questões"
              >
                {importingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                <span className="hidden lg:inline">{importingKey ? "Lendo…" : "Importar Gabarito"}</span>
                <input type="file" accept=".pdf" className="hidden" disabled={extracting || saving || importingKey} onChange={(e) => { const file = e.target.files?.[0]; if (file) handleAnswerKeyExtract(file); e.target.value = ""; }} />
              </label>
              <button
                onClick={addQuestion}
                disabled={saving || extracting || importingKey}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Adicionar questão
              </button>
            </div>
          </div>

          {extracting && (
            <div className="elevated-card p-8 flex flex-col items-center gap-3 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm font-medium text-foreground">{extractProgress}</p>
              <p className="text-xs text-muted-foreground">Analisando o documento com IA. Não feche esta página.</p>
            </div>
          )}

          {/* Navegador: cabeçalho com os números das questões. Clique para ir direto. */}
          {!extracting && questions.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goTo(Math.max(0, activeIdx - 1))}
                disabled={activeIdx <= 0}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors"
                title="Questão anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex flex-1 items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:thin]">
                {questions.map((q, idx) => {
                  const isActive = idx === activeIdx;
                  const qErr = questionHasError(idx, q);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => goTo(idx)}
                      title={q.kind === "composite" ? `Questão ${idx + 1} (com itens)` : `Questão ${idx + 1}`}
                      className={cn(
                        "relative flex h-8 min-w-[2rem] shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-bold transition-colors",
                        isActive
                          ? "border-primary bg-primary text-primary-foreground"
                          : qErr
                          ? "border-destructive/60 bg-destructive/5 text-destructive"
                          : "border-border bg-card text-muted-foreground hover:border-primary/50",
                      )}
                    >
                      {q.kind === "composite" && <Layers className="h-3 w-3" />}
                      {idx + 1}
                      {qErr && !isActive && <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-destructive" />}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => goTo(Math.min(questions.length - 1, activeIdx + 1))}
                disabled={activeIdx >= questions.length - 1}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors"
                title="Próxima questão"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Pager horizontal: uma questão por vez. Role para o lado (scroll-snap). */}
          {!extracting && (
            <div
              ref={scrollerRef}
              onScroll={handleScrollerScroll}
              className="relative -mx-1 flex h-[calc(100vh-11rem)] min-h-[32rem] snap-x snap-mandatory gap-4 overflow-x-auto overflow-y-hidden scroll-smooth px-1 [scrollbar-width:thin]"
            >
              {questions.map((q, idx) => {
                const hasError = questionHasError(idx, q);
                return (
                  <div
                    key={idx}
                    ref={(el) => { cardRefs.current[idx] = el; }}
                    className="h-full w-full shrink-0 snap-start overflow-y-auto pb-2"
                  >
                    <div className={cn("elevated-card overflow-hidden", hasError && "ring-1 ring-destructive/50")}>
                      {q.kind === "composite" ? renderCompositeQuestion(q, idx) : renderSimpleQuestion(q, idx)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Barra de fórmulas contextual — ancorada ao campo em foco */}
          {!extracting && renderFormulaBar()}
        </div>

        {/* Prévia ao vivo — coluna ~40% (inline), com opção de ocultar */}
        {showPreview && (
          <div className="w-full lg:flex-[2] lg:min-w-0 lg:sticky lg:top-4 lg:self-start">
            <div className="elevated-card !rounded-2xl flex h-[60vh] flex-col overflow-hidden lg:h-[calc(100vh-10rem)]">
              <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                <span className="font-display text-xs font-semibold text-foreground">Prévia ao vivo</span>
                <button
                  type="button"
                  onClick={() => setShowPreview(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  title="Ocultar prévia"
                >
                  <EyeOff className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden bg-muted/30 p-3">
                <ExamPreview
                  schoolName={previewSchool}
                  className={previewTurma}
                  title={title}
                  questions={questions}
                  activeIdx={activeIdx}
                  onSelectQuestion={goTo}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal inicial: escolher turma, nome e descrição antes de construir */}
      <Dialog open={setupOpen} onOpenChange={(v) => { if (!v) cancelSetup(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isEditing ? "Detalhes da avaliação" : "Nova avaliação"}</DialogTitle>
            <DialogDescription>Escolha a turma, dê um nome e, se quiser, uma descrição para começar.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Turma</label>
              <select
                value={assignmentId}
                onChange={(e) => handleClassChange(e.target.value)}
                disabled={loadingClasses}
                className={cn("w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring", errors.classId ? "border-destructive" : "border-input")}
              >
                <option value="">{loadingClasses ? "Carregando..." : "Selecione uma turma"}</option>
                {classes.map((a) => (
                  <option key={a.id} value={a.id}>{a.class?.name} – {a.subject?.name}</option>
                ))}
              </select>
              {errors.classId && <p className="text-xs text-destructive mt-1">{errors.classId}</p>}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Título</label>
              <input
                type="text"
                value={title}
                onChange={(e) => { setTitle(e.target.value); setErrors(p => { const n = {...p}; delete n.title; return n; }); }}
                onKeyDown={(e) => { if (e.key === "Enter") confirmSetup(); }}
                className={cn("w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring", errors.title ? "border-destructive" : "border-input")}
                placeholder="Ex: Avaliação 1 – Mecânica"
              />
              {errors.title && <p className="text-xs text-destructive mt-1">{errors.title}</p>}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Descrição <span className="text-muted-foreground/70">(opcional)</span></label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring min-h-[72px] resize-none"
                placeholder="Breve descrição"
              />
            </div>
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={cancelSetup}
              className="flex h-11 items-center justify-center rounded-xl border border-input bg-card px-4 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmSetup}
              disabled={!classId || !title.trim()}
              className="flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {isEditing ? "Salvar" : "Continuar"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LatexDialog
        open={latexDialogOpen}
        onClose={() => { setLatexDialogOpen(false); setLatexInitialValue(""); }}
        initialValue={latexInitialValue}
        initialTab={latexInitialTab}
        onInsert={(latex) => {
          const t = latexTarget;
          if (!t) return;
          const wrapped = `$$${latex}$$`;
          const applyToField = (prev: string): string => {
            if (t.editIndex === undefined) return prev + (prev ? " " : "") + wrapped;
            let i = 0;
            return prev.replace(/\$\$[^$]+\$\$/g, (match) => (i++ === t.editIndex ? wrapped : match));
          };
          const q = questions[t.qIdx];
          if (!q) return;

          if (t.itemIdx === undefined) {
            // Questão simples OU contexto da composta
            if (t.field === "statement") updateQuestion(t.qIdx, "statement", applyToField(q.statement || ""));
            else if (t.field === "answer_key") updateQuestion(t.qIdx, "answer_key", applyToField(q.answer_key || ""));
            else if (t.field === "group_context") updateQuestion(t.qIdx, "group_context", applyToField(q.group_context || ""));
            else if (t.field === "option" && t.optIdx !== undefined) updateOption(t.qIdx, t.optIdx, applyToField(q.options?.[t.optIdx] || ""));
          } else {
            // Item de questão composta
            const it = q.items[t.itemIdx];
            if (!it) return;
            if (t.field === "statement") updateItem(t.qIdx, t.itemIdx, "statement", applyToField(it.statement || ""));
            else if (t.field === "answer_key") updateItem(t.qIdx, t.itemIdx, "answer_key", applyToField(it.answer_key || ""));
            else if (t.field === "option" && t.optIdx !== undefined) updateItemOption(t.qIdx, t.itemIdx, t.optIdx, applyToField(it.options?.[t.optIdx] || ""));
          }
        }}
      />
    </div>
  );
}
