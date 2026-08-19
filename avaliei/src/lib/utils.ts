import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formata uma nota/média para exibição: no máximo 2 casas decimais, sem zeros à
 * direita e sem artefatos de ponto flutuante (ex.: 3.9999999999999996 → "4",
 * 4.3 → "4.3", 4.75 → "4.75"). Retorna "—" para valores nulos.
 */
export function fmtNota(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  // toFixed(2) e remove zeros à direita (e o ponto, se sobrar).
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

/**
 * Nome curto do aluno: primeiro nome + sobrenome (primeiro token + último token).
 * "Ana Beatriz Lima" → "Ana Lima"; "Bruno Carvalho" → "Bruno Carvalho";
 * "Madonna" → "Madonna". Colapsa espaços; seguro para vazio/nulo.
 */
export function nomeCurto(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1]}`;
}
