import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import ExamStatusBadge from "@/components/ExamStatusBadge";
import StateWrapper from "@/components/StateWrapper";
import { toast } from "sonner";
import { FileText, AlertTriangle, Printer, ScanLine, Loader2, KeyRound, Upload, CheckCircle2, ListChecks, Pencil, Trash2, Eye } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import LatexRenderer from "@/components/LatexRenderer";
import LatexEditor from "@/components/LatexEditor";
import ScanReviewDialog from "@/components/ScanReviewDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { isAnswerKeyComplete, isQuestionKeyComplete, parseAnswerKey } from "@/lib/answerKey";
import type { ExamApplicationStatus, ExamInstanceStatus } from "@/types/school";

interface GabaritoSummaryRow {
  id: string;
  number: number;
  item_label: string | null;
  tipo: string;
  read: string;
  saved: boolean;
  confidence: number;
  low_confidence: boolean;
}

interface GabaritoResult {
  template_id: string;
  summary: GabaritoSummaryRow[];
  saved_count: number;
  skipped_count: number;
}

interface GabaritoInterpretacao {
  resposta_final: string;
  resolucao_resumo: string;
  confianca: number;
  observacao: string;
}

interface GabaritoReviewQuestion {
  id: string;
  id_display: string;
  number: number;
  item_label: string | null;
  tipo: "multipla_escolha" | "discursiva";
  enunciado: string;
  answer_key: string;
  answer_key_image_url: string | null;
  interpretacao: GabaritoInterpretacao | null;
}

interface GabaritoReview {
  application_id: string;
  template_id: string;
  original_document_url: string | null;
  questions: GabaritoReviewQuestion[];
}

