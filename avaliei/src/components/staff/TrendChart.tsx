import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip, ReferenceLine } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { StaffTrendPoint } from "@/types/staff";

interface TrendChartProps {
  data: StaffTrendPoint[];
  loading?: boolean;
  /** altura reduzida para caber em meia-coluna do cabeçalho */
  compact?: boolean;
}

/**
 * Tendência da média da escola ao longo do período — uma série, linha de 2px,
 * com a linha do mínimo (6,0) como referência. Mesma pegada editorial do
 * DistributionChart (grid sutilíssimo, tooltip custom, cor via tokens HSL).
 */
export default function TrendChart({ data, loading, compact }: TrendChartProps) {
  if (loading) return <Skeleton className={compact ? "h-32 w-full" : "h-48 w-full"} />;

  if (!data?.length) {
    return (
      <p className={cn("text-sm text-muted-foreground text-center italic", compact ? "py-8" : "py-12")}>
        Sem histórico suficiente para traçar a tendência.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={compact ? 150 : 220}>
      <LineChart data={data} margin={{ top: 14, right: 12, bottom: 0, left: 4 }}>
        <CartesianGrid strokeDasharray="2 4" strokeOpacity={0.12} stroke="hsl(var(--foreground))" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
          tickLine={false}
        />
        <YAxis
          domain={[0, 10]}
          ticks={[0, 2, 4, 6, 8, 10]}
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={false}
          tickLine={false}
          width={30}
        />
        <ReferenceLine
          y={6}
          stroke="hsl(var(--destructive))"
          strokeOpacity={0.45}
          strokeDasharray="4 4"
          label={{ value: "mín 6.0", position: "insideBottomRight", fontSize: 10, fill: "hsl(var(--destructive))", opacity: 0.7 }}
        />
        <Tooltip cursor={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }} content={<TrendTooltip />} />
        <Line
          type="monotone"
          dataKey="media"
          stroke="hsl(var(--primary))"
          strokeWidth={3}
          dot={{ r: 5, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2.5 }}
          activeDot={{ r: 7, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2.5 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function TrendTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload || !payload.length) return null;
  const value = payload[0]?.value ?? 0;
  return (
    <div className="bg-card border border-foreground/15 rounded-md shadow-lg px-3.5 py-2.5">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </p>
      <p className="font-display text-base font-bold tabular-nums text-foreground mt-0.5">
        {value.toFixed(1)} <span className="text-xs font-medium text-muted-foreground">média</span>
      </p>
    </div>
  );
}
