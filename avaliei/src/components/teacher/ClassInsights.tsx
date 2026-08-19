/**
 * Insights da turma — hook de dados + peças de apresentação.
 *
 * Extraído do antigo `InsightsPanel` (que empilhava tudo numa coluna) para que o
 * `ClassDashboard` componha cada bloco na grade do novo layout. O hook cuida da
 * query (com poll enquanto `gerando`), da seleção de escopo e do Regenerar.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { getClassInsights, getApplicationTitles } from "@/services/queries";
import { isPreviewMock } from "@/data/previewMock";
import type { ClassInsightRow, InsightErroRecorrente, InsightJson } from "@/types/insights";
import {
  RefreshCw, Loader2, AlertTriangle, Lightbulb, ThumbsUp, Repeat2, Info,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";
const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";

const SEVERIDADE = {
  alta: { label: "Alta", cls: "bg-destructive/10 text-destructive border-destructive/20" },
  media: { label: "Média", cls: "bg-warning/10 text-warning border-warning/20" },
  baixa: { label: "Baixa", cls: "bg-muted text-muted-foreground border-border" },
} as const;

const TENDENCIA = {
  piorando: { label: "piorando", cls: "text-destructive" },
  estavel: { label: "estável", cls: "text-muted-foreground" },
  melhorando: { label: "melhorando", cls: "text-success" },
} as const;

export function fmtDataHora(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

// ── Hook de dados ─────────────────────────────────────────────────────────────
export function useClassInsights(classId: string, subjectId?: string) {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const insightsKey = ["classInsights", classId, subjectId ?? "all"];
  const { data: rows, isLoading } = useQuery({
    queryKey: insightsKey,
    queryFn: () => getClassInsights(classId, subjectId),
    staleTime: 0,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((r) => r.status === "gerando") ? 10_000 : false,
  });

  const avaliacoes = useMemo(
    () => (rows ?? []).filter((r) => r.scope === "avaliacao" && r.exam_application_id),
    [rows],
  );
  const consolidado = useMemo(() => (rows ?? []).find((r) => r.scope === "turma") ?? null, [rows]);

  const { data: titles } = useQuery({
    queryKey: ["insightTitles", avaliacoes.map((a) => a.exam_application_id).join(",")],
    queryFn: () => getApplicationTitles(avaliacoes.map((a) => a.exam_application_id!) as string[]),
    enabled: avaliacoes.length > 0,
  });

  const effectiveKey = selectedKey ?? (consolidado ? "turma" : avaliacoes[0]?.exam_application_id ?? null);
  const selected: ClassInsightRow | null =
    effectiveKey === "turma"
      ? consolidado
      : avaliacoes.find((a) => a.exam_application_id === effectiveKey) ?? null;

  const regenerate = async () => {
    if (!selected) return;
    if (isPreviewMock()) {
      toast.info("Modo demonstração: regeneração desativada (dados de exemplo).");
      return;
    }
    setRegenerating(true);
    try {
      const url = selected.scope === "turma"
        ? `${API_BASE}/classes/${classId}/insights/regenerate`
        : `${API_BASE}/exam-applications/${selected.exam_application_id}/insights/regenerate`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "ngrok-skip-browser-warning": "true",
          ...(API_KEY ? { "X-API-Key": API_KEY } : {}),
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: selected.scope === "turma" ? JSON.stringify({ subject_id: selected.subject_id }) : undefined,
      });
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      toast.success("Regeneração iniciada. Os insights aparecem em instantes.");
      queryClient.setQueryData<ClassInsightRow[]>(insightsKey, (old) =>
        (old ?? []).map((r) => (r.id === selected.id ? { ...r, status: "gerando" as const } : r)),
      );
      queryClient.invalidateQueries({ queryKey: insightsKey });
    } catch (e: unknown) {
      toast.error("Não foi possível regenerar: " + (e instanceof Error ? e.message : "falha na conexão"));
    } finally {
      setRegenerating(false);
    }
  };

  return {
    rows, isLoading, avaliacoes, consolidado, titles,
    effectiveKey, setSelectedKey, selected, regenerate, regenerating,
  };
}

// ── Peças de apresentação ─────────────────────────────────────────────────────
export function PanelTitle({ icon: Icon, title, subtitle }: {
  icon: React.ElementType; title: string; subtitle?: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted flex-shrink-0">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div>
        <h4 className="text-sm font-display font-semibold text-foreground leading-tight">{title}</h4>
        {subtitle && <p className="text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
}

export function ScopeBar({ consolidado, avaliacoes, titles, effectiveKey, onSelect, selected, onRegenerate, regenerating }: {
  consolidado: ClassInsightRow | null;
  avaliacoes: ClassInsightRow[];
  titles?: Record<string, string>;
  effectiveKey: string | null;
  onSelect: (key: string) => void;
  selected: ClassInsightRow | null;
  onRegenerate: () => void;
  regenerating: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex gap-1.5 flex-wrap">
        {consolidado && (
          <ScopePill active={effectiveKey === "turma"} label="Consolidado da turma" status={consolidado.status} onClick={() => onSelect("turma")} />
        )}
        {avaliacoes.map((a) => (
          <ScopePill
            key={a.exam_application_id!}
            active={effectiveKey === a.exam_application_id}
            label={titles?.[a.exam_application_id!] ?? "Prova"}
            status={a.status}
            parcial={a.parcial}
            onClick={() => onSelect(a.exam_application_id!)}
          />
        ))}
      </div>
      {selected && (
        <Button variant="outline" size="sm" onClick={onRegenerate} disabled={regenerating}>
          {regenerating || selected.status === "gerando"
            ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
          Regenerar
        </Button>
      )}
    </div>
  );
}

function ScopePill({ active, label, status, parcial, onClick }: {
  active: boolean; label: string; status: ClassInsightRow["status"]; parcial?: boolean; onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/10 text-primary"
          : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/20",
      )}
    >
      {status === "gerando" && <Loader2 className="h-3 w-3 animate-spin" />}
      {status === "erro" && <AlertTriangle className="h-3 w-3 text-destructive" />}
      {label}
      {parcial && status === "pronto" && <span className="h-1.5 w-1.5 rounded-full bg-warning" title="Insight parcial" />}
    </button>
  );
}

export function ErrosRecorrentes({ erros }: { erros: InsightErroRecorrente[] }) {
  if (erros.length === 0) return null;
  return (
    <div className="space-y-3">
      {erros.map((erro, i) => <ErroRecorrenteItem key={erro.titulo + i} erro={erro} />)}
    </div>
  );
}

function ErroRecorrenteItem({ erro }: { erro: InsightErroRecorrente }) {
  const sev = SEVERIDADE[erro.severidade] ?? SEVERIDADE.media;
  const alunos = erro.alunos_afetados ?? [];
  const questoes = erro.questoes ?? [];
  const exemplos = erro.exemplos_pareceres ?? [];
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-sm font-semibold text-foreground">{erro.titulo}</p>
        <span className={cn("inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border", sev.cls)}>
          <AlertTriangle className="h-2.5 w-2.5" /> {sev.label}
        </span>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {erro.frequencia}× nos pareceres
          {alunos.length > 0 && <> · {alunos.length} aluno{alunos.length > 1 ? "s" : ""}</>}
        </span>
        {questoes.length > 0 && (
          <span className="flex gap-1">
            {questoes.map((q) => (
              <span key={q} className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{q}</span>
            ))}
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed mt-1.5">{erro.descricao}</p>
      {exemplos.length > 0 && (
        <blockquote className="mt-2 border-l-2 border-primary/30 pl-3 text-[13px] italic text-muted-foreground">
          "{exemplos[0]}"
        </blockquote>
      )}
    </div>
  );
}

export function ErrosPersistentes({ insight }: { insight: InsightJson }) {
  const itens = insight.erros_persistentes ?? [];
  if (itens.length === 0) return null;
  return (
    <div className="elevated-card p-5">
      <PanelTitle icon={Repeat2} title="Erros persistentes" subtitle="Aparecem em mais de uma avaliação" />
      <div className="divide-y divide-border mt-3">
        {itens.map((e, i) => (
          <div key={e.titulo + i} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="text-sm font-semibold text-foreground">{e.titulo}</p>
              <p className="text-xs text-muted-foreground">{(e.avaliacoes ?? []).join(" · ")}</p>
            </div>
            <span className={cn("text-xs font-semibold", TENDENCIA[e.tendencia]?.cls ?? "text-muted-foreground")}>
              {TENDENCIA[e.tendencia]?.label ?? e.tendencia}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Recomendacoes({ insight }: { insight: InsightJson }) {
  if (insight.recomendacoes.length === 0) return null;
  return (
    <ol className="space-y-3">
      {insight.recomendacoes.map((rec, i) => {
        const porque = rec.porque
          ?? ((rec.erros_relacionados ?? []).length ? `Relacionado a: ${rec.erros_relacionados.join(", ")}.` : null);
        return (
          <li key={rec.titulo + i} className="flex gap-3">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-bold flex-shrink-0 mt-0.5">
              {i + 1}
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">{rec.titulo}</p>
              <p className="text-sm text-muted-foreground leading-relaxed">{rec.descricao}</p>
              {porque && (
                <p className="text-[13px] text-muted-foreground leading-relaxed mt-1.5 flex gap-1.5 rounded-lg bg-primary/5 border border-primary/10 px-2.5 py-1.5">
                  <Info className="h-3.5 w-3.5 text-primary/70 flex-shrink-0 mt-0.5" />
                  <span><span className="font-semibold text-foreground/80">Por quê: </span>{porque}</span>
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function DestaquesPositivos({ insight }: { insight: InsightJson }) {
  if (insight.destaques_positivos.length === 0) return null;
  return (
    <div className="elevated-card p-5">
      <PanelTitle icon={ThumbsUp} title="Destaques positivos" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
        {insight.destaques_positivos.map((d, i) => (
          <div key={d.titulo + i} className="rounded-lg border border-success/20 bg-success/5 p-3">
            <p className="text-sm font-semibold text-foreground">{d.titulo}</p>
            <p className="text-sm text-muted-foreground leading-relaxed">{d.descricao}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
