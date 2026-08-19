import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip } from "recharts";
import type { InsightMetricas } from "@/types/insights";

interface QuestionPerformanceChartProps {
  data: InsightMetricas["desempenho_por_questao"];
}

/**
 * Desempenho por questão (% médio de acerto). Série única em um só matiz
 * (primary) — a criticidade é apontada na lista de erros, não na cor da barra.
 */
export default function QuestionPerformanceChart({ data }: QuestionPerformanceChartProps) {
  const chartData = data.map((q) => ({
    // `q.questao` já vem rotulado ("Q3") — não prefixar de novo (evita "QQ3").
    questao: q.questao,
    pct: Math.round(q.pct_medio * 100),
    tipo: q.tipo_questao === "multipla_escolha" ? "Objetiva" : "Discursiva",
    nota_media: q.nota_media,
    valor_maximo: q.valor_maximo,
  }));

  if (chartData.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        Sem questões corrigidas ainda.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={chartData} margin={{ top: 8, right: 0, bottom: 0, left: -20 }}>
        <CartesianGrid
          strokeDasharray="2 4"
          strokeOpacity={0.12}
          stroke="hsl(var(--foreground))"
          vertical={false}
        />
        <XAxis
          dataKey="questao"
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
          tickLine={false}
        />
        <YAxis
          domain={[0, 100]}
          tickFormatter={(v) => `${v}%`}
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={false}
          tickLine={false}
          width={40}
        />
        <Tooltip cursor={{ fill: "hsl(var(--foreground) / 0.04)" }} content={<QTooltip />} />
        <Bar
          dataKey="pct"
          fill="hsl(var(--primary) / 0.85)"
          radius={[6, 6, 0, 0]}
          animationDuration={700}
          animationEasing="ease-out"
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function QTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: { value: number; payload: { tipo: string; nota_media: number; valor_maximo: number } }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="bg-card border border-foreground/15 rounded-md shadow-lg px-3.5 py-2.5">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {label} · {p.payload.tipo}
      </p>
      <p className="font-display text-base font-bold tabular-nums text-foreground mt-0.5">
        {p.value}%{" "}
        <span className="text-xs font-medium text-muted-foreground">
          de acerto médio ({p.payload.nota_media}/{p.payload.valor_maximo} pts)
        </span>
      </p>
    </div>
  );
}
