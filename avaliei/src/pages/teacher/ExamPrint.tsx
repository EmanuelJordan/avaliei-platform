import { useRef, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  ArrowLeft,
  Download,
  Loader2,
  Printer,
  FileText,
  QrCode,
  KeyRound,
  Upload,
  FileUp,
  AlertTriangle,
  CheckCircle2,
  Pencil,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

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

export default function ExamPrint() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();
  const { session } = useAuth();

  const [generating, setGenerating] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<GabaritoResult | null>(null);
  const [keyFile, setKeyFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function jwtHeaders(): Record<string, string> | null {
    const token = session?.access_token;
    if (!token) return null;
    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
    };
  }

  function apiKeyHeaders(): Record<string, string> {
    return {
      "X-API-Key": API_KEY,
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
    };
  }

  // Headers para multipart: SEM Content-Type (o navegador define o boundary).
  function jwtHeadersRaw(): Record<string, string> | null {
    const token = session?.access_token;
    if (!token) return null;
    return { Authorization: `Bearer ${token}`, "ngrok-skip-browser-warning": "true" };
  }

  function apiKeyHeadersRaw(): Record<string, string> {
    return { "X-API-Key": API_KEY, "ngrok-skip-browser-warning": "true" };
  }

  async function postWithAuthFallback(url: string, body: unknown): Promise<Response> {
    const jwt = jwtHeaders();
    if (jwt) {
      const r = await fetch(url, { method: "POST", headers: jwt, body: JSON.stringify(body) });
      if (r.status !== 401 && r.status !== 403) return r;
    }
    return fetch(url, { method: "POST", headers: apiKeyHeaders(), body: JSON.stringify(body) });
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

  async function downloadPdf(url: string, filename: string) {
    const res = await postWithAuthFallback(url, {});
    if (!res.ok) {
      let msg = `Erro ${res.status}`;
      try {
        const data = await res.json();
        if (data?.detail) msg = data.detail;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
  }

  async function handleGenerate() {
    if (!applicationId) return;
    setGenerating(true);
    try {
      await downloadPdf(
        `${API_BASE}/exam-applications/${applicationId}/generate-pdfs`,
        `provas_${applicationId.slice(0, 8)}.pdf`,
      );
      toast.success("PDF gerado! O download começou.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao gerar o PDF.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleGenerateGabarito() {
    if (!applicationId) return;
    setGeneratingKey(true);
    try {
      await downloadPdf(
        `${API_BASE}/exam-applications/${applicationId}/generate-gabarito-pdf`,
        `gabarito_${applicationId.slice(0, 8)}.pdf`,
      );
      toast.success("Cópia do professor gerada! O download começou.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao gerar a cópia do gabarito.");
    } finally {
      setGeneratingKey(false);
    }
  }

  function pickKeyFile(f: File | null) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      toast.error("Selecione um arquivo PDF.");
      return;
    }
    if (f.size > 20 * 1024 * 1024) {
      toast.error("Arquivo muito grande. Máximo: 20 MB.");
      return;
    }
    setKeyFile(f);
    setResult(null);
  }

  async function handleUploadGabarito() {
    if (!applicationId || !keyFile) return;
    setUploading(true);
    setProgress(0);
    setResult(null);
    try {
      const url = `${API_BASE}/exam-applications/${applicationId}/upload-gabarito`;
      const tryUpload = async (headers: Record<string, string>) => {
        const fd = new FormData();
        fd.append("file", keyFile);
        return uploadWithHeaders(url, fd, headers, setProgress);
      };

      let res: { status: number; body: string } | null = null;
      const jwt = jwtHeadersRaw();
      if (jwt) res = await tryUpload(jwt);
      if (!res || res.status === 401 || res.status === 403) {
        res = await tryUpload(apiKeyHeadersRaw());
      }
      setProgress(100);

      if (!res || res.status < 200 || res.status >= 300) {
        let msg = `Erro ${res?.status ?? ""}`.trim();
        try {
          const data = JSON.parse(res?.body || "{}");
          if (data?.detail) msg = data.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }

      const data: GabaritoResult = JSON.parse(res.body);
      setResult(data);
      const extra = data.skipped_count ? `, ${data.skipped_count} a revisar` : "";
      toast.success(`Gabarito lido: ${data.saved_count} resposta(s) gravada(s)${extra}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao processar o gabarito.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto animate-slide-up">
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar
      </button>

      {/* Card 1 — provas dos alunos */}
      <div className="elevated-card rounded-xl p-6 sm:p-8">
        <div className="flex items-start gap-3 mb-6">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <Printer className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-foreground">
              Imprimir Provas Físicas
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Gere um único PDF com as provas de todos os alunos, pronto para impressão, com QR code de identificação.
            </p>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <FileText className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">Prova respondida na própria folha</p>
                <p className="text-xs text-muted-foreground">
                  Cabeçalho (escola/turma/nome) e enunciado completo das questões, com o espaço
                  de resposta na própria prova: alternativas para preencher nas de múltipla
                  escolha e um quadro para escrever nas discursivas. Não há folhas anexas.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <QrCode className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">QR em todas as páginas</p>
                <p className="text-xs text-muted-foreground">
                  Cada página leva um QR com o aluno e a aplicação — você pode escanear tudo
                  junto em qualquer ordem.
                </p>
              </div>
            </div>
          </div>

          <button
            onClick={handleGenerate}
            disabled={generating}
            className="w-full rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Gerando PDF...
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                Gerar e Baixar PDF
              </>
            )}
          </button>

          <p className="text-xs text-muted-foreground text-center">
            Um único arquivo .pdf com as provas de todos os alunos desta aplicação.
          </p>
        </div>
      </div>

      {/* Card 2 — gabarito do professor */}
      <div className="elevated-card rounded-xl p-6 sm:p-8 mt-6">
        <div className="flex items-start gap-3 mb-6">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-foreground">
              Gabarito do professor
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Imprima uma cópia só sua, resolva à mão e suba: a IA lê suas respostas e grava o
              gabarito oficial usado na correção.
            </p>
          </div>
        </div>

        <div className="space-y-5">
          {/* Passo 1 — imprimir cópia */}
          <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <Printer className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">1. Imprima a cópia do professor</p>
                <p className="text-xs text-muted-foreground">
                  Mesma prova, com cabeçalho "GABARITO" e sem QR. Marque a alternativa correta nas
                  de múltipla escolha e escreva a resolução nas discursivas.
                </p>
              </div>
            </div>
            <button
              onClick={handleGenerateGabarito}
              disabled={generatingKey}
              className="w-full rounded-xl border border-input bg-card py-2.5 text-sm font-semibold text-foreground hover:bg-muted transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {generatingKey ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Gerando cópia...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  Imprimir cópia do professor
                </>
              )}
            </button>
          </div>

          {/* Passo 2 — subir gabarito preenchido */}
          <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <FileUp className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">2. Suba o gabarito preenchido</p>
                <p className="text-xs text-muted-foreground">
                  Escaneie sua cópia resolvida num único PDF (sem QR). A IA lê e grava o gabarito.
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => pickKeyFile(e.target.files?.[0] || null)}
            />

            {keyFile ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-input bg-card px-3 py-2">
                <span className="text-xs text-foreground truncate">{keyFile.name}</span>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="text-xs font-semibold text-primary hover:underline disabled:opacity-60 flex-shrink-0"
                >
                  Trocar
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-lg border border-dashed border-input bg-card py-2.5 text-sm text-muted-foreground hover:bg-muted transition-colors flex items-center justify-center gap-2"
              >
                <FileText className="h-4 w-4" />
                Escolher PDF do gabarito
              </button>
            )}

            {uploading && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}

            <button
              onClick={handleUploadGabarito}
              disabled={!keyFile || uploading}
              className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Lendo gabarito com IA...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Subir gabarito preenchido
                </>
              )}
            </button>
          </div>

          {/* Resumo da leitura */}
          {result && (
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-muted/40">
                <p className="text-sm font-semibold text-foreground">
                  Leitura do gabarito · {result.saved_count} gravada(s)
                  {result.skipped_count ? `, ${result.skipped_count} a revisar` : ""}
                </p>
                {result.template_id && (
                  <Link
                    to={`/teacher/exams/${result.template_id}/edit`}
                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 flex-shrink-0"
                  >
                    <Pencil className="h-3 w-3" />
                    Revisar no editor
                  </Link>
                )}
              </div>
              <ul className="divide-y divide-border">
                {result.summary.map((row) => (
                  <li key={row.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        Q{row.number}
                        {row.item_label ? row.item_label : ""}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          · {row.tipo === "multipla_escolha" ? "múltipla escolha" : "discursiva"}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        Lido: {row.read ? row.read : "—"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {row.low_confidence && (
                        <AlertTriangle className="h-4 w-4 text-amber-500" aria-label="Revisar" />
                      )}
                      {row.saved ? (
                        <span className="rounded-full bg-success/15 text-success text-xs font-semibold px-2 py-0.5 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          gravado
                        </span>
                      ) : (
                        <span className="rounded-full bg-muted text-muted-foreground text-xs font-semibold px-2 py-0.5">
                          mantido
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {result.skipped_count > 0 && (
                <p className="px-4 py-3 text-xs text-muted-foreground border-t border-border">
                  Itens com <AlertTriangle className="inline h-3 w-3 text-amber-500" /> não foram
                  lidos com confiança (ou ficaram em branco) e o gabarito anterior foi mantido.
                  Revise no editor antes de corrigir.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
