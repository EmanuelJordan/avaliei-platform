import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

const missingEnv = !import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (missingEnv) {
  document.getElementById("root")!.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;font-family:system-ui;color:#1e293b;background:#e8eef7;padding:2rem;text-align:center">
      <div style="background:white;border-radius:16px;padding:2rem 2.5rem;max-width:480px;box-shadow:0 4px 24px rgba(0,0,0,0.08)">
        <div style="font-size:2rem;margin-bottom:1rem">⚙️</div>
        <h2 style="margin:0 0 0.5rem;font-size:1.2rem">Configuração necessária</h2>
        <p style="margin:0 0 1rem;color:#64748b;font-size:0.9rem">
          O arquivo <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">.env</code> não foi encontrado.
        </p>
        <p style="margin:0;color:#64748b;font-size:0.85rem">
          Crie um arquivo <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">.env</code> na pasta <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">avaliei/</code> com base no <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">.env.example</code> e adicione as credenciais do Supabase.
        </p>
      </div>
    </div>`;
} else {
  createRoot(document.getElementById("root")!).render(<App />);
}