/** Remonta o `answer_key` de MC trocando a 1ª linha `CORRETA:` e preservando as opções. */
function setMcCorrect(oldKey: string, letters: string): string {
  const lines = (oldKey || "").split("\n");
  const rest =
    lines.length && lines[0].trim().toUpperCase().startsWith("CORRETA:")
      ? lines.slice(1)
      : lines;
  const norm = letters
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .join(",");
  return rest.filter((l) => l.trim()).length ? `CORRETA:${norm}\n${rest.join("\n")}` : `CORRETA:${norm}`;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

type ApplicationRow = {
  id: string;
  status: ExamApplicationStatus;
  applied_at: string;
  exam_template: { id: string; title: string; class: { name: string } | null } | null;
};

type InstanceRow = {
  id: string;
  exam_application_id: string;
  student_id: string;
  status: ExamInstanceStatus;
  student: { id: string; name: string | null } | null;
};

export default function ExamApplied() {
  const { user, session } = useAuth();
  const [selectedApplication, setSelectedApplication] = useState<string | null>(null);
  const [selectedInstance, setSelectedInstance] = useState<string | null>(null);
  const [genKey, setGenKey] = useState(false);
  const [gabOpen, setGabOpen] = useState(false);
  const [gabFile, setGabFile] = useState<File | null>(null);
  const [gabUploading, setGabUploading] = useState(false);
  const [gabProgress, setGabProgress] = useState(0);
  const [keyCheck, setKeyCheck] = useState(0);
  const gabInputRef = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<GabaritoReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingApp, setDeletingApp] = useState(false);
  const [scanReviewOpen, setScanReviewOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [instances, setInstances] = useState<InstanceRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const { data: apps, error: appsErr } = await supabase
          .from("exam_applications")
          .select(`
            id, status, applied_at,
            exam_template:exam_templates!inner(
              id, title,
              class:classes(name)
            )
          `)
          .eq("applied_by_teacher_id", user.id)
          .order("applied_at", { ascending: false });
        if (appsErr) throw appsErr;
        if (cancelled) return;

        const appList = (apps ?? []) as unknown as ApplicationRow[];
        setApplications(appList);

        if (appList.length === 0) {
          setInstances([]);
          return;
        }

        const { data: insts, error: instErr } = await supabase
          .from("exam_instances")
          .select(`
            id, exam_application_id, student_id, status,
            student:users!exam_instances_student_id_fkey(id, name)
          `)
          .in("exam_application_id", appList.map(a => a.id));
        if (instErr) throw instErr;
        if (cancelled) return;

        setInstances((insts ?? []) as unknown as InstanceRow[]);
      } catch (err) {
        console.error("Erro ao carregar aplicações:", err);
        toast.error("Não foi possível carregar as aplicações.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [user, reloadKey]);

  const applicationInstances = useMemo(
    () => selectedApplication ? instances.filter(i => i.exam_application_id === selectedApplication) : [],
    [instances, selectedApplication],
  );

  const selectedApp = useMemo(
    () => applications.find(a => a.id === selectedApplication) ?? null,
    [applications, selectedApplication],
  );

  // Gabarito da prova selecionada: a subida de scans só é liberada quando todas
  // as questões têm gabarito (o professor pode tê-lo deixado para depois).
  const selectedTemplateId = selectedApp?.exam_template?.id ?? null;
  const [keyReady, setKeyReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!selectedTemplateId) { setKeyReady(null); return; }
    let cancelled = false;
    setKeyReady(null); // carregando
    (async () => {
      const { data, error } = await supabase
        .from("exam_questions")
        .select("answer_key")
        .eq("exam_template_id", selectedTemplateId);
      if (cancelled) return;
      if (error) { console.error("Erro ao verificar gabarito:", error); setKeyReady(true); return; }
      setKeyReady(isAnswerKeyComplete((data ?? []) as { answer_key: string | null }[]));
    })();
    return () => { cancelled = true; };
  }, [selectedTemplateId, keyCheck]);

  function openGabarito() {
    setGabFile(null);
    setGabProgress(0);
    setEditingId(null);
    setEditValue("");
    setGabOpen(true);
    fetchReview();
  }

  async function fetchReview() {
    if (!selectedApplication) return;
    setReviewLoading(true);
    try {
      const url = `${API_BASE}/exam-applications/${selectedApplication}/gabarito-review`;
      const token = session?.access_token;
      const doFetch = (headers: Record<string, string>) =>
        fetch(url, { headers: { "ngrok-skip-browser-warning": "true", ...headers } });
      let res: Response | null = null;
      if (token) res = await doFetch({ Authorization: `Bearer ${token}` });
      if (!res || res.status === 401 || res.status === 403) res = await doFetch({ "X-API-Key": API_KEY });
      if (!res || !res.ok) throw new Error(`Erro ${res?.status ?? ""}`.trim());
      const data: GabaritoReview = await res.json();
      setReview(data);
    } catch (e) {
      console.error("Erro ao carregar conferência do gabarito:", e);
      toast.error("Não foi possível carregar a conferência do gabarito.");
      setReview(null);
    } finally {
      setReviewLoading(false);
    }
  }

  function startEdit(q: GabaritoReviewQuestion) {
    setEditingId(q.id);
    setEditValue(q.tipo === "multipla_escolha" ? parseAnswerKey(q.answer_key).correct.join(",") : q.answer_key || "");
  }

  function cancelEdit() {
    setEditingId(null);
    setEditValue("");
  }

  async function saveEdit(q: GabaritoReviewQuestion) {
    const newKey = q.tipo === "multipla_escolha" ? setMcCorrect(q.answer_key, editValue) : editValue.trim();
    setSavingEdit(true);
    try {
      const { error } = await supabase.from("exam_questions").update({ answer_key: newKey }).eq("id", q.id);
      if (error) throw error;
      toast.success("Gabarito atualizado.");
      setEditingId(null);
      setEditValue("");
      setKeyCheck((c) => c + 1);
      // Edição do professor é a verdade: atualiza só o estado local, SEM
      // re-rodar a leitura/interpretação da IA.
      setReview((prev) =>
        prev
          ? { ...prev, questions: prev.questions.map((item) => (item.id === q.id ? { ...item, answer_key: newKey } : item)) }
          : prev,
      );
    } catch (e) {
      console.error("Erro ao salvar gabarito:", e);
      toast.error("Não foi possível salvar o gabarito.");
    } finally {
      setSavingEdit(false);
    }
  }

  function pickGabFile(f: File | null) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Selecione um arquivo PDF.");
      return;
    }
    if (f.size > 20 * 1024 * 1024) {
      toast.error("Arquivo muito grande. Máximo: 20 MB.");
      return;
    }
    setGabFile(f);
  }

  function uploadGab(
    url: string,
    formData: FormData,
    headers: Record<string, string>,
    onProgress: (pct: number) => void,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url);
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress(Math.min(90, Math.round((ev.loaded / ev.total) * 90)));
      };
      xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText });
      xhr.onerror = () => reject(new Error("Falha na conexão com o servidor."));
      xhr.send(formData);
    });
  }

  async function handleUploadGabarito() {
    if (!selectedApplication || !gabFile) return;
    setGabUploading(true);
    setGabProgress(0);
    try {
      const url = `${API_BASE}/exam-applications/${selectedApplication}/upload-gabarito`;
      const token = session?.access_token;
      const send = (headers: Record<string, string>) => {
        const fd = new FormData();
        fd.append("file", gabFile);
        return uploadGab(url, fd, headers, setGabProgress);
      };

      let res: { status: number; body: string } | null = null;
      if (token) {
        res = await send({ Authorization: `Bearer ${token}`, "ngrok-skip-browser-warning": "true" });
      }
      if (!res || res.status === 401 || res.status === 403) {
        res = await send({ "X-API-Key": API_KEY, "ngrok-skip-browser-warning": "true" });
      }
      setGabProgress(100);

      if (!res || res.status < 200 || res.status >= 300) {
        let msg = `Erro ${res?.status ?? ""}`.trim();
        try {
          const d = JSON.parse(res?.body || "{}");
          if (d?.detail) msg = d.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const data: GabaritoResult = JSON.parse(res.body);
      setKeyCheck((c) => c + 1); // re-checa se o gabarito ficou completo
      setGabFile(null);
      const extra = data.skipped_count ? `, ${data.skipped_count} a revisar` : "";
      toast.success(`Gabarito lido: ${data.saved_count} resposta(s) gravada(s)${extra}.`);
      await fetchReview(); // atualiza documento + leitura/interpretação na janela
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao processar o gabarito.");
    } finally {
      setGabUploading(false);
    }
  }

  async function handlePrintGabarito() {
    if (!selectedApplication) return;
    setGenKey(true);
    try {
      const token = session?.access_token;
      const url = `${API_BASE}/exam-applications/${selectedApplication}/generate-gabarito-pdf`;
      const apiKeyHeaders = {
        "X-API-Key": API_KEY,
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true",
      };
      let res: Response;
      if (token) {
        res = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
          body: "{}",
        });
        if (res.status === 401 || res.status === 403) {
          res = await fetch(url, { method: "POST", headers: apiKeyHeaders, body: "{}" });
        }
      } else {
        res = await fetch(url, { method: "POST", headers: apiKeyHeaders, body: "{}" });
      }
      if (!res.ok) {
        let msg = `Erro ${res.status}`;
        try {
          const d = await res.json();
          if (d?.detail) msg = d.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `gabarito_${selectedApplication.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      toast.success("Gabarito do professor gerado! O download começou.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao gerar o gabarito.");
    } finally {
      setGenKey(false);
    }
  }

  async function deleteApplication() {
    if (!selectedApplication) return;
    if (!window.confirm("Apagar esta prova e TODAS as suas correções/notas? Esta ação não pode ser desfeita.")) {
      return;
    }
    setDeletingApp(true);
    try {
      const token = session?.access_token;
      const url = `${API_BASE}/exam-applications/${selectedApplication}`;
      const apiKeyHeaders = { "X-API-Key": API_KEY, "ngrok-skip-browser-warning": "true" };
      let res: Response;
      if (token) {
        res = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}`, "ngrok-skip-browser-warning": "true" } });
        // Só cai para a chave de API se a autenticação JWT falhar (401) — um 403
        // (não é o dono) deve ser respeitado, não contornado.
        if (res.status === 401) res = await fetch(url, { method: "DELETE", headers: apiKeyHeaders });
      } else {
        res = await fetch(url, { method: "DELETE", headers: apiKeyHeaders });
      }
      if (!res.ok) {
        let msg = `Erro ${res.status}`;
        try {
          const d = await res.json();
          if (d?.detail) msg = d.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      toast.success("Prova apagada.");
      setSelectedApplication(null);
      setSelectedInstance(null);
      setReloadKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao apagar a prova.");
    } finally {
      setDeletingApp(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto animate-slide-up">
      <div className="flex h-[calc(100vh-8rem)] min-h-[34rem] rounded-xl overflow-hidden elevated-card">
        {/* Left panel: applications + students */}
        <div className="w-72 flex-shrink-0 border-r border-border flex flex-col bg-muted/20 min-h-0">
          {/* Applications list */}
          <div className="p-4 border-b border-border">
            <h3 className="section-heading">Aplicações</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {loading ? "carregando…" : `${applications.length} no total`}
            </p>
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : applications.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <StateWrapper empty emptyMessage="Nenhuma avaliação aplicada ainda." children={null} />
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/50">
              {applications.map((app) => {
                const appInstances = instances.filter(i => i.exam_application_id === app.id);
                const pending = appInstances.filter(i => i.status !== "approved").length;
                const isSelected = selectedApplication === app.id;
                const className_ = app.exam_template?.class?.name ?? "";
                return (
                  <button
                    key={app.id}
                    onClick={() => { setSelectedApplication(app.id); setSelectedInstance(null); }}
                    className={cn(
                      "w-full p-4 text-left transition-colors",
                      isSelected
                        ? "bg-primary/5 border-l-2 border-l-primary"
                        : "hover:bg-muted/40 border-l-2 border-l-transparent"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-sm font-semibold text-foreground truncate leading-tight">
                        {app.exam_template?.title || "Avaliação"}
                      </p>
                      <ExamStatusBadge status={app.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {className_}{className_ ? " · " : ""}{new Date(app.applied_at).toLocaleDateString("pt-BR")}
                    </p>
                    {pending > 0 && (
                      <p className="text-xs text-warning font-semibold mt-1.5">
                        {pending} pendência{pending !== 1 ? "s" : ""}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Students for selected application */}
          {selectedApplication && applicationInstances.length > 0 && (
            <>
              <div className="p-4 border-t border-border bg-card/50">
                <h3 className="section-heading">Alunos</h3>
              </div>
              <div className="overflow-y-auto divide-y divide-border/50 max-h-64">
                {applicationInstances.map((inst) => {
                  const initials = (inst.student?.name ?? "?").split(" ").map(n => n[0]).slice(0, 2).join("") || "?";
                  const isActive = selectedInstance === inst.id;
                  return (
                    <button
                      key={inst.id}
                      onClick={() => setSelectedInstance(inst.id)}
                      className={cn(
                        "w-full p-3 text-left transition-colors flex items-center justify-between gap-2",
                        isActive
                          ? "bg-primary/5 border-l-2 border-l-primary"
                          : "hover:bg-muted/40 border-l-2 border-l-transparent"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold flex-shrink-0">
                          {initials}
                        </div>
                        <span className="text-sm font-medium text-foreground truncate">
                          {inst.student?.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <ExamStatusBadge status={inst.status} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Right panel: actions + review */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          {/* Action bar — sempre visível ao selecionar uma aplicação */}
          {selectedApplication && (
            <div className="flex-shrink-0 border-b border-border bg-card/50">
              <div className="p-4 flex flex-wrap items-center gap-2">
                <div className="mr-auto min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {selectedApp?.exam_template?.title || "Avaliação"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Imprima, aplique em papel, escaneie tudo num PDF e suba aqui.
                  </p>
                </div>
                <Link
                  to={`/teacher/exams/applications/${selectedApplication}/print`}
                  className="flex items-center justify-center gap-2 rounded-lg border border-input bg-card py-2 px-3 text-xs font-semibold text-foreground hover:bg-muted transition-colors flex-shrink-0"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Imprimir provas
                </Link>
                <button
                  type="button"
                  onClick={handlePrintGabarito}
                  disabled={genKey}
                  title="Imprime uma cópia da prova para você gabaritar à mão e subir depois."
                  className="flex items-center justify-center gap-2 rounded-lg border border-input bg-card py-2 px-3 text-xs font-semibold text-foreground hover:bg-muted transition-colors flex-shrink-0 disabled:opacity-60"
                >
                  {genKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  Imprimir gabarito
                </button>
                <button
                  type="button"
                  onClick={openGabarito}
                  title="Confira lado a lado o documento do professor e a leitura/interpretação da IA; suba ou edite o gabarito aqui."
                  className="flex items-center justify-center gap-2 rounded-lg border border-input bg-card py-2 px-3 text-xs font-semibold text-foreground hover:bg-muted transition-colors flex-shrink-0"
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  Gabarito
                </button>
                <button
                  type="button"
                  onClick={() => setScanReviewOpen(true)}
                  title="Confira a prova de cada aluno ao lado da leitura da IA; edite e recorrija se a IA leu errado."
                  className="flex items-center justify-center gap-2 rounded-lg border border-input bg-card py-2 px-3 text-xs font-semibold text-foreground hover:bg-muted transition-colors flex-shrink-0"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Conferir leitura da IA
                </button>
                {keyReady === false ? (
                  <button
                    type="button"
                    disabled
                    title="Suba o gabarito da prova antes de enviar para correção."
                    className="flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground opacity-50 cursor-not-allowed flex-shrink-0"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    Subir provas escaneadas
                  </button>
                ) : (
                  <Link
                    to={`/teacher/exams/applications/${selectedApplication}/upload-scans`}
                    className="flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors flex-shrink-0"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    Subir provas escaneadas
                  </Link>
                )}
                <button
                  type="button"
                  onClick={deleteApplication}
                  disabled={deletingApp}
                  title="Apaga esta prova e todas as suas correções/notas."
                  className="flex items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 py-2 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors flex-shrink-0 disabled:opacity-60"
                >
                  {deletingApp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Apagar prova
                </button>
              </div>
            </div>
          )}
          {selectedInstance ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-6">
              <div className="rounded-xl border border-border bg-muted/20 p-8 flex flex-col items-center text-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <ListChecks className="h-6 w-6 text-primary" />
                </div>
                <p className="font-display font-semibold text-foreground">
                  A correção é feita questão por questão
                </p>
                <p className="text-sm text-muted-foreground max-w-sm">
                  Você dá a nota e o seu parecer sobre a resolução de cada questão no espaço de
                  Correções — e os pareceres viram os insights da turma.
                </p>
                {selectedApplication && (
                  <Link
                    to={`/teacher/corrections/${selectedApplication}`}
                    className="mt-1 flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    Abrir correção desta prova
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-12">
              <div className="h-14 w-14 rounded-2xl bg-muted flex items-center justify-center mb-4">
                <FileText className="h-7 w-7 text-muted-foreground" />
              </div>
              <p className="font-display font-semibold text-foreground mb-1">
                {selectedApplication ? "Selecione um aluno" : "Selecione uma aplicação"}
              </p>
              <p className="text-sm text-muted-foreground max-w-xs">
                {selectedApplication
                  ? "Clique em um aluno no painel esquerdo para revisar a correção."
                  : "Escolha uma aplicação para ver os alunos e suas correções."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Modal unificado — conferência do gabarito: documento do professor ×
          leitura/interpretação da IA, com upload e edição inline. */}
      <Dialog
        open={gabOpen}
        onOpenChange={(o) => {
          if (gabUploading || savingEdit) return;
          setGabOpen(o);
          if (!o) cancelEdit();
        }}
      >
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Gabarito da prova</DialogTitle>
            <DialogDescription>
              À esquerda, o documento que você enviou. À direita, como a IA leu e interpretou cada
              questão. Confira se batem; se algo estiver errado, clique em “Editar”.
            </DialogDescription>
          </DialogHeader>

          {/* Barra de upload (subir/atualizar o gabarito) */}
          <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
            <input
              ref={gabInputRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => pickGabFile(e.target.files?.[0] || null)}
            />
            <div className="flex flex-wrap items-center gap-2">
              {gabFile ? (
                <span className="text-xs text-foreground truncate flex-1 min-w-0">{gabFile.name}</span>
              ) : (
                <span className="text-xs text-muted-foreground flex-1 min-w-0">
                  Suba sua cópia gabaritada à mão (PDF, sem QR): a IA lê e grava o gabarito oficial.
                </span>
              )}
              <button
                onClick={() => gabInputRef.current?.click()}
                disabled={gabUploading}
                className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60 flex items-center gap-1.5"
              >
                <FileText className="h-3.5 w-3.5" />
                {gabFile ? "Trocar PDF" : "Subir gabarito"}
              </button>
              <button
                onClick={handleUploadGabarito}
                disabled={!gabFile || gabUploading}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 flex items-center gap-1.5"
              >
                {gabUploading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Lendo…
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" />
                    Enviar
                  </>
                )}
              </button>
            </div>
            {gabUploading && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${gabProgress}%` }} />
              </div>
            )}
          </div>

          {/* Conteúdo: documento × leitura/interpretação */}
          {reviewLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : !review ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Não foi possível carregar a conferência do gabarito.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Esquerda — documento do professor */}
              <div className="flex flex-col min-h-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Documento do professor
                </p>
                {review.original_document_url ? (
                  <iframe
                    src={review.original_document_url}
                    title="Documento do gabarito"
                    className="w-full h-[55vh] border border-border rounded-lg"
                  />
                ) : review.questions.some((q) => q.answer_key_image_url) ? (
                  <div className="space-y-3 overflow-y-auto pr-1 h-[55vh]">
                    {review.questions
                      .filter((q) => q.answer_key_image_url)
                      .map((q) => (
                        <div key={q.id}>
                          <p className="text-xs font-semibold text-muted-foreground mb-1">Q{q.id_display}</p>
                          <img
                            src={q.answer_key_image_url!}
                            alt={`Gabarito Q${q.id_display}`}
                            className="w-full rounded-lg border border-border"
                          />
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-[55vh] rounded-lg border border-dashed border-border text-center text-sm text-muted-foreground p-4">
                    Gabarito digitado (nenhum documento enviado). A referência usada na correção está ao lado.
                  </div>
                )}
              </div>

              {/* Direita — leitura e interpretação da IA */}
              <div className="flex flex-col min-h-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Leitura e interpretação da IA
                </p>
                <div className="space-y-3 overflow-y-auto pr-1 h-[55vh]">
                  {review.questions.map((q) => {
                    const p = parseAnswerKey(q.answer_key);
                    const filled = isQuestionKeyComplete(q.answer_key);
                    const editing = editingId === q.id;
                    const conf = q.interpretacao?.confianca ?? 0;
                    return (
                      <div key={q.id} className="rounded-xl border border-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground">
                            Q{q.id_display}{" "}
                            <span className="text-xs font-normal text-muted-foreground">
                              · {q.tipo === "multipla_escolha" ? "múltipla escolha" : "discursiva"}
                            </span>
                          </p>
                          {!editing && (
                            <button
                              onClick={() => startEdit(q)}
                              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 flex-shrink-0"
                            >
                              <Pencil className="h-3 w-3" /> Editar
                            </button>
                          )}
                        </div>

                        {editing ? (
                          <div className="mt-2 space-y-2">
                            {q.tipo === "multipla_escolha" ? (
                              <input
                                value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                placeholder="Letra(s) correta(s), ex.: a ou a,c"
                                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:ring-2 focus:ring-ring"
                              />
                            ) : (
                              <LatexEditor
                                value={editValue}
                                onChange={setEditValue}
                                multiline
                                placeholder="Resolução passo a passo, terminando na resposta final"
                                className="w-full min-h-[120px] rounded-lg border border-border bg-card px-3 py-2 text-sm focus:ring-2 focus:ring-ring"
                              />
                            )}
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => saveEdit(q)}
                                disabled={savingEdit}
                                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 flex items-center gap-1.5"
                              >
                                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                                Salvar
                              </button>
                              <button
                                onClick={cancelEdit}
                                disabled={savingEdit}
                                className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Leitura (gabarito gravado) */}
                            <div className="mt-2">
                              {!filled ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600">
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  Sem gabarito ainda
                                </span>
                              ) : p.isMc ? (
                                p.options.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {p.options.map((o) => {
                                      const ok = p.correct.includes(o.letter);
                                      return (
                                        <span
                                          key={o.letter}
                                          className={cn(
                                            "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
                                            ok
                                              ? "border-success bg-success/10 text-success font-semibold"
                                              : "border-border text-muted-foreground",
                                          )}
                                        >
                                          {ok && <CheckCircle2 className="h-3 w-3" />}
                                          {o.letter.toUpperCase()}){" "}
                                          <LatexRenderer inline text={o.text} />
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span className="text-sm font-semibold text-success">
                                    Correta: {p.correct.map((c) => c.toUpperCase()).join(", ")}
                                  </span>
                                )
                              ) : (
                                <div className="rounded-md bg-muted/40 p-2 text-sm text-foreground whitespace-pre-wrap">
                                  <LatexRenderer text={q.answer_key || ""} />
                                </div>
                              )}
                            </div>

                            {q.answer_key_image_url && (
                              <a href={q.answer_key_image_url} target="_blank" rel="noreferrer" className="mt-2 block">
                                <img
                                  src={q.answer_key_image_url}
                                  alt="Imagem do gabarito"
                                  className="max-h-32 rounded-lg border border-border object-contain"
                                />
                              </a>
                            )}

                            {/* Interpretação da IA (discursiva) */}
                            {q.tipo === "discursiva" && q.interpretacao && (
                              <div className="mt-2 rounded-lg border border-info/20 bg-info/5 p-2 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-[11px] font-semibold uppercase tracking-wide text-info">
                                    Interpretação da IA
                                  </p>
                                  <span
                                    className={cn(
                                      "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                      conf >= 0.75
                                        ? "bg-success/15 text-success"
                                        : conf >= 0.5
                                        ? "bg-amber-500/15 text-amber-600"
                                        : "bg-destructive/15 text-destructive",
                                    )}
                                  >
                                    confiança {Math.round(conf * 100)}%
                                  </span>
                                </div>
                                {q.interpretacao.resposta_final && (
                                  <p className="text-xs text-foreground">
                                    <span className="font-semibold">Resposta final:</span>{" "}
                                    <LatexRenderer inline text={q.interpretacao.resposta_final} />
                                  </p>
                                )}
                                {q.interpretacao.resolucao_resumo && (
                                  <p className="text-xs text-muted-foreground">
                                    <span className="font-semibold">Método:</span> {q.interpretacao.resolucao_resumo}
                                  </p>
                                )}
                                {q.interpretacao.observacao && (
                                  <p className="text-xs text-amber-600 flex items-start gap-1">
                                    <AlertTriangle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                                    {q.interpretacao.observacao}
                                  </p>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <button
              onClick={() => {
                if (gabUploading || savingEdit) return;
                setGabOpen(false);
                cancelEdit();
              }}
              className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Fechar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ScanReviewDialog
        applicationId={selectedApplication}
        open={scanReviewOpen}
        onOpenChange={setScanReviewOpen}
      />
    </div>
  );
}
