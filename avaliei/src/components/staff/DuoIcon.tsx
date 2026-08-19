import { cn } from "@/lib/utils";

/**
 * Glifos ilustrados "à mão" da Coordenação — silhuetas cheias e arredondadas
 * (não ícones de biblioteca), brancas, para viverem dentro de um IconTile
 * colorido. Alguns são duotone: a parte "vazada" é pintada com a própria cor
 * do tile (`accent`), criando o furo. viewBox 24×24.
 */
export type DuoGlyphName =
  | "books"
  | "cap"
  | "clock"
  | "bars"
  | "trend"
  | "trophy"
  | "alert"
  | "book";

/** Token de cor (sem o prefixo --). Vira hsl(var(--token)). "neutral" = cinza. */
export type DuoTone =
  | "primary"
  | "success"
  | "warning"
  | "destructive"
  | "accent"
  | "duo-orange"
  | "duo-purple"
  | "neutral";

/** Resolve o token de cor num valor hsl() (neutral usa o cinza de texto). */
export function toneColor(tone: DuoTone): string {
  return tone === "neutral" ? "hsl(var(--muted-foreground))" : `hsl(var(--${tone}))`;
}

function Glyph({ name, accent }: { name: DuoGlyphName; accent: string }) {
  const base = { fill: "currentColor" as const };
  switch (name) {
    case "books":
      return (
        <>
          <rect x="3.5" y="14.4" width="17" height="4.3" rx="1.6" {...base} />
          <rect x="4.8" y="9.6" width="14.4" height="4.3" rx="1.6" {...base} />
          <rect x="6" y="4.8" width="12" height="4.3" rx="1.6" {...base} />
        </>
      );
    case "cap":
      return (
        <>
          <path d="M12 3.4 22.4 8.2 12 13 1.6 8.2z" {...base} />
          <path d="M6.9 11.1v2.7c0 1.8 10.2 1.8 10.2 0v-2.7L12 13.4z" {...base} />
          <path d="M20.9 9v3.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" fill="none" />
          <circle cx="20.9" cy="13.2" r="1" {...base} />
        </>
      );
    case "clock":
      return (
        <>
          <circle cx="12" cy="12" r="9" {...base} />
          <circle cx="12" cy="12" r="7.1" fill={accent} />
          <path
            d="M12 12V7.5M12 12l3.5 2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="12" cy="12" r="1.15" {...base} />
        </>
      );
    case "bars":
      return (
        <>
          <rect x="3.8" y="12.4" width="4" height="7.8" rx="1.6" {...base} />
          <rect x="10" y="8.4" width="4" height="11.8" rx="1.6" {...base} />
          <rect x="16.2" y="4.7" width="4" height="15.5" rx="1.6" {...base} />
        </>
      );
    case "trend":
      return (
        <>
          <path
            d="M3.2 15.4 9 10.5l3.4 2.7L21 5.2"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M15.6 5.2H21v5.4"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </>
      );
    case "trophy":
      return (
        <>
          <path d="M7 4h10v4.3c0 3-2.2 5.1-5 5.1s-5-2.1-5-5.1z" {...base} />
          <path
            d="M7 5.4H5.1c-.9 0-1.6.7-1.6 1.6 0 1.7 1.3 3 3 3.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M17 5.4h1.9c.9 0 1.6.7 1.6 1.6 0 1.7-1.3 3-3 3.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <rect x="11" y="13" width="2" height="3.2" {...base} />
          <path d="M8 19.6c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2v.4H8z" {...base} />
        </>
      );
    case "alert":
      return (
        <>
          <path
            d="M12 3.4c.8 0 1.5.4 1.9 1.1l7.5 13c.9 1.6-.2 3.5-2 3.5H4.6c-1.8 0-2.9-1.9-2-3.5l7.5-13c.4-.7 1.1-1.1 1.9-1.1z"
            {...base}
          />
          <rect x="10.9" y="8.4" width="2.2" height="6.1" rx="1.1" fill={accent} />
          <circle cx="12" cy="17.3" r="1.35" fill={accent} />
        </>
      );
    case "book":
      return (
        <>
          <path
            d="M12 6.2C10 4.8 6.4 4.8 4.2 6v12c2.2-1.2 5.8-1.2 7.8.2 2-1.4 5.6-1.4 7.8-.2V6c-2.2-1.2-5.8-1.2-7.8.2z"
            {...base}
          />
          <path d="M12 6.4v11.8" stroke={accent} strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </>
      );
  }
}

interface IconTileProps {
  glyph: DuoGlyphName;
  tone: DuoTone;
  /** lado do tile em px (default 44) */
  size?: number;
  className?: string;
}

/** Quadradinho colorido "candy" com o glifo branco ilustrado no centro. */
export function IconTile({ glyph, tone, size = 44, className }: IconTileProps) {
  const color = toneColor(tone);
  const g = Math.round(size * 0.56);
  return (
    <span
      className={cn("duo-tile", className)}
      style={{ width: size, height: size, backgroundColor: color }}
      aria-hidden="true"
    >
      <svg width={g} height={g} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <Glyph name={glyph} accent={color} />
      </svg>
    </span>
  );
}
