import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  FilePlus,
  ClipboardCheck,
  ClipboardList,
  PenLine,
  LogOut,
  Menu,
  X,
  FlaskConical,
} from "lucide-react";
import AvalieiLogo from "@/components/AvalieiLogo";
import { useState, useEffect, useMemo } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { getTeacherClasses } from "@/services/queries";
import { isPreviewMock, setPreviewMock } from "@/data/previewMock";

const baseNavItems = [
  { to: "/teacher/profile", icon: LayoutDashboard, label: "Início" },
  { to: "/teacher/exams/create", icon: FilePlus, label: "Criar Avaliação" },
  { to: "/teacher/exams/applied", icon: ClipboardList, label: "Avaliações" },
  { to: "/teacher/corrections", icon: ClipboardCheck, label: "Correções" },
];

const essayNavItems = [
  { to: "/teacher/essays/create", icon: PenLine, label: "Criar Redação" },
  { to: "/teacher/essays/review", icon: ClipboardCheck, label: "Revisão de Redações" },
];

const pageMeta: Record<string, { title: string; subtitle: string }> = {
  "/teacher/profile": { title: "Início", subtitle: "Suas turmas e insights" },
  "/teacher/exams/create": { title: "Criar Avaliação", subtitle: "Monte uma nova avaliação" },
  "/teacher/exams/applied": { title: "Avaliações", subtitle: "Acompanhe as provas aplicadas" },
  "/teacher/essays/create": { title: "Criar Redação", subtitle: "Monte uma redação para os alunos" },
  "/teacher/essays/review": { title: "Revisão de Redações", subtitle: "Gerencie as correções IA" },
  "/teacher/corrections": { title: "Correções", subtitle: "Corrija questão por questão e registre seu parecer" },
};

function getPageMeta(pathname: string) {
  if (/^\/teacher\/exams\/[^/]+\/edit$/.test(pathname)) {
    return { title: "Editar Avaliação", subtitle: "Atualize a avaliação" };
  }
  if (/^\/teacher\/corrections\/[^/]+$/.test(pathname)) {
    return { title: "Correção manual", subtitle: "Nota e parecer, questão a questão" };
  }
  const match = Object.keys(pageMeta).find((key) => pathname.startsWith(key));
  if (match) return pageMeta[match];
  if (pathname.includes("/class/")) return { title: "Dashboard da Turma", subtitle: "Desempenho e métricas" };
  if (pathname.includes("/student/")) return { title: "Perfil do Aluno", subtitle: "Histórico e progresso" };
  return { title: "Painel", subtitle: "" };
}

function getInitials(email: string) {
  const parts = email.split("@")[0].split(/[._-]/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** Check if any subject name/code indicates Portuguese or Redação */
function isPortugueseSubject(name: string, code: string | null): boolean {
  const lower = (name + " " + (code ?? "")).toLowerCase();
  return lower.includes("portugu") || lower.includes("redação") || lower.includes("redacao");
}

export default function TeacherLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [teachesEssays, setTeachesEssays] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  const meta = getPageMeta(location.pathname);
  const initials = user?.email ? getInitials(user.email) : "PR";
  const demoOn = isPreviewMock();
  const toggleDemo = () => {
    setPreviewMock(!demoOn);
    window.location.reload();
  };

  useEffect(() => {
    if (!user) return;
    getTeacherClasses(user.id).then((assignments) => {
      const hasPortuguese = assignments?.some((a) => {
        const subj = a.subject as { id: string; name: string; code: string | null } | null;
        return subj && isPortugueseSubject(subj.name, subj.code);
      });
      setTeachesEssays(!!hasPortuguese);
    });
  }, [user]);

  const navItems = useMemo(() => {
    if (!teachesEssays) return baseNavItems;
    // Insere os itens de redação imediatamente antes de "Revisão IA",
    // independente da posição (robusto a novos itens no menu).
    const idx = baseNavItems.findIndex((i) => i.to === "/teacher/corrections");
    const at = idx === -1 ? baseNavItems.length : idx;
    return [...baseNavItems.slice(0, at), ...essayNavItems, ...baseNavItems.slice(at)];
  }, [teachesEssays]);

  // Item ativo = correspondência de prefixo MAIS LONGA. Necessário porque vários
  // itens compartilham o prefixo "/teacher/exams/*" — sem isso, dois itens
  // (ex.: "Aplicar" e "Avaliações") poderiam acender juntos.
  const activeTo = useMemo(() => {
    const matches = (to: string) =>
      location.pathname === to || location.pathname.startsWith(to + "/");
    return navItems
      .filter((i) => matches(i.to))
      .reduce<string | null>((best, i) => (best && best.length >= i.to.length ? best : i.to), null);
  }, [navItems, location.pathname]);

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
            const isActive = item.to === activeTo;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all duration-150 relative",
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
                {user?.email?.split("@")[0] ?? "Professor"}
              </p>
              <p className="text-[10px] text-sidebar-foreground/40">Professor</p>
            </div>
          </div>
          <NavLink
            to="/"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-white/5 transition-colors duration-150"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </NavLink>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-border bg-card/80 backdrop-blur-md px-4 lg:px-8">
          <button
            className="text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="flex flex-col justify-center">
            <h1 className="font-display text-[15px] font-semibold text-foreground leading-tight">
              {meta.title}
            </h1>
            {meta.subtitle && (
              <p className="text-[11px] text-muted-foreground leading-tight">{meta.subtitle}</p>
            )}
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

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-[12px] font-medium text-foreground leading-tight">
                {user?.email?.split("@")[0] ?? "Professor"}
              </span>
              <span className="text-[10px] text-muted-foreground">Professor</span>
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
