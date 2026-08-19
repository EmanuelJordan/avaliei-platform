import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Cell, CartesianGrid, Tooltip } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";

interface DistributionChartProps {
  data: { range: string; count: number }[];
  loading?: boolean;
}

const BAR_GRADIENTS = [
  { id: "bar-grad-0", from: "hsl(var(--destructive))", to: "hsl(var(--destructive) / 0.55)" },
  { id: "bar-grad-1", from: "hsl(var(--destructive))", to: "hsl(var(--destructive) / 0.55)" },
  { id: "bar-grad-2", from: "hsl(var(--warning))", to: "hsl(var(--warning) / 0.55)" },
  { id: "bar-grad-3", from: "hsl(var(--success))", to: "hsl(var(--success) / 0.55)" },
  { id: "bar-grad-4", from: "hsl(var(--success))", to: "hsl(var(--success) / 0.55)" },
];

/**
 * Distribution histogram (5 buckets) com tratamento editorial:
 * gradients verticais por bucket, tooltip custom, grid horizontal sutilíssimo.
 */
export default function DistributionChart({ data, loading }: DistributionChartProps) {
  if (loading) {
    return <Skeleton className="h-48 w-full" />;
  }

  const hasData = data?.some((d) => d.count > 0);
  if (!hasData) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        Sem dados no período selecionado.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 20, right: 4, bottom: 0, left: 4 }}>
        <defs>
          {BAR_GRADIENTS.map((g) => (
            <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={g.from} stopOpacity={0.95} />
              <stop offset="100%" stopColor={g.to} stopOpacity={0.7} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid
          strokeDasharray="2 4"
          strokeOpacity={0.12}
          stroke="hsl(var(--foreground))"
          vertical={false}
        />
        <XAxis
          dataKey="range"
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
          width={36}
        />
        <Tooltip
          cursor={{ fill: "hsl(var(--foreground) / 0.04)" }}
          content={<CustomTooltip />}
        />
        <Bar dataKey="count" radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {data.map((_, idx) => (
            <Cell key={idx} fill={`url(#${BAR_GRADIENTS[idx]?.id ?? "bar-grad-0"})`} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload || !payload.length) return null;
  const value = payload[0]?.value ?? 0;
  return (
    <div className="bg-card border border-foreground/15 rounded-md shadow-lg px-3.5 py-2.5">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Faixa {label}
      </p>
      <p className="font-display text-base font-bold tabular-nums text-foreground mt-0.5">
        {value} <span className="text-xs font-medium text-muted-foreground">alunos</span>
      </p>
    </div>
  );
}
