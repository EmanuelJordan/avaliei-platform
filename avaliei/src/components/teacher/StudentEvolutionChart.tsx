import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Tooltip, Legend } from "recharts";

interface EvolutionPoint {
  exam_title: string;
  aluno: number | null;
  turma: number | null;
}

interface StudentEvolutionChartProps {
  data: EvolutionPoint[];
}

/**
 * Evolução do aluno × média da turma ao longo das avaliações. Duas séries na
 * mesma escala (0–10), com legenda — a linha da turma é a referência para ler o
 * gap do aluno em cada prova.
 */
export default function StudentEvolutionChart({ data }: StudentEvolutionChartProps) {
  const chartData = data.map((e) => ({
    titulo: e.exam_title.replace(/^Prova \d+ · /, ""),
    aluno: e.aluno,
    turma: e.turma,
  }));

  if (chartData.length < 2) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        A evolução aparece a partir da segunda avaliação.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={chartData} margin={{ top: 12, right: 16, bottom: 0, left: -20 }}>
        <CartesianGrid strokeDasharray="2 4" strokeOpacity={0.12} stroke="hsl(var(--foreground))" vertical={false} />
        <XAxis
          dataKey="titulo"
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={{ stroke: "hsl(var(--foreground))", strokeOpacity: 0.15 }}
          tickLine={false}
        />
        <YAxis
          domain={[0, 10]}
          tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "DM Sans" }}
          axisLine={false}
          tickLine={false}
          width={32}
        />
        <Tooltip cursor={{ stroke: "hsl(var(--foreground) / 0.15)", strokeDasharray: "3 3" }} content={<EvoTooltip />} />
        <Legend
          verticalAlign="top"
          height={28}
          iconType="plainline"
          wrapperStyle={{ fontSize: 12, fontFamily: "DM Sans" }}
        />
        <Line
          type="monotone"
          dataKey="turma"
          name="Turma"
          stroke="hsl(var(--muted-foreground))"
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={{ r: 3, fill: "hsl(var(--muted-foreground))", stroke: "hsl(var(--card))", strokeWidth: 2 }}
          animationDuration={700}
        />
        <Line
          type="monotone"
          dataKey="aluno"
          name="Aluno"
          stroke="hsl(var(--primary))"
          strokeWidth={2.5}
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
  payload?: { name: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-foreground/15 rounded-md shadow-lg px-3.5 py-2.5">
      <p className="font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground mb-1">
        {label}
      </p>
      {payload.map((p) => (
        <p key={p.name} className="text-sm tabular-nums text-foreground flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
          {p.name}: <span className="font-bold">{p.value}</span>
        </p>
      ))}
    </div>
  );
}
