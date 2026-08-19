import { PieChart, Pie, Cell, ResponsiveContainer } from "recharts";

interface ApprovalDonutProps {
  aprovados: number;
  total: number;
  /** nota de corte usada (só para o rótulo). */
  corte?: number;
}

/**
 * Rosca de aprovação — a única "pizza" do dashboard, no único uso que a boa
 * prática aprova: duas fatias que somam o todo (aprovados × abaixo da média),
 * com o número no centro e legenda rotulada (nunca cor sozinha).
 */
export default function ApprovalDonut({ aprovados, total, corte = 6 }: ApprovalDonutProps) {
  const abaixo = Math.max(0, total - aprovados);
  const pct = total > 0 ? Math.round((aprovados / total) * 100) : 0;
  const data = [
    { key: "aprovados", value: aprovados, color: "hsl(var(--success))" },
    { key: "abaixo", value: abaixo, color: "hsl(var(--destructive))" },
  ];

  if (total === 0) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        Sem notas finais nesta seleção.
      </p>
    );
  }

  return (
    <div className="flex items-center gap-5">
      <div className="relative h-[150px] w-[150px] flex-shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="key"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={72}
              startAngle={90}
              endAngle={-270}
              paddingAngle={2}
              stroke="hsl(var(--card))"
              strokeWidth={2}
              animationDuration={700}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={d.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="font-display text-2xl font-bold text-foreground tabular-nums leading-none">{pct}%</span>
          <span className="text-[10px] text-muted-foreground uppercase tracking-wide mt-0.5">aprovados</span>
        </div>
      </div>

      <div className="space-y-2.5 min-w-0">
        <LegendRow color="hsl(var(--success))" label={`Aprovados (≥ ${corte})`} value={aprovados} total={total} />
        <LegendRow color="hsl(var(--destructive))" label={`Abaixo da média`} value={abaixo} total={total} />
      </div>
    </div>
  );
}

function LegendRow({ color, label, value, total }: { color: string; label: string; value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="h-3 w-3 rounded-sm flex-shrink-0" style={{ backgroundColor: color }} />
      <span className="text-sm text-foreground">{label}</span>
      <span className="text-sm font-semibold text-muted-foreground tabular-nums ml-auto pl-3">
        {value} <span className="text-xs font-normal text-muted-foreground/70">({pct}%)</span>
      </span>
    </div>
  );
}
