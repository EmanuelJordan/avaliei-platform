import { cn } from "@/lib/utils";
import { ExamApplicationStatus, ExamInstanceStatus } from "@/types/school";

type StatusType = ExamApplicationStatus | ExamInstanceStatus;

const statusConfig: Record<StatusType, { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-muted text-muted-foreground" },
  open: { label: "Em aberto", className: "bg-info/10 text-info" },
  closed: { label: "Fechada", className: "bg-muted text-muted-foreground" },
  submitted: { label: "Enviada", className: "bg-warning/10 text-warning" },
  corrected: { label: "Corrigida (IA)", className: "bg-accent/20 text-accent-foreground" },
  approved: { label: "Aprovada", className: "bg-success/10 text-success" },
};

interface ExamStatusBadgeProps {
  status: StatusType;
  className?: string;
}

export default function ExamStatusBadge({ status, className }: ExamStatusBadgeProps) {
  const config = statusConfig[status];
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", config.className, className)}>
      {config.label}
    </span>
  );
}
