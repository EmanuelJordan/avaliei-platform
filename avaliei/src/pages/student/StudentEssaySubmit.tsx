import { useState, useEffect, useRef, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { createEssaySubmission } from "@/services/queries";
import {
  PenLine,
  Loader2,
  Upload,
  FileText,
  Image,
  X,
  CheckCircle2,
  CalendarDays,
  BookOpen,
  Hash,
  ArrowLeft,
  FileUp,
  Eye,
  AlertTriangle,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const API_BASE = import.meta.env.VITE_API_BASE_URL as string;

const ACCEPTED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
];
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function StudentEssaySubmit() {
  const { essayId } = useParams<{ essayId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Data
  const [essay, setEssay] = useState<any>(null);
  const [existingSubmission, setExistingSubmission] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Upload state
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (!essayId || !user) return;

    (async () => {
      try {
        const { data, error } = await supabase
          .from("essay_templates")
          .select(`
            *,
            class:classes(id, name, year),
            subject:subjects(id, name),
            essay_submissions(id, student_id, file_url, file_name, file_type, status, submitted_at)
          `)
          .eq("id", essayId)
          .single();

        if (error) throw error;
        setEssay(data);

        const sub = (data.essay_submissions ?? []).find(
          (s: any) => s.student_id === user.id
        );
        if (sub) setExistingSubmission(sub);
      } catch {
        toast.error("Redação não encontrada");
        navigate("/student/essays");
      } finally {
        setLoading(false);
      }
    })();
  }, [essayId, user, navigate]);

  const handleFileSelect = useCallback((selectedFile: File) => {
    if (!ACCEPTED_TYPES.includes(selectedFile.type)) {
      toast.error("Formato não aceito. Use PDF, PNG ou JPEG.");
      return;
    }
    if (selectedFile.size > MAX_FILE_SIZE) {
      toast.error("Arquivo muito grande. Máximo: 15 MB.");
      return;
    }

    setFile(selectedFile);

    // Generate preview for images
    if (selectedFile.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = (e) => setPreview(e.target?.result as string);
      reader.readAsDataURL(selectedFile);
    } else {
      setPreview(null);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile) handleFileSelect(droppedFile);
    },
    [handleFileSelect]
  );

  const handleSubmit = async () => {
    if (!file || !user || !essayId) return;

    setUploading(true);
    try {
      // 1. Verify API is reachable before accepting submission
      try {
        const healthRes = await fetch(`${API_BASE}/health`, {
          headers: { "ngrok-skip-browser-warning": "true" },
          signal: AbortSignal.timeout(5000),
        });
        if (!healthRes.ok) throw new Error();
      } catch {
        toast.error("Servidor de correção indisponível. Tente novamente mais tarde.");
        setUploading(false);
        return;
      }

      // 2. Upload to Supabase Storage
      const ext = file.name.split(".").pop() ?? "bin";
      const storagePath = `essays/${essayId}/${user.id}/${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("essay-files")
        .upload(storagePath, file, { contentType: file.type });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("essay-files")
        .getPublicUrl(storagePath);

      // 3. Create submission record
      const submission = await createEssaySubmission({
        essay_template_id: essayId,
        student_id: user.id,
        file_url: urlData.publicUrl,
        file_type: file.type,
        file_name: file.name,
      });

      // 4. Trigger AI correction automatically
      try {
        await fetch(`${API_BASE}/essay-submissions/${submission.id}/correct`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true", "X-API-Key": import.meta.env.VITE_API_SECRET_KEY as string },
          body: JSON.stringify({ teacher_id: essay.teacher_id }),
        });
      } catch {
        // Non-blocking: correction will be pending, teacher can trigger manually
        console.warn("Auto-correction trigger failed, submission saved.");
      }

      setSubmitted(true);
      toast.success("Redação enviada com sucesso! A correção pela IA já foi iniciada.");
    } catch (err: any) {
      if (err.message?.includes("duplicate") || err.code === "23505") {
        toast.error("Você já enviou uma redação para esta atividade.");
      } else {
        toast.error("Falha ao enviar redação. Tente novamente mais tarde.");
      }
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="page-container max-w-3xl">
        <Skeleton className="h-4 w-16" />
        <div className="elevated-card p-6 space-y-4">
          <div className="flex items-start gap-4">
            <Skeleton className="h-11 w-11 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-7 w-32 rounded-full" />
            <Skeleton className="h-7 w-28 rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!essay) return null;

  const isExpired = essay.deadline && new Date(essay.deadline) < new Date();
  const alreadySubmitted = !!existingSubmission || submitted;

  return (
    <div className="page-container max-w-3xl">
      {/* Back button */}
      <button
        onClick={() => navigate("/student/essays")}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors -mb-2 w-fit"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Voltar para redações
      </button>

      {/* Essay info header */}
      <section className="elevated-card relative overflow-hidden">
        <div className="absolute -top-16 -right-16 h-48 w-48 rounded-full bg-primary/[0.06] blur-3xl pointer-events-none" />
        <div className="relative px-6 py-6 lg:px-8 lg:py-7 border-b border-border">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 border border-primary/15">
              <PenLine className="h-6 w-6 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-primary/80">
                Redação
              </p>
              <h1 className="font-display text-xl lg:text-2xl font-bold text-foreground tracking-tight mt-1">
                {essay.title}
              </h1>
              <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
                {essay.theme}
              </p>
            </div>
          </div>
        </div>

        {/* Metadata pills */}
        <div className="px-6 lg:px-8 py-4 flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[11px] font-medium text-foreground ring-1 ring-inset ring-border">
            <BookOpen className="h-3 w-3 text-muted-foreground" />
            {essay.subject?.name} · {essay.class?.name}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[11px] font-medium text-foreground ring-1 ring-inset ring-border tabular-nums">
            <Hash className="h-3 w-3 text-muted-foreground" />
            Nota máxima: {essay.max_grade}
          </span>
          {essay.deadline && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium ring-1 ring-inset tabular-nums",
                isExpired
                  ? "bg-destructive/10 text-destructive ring-destructive/20"
                  : "bg-warning/10 text-warning ring-warning/20"
              )}
            >
              <CalendarDays className="h-3 w-3" />
              {isExpired ? "Expirou em" : "Entrega até"}:{" "}
              {new Date(essay.deadline).toLocaleDateString("pt-BR", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>

        {/* Instructions */}
        {essay.instructions && (
          <div className="px-6 lg:px-8 pb-6">
            <div className="rounded-xl bg-muted/50 border border-border p-5">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">
                Instruções do Professor
              </p>
              <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                {essay.instructions}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Already submitted */}
      {alreadySubmitted ? (
        <section className="elevated-card p-8 lg:p-10 flex flex-col items-center gap-5 text-center">
          <div className="h-16 w-16 rounded-2xl bg-success/10 border border-success/20 flex items-center justify-center">
            <CheckCircle2 className="h-8 w-8 text-success" />
          </div>
          <div>
            <p className="font-display text-xl font-bold text-foreground tracking-tight">
              Redação enviada
            </p>
            <p className="text-sm text-muted-foreground mt-1.5 max-w-sm">
              {existingSubmission
                ? `Enviada em ${new Date(existingSubmission.submitted_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                : "Seu arquivo foi recebido. Aguarde a correção do professor."}
            </p>
          </div>
          {existingSubmission?.file_url && (
            <a
              href={existingSubmission.file_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
            >
              <Eye className="h-4 w-4" />
              Ver arquivo enviado
            </a>
          )}
        </section>
      ) : isExpired ? (
        /* Expired */
        <section className="elevated-card p-8 lg:p-10 flex flex-col items-center gap-5 text-center">
          <div className="h-16 w-16 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
            <AlertTriangle className="h-8 w-8 text-destructive" />
          </div>
          <div>
            <p className="font-display text-xl font-bold text-foreground tracking-tight">
              Prazo encerrado
            </p>
            <p className="text-sm text-muted-foreground mt-1.5 max-w-sm">
              O prazo para envio desta redação já expirou. Procure seu professor caso precise de uma extensão.
            </p>
          </div>
        </section>
      ) : (
        /* Upload area */
        <section className="elevated-card p-6 lg:p-7 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/15 flex items-center justify-center">
                <FileUp className="h-4 w-4 text-primary" />
              </div>
              <div>
                <p className="font-display text-base font-semibold text-foreground tracking-tight">
                  Enviar redação
                </p>
                <p className="text-[11px] text-muted-foreground">
                  PDF, PNG ou JPEG · até 15 MB
                </p>
              </div>
            </div>
          </div>

          {/* Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed py-14 px-6 cursor-pointer transition-all duration-200",
              dragOver
                ? "border-primary bg-primary/5 scale-[1.005]"
                : file
                ? "border-success/40 bg-success/5"
                : "border-border hover:border-primary/40 hover:bg-primary/[0.02]"
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelect(f);
              }}
              className="hidden"
            />

            {file ? (
              <div className="flex flex-col items-center gap-4">
                {preview ? (
                  <div className="relative w-48 h-48 rounded-2xl overflow-hidden border border-border shadow-sm">
                    <img
                      src={preview}
                      alt="Preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/10 border border-primary/15">
                    <FileText className="h-9 w-9 text-primary" />
                  </div>
                )}

                <div className="text-center">
                  <p className="text-sm font-semibold text-foreground truncate max-w-xs">
                    {file.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                    {formatFileSize(file.size)}
                  </p>
                </div>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setFile(null);
                    setPreview(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-destructive transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                  Remover arquivo
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/15">
                  <Upload className="h-7 w-7 text-primary" />
                </div>
                <div className="text-center">
                  <p className="font-display text-base font-semibold text-foreground tracking-tight">
                    Arraste o arquivo aqui
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    ou clique para selecionar do seu computador
                  </p>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground ring-1 ring-inset ring-border">
                    <FileText className="h-3 w-3" />
                    PDF
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground ring-1 ring-inset ring-border">
                    <Image className="h-3 w-3" />
                    PNG
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground ring-1 ring-inset ring-border">
                    <Image className="h-3 w-3" />
                    JPEG
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Submit button */}
          <button
            onClick={handleSubmit}
            disabled={!file || uploading}
            className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-[0.98] transition-all duration-150 disabled:opacity-40 disabled:pointer-events-none"
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Enviando...
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                Enviar Redação
              </>
            )}
          </button>
        </section>
      )}
    </div>
  );
}
