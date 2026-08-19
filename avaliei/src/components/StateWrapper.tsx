import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface StateWrapperProps {
  loading?: boolean;
  error?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  children: React.ReactNode;
  className?: string;
}

export default function StateWrapper({ loading, error, empty, emptyMessage = "Nenhum dado encontrado.", children, className }: StateWrapperProps) {
  if (loading) {
    return (
      <div className={cn("flex flex-col items-center justify-center py-16", className)}>
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="mt-3 text-sm text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={cn("flex flex-col items-center justify-center py-16", className)}>
        <div className="h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center mb-3">
          <span className="text-destructive text-xl">!</span>
        </div>
        <p className="text-sm text-destructive font-medium">{error}</p>
      </div>
    );
  }

  if (empty) {
    return (
      <div className={cn("flex flex-col items-center justify-center py-16", className)}>
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return <>{children}</>;
}
