import { Button } from "@/components/ui/button";
import { IconTile, type DuoGlyphName, type DuoTone } from "@/components/staff/DuoIcon";

export interface AlertItem {
  id: string;
  type: "class" | "student" | "process";
  severity: "high" | "medium" | "low";
  message: string;
  cta?: string;
  onAction?: () => void;
}

interface AlertsListProps {
  alerts: AlertItem[];
  loading?: boolean;
}

const SEVERITY_TONE: Record<AlertItem["severity"], DuoTone> = {
  high: "destructive",
  medium: "warning",
  low: "primary",
};

const TYPE_GLYPH: Record<AlertItem["type"], DuoGlyphName> = {
  class: "book",
  student: "cap",
  process: "clock",
};

const TYPE_LABEL: Record<AlertItem["type"], string> = {
  class: "Turma",
  student: "Aluno",
  process: "Processo",
};

/**
 * "O que precisa de ação" — cada alerta é uma fileira chunky com icon-tile
 * colorido pela urgência e um chip de ação. Voz direta, sem jargão.
 */
export default function AlertsList({ alerts, loading }: AlertsListProps) {
  if (loading) {
    return (
      <div className="space-y-2.5">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 rounded-2xl bg-muted animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3">
        <IconTile glyph="alert" tone="destructive" size={40} />
        <h3 className="font-display text-lg font-extrabold text-foreground leading-none">
          Precisa de ação
        </h3>
      </header>

      {alerts.length === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center font-medium">
          Nada pendente por aqui. 🎉
        </p>
      ) : (
        <ul className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
          {alerts.map((alert) => (
            <li key={alert.id} className="duo-row flex items-start gap-3 p-2.5 sm:p-3">
              <IconTile glyph={TYPE_GLYPH[alert.type]} tone={SEVERITY_TONE[alert.severity]} size={38} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground leading-snug">{alert.message}</p>
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
                    {TYPE_LABEL[alert.type]}
                  </span>
                  {alert.cta && alert.onAction && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-[12px] font-bold text-primary hover:opacity-80"
                      onClick={alert.onAction}
                    >
                      {alert.cta} →
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
