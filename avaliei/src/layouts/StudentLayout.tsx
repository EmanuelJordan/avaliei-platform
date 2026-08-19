import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  User,
  BookOpen,
  PenLine,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import AvalieiLogo from "@/components/AvalieiLogo";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";

const navItems = [
  { to: "/student/profile", icon: User, label: "Meu Perfil" },
  { to: "/student/subjects", icon: BookOpen, label: "Disciplinas" },
  { to: "/student/essays", icon: PenLine, label: "Redações" },
];

const pageMeta: Record<string, { title: string; subtitle: string }> = {
  "/student/profile": { title: "Meu Perfil", subtitle: "Visão geral do seu desempenho acadêmico" },
  "/student/subjects": { title: "Disciplinas", subtitle: "Acompanhe suas avaliações por disciplina" },
  "/student/essays": { title: "Redações", subtitle: "Veja as redações disponíveis e envie respostas" },
};

function getPageMeta(pathname: string) {
  const item = navItems.find((i) => pathname.startsWith(i.to));
  if (item) return pageMeta[item.to];
  if (pathname.includes("/exam/")) return { title: "Avaliação", subtitle: "Responda às questões com atenção" };
  if (pathname.includes("/essay/")) return { title: "Envio de Redação", subtitle: "Anexe seu arquivo e finalize" };
  return { title: "Painel", subtitle: "" };
}

function getInitials(email?: string | null) {
  if (!email) return "AL";
  const parts = email.split("@")[0].split(/[._-]/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "AL";
}

export default function StudentLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const meta = getPageMeta(location.pathname);
  const initials = getInitials(user?.email);
  const handle = user?.email?.split("@")[0] ?? "Aluno";

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar transition-transform duration-200",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 h-16 border-b border-sidebar-border">
          <AvalieiLogo variant="mark" size={36} />
          <div className="flex flex-col">
            <span className="font-display text-base font-bold text-sidebar-foreground leading-tight tracking-tight">
              Avaliei
            </span>
            <span className="text-[10px] text-sidebar-foreground/40 font-medium uppercase tracking-widest">
              Plataforma
            </span>
          </div>
          <button
            className="ml-auto lg:hidden text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors"
            onClick={() => setSidebarOpen(false)}
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-3 py-5 space-y-0.5">
          <p className="px-3 mb-3 text-[10px] font-semibold uppercase tracking-widest text-sidebar-foreground/35">
            Menu
          </p>
          {navItems.map((item) => {
            const isActive = location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 transition-all duration-150",
                  isActive
                    ? "bg-white/10 text-sidebar-foreground"
                    : "text-sidebar-foreground/60 hover:bg-white/5 hover:text-sidebar-foreground"
                )}
              >
                {isActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-primary rounded-r-full" />
                )}
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                    isActive
                      ? "bg-primary/20 text-primary"
                      : "bg-white/5 text-sidebar-foreground/50 group-hover:bg-white/10 group-hover:text-sidebar-foreground/80"
                  )}
                >
                  <item.icon className="h-4 w-4" />
                </span>
                <span className="font-medium text-[13px] leading-none">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Footer: user + logout */}
        <div className="border-t border-sidebar-border px-3 py-4 space-y-1">
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg">
            <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
              {initials}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-medium text-sidebar-foreground truncate">
                {handle}
              </p>
              <p className="text-[10px] text-sidebar-foreground/40">Aluno</p>
            </div>
          </div>
          <button
            onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-white/5 transition-colors duration-150"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-border bg-card/80 backdrop-blur-md px-4 lg:px-8">
          <button
            className="text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex flex-col justify-center min-w-0">
            <h1 className="font-display text-[15px] font-semibold text-foreground leading-tight truncate">
              {meta.title}
            </h1>
            {meta.subtitle && (
              <p className="text-[11px] text-muted-foreground leading-tight truncate">{meta.subtitle}</p>
            )}
          </div>

          <div className="flex-1" />

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-[12px] font-medium text-foreground leading-tight">
                {handle}
              </span>
              <span className="text-[10px] text-muted-foreground">Aluno</span>
            </div>
            <div className="h-9 w-9 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-bold text-primary">
              {initials}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
