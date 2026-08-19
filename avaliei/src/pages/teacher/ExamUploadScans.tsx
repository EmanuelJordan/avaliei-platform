import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { isAnswerKeyComplete } from "@/lib/answerKey";
import ScanReviewDialog from "@/components/ScanReviewDialog";
import { toast } from "sonner";
import {
  ArrowLeft,
  Upload,
  FileUp,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ScanLine,
  ListChecks,
  KeyRound,
  Eye,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

type IdentifiedRow = {
  submission_id?: string;
  student_id: string;
  student_name: string;
  pages: number[];
  status: "queued" | "upload_error";
};

type UnknownStudent = {
  student_id: string;
  pages: number[];
};

type ScanReport = {
  application_id: string;
  total_pages: number;
  identified: IdentifiedRow[];
  unidentified_pages: number[];
  unknown_students: UnknownStudent[];
};

export default function ExamUploadScans() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();
  const { session } = useAuth();

  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<ScanReport | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Gabarito pode ter sido deixado para depois — não permite enviar para correção
  // enquanto não estiver completo (mesma trava do botão na tela de aplicações).
  const [keyReady, setKeyReady] = useState<boolean | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);

  useEffect(() => {
    if (!applicationId) return;
    let cancelled = false;
    (async () => {
      const { data: app, error: appErr } = await supabase
        .from("exam_applications")
        .select("exam_template_id")
        .eq("id", applicationId)
        .maybeSingle();
      if (cancelled) return;
      if (appErr || !app?.exam_template_id) { setKeyReady(true); return; }
      setTemplateId(app.exam_template_id);
      const { data: qs, error: qErr } = await supabase
        .from("exam_questions")
        .select("answer_key")
        .eq("exam_template_id", app.exam_template_id);
      if (cancelled) return;
      if (qErr) { setKeyReady(true); return; }
      setKeyReady(isAnswerKeyComplete((qs ?? []) as { answer_key: string | null }[]));
    })();
    return () => { cancelled = true; };
  }, [applicationId]);

  function jwtHeaders(): Record<string, string> | null {
    const token = session?.access_token;
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      "ngrok-skip-browser-warning": "true",
    };
  }

  function apiKeyHeaders(): Record<string, string> {
    return {
      "X-API-Key": API_KEY,
      "ngrok-skip-browser-warning": "true",
    };
  }

  function uploadWithHeaders(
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

  function handleFile(f: File | null) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Apenas arquivos PDF são aceitos.");
      return;
    }
    if (f.size > 80 * 1024 * 1024) {
      toast.error("Arquivo muito grande. Máximo: 80 MB.");
      return;
    }
    setFile(f);
    setReport(null);
  }

  async function handleUpload() {
    if (!applicationId || !file) return;
    if (keyReady === false) {
      toast.error("Suba o gabarito da prova antes de enviar para correção.");
      return;
    }
    setUploading(true);
    setProgress(0);
    setReport(null);

    try {
      const url = `${API_BASE}/scan-submissions/batch?application_id=${encodeURIComponent(applicationId)}`;

      const tryUpload = async (headers: Record<string, string>) => {
        const fd = new FormData();
        fd.append("file", file);
        return uploadWithHeaders(url, fd, headers, setProgress);
      };

      let result: { status: number; body: string } | null = null;
      const jwt = jwtHeaders();
      if (jwt) result = await tryUpload(jwt);
      if (!result || result.status === 401 || result.status === 403) {
        result = await tryUpload(apiKeyHeaders());
      }
      setProgress(100);

      if (result.status < 200 || result.status >= 300) {
        let msg = `Erro ${result.status}`;
        try {
          const errJson = JSON.parse(result.body);
          if (errJson?.detail) msg = errJson.detail;
        } catch { /* ignore */ }
        throw new Error(msg);
      }
      let data: ScanReport;
      try {
        data = JSON.parse(result.body);
      } catch {
        throw new Error("Resposta inválida do servidor.");
      }

      setReport(data);
      // Abre a janela de conferência (prova × leitura da IA) logo após o upload.
      if (data.identified.some((r) => r.status === "queued")) {
        setReviewOpen(true);
      }
      toast.success(
        `${data.identified.length} aluno${data.identified.length !== 1 ? "s" : ""} identificado${
          data.identified.length !== 1 ? "s" : ""
        }. A IA está lendo as provas — confira a leitura.`
      );
    } catch (e: any) {
      toast.error(e?.message || "Erro ao processar o PDF.");
    } finally {
      setUploading(false);
    }
  }

  const identifiedOk = report?.identified.filter((r) => r.status === "queued") ?? [];
  const identifiedError = report?.identified.filter((r) => r.status === "upload_error") ?? [];

  return (
    <div className="max-w-3xl mx-auto animate-slide-up">
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar
      </button>

      <div className="elevated-card rounded-xl p-6 sm:p-8">
        <div className="flex items-start gap-3 mb-6">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <ScanLine className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-foreground">
              Subir Provas Escaneadas
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Envie um único PDF com as provas escaneadas. O sistema identifica cada aluno pelo QR e a
              IA LÊ o que cada um escreveu. Você confere a leitura e só depois manda corrigir (a nota
              vem na etapa de correção).
            </p>
          </div>
        </div>

        {keyReady === false ? (
          <div className="rounded-xl border border-warning/30 bg-warning/5 p-6 flex flex-col items-center text-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-warning/15 text-warning flex items-center justify-center">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">Gabarito pendente</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                Esta prova ainda não tem o gabarito completo. Preencha as respostas (alternativa
                correta das objetivas e a resposta das discursivas) antes de enviar as provas para
                correção.
              </p>
            </div>
            {templateId && (
              <Link
                to={`/teacher/exams/${templateId}/edit`}
                className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                <KeyRound className="h-4 w-4" />
                Subir gabarito
              </Link>
            )}
          </div>
        ) : (
          <>
        {/* Drop zone */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className={
            "rounded-xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors " +
            (isDragging
              ? "border-primary bg-primary/5"
              : "border-input bg-muted/20 hover:bg-muted/40")
          }
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
          />
          {file ? (
            <>
              <FileUp className="h-8 w-8 text-primary mb-2" />
              <p className="text-sm font-semibold text-foreground">{file.name}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {(file.size / (1024 * 1024)).toFixed(1)} MB
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setFile(null);
                  setReport(null);
                }}
                className="text-xs text-primary underline mt-2"
              >
                Trocar arquivo
              </button>
            </>
          ) : (
            <>
              <Upload className="h-8 w-8 text-muted-foreground mb-2" />
              <p className="text-sm font-semibold text-foreground">
                Arraste o PDF aqui ou clique para escolher
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Aceita um único PDF de até 80 MB com todas as provas escaneadas.
              </p>
            </>
          )}
        </label>

        <button
          onClick={handleUpload}
          disabled={!file || uploading}
          className="w-full rounded-xl bg-primary py-3 mt-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {uploading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Processando... {progress > 0 ? `${progress}%` : ""}
            </>
          ) : (
            <>
              <ListChecks className="h-4 w-4" />
              Enviar para leitura
            </>
          )}
        </button>

        {uploading && (
          <div className="mt-3 h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {/* Report */}
        {report && (
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Páginas</p>
                <p className="font-display text-lg font-bold text-foreground">
                  {report.total_pages}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-success/10 p-3">
                <p className="text-xs text-muted-foreground">Identificadas</p>
                <p className="font-display text-lg font-bold text-foreground">
                  {identifiedOk.length}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-warning/10 p-3">
                <p className="text-xs text-muted-foreground">Sem QR</p>
                <p className="font-display text-lg font-bold text-foreground">
                  {report.unidentified_pages.length}
                </p>
              </div>
            </div>

            {identifiedOk.length > 0 && (
              <div className="rounded-xl border border-border overflow-hidden">
                <div className="p-3 bg-muted/30 border-b border-border flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  <p className="text-sm font-semibold text-foreground">
                    Alunos identificados — IA lendo as provas
                  </p>
                </div>
                <ul className="divide-y divide-border">
                  {identifiedOk.map((row) => (
                    <li
                      key={row.submission_id || row.student_id}
                      className="p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {row.student_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {row.pages.length} página{row.pages.length !== 1 ? "s" : ""} (
                          {row.pages.join(", ")})
                        </p>
                      </div>
                      <span className="rounded-full bg-success/15 text-success text-xs font-semibold px-2 py-0.5">
                        enfileirado
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {identifiedError.length > 0 && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="h-4 w-4 text-destructive" />
                  <p className="text-sm font-semibold text-destructive">
                    Falha ao subir o PDF de {identifiedError.length} aluno
                    {identifiedError.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <ul className="text-xs text-foreground space-y-1">
                  {identifiedError.map((row) => (
                    <li key={row.student_id}>
                      {row.student_name} — páginas {row.pages.join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {report.unidentified_pages.length > 0 && (
              <div className="rounded-xl border border-warning/30 bg-warning/5 p-3">
                <div className="flex items-center gap-2 mb-1">
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  <p className="text-sm font-semibold text-foreground">
                    Páginas sem QR legível
                  </p>
                </div>
                <p className="text-xs text-foreground">
                  Não foi possível identificar o aluno em:{" "}
                  <span className="font-semibold">
                    {report.unidentified_pages.join(", ")}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Verifique se o scan ficou nítido — você pode escanear apenas essas páginas
                  novamente e subir aqui de novo.
                </p>
              </div>
            )}

            {report.unknown_students.length > 0 && (
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <p className="text-sm font-semibold text-foreground mb-1">
                  QRs de alunos não vinculados a esta aplicação
                </p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  {report.unknown_students.map((u) => (
                    <li key={u.student_id}>
                      Aluno desconhecido — páginas {u.pages.join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {identifiedOk.length > 0 && (
              <button
                onClick={() => setReviewOpen(true)}
                className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
              >
                <Eye className="h-4 w-4" />
                Conferir leitura da IA
              </button>
            )}
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Link
                to="/teacher/corrections"
                className="flex-1 rounded-xl border border-input bg-card py-2.5 text-sm font-semibold text-foreground hover:bg-muted transition-colors flex items-center justify-center gap-2"
              >
                Ir para fila de correção
              </Link>
              <button
                onClick={() => {
                  setFile(null);
                  setReport(null);
                  setProgress(0);
                  inputRef.current?.click();
                }}
                className="flex-1 rounded-xl border border-input bg-card py-2.5 text-sm font-semibold text-foreground hover:bg-muted transition-colors flex items-center justify-center gap-2"
              >
                Subir outro PDF
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </div>

      <ScanReviewDialog applicationId={applicationId ?? null} open={reviewOpen} onOpenChange={setReviewOpen} />
    </div>
  );
}
