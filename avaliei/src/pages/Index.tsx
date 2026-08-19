import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import AvalieiLogo from "@/components/AvalieiLogo";

export default function Index() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-8 animate-slide-up">
        <div className="text-center">
          <AvalieiLogo variant="mark" size={64} className="mx-auto mb-4 [&>span]:shadow-lg" />
          <h1 className="font-display text-3xl font-extrabold text-foreground">Avaliei</h1>
          <p className="mt-2 text-muted-foreground">Correção inteligente de avaliações com IA</p>
        </div>

        <div className="space-y-3">
          <Link
            to="/teacher/profile"
            className="group elevated-card flex items-center justify-between rounded-xl p-5 transition-all hover:shadow-lg hover:-translate-y-0.5"
          >
            <div>
              <h2 className="font-display font-bold text-foreground">Sou Professor</h2>
              <p className="text-sm text-muted-foreground">Criar avaliações, aplicar e corrigir</p>
            </div>
            <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
          </Link>

          <Link
            to="/student/profile"
            className="group elevated-card flex items-center justify-between rounded-xl p-5 transition-all hover:shadow-lg hover:-translate-y-0.5"
          >
            <div>
              <h2 className="font-display font-bold text-foreground">Sou Aluno</h2>
              <p className="text-sm text-muted-foreground">Ver avaliações, correções e desempenho</p>
            </div>
            <ChevronRight className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
          </Link>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Protótipo funcional · Dados simulados
        </p>
      </div>
    </div>
  );
}
