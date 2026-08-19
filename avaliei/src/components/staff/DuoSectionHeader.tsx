import { IconTile, type DuoGlyphName, type DuoTone } from "@/components/staff/DuoIcon";

interface DuoSectionHeaderProps {
  glyph: DuoGlyphName;
  tone: DuoTone;
  title: string;
  kicker?: string;
}

/**
 * Cabeçalho de seção no idioma Duolingo: icon-tile colorido + título chunky
 * (Baloo 2), sem eyebrow em caixa-alta nem numeração editorial. O ícone carrega
 * o assunto da seção; o título fala com o coordenador em voz direta.
 */
export default function DuoSectionHeader({ glyph, tone, title, kicker }: DuoSectionHeaderProps) {
  return (
    <header className="flex items-center gap-3.5">
      <IconTile glyph={glyph} tone={tone} size={46} />
      <div>
        <h2 className="font-display text-xl md:text-2xl font-extrabold tracking-tight text-foreground leading-none">
          {title}
        </h2>
        {kicker && <p className="mt-1 text-sm font-medium text-muted-foreground">{kicker}</p>}
      </div>
    </header>
  );
}
