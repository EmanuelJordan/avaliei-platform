import { NavLink, Outlet, useLocation } from "react-router-dom";
import { LayoutDashboard, UserCircle, LogOut, Menu, X, ChevronRight, FlaskConical } from "lucide-react";
import AvalieiLogo from "@/components/AvalieiLogo";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { isPreviewMock, setPreviewMock } from "@/data/previewMock";

const navItems = [
  { to: "/staff/dashboard", icon: LayoutDashboard, label: "Dashboard" },
  { to: "/staff/profile", icon: UserCircle, label: "Perfil" },
];

function getPageTitle(pathname: string) {
  const item = navItems.find((i) => pathname.startsWith(i.to));
  if (item) return item.label;
  return "Coordenação";
}

export default function StaffLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const pageTitle = getPageTitle(location.pathname);
  const { signOut, user } = useAuth();
  const demoOn = isPreviewMock();
  const toggleDemo = () => {
    setPreviewMock(!demoOn);
    window.location.reload();
  };

  const displayName = user?.user_metadata?.name ?? user?.email ?? "";
  const initials = displayName
    ? displayName.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p: string) => p[0]?.toUpperCase()).join("")
    : "?";

  return (
    <div className="duo-theme flex min-h-screen w-full bg-background">
      {/* Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-foreground/10 backdrop-blur-[2px]"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-60 flex-col bg-sidebar border-r border-sidebar-border transition-transform duration-200",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-5 h-14 border-b border-sidebar-border">
          <AvalieiLogo variant="mark" size={32} />
          <div className="flex flex-col leading-none">
            <span className="font-display text-[13px] font-semibold text-sidebar-foreground tracking-[-0.01em]">
              Avaliei
            </span>
            <span className="text-[9px] text-sidebar-foreground/50 uppercase tracking-[0.18em] mt-0.5">
              Coordenação
            </span>
          </div>
          <button
            className="ml-auto lg:hidden text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {navItems.map((item) => {
            const isActive = location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-primary"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="border-t border-sidebar-border px-3 py-3">
          <button
            onClick={signOut}
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50 transition-colors duration-150"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card px-4 lg:px-6">
          <button
            className="text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-1.5 text-sm">
            <span className="font-display text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Coordenação
            </span>
            <ChevronRight className="h-3 w-3 text-muted-foreground/40" />
            <span className="font-medium text-foreground text-[13px]">{pageTitle}</span>
          </div>

          <div className="flex-1" />

          <button
            onClick={toggleDemo}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
              demoOn
                ? "border-primary/30 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
            title="Preenche as telas com dados de exemplo para visualização. Não altera seu banco."
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Modo demo</span>
            <span
              className={cn(
                "rounded px-1 py-0.5 text-[9px] font-bold tracking-wide",
                demoOn ? "bg-primary/20" : "bg-muted",
              )}
            >
              {demoOn ? "ON" : "OFF"}
            </span>
          </button>

          {displayName && (
            <div className="hidden sm:flex items-center gap-3">
              <div className="h-5 w-px bg-border" />
              <Avatar className="h-7 w-7">
                <AvatarFallback className="text-[10px] bg-primary/10 text-primary font-display font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span className="text-xs text-muted-foreground max-w-[200px] truncate">{displayName}</span>
            </div>
          )}
        </header>

        {/* animação de entrada é responsabilidade da página — usar staff-reveal ou animate-fade-in explícito */}
        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
