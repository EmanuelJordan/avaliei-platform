import { useId } from "react";
import { cn } from "@/lib/utils";

interface AvalieiLogoProps {
  /** "mark" = só o símbolo; "full" = símbolo + wordmark "Avaliei". */
  variant?: "mark" | "full";
  /** Lado do símbolo em px (o wordmark escala junto). */
  size?: number;
  className?: string;
}

/**
 * Marca do Avaliei: um traço de correção ("check") em gradiente multicolor —
 * as cores das disciplinas — sobre um quadrado branco limpo. O contêiner
 * branco garante contraste tanto no fundo claro quanto na sidebar escura.
 */
export default function AvalieiLogo({ variant = "mark", size = 36, className }: AvalieiLogoProps) {
  const gradientId = useId();

  const mark = (
    <span
      className="inline-flex items-center justify-center rounded-[28%] bg-white shadow-sm ring-1 ring-black/[0.06]"
      style={{ height: size, width: size }}
    >
      <svg
        viewBox="0 0 48 48"
        style={{ height: size * 0.62, width: size * 0.62 }}
        fill="none"
        role="img"
        aria-label="Avaliei"
      >
        <defs>
          <linearGradient id={gradientId} x1="11" y1="35" x2="37" y2="13" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#7C3AED" />
            <stop offset="0.35" stopColor="#3B82F6" />
            <stop offset="0.65" stopColor="#0891B2" />
            <stop offset="1" stopColor="#16A34A" />
          </linearGradient>
        </defs>
        <path
          d="M9 26.5 L20 37 L39 11"
          stroke={`url(#${gradientId})`}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );

  if (variant === "mark") {
    return <span className={cn("inline-flex", className)}>{mark}</span>;
  }

  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      {mark}
      <span
        className="font-display font-bold text-foreground leading-none tracking-tight"
        style={{ fontSize: size * 0.55 }}
      >
        Avaliei
      </span>
    </span>
  );
}
