import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, PolarRadiusAxis } from "recharts";
import { getSubjectColor } from "@/lib/subjectColors";

interface RadarDatum {
  subject: string;
  value: number; // 0–10
}

/** Rótulos de disciplina longos → forma curta cabível no eixo. */
const SHORT_LABEL: Record<string, string> = {
  "Língua Portuguesa": "Português",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ColoredTick({ payload, x, y, textAnchor }: any) {
  const name: string = payload?.value ?? "";
  return (
    <text
      x={x}
      y={y}
      textAnchor={textAnchor}
      fill={getSubjectColor(name)}
      fontSize={11}
      fontWeight={600}
      fontFamily="DM Sans"
      dominantBaseline="central"
    >
      {SHORT_LABEL[name] ?? name}
    </text>
  );
}

/**
 * Perfil do aluno por DISCIPLINA — uma única série (só o aluno), cada eixo na
 * cor da matéria. A forma do polígono mostra num relance quais disciplinas
 * combinam mais com o perfil. Escala 0–10.
 */
export default function SubjectRadar({ data }: { data: RadarDatum[] }) {
  if (data.length < 3) {
    return (
      <p className="py-12 text-center text-sm italic text-muted-foreground">
        O perfil por disciplina aparece com pelo menos três disciplinas avaliadas.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={300}>
      <RadarChart cx="50%" cy="50%" outerRadius="72%" data={data}>
        <PolarGrid stroke="hsl(var(--border))" />
        <PolarAngleAxis dataKey="subject" tick={<ColoredTick />} />
        <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} />
        <Radar
          name="Aluno"
          dataKey="value"
          stroke="hsl(var(--primary))"
          fill="hsl(var(--primary))"
          fillOpacity={0.2}
          strokeWidth={2}
          dot={{ r: 3, fill: "hsl(var(--primary))", stroke: "hsl(var(--card))", strokeWidth: 1.5 }}
        />
      </RadarChart>
    </ResponsiveContainer>
  );
}
