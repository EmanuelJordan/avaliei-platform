import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import LatexRenderer from "@/components/LatexRenderer";
import { toast } from "sonner";
import { cn, fmtNota } from "@/lib/utils";
import { isPreviewMock, previewWorkspace } from "@/data/previewMock";
import ScanAnnotator from "@/components/teacher/ScanAnnotator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft, ChevronLeft, ChevronRight, CheckCircle2, Loader2,
  Lock, AlertTriangle, User, Rows3, Columns3, FileText, ScanSearch, Sparkles,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

// ── Types (contrato do GET /exam-applications/{id}/correcao) ───────────────
interface WsQuestion {
  exam_question_id: string;
  numero: number;
  item_label: string | null;
  group_context: string | null;
  enunciado: string;
  enunciado_imagens: string[];
  gabarito: string | null;
  gabarito_imagem: string | null;
  valor_maximo: number;
  tipo_questao: "multipla_escolha" | "discursiva";
}

/** Análise da IA sobre a resolução do aluno — sugestão read-only na esteira.
 *  Nunca entra no rascunho do professor: a fusão dos dois textos acontece
 *  depois do finalize, no backend. */
interface WsParecerIa {
  parecer: string;
  erros_identificados: string[];
  pontos_fortes: string[];
  confianca: number | null;
}

interface WsResposta {
  transcricao: string | null;
  letras_detectadas: string[] | null;
  precisao_leitura: number | null;
  nota_final: number | null;
  parecer: string | null;
  ajustada: boolean;
  needs_human_review: boolean;
  /** Ausente em provas corrigidas antes desta esteira. */
  parecer_ia?: WsParecerIa | null;
}

interface WsParecerIaStatus {
  status: "gerando" | "pronto" | "erro";
  atualizado_em: string | null;
  erro: string | null;
}

interface WsStudent {
  submission_id: string;
  student_id: string;
  student_name: string;
  status: string;
  error_message: string | null;
  scan_url: string | null;
  finalizada: boolean;
  progresso: { corrigidas: number; total: number };
  respostas: Record<string, WsResposta>;
  parecer_ia_status?: WsParecerIaStatus | null;
}

interface WsData {
  application_id: string;
  exam_title: string;
  class_id: string | null;
  questions: WsQuestion[];
  students: WsStudent[];
}

interface Draft {
  nota: string;
  parecer: string;
  dirty: boolean;
}

type Mode = "aluno" | "questao";

const questionLabel = (q: WsQuestion) => `${q.numero}${q.item_label ?? ""}`;
const cellKey = (submissionId: string, qid: string) => `${submissionId}|${qid}`;

