import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import type { LucideIcon } from "lucide-react";

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  trend?: "up" | "down" | "neutral";
  loading?: boolean;
  className?: string;
  accentColor?: string;
}

export default function KpiCard({ title, value, subtitle, icon: Icon, trend, loading, className, accentColor }: KpiCardProps) {
  if (loading) {
    return (
      <div className={cn("elevated-card p-5", className)}>
        <Skeleton className="h-4 w-24 mb-3" />
        <Skeleton className="h-8 w-16 mb-2" />
        <Skeleton className="h-3 w-32" />
      </div>
    );
  }

  return (
    <div className={cn("elevated-card p-5", className)}>
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{title}</p>
        <div className={cn("h-8 w-8 rounded-lg flex items-center justify-center", accentColor ?? "bg-primary/10")}>
          <Icon className={cn("h-4 w-4", accentColor ? "text-card-foreground" : "text-primary")} />
        </div>
      </div>
      <p className="text-2xl font-bold text-foreground">{value}</p>
      {subtitle && (
        <p className={cn(
          "text-xs mt-1",
          trend === "up" ? "text-green-600" : trend === "down" ? "text-red-500" : "text-muted-foreground"
        )}>
          {trend === "up" && "↑ "}
          {trend === "down" && "↓ "}
          {subtitle}
        </p>
      )}
    </div>
  );
}
