/**
 * Escala de cor de desempenho (RAG) compartilhada pelo mapa de calor, pela
 * análise de itens e pelo strip por questão da página do aluno — para que a
 * mesma cor signifique sempre a mesma coisa.
 *
 * Regras (skill dataviz): a cor é sempre reforçada por número/rótulo (nunca
 * cor sozinha); as tintas usam tokens HSL do tema, então adaptam a light/dark;
 * a célula crítica recebe preenchimento forte + texto branco para saltar aos
 * olhos, as demais usam tinta leve com o texto padrão (alto contraste em ambos
 * os temas).
 */
export interface PerfFill {
  /** background inline (token HSL com alpha). */
  bg: string;
  /** cor do texto sobre a célula. */
  fg: string;
}

/** Cor da célula do heatmap a partir do % de acerto (0–1). */
export function perfCell(pct: number): PerfFill {
  if (pct >= 0.85) return { bg: "hsl(var(--success) / 0.55)", fg: "hsl(var(--foreground))" };
  if (pct >= 0.7) return { bg: "hsl(var(--success) / 0.3)", fg: "hsl(var(--foreground))" };
  if (pct >= 0.55) return { bg: "hsl(var(--warning) / 0.42)", fg: "hsl(var(--foreground))" };
  if (pct >= 0.4) return { bg: "hsl(var(--destructive) / 0.32)", fg: "hsl(var(--foreground))" };
  return { bg: "hsl(var(--destructive) / 0.78)", fg: "#ffffff" };
}

/** Cor sólida de barra (RAG) a partir do % (0–1) — para gráficos de barras. */
export function perfBar(pct: number): string {
  if (pct >= 0.85) return "hsl(var(--success))";
  if (pct >= 0.7) return "hsl(var(--success) / 0.82)";
  if (pct >= 0.55) return "hsl(var(--warning))";
  if (pct >= 0.4) return "hsl(var(--destructive) / 0.85)";
  return "hsl(var(--destructive))";
}
