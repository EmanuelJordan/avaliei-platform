import type { CSSProperties } from "react";

/** Azul primary atual — cor da Física e fallback para disciplinas sem cor mapeada. */
export const DEFAULT_SUBJECT_COLOR = "#3B82F6";

/**
 * Cor de acento por disciplina (chave normalizada: minúsculas, sem acentos).
 * Amarelo e ciano usam tons escurecidos para manter contraste sobre fundo claro.
 */
const SUBJECT_COLORS: Record<string, string> = {
  "fisica": "#3B82F6", // azul (primary atual)
  "lingua portuguesa": "#EA580C", // laranja
  "literatura": "#8B1E3F", // vinho
  "ingles": "#DC2626", // vermelho
  "espanhol": "#B91C1C", // vermelho (tom distinto do Inglês)
  "matematica": "#7C3AED", // roxo
  "biologia": "#0891B2", // ciano
  "quimica": "#16A34A", // verde
  "historia": "#CA8A04", // amarelo
  "geografia": "#166534", // verde escuro
  "filosofia": "#DB2777", // rosa
  "sociologia": "#B45309", // caramelo
};

function normalize(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Hex da cor de acento da disciplina; azul padrão se desconhecida. */
export function getSubjectColor(name?: string | null): string {
  if (!name) return DEFAULT_SUBJECT_COLOR;
  return SUBJECT_COLORS[normalize(name)] ?? DEFAULT_SUBJECT_COLOR;
}

export interface SubjectAccentStyles {
  hex: string;
  /** Container de ícone: tinta ~10% + ícone na cor cheia. */
  icon: CSSProperties;
  /** Badge/pill: tinta ~8%, texto na cor, borda ~20%. */
  badge: CSSProperties;
  /** Só a borda ~20% (anéis, avatares). */
  ring: CSSProperties;
}

/**
 * Estilos inline prontos nos padrões visuais do app (o Tailwind JIT não gera
 * classes dinâmicas, então acentos por disciplina precisam ser inline).
 */
export function subjectAccentStyles(name?: string | null): SubjectAccentStyles {
  const hex = getSubjectColor(name);
  return {
    hex,
    icon: { backgroundColor: `${hex}1A`, color: hex },
    badge: { backgroundColor: `${hex}14`, color: hex, borderColor: `${hex}33` },
    ring: { borderColor: `${hex}33` },
  };
}

// ── Cards preenchidos (fill sólido na cor da matéria, texto branco) ────────────
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
/** Mistura a cor em direção ao preto por `amount` (0–1). */
function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}
/** Luminância relativa WCAG (0–1). */
function luminance(hex: string): number {
  const srgb = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.4152 * srgb[2];
}
/** Contraste da cor contra o branco. */
function contrastWithWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

export interface SubjectSolidStyles {
  hex: string;
  /** Fundo do card: degradê sutil na cor (escurecida o bastante p/ texto branco). */
  card: CSSProperties;
  /** Chip translúcido branco para o ícone. */
  iconChip: CSSProperties;
}

/**
 * Card PREENCHIDO com a cor da disciplina + texto branco. Cores claras (História,
 * Química…) são escurecidas até o texto branco ter contraste ≥ 4 — mantém a
 * identidade da matéria sem sacrificar legibilidade. Degradê sutil dá profundidade.
 */
export function subjectSolidStyles(name?: string | null): SubjectSolidStyles {
  const hex = getSubjectColor(name);
  let base = hex;
  let guard = 0;
  while (contrastWithWhite(base) < 4 && guard < 16) {
    base = darken(base, 0.06);
    guard++;
  }
  return {
    hex,
    card: {
      backgroundColor: base,
      backgroundImage: `linear-gradient(145deg, ${base} 0%, ${darken(base, 0.2)} 100%)`,
      color: "#ffffff",
      borderColor: "transparent",
    },
    iconChip: { backgroundColor: "rgba(255,255,255,0.18)", color: "#ffffff" },
  };
}
