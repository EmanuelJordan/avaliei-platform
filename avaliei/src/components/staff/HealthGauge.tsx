import { useEffect, useRef, useState } from "react";
import { IconTile, type DuoGlyphName, type DuoTone } from "@/components/staff/DuoIcon";

interface HealthGaugeProps {
  score: string; // já formatado, ex. "6.8"
  totalClasses: number;
  totalStudents: number;
  classesInAlert: number;
  studentsAtRisk: number;
  pendingCount: number;
  schoolName?: string;
}

// Anel cheio (360°), grosso, ponta arredondada — começa no topo.
const CX = 90;
const CY = 90;
const R = 72;
const SW = 16;
const C = 2 * Math.PI * R;

/** Conta de 0 até `target` (1 casa) respeitando prefers-reduced-motion. */
function useCountUp(target: number, ms = 900) {
  const [val, setVal] = useState(target);
  const raf = useRef<number>();
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setVal(target);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(target * eased);
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => raf.current && cancelAnimationFrame(raf.current);
  }, [target, ms]);
  return val;
}

/**
 * Bloco-herói ("cockpit") do Índice de Saúde Acadêmica: um bloco azul profundo
 * com anel grosso (cor por faixa: vermelho < 5 · amarelo 5–7 · verde ≥ 7),
 * número gigante em Baloo 2, uma frase-de-estado que fala com o coordenador e
 * três tiles de atenção. É a peça que ancora a página.
 */
export default function HealthGauge({
  score,
  totalClasses,
  totalStudents,
  classesInAlert,
  studentsAtRisk,
  pendingCount,
  schoolName,
}: HealthGaugeProps) {
  const v = Math.max(0, Math.min(10, parseFloat(score.replace(",", ".")) || 0));
  const zone: DuoTone = v < 5 ? "destructive" : v < 7 ? "warning" : "success";
  const zoneVar = `hsl(var(--${zone}))`;
  const animated = useCountUp(v);
  const frac = animated / 10;

  const headline =
    classesInAlert > 0
      ? `${classesInAlert} ${classesInAlert === 1 ? "turma precisa" : "turmas precisam"} de você`
      : studentsAtRisk > 0
        ? `${studentsAtRisk} alunos pedem atenção`
        : "Tudo no azul por aqui";

  return (
    <section className="duo-hero p-6 md:p-7 flex flex-col md:flex-row items-center gap-6 md:gap-8">
      {/* Anel + número */}
      <div className="relative shrink-0" style={{ width: 180, height: 180 }}>
        <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
          <circle cx={CX} cy={CY} r={R} fill="none" stroke="rgba(255,255,255,0.20)" strokeWidth={SW} />
          <circle
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={zoneVar}
            strokeWidth={SW}
            strokeLinecap="round"
            strokeDasharray={`${frac * C} ${C}`}
            style={{ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.18))" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display font-extrabold tabular-nums leading-none text-white text-[3.25rem]">
            {animated.toFixed(1)}
          </span>
          <span className="text-xs font-extrabold uppercase tracking-wider text-white/70 mt-1">de 10</span>
        </div>
      </div>

      {/* Texto + tiles */}
      <div className="flex-1 w-full min-w-0 text-center md:text-left">
        {schoolName && (
          <p className="text-sm font-extrabold uppercase tracking-wider text-white/60">{schoolName}</p>
        )}
        <h1 className="font-display text-2xl md:text-[1.75rem] font-extrabold text-white leading-tight mt-0.5">
          {headline}
        </h1>
        <p className="text-sm font-bold text-white/75 mt-1.5">
          <span className="tabular-nums">{totalClasses}</span> turmas
          <span className="mx-2 text-white/35">·</span>
          <span className="tabular-nums">{totalStudents}</span> alunos
          <span className="mx-2 text-white/35">·</span>
          índice de saúde
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-4">
          <HeroStat glyph="books" tone="destructive" value={classesInAlert} label="turmas em alerta" />
          <HeroStat glyph="cap" tone="duo-orange" value={studentsAtRisk} label="alunos em risco" />
          <HeroStat glyph="clock" tone="duo-purple" value={pendingCount} label="correções pendentes" />
        </div>
      </div>
    </section>
  );
}

function HeroStat({
  glyph,
  tone,
  value,
  label,
}: {
  glyph: DuoGlyphName;
  tone: DuoTone;
  value: number;
  label: string;
}) {
  return (
    <div className="duo-hero-tile flex items-center gap-3 px-3.5 py-2.5">
      <IconTile glyph={glyph} tone={tone} size={38} />
      <div className="leading-none text-left min-w-0">
        <div className="font-display text-2xl font-extrabold text-white tabular-nums">{value}</div>
        <div className="text-[11px] font-bold text-white/70 mt-1 leading-tight">{label}</div>
      </div>
    </div>
  );
}