// ── Page ────────────────────────────────────────────────────────────────────
export default function CorrectionWorkspace() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const { user, session } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [data, setData] = useState<WsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>("aluno");
  const [sIdx, setSIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const parecerRef = useRef<HTMLTextAreaElement | null>(null);

  const authHeaders = useCallback((): Record<string, string> => ({
    "Content-Type": "application/json",
    "ngrok-skip-browser-warning": "true",
    ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
    ...(session?.access_token ? { "Authorization": `Bearer ${session.access_token}` } : {}),
  }), [session?.access_token]);

  const fetchData = useCallback(async (silent = false) => {
    if (isPreviewMock()) {
      setData(previewWorkspace as WsData);
      setLoading(false);
      return;
    }
    if (!applicationId) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/exam-applications/${applicationId}/correcao`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      const json: WsData = await res.json();
      setData(json);
    } catch (e: unknown) {
      toast.error("Erro ao carregar a correção: " + (e instanceof Error ? e.message : "falha na conexão"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [applicationId, authHeaders]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Alunos corrigíveis (leitura conferida e liberada) × pendentes de etapas
  // anteriores. `corrigida_pela_ia` = linha legada do fluxo antigo: tem
  // result_json completo, então também é corrigível/ajustável aqui.
  const CORRIGIVEIS = useMemo(() => new Set(["em_revisao_professor", "corrigida_pela_ia"]), []);
  const corrigiveis = useMemo(
    () => (data?.students ?? []).filter(s => CORRIGIVEIS.has(s.status) || s.finalizada),
    [data, CORRIGIVEIS],
  );
  const aguardando = useMemo(
    () => (data?.students ?? []).filter(s => !CORRIGIVEIS.has(s.status) && !s.finalizada),
    [data, CORRIGIVEIS],
  );
  const questions = useMemo(() => data?.questions ?? [], [data]);

  const student = corrigiveis[sIdx] ?? null;
  const question = questions[qIdx] ?? null;

  // Enquanto a IA analisa as resoluções, recarrega em silêncio para as
  // sugestões irem aparecendo sem o professor precisar dar refresh.
  const algumGerando = useMemo(
    () => corrigiveis.some(s => s.parecer_ia_status?.status === "gerando"),
    [corrigiveis],
  );
  useEffect(() => {
    if (!algumGerando || isPreviewMock()) return;
    const t = setInterval(() => fetchData(true), 10_000);
    return () => clearInterval(t);
  }, [algumGerando, fetchData]);

  const [regenIa, setRegenIa] = useState(false);
  const regenerarParecerIa = useCallback(async () => {
    if (!student || isPreviewMock()) return;
    setRegenIa(true);
    try {
      const res = await fetch(
        `${API_BASE}/teacher/submissions/${student.submission_id}/parecer-ia/regenerate`,
        { method: "POST", headers: authHeaders() },
      );
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      toast.success("Analisando a resolução novamente…");
      await fetchData(true);
    } catch (e: unknown) {
      toast.error("Não foi possível refazer a análise: " + (e instanceof Error ? e.message : "falha"));
    } finally {
      setRegenIa(false);
    }
  }, [student, authHeaders, fetchData]);

  // Rascunho da célula atual (inicializado da resposta salva na primeira vez).
  const getDraft = useCallback((s: WsStudent, q: WsQuestion): Draft => {
    const key = cellKey(s.submission_id, q.exam_question_id);
    const existing = drafts[key];
    if (existing) return existing;
    const r = s.respostas[q.exam_question_id];
    return {
      nota: r?.nota_final != null ? String(r.nota_final) : "",
      parecer: r?.parecer ?? "",
      dirty: false,
    };
  }, [drafts]);

  const setDraft = (s: WsStudent, q: WsQuestion, patch: Partial<Draft>) => {
    const key = cellKey(s.submission_id, q.exam_question_id);
    setDrafts(prev => ({
      ...prev,
      [key]: { ...getDraft(s, q), ...patch, dirty: true },
    }));
  };

  const isCellComplete = useCallback((s: WsStudent, q: WsQuestion): boolean => {
    const d = getDraft(s, q);
    const n = parseFloat(d.nota);
    // Mesma régua do backend (nota válida no intervalo + parecer não vazio) —
    // senão o portão de "Finalizar" fica verde e o backend responde 400.
    return (
      d.nota.trim() !== "" &&
      !Number.isNaN(n) &&
      n >= 0 &&
      n <= q.valor_maximo &&
      d.parecer.trim() !== ""
    );
  }, [getDraft]);

  // ── Persistência ──────────────────────────────────────────────────────────
  const saveCell = useCallback(async (s: WsStudent, q: WsQuestion): Promise<boolean> => {
    const key = cellKey(s.submission_id, q.exam_question_id);
    const d = drafts[key];
    if (!d?.dirty) return true; // nada mudou
    const notaInformada = d.nota.trim() !== "";
    const nota = notaInformada ? parseFloat(d.nota) : null;
    if (notaInformada && (Number.isNaN(nota!) || nota! < 0 || nota! > q.valor_maximo)) {
      toast.error(`Nota deve estar entre 0 e ${q.valor_maximo}.`);
      return false;
    }
    const parecer = d.parecer.trim();
    if (isPreviewMock()) {
      // Modo demonstração: aplica a correção só no estado local, sem backend.
      setData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          students: prev.students.map(st => {
            if (st.submission_id !== s.submission_id) return st;
            const atual = st.respostas[q.exam_question_id] ?? {
              transcricao: null, letras_detectadas: null, precisao_leitura: null,
              nota_final: null, parecer: null, ajustada: false, needs_human_review: false,
            };
            const respostas = {
              ...st.respostas,
              [q.exam_question_id]: {
                ...atual,
                ...(notaInformada ? { nota_final: nota } : {}),
                parecer: parecer || null,
                ajustada: true,
              },
            };
            const corrigidas = Object.values(respostas).filter(
              r => r.nota_final != null && (r.parecer ?? "").trim() !== "",
            ).length;
            return {
              ...st,
              status: st.finalizada ? st.status : "em_revisao_professor",
              progresso: { corrigidas, total: st.progresso.total },
              respostas,
            };
          }),
        };
      });
      setDrafts(prev => {
        const cur = prev[key];
        if (!cur) return prev;
        if (cur.nota !== d.nota || cur.parecer !== d.parecer) return prev;
        return { ...prev, [key]: { ...cur, dirty: false } };
      });
      return true;
    }
    setSaving(true);
    try {
      const res = await fetch(
        `${API_BASE}/teacher/submissions/${s.submission_id}/questions/${q.exam_question_id}`,
        {
          method: "PATCH",
          headers: authHeaders(),
          body: JSON.stringify({
            // nota ausente = "não mexer" (não dá para remover uma nota salva);
            // parecer vai sempre como string — "" LIMPA o parecer no backend.
            ...(notaInformada ? { nota_final: nota } : {}),
            parecer,
            revisor_id: user?.id ?? "",
          }),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(typeof err.detail === "string" ? err.detail : "Erro ao salvar");
      }
      const out = await res.json().catch(() => ({}));
      // Atualiza o estado local (respostas + progresso) só com o que foi salvo.
      setData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          students: prev.students.map(st => {
            if (st.submission_id !== s.submission_id) return st;
            const atual = st.respostas[q.exam_question_id] ?? {
              transcricao: null, letras_detectadas: null, precisao_leitura: null,
              nota_final: null, parecer: null, ajustada: false, needs_human_review: false,
            };
            return {
              ...st,
              status: st.finalizada ? st.status : "em_revisao_professor",
              progresso: out.progresso ?? st.progresso,
              respostas: {
                ...st.respostas,
                [q.exam_question_id]: {
                  ...atual,
                  ...(notaInformada ? { nota_final: nota } : {}),
                  parecer: parecer || null,
                  ajustada: true,
                },
              },
            };
          }),
        };
      });
      // dirty=false só se o professor NÃO digitou nada durante o request —
      // senão o texto novo seria revertido/perdido.
      setDrafts(prev => {
        const cur = prev[key];
        if (!cur) return prev;
        if (cur.nota !== d.nota || cur.parecer !== d.parecer) return prev;
        return { ...prev, [key]: { ...cur, dirty: false } };
      });
      return true;
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar");
      return false;
    } finally {
      setSaving(false);
    }
  }, [drafts, authHeaders, user?.id]);

  // ── Navegação (esteira) ───────────────────────────────────────────────────
  const goTo = useCallback((nextS: number, nextQ: number) => {
    setSIdx(Math.max(0, Math.min(nextS, corrigiveis.length - 1)));
    setQIdx(Math.max(0, Math.min(nextQ, questions.length - 1)));
    setTimeout(() => parecerRef.current?.focus(), 50);
  }, [corrigiveis.length, questions.length]);

  const advance = useCallback((dir: 1 | -1) => {
    if (mode === "aluno") {
      // percorre as questões do aluno; ao acabar, próximo aluno
      const nq = qIdx + dir;
      if (nq >= 0 && nq < questions.length) return goTo(sIdx, nq);
      const ns = sIdx + dir;
      if (ns >= 0 && ns < corrigiveis.length) return goTo(ns, dir === 1 ? 0 : questions.length - 1);
    } else {
      // percorre os alunos na MESMA questão; ao acabar, próxima questão
      const ns = sIdx + dir;
      if (ns >= 0 && ns < corrigiveis.length) return goTo(ns, qIdx);
      const nq = qIdx + dir;
      if (nq >= 0 && nq < questions.length) return goTo(dir === 1 ? 0 : corrigiveis.length - 1, nq);
    }
    toast.info(dir === 1 ? "Você chegou ao fim da esteira." : "Você está no início.");
  }, [mode, sIdx, qIdx, questions.length, corrigiveis.length, goTo]);

  // Toda navegação SALVA a célula atual antes de mover — os segmentos e os
  // chevrons não podem descartar silenciosamente o que foi digitado.
  const saveAndNav = useCallback(async (nav: () => void) => {
    if (saving) return;
    if (student && question) {
      const ok = await saveCell(student, question);
      if (!ok) return;
    }
    nav();
  }, [saving, student, question, saveCell]);

  const saveAndAdvance = useCallback(async () => {
    if (saving || !student || !question) return;
    const ok = await saveCell(student, question);
    if (ok) advance(1);
  }, [saving, student, question, saveCell, advance]);

  // Ctrl+Enter em qualquer lugar do painel salva e avança.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        saveAndAdvance();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [saveAndAdvance]);

  // ── Finalizar aluno ───────────────────────────────────────────────────────
  const finalizeStudent = useCallback(async (s: WsStudent) => {
    // Salva TODOS os rascunhos pendentes do aluno antes de finalizar — o
    // professor pode ter preenchido células navegando sem Ctrl+Enter.
    for (const q of questions) {
      if (drafts[cellKey(s.submission_id, q.exam_question_id)]?.dirty) {
        const ok = await saveCell(s, q);
        if (!ok) return;
      }
    }
    if (isPreviewMock()) {
      // Modo demonstração: finaliza só localmente (sem insights automáticos reais).
      setData(prev => prev ? {
        ...prev,
        students: prev.students.map(st =>
          st.submission_id === s.submission_id ? { ...st, finalizada: true, status: "finalizada" } : st),
      } : prev);
      toast.success(`Correção de ${s.student_name} finalizada (modo demonstração).`);
      return;
    }
    setFinalizing(true);
    try {
      const res = await fetch(`${API_BASE}/teacher/submissions/${s.submission_id}/finalize`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const detail = err.detail;
        if (detail?.pendencias?.length) {
          const primeiras = detail.pendencias.slice(0, 3)
            .map((p: { numero?: number; item_label?: string | null; faltando: string[] }) =>
              `Q${p.numero ?? "?"}${p.item_label ?? ""} (${p.faltando.join(" + ")})`)
            .join(", ");
          toast.error(
            `Correção incompleta: ${detail.pendencias.length} questão(ões) sem nota ou parecer — ${primeiras}${detail.pendencias.length > 3 ? "…" : ""}`,
          );
          // Salta para a primeira pendência.
          const alvo = detail.pendencias[0];
          const idx = questions.findIndex(q =>
            q.numero === alvo.numero && (q.item_label ?? null) === (alvo.item_label ?? null));
          if (idx >= 0) goTo(corrigiveis.findIndex(c => c.submission_id === s.submission_id), idx);
          return;
        }
        throw new Error(typeof detail === "string" ? detail : "Erro ao finalizar");
      }
      setData(prev => prev ? {
        ...prev,
        students: prev.students.map(st =>
          st.submission_id === s.submission_id ? { ...st, finalizada: true, status: "finalizada" } : st),
      } : prev);
      // Os insights da turma vão mudar — derruba o cache para o dashboard
      // buscar de novo (e ligar o poll) quando o professor navegar até lá.
      queryClient.invalidateQueries({ queryKey: ["classInsights"] });
      toast.success(`Correção de ${s.student_name} finalizada. Os insights da turma serão atualizados automaticamente.`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro ao finalizar");
    } finally {
      setFinalizing(false);
    }
  }, [drafts, saveCell, authHeaders, questions, corrigiveis, goTo, queryClient]);

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-fade-in">
        <Skeleton className="h-[70vh] rounded-xl" />
        <div className="space-y-3">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="elevated-card p-12 text-center text-muted-foreground">
        <p>Não foi possível carregar esta correção.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate("/teacher/corrections")}>
          <ArrowLeft className="h-4 w-4 mr-2" /> Voltar
        </Button>
      </div>
    );
  }

  if (corrigiveis.length === 0) {
    return (
      <div className="elevated-card p-12 flex flex-col items-center text-center gap-3 animate-fade-in">
        <ScanSearch className="h-8 w-8 text-muted-foreground/40" />
        <p className="font-display font-semibold text-foreground">Nenhum aluno liberado para correção</p>
        <p className="text-sm text-muted-foreground max-w-md">
          {aguardando.length > 0
            ? `${aguardando.length} aluno(s) ainda em leitura ou aguardando conferência. Confira a leitura e clique em "Seguir para correção".`
            : "Envie o PDF escaneado desta prova para começar."}
        </p>
        <div className="flex gap-2 mt-2">
          <Button variant="outline" onClick={() => navigate("/teacher/corrections")}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Correções
          </Button>
          <Button onClick={() => navigate(`/teacher/exams/applications/${applicationId}/upload-scans`)}>
            Conferir leitura
          </Button>
        </div>
      </div>
    );
  }

  const finalizadosCount = corrigiveis.filter(s => s.finalizada).length;
  const studentComplete = student ? questions.every(q => isCellComplete(student, q)) : false;
  const resposta = student && question ? student.respostas[question.exam_question_id] : null;
  const draft = student && question ? getDraft(student, question) : null;
  const locked = !!student?.finalizada;

  // Segmentos da esteira: questões (modo aluno) ou alunos (modo questão).
  const segments = mode === "aluno"
    ? questions.map((q, i) => ({
        key: q.exam_question_id,
        label: questionLabel(q),
        active: i === qIdx,
        complete: student ? isCellComplete(student, q) : false,
        flag: student ? !!student.respostas[q.exam_question_id]?.needs_human_review : false,
        onClick: () => saveAndNav(() => goTo(sIdx, i)),
      }))
    : corrigiveis.map((s, i) => ({
        key: s.submission_id,
        label: s.student_name.split(" ")[0],
        active: i === sIdx,
        complete: question ? isCellComplete(s, question) : false,
        flag: question ? !!s.respostas[question.exam_question_id]?.needs_human_review : false,
        onClick: () => saveAndNav(() => goTo(i, qIdx)),
      }));

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Barra da esteira */}
      <div className="elevated-card px-4 py-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            to="/teacher/corrections"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <p className="font-display font-semibold text-foreground leading-tight truncate">{data.exam_title}</p>
            <p className="text-[11px] text-muted-foreground">
              {finalizadosCount}/{corrigiveis.length} alunos finalizados
              {aguardando.length > 0 && <> · {aguardando.length} aguardando leitura/conferência</>}
            </p>
          </div>

          <div className="flex-1" />

          {/* Modo da esteira */}
          <div className="flex rounded-lg border border-border overflow-hidden">
            {([
              { value: "aluno", label: "Por aluno", icon: Rows3 },
              { value: "questao", label: "Por questão", icon: Columns3 },
            ] as const).map(m => (
              <button
                key={m.value}
                onClick={() => setMode(m.value)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors",
                  mode === m.value
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:text-foreground",
                )}
                title={m.value === "aluno"
                  ? "Corrigir todas as questões de um aluno em sequência"
                  : "Corrigir a mesma questão de todos os alunos em sequência"}
              >
                <m.icon className="h-3.5 w-3.5" /> {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Trilho segmentado */}
        <div className="flex items-center gap-1 mt-3">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mr-1">
            {mode === "aluno" ? "Questões" : "Alunos"}
          </span>
          <div className="flex gap-1 flex-wrap flex-1">
            {segments.map(seg => (
              <button
                key={seg.key}
                onClick={seg.onClick}
                title={seg.label}
                className={cn(
                  "h-6 min-w-7 px-1.5 rounded-md text-[10px] font-bold tabular-nums transition-all border",
                  seg.active
                    ? "border-primary ring-2 ring-primary/30 bg-primary/10 text-primary"
                    : seg.complete
                    ? "bg-success/15 border-success/30 text-success"
                    : "bg-muted border-transparent text-muted-foreground hover:border-border",
                )}
              >
                {seg.label}
                {seg.flag && !seg.complete && <span className="ml-0.5 text-warning">•</span>}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Workspace: PDF × correção */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Prova do aluno (PDF) */}
        <div className="elevated-card overflow-hidden lg:sticky lg:top-20">
          <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-border bg-muted/20">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 flex-shrink-0">
              <User className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground truncate leading-tight">
                {student?.student_name}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Aluno {sIdx + 1}/{corrigiveis.length} · {student?.progresso.corrigidas}/{student?.progresso.total} questões
              </p>
            </div>
            {locked ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full border bg-emerald-100 text-emerald-700 border-emerald-200 flex-shrink-0">
                <Lock className="h-2.5 w-2.5" /> Finalizada
              </span>
            ) : (
              <Button
                size="sm"
                onClick={() => student && finalizeStudent(student)}
                disabled={finalizing || !studentComplete}
                title={studentComplete ? "Finalizar e liberar a nota" : "Dê nota e parecer em todas as questões para finalizar"}
                className="flex-shrink-0"
              >
                {finalizing ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
                Finalizar aluno
              </Button>
            )}
          </div>
          {isPreviewMock() ? (
            // Demo: sem PDF real — protótipo de marcação sobre resolução de exemplo.
            <ScanAnnotator studentName={student?.student_name} />
          ) : student?.scan_url ? (
            <iframe
              src={student.scan_url}
              title={`Prova de ${student.student_name}`}
              className="w-full border-0 h-[62vh] lg:h-[calc(100vh-16rem)]"
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-[40vh] text-muted-foreground gap-2">
              <FileText className="h-8 w-8 opacity-30" />
              <p className="text-sm">PDF da prova indisponível</p>
            </div>
          )}
        </div>

        {/* Painel de correção da questão */}
        {question && student && (
          <div className="elevated-card overflow-hidden">
            {/* Cabeçalho da questão */}
            <div className="px-5 py-3 border-b border-border flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary text-sm font-bold uppercase flex-shrink-0">
                {questionLabel(question)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Questão {questionLabel(question)} · {fmtNota(question.valor_maximo)} pts
                  {" · "}
                  {question.tipo_questao === "multipla_escolha" ? "Objetiva" : "Discursiva"}
                </p>
                {resposta?.needs_human_review && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-warning font-medium mt-0.5">
                    <AlertTriangle className="h-3 w-3" /> Leitura com baixa confiança — confira no PDF
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => saveAndNav(() => advance(-1))}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                  title="Salvar e ir para a anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={() => saveAndNav(() => advance(1))}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                  title="Salvar e ir para a próxima"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Enunciado */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                  Enunciado
                </p>
                {question.group_context && (
                  <div className="text-[13px] text-muted-foreground whitespace-pre-wrap leading-relaxed mb-1.5">
                    <LatexRenderer text={question.group_context} inline />
                  </div>
                )}
                <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                  <LatexRenderer text={question.enunciado} inline />
                </div>
              </div>

              {/* Leitura conferida (o que o aluno escreveu/marcou) */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                  O que o aluno {question.tipo_questao === "multipla_escolha" ? "marcou" : "escreveu"} (leitura conferida)
                </p>
                {question.tipo_questao === "multipla_escolha" ? (
                  <p className="text-sm bg-muted/40 border border-border rounded-lg px-3 py-2 font-semibold">
                    {resposta?.letras_detectadas?.length
                      ? resposta.letras_detectadas.join(", ").toUpperCase()
                      : "(em branco)"}
                  </p>
                ) : (
                  <p className="text-sm font-mono whitespace-pre-wrap bg-muted/40 border border-border rounded-lg p-3 leading-relaxed max-h-44 overflow-y-auto">
                    {resposta?.transcricao?.trim() || "(em branco)"}
                  </p>
                )}
              </div>

              {/* Gabarito (colapsável) */}
              {(question.gabarito || question.gabarito_imagem) && (
                <details className="group">
                  <summary className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">
                    Gabarito do professor <span className="normal-case font-normal">(clique para ver)</span>
                  </summary>
                  <div className="mt-2 space-y-2">
                    {question.gabarito && (
                      <div className="text-sm whitespace-pre-wrap bg-card border border-border rounded-lg p-3 leading-relaxed">
                        <LatexRenderer text={question.gabarito} inline />
                      </div>
                    )}
                    {question.gabarito_imagem && (
                      <img src={question.gabarito_imagem} alt="Imagem do gabarito" className="max-h-48 rounded-lg border border-border object-contain" />
                    )}
                  </div>
                </details>
              )}

              {/* Sugestão da IA sobre a resolução — leitura de apoio, nunca
                  preenche o campo do professor. Depois do finalize, os dois
                  textos são fundidos automaticamente. */}
              <ParecerIaCard
                parecerIa={resposta?.parecer_ia ?? null}
                status={student.parecer_ia_status?.status ?? null}
                onRegenerar={regenerarParecerIa}
                regenerando={regenIa}
              />

              {/* ── O parecer é o centro da correção ── */}
              <div className="rounded-xl border-2 border-primary/25 bg-primary/[0.03] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-primary">
                    Seu parecer sobre a resolução
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Nota</span>
                    <Input
                      type="number"
                      min={0}
                      max={question.valor_maximo}
                      step={0.25}
                      value={draft?.nota ?? ""}
                      onChange={e => setDraft(student, question, { nota: e.target.value })}
                      disabled={locked}
                      className="w-20 h-8 text-sm text-center font-bold tabular-nums"
                    />
                    <span className="text-xs text-muted-foreground">/ {fmtNota(question.valor_maximo)}</span>
                  </div>
                </div>
                <Textarea
                  ref={parecerRef}
                  placeholder={
                    question.tipo_questao === "multipla_escolha"
                      ? "O que o erro (ou acerto) desta alternativa revela? Ex.: confundiu força resultante com força de atrito."
                      : "Descreva como o aluno resolveu e onde errou/acertou. Ex.: montou a equação certa, mas errou o sinal na distributiva."
                  }
                  value={draft?.parecer ?? ""}
                  onChange={e => setDraft(student, question, { parecer: e.target.value })}
                  rows={5}
                  disabled={locked}
                  className="text-sm resize-y bg-card"
                />
                <p className="text-[11px] text-muted-foreground">
                  Obrigatório para finalizar. Seus pareceres alimentam os insights da turma.
                </p>
              </div>

              {/* Ações */}
              {!locked && (
                <div className="flex items-center gap-2">
                  <Button onClick={saveAndAdvance} disabled={saving} className="flex-1">
                    {saving
                      ? <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      : <CheckCircle2 className="h-4 w-4 mr-2" />}
                    Salvar e avançar
                    <kbd className="ml-2 hidden sm:inline-block rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-mono">
                      Ctrl+Enter
                    </kbd>
                  </Button>
                </div>
              )}
              {locked && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 text-sm text-emerald-700 border border-emerald-200">
                  <Lock className="h-4 w-4 flex-shrink-0" />
                  Correção finalizada — somente leitura.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sugestão da IA sobre a resolução ────────────────────────────────────────
/**
 * Leitura de apoio, read-only: o professor escreve o parecer DELE vendo esta
 * análise ao lado. Nada daqui entra no rascunho — a fusão dos dois textos
 * acontece no backend depois do finalize, e o parecer do professor continua
 * sendo o único obrigatório para fechar a correção.
 */
function ParecerIaCard({
  parecerIa,
  status,
  onRegenerar,
  regenerando,
}: {
  parecerIa: WsParecerIa | null;
  status: "gerando" | "pronto" | "erro" | null;
  onRegenerar: () => void;
  regenerando: boolean;
}) {
  if (!parecerIa && status === "gerando") {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-3 text-[13px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin flex-shrink-0" />
        A IA está analisando a resolução…
      </div>
    );
  }

  if (!parecerIa) {
    if (status !== "erro") return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-2.5">
        <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
          Não foi possível analisar a resolução.
        </span>
        <Button variant="ghost" size="sm" onClick={onRegenerar} disabled={regenerando} className="h-7 text-xs">
          {regenerando && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
          Tentar de novo
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5" />
        Sugestão da IA — análise da resolução
      </p>
      <p className="text-sm leading-relaxed text-foreground">{parecerIa.parecer}</p>

      {(parecerIa.erros_identificados.length > 0 || parecerIa.pontos_fortes.length > 0) && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {parecerIa.pontos_fortes.map((p, i) => (
            <span
              key={`f${i}`}
              className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"
            >
              {p}
            </span>
          ))}
          {parecerIa.erros_identificados.map((e, i) => (
            <span
              key={`e${i}`}
              className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive ring-1 ring-inset ring-destructive/20"
            >
              {e}
            </span>
          ))}
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">
        Apoio à leitura — o parecer que vale é o seu. Os dois são combinados ao finalizar.
      </p>
    </div>
  );
}
