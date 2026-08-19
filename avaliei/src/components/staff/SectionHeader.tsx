import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  number: string;
  eyebrow: string;
  title: string;
  kicker?: string;
  className?: string;
}

/**
 * Editorial section header — numbered, with eyebrow label, display title,
 * and optional italic kicker. Inspired by magazine layouts (FT, Monocle).
 * Used across the staff dashboard and profile page to create a cohesive
 * narrative structure (00 → 01 → 02 → 03).
 */
export default function SectionHeader({
  number,
  eyebrow,
  title,
  kicker,
  className,
}: SectionHeaderProps) {
  return (
    <header className={cn("space-y-3", className)}>
      <div className="staff-rule" />
      <p className="staff-editorial-eyebrow">
        <span className="text-foreground/70">{number}</span>
        <span className="mx-2 text-muted-foreground/40">—</span>
        <span>{eyebrow}</span>
      </p>
      <h2 className="staff-section-title">{title}</h2>
      {kicker && <p className="staff-kicker max-w-2xl">{kicker}</p>}
    </header>
  );
}
