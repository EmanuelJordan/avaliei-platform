import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip } from "recharts";
import type { InsightJson } from "@/types/insights";

interface EvolutionChartProps {
  data: NonNullable<InsightJson["evolucao"]>;
}

/** Evolução da média da turma por avaliação (linha única, marcadores ≥ 8px). */
export default function EvolutionChart({ data }: EvolutionChartProps) {
  const chartData = data
    .filter((e) => e.media != null)
    .map((e) => ({
      titulo: e.exam_title || "Prova",
      media: e.media as number,
    }));

  if (chartData.length < 2) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        A evolução aparece a partir da segunda avaliação corrigida.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={chartData} margin={{ top: 12, right: 16, bottom: 0, left: -20 }}>
        <CartesianGrid
          strokeDasharray="2 4"
          strokeOpacity={0.12}
          stroke="hsl(var(--foreground))"
          vertical={false}
        />
        <XAxis
          dataKey="titulo"
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={false}
          tickLine={false}
          width={36}
        />
        <Tooltip
          cursor={{ stroke: "hsl(var(--foreground) / 0.15)", strokeDasharray: "3 3" }}
          content={<EvoTooltip />}
        />
        <Line
          type="monotone"
          dataKey="media"
          stroke="hsl(var(--primary))"
          strokeWidth={2}
          dot={{ r: 4, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
          activeDot={{ r: 5 }}
          animationDuration={700}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function EvoTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-foreground/15 rounded-md shadow-lg px-3.5 py-2.5">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </p>
      <p className="font-display text-base font-bold tabular-nums text-foreground mt-0.5">
        {payload[0].value}{" "}
        <span className="text-xs font-medium text-muted-foreground">de média</span>
      </p>
    </div>
  );
}
