import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Legend, PolarRadiusAxis } from "recharts";

interface SkillPoint {
  topic: string;
  aluno: number; // 0–10
  turma: number; // 0–10
}

interface StudentSkillRadarProps {
  data: SkillPoint[];
  /** oculta a série da turma quando não há referência real. */
  showTurma?: boolean;
}

/**
 * Perfil do aluno por tópico contra a média da turma — o gap em cada eixo diz
 * onde reforçar. Duas séries sobrepostas, ambas na escala 0–10.
 */
export default function StudentSkillRadar({ data, showTurma = true }: StudentSkillRadarProps) {
  if (data.length < 3) {
    return (
      <p className="text-sm text-muted-foreground py-12 text-center italic">
        O perfil por tópico aparece com pelo menos três tópicos avaliados.
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={280}>
      <RadarChart cx="50%" cy="50%" outerRadius="70%" data={data}>
        <PolarGrid stroke="hsl(var(--border))" />
        <PolarAngleAxis dataKey="topic" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} />
        <PolarRadiusAxis domain={[0, 10]} tick={false} axisLine={false} />
        {showTurma && (
          <Radar
            name="Turma"
            dataKey="turma"
            stroke="hsl(var(--muted-foreground))"
            fill="hsl(var(--muted-foreground))"
            fillOpacity={0.08}
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />
        )}
        <Radar
          name="Aluno"
          dataKey="aluno"
          stroke="hsl(var(--primary))"
          fill="hsl(var(--primary))"
          fillOpacity={0.22}
          strokeWidth={2}
        />
        <Legend verticalAlign="bottom" height={24} iconType="plainline" wrapperStyle={{ fontSize: 12, fontFamily: "DM Sans" }} />
      </RadarChart>
    </ResponsiveContainer>
  );
}
