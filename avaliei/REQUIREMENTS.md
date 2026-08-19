# Sistema Avaliei — Requisitos e Setup

## Pré-requisitos

| Ferramenta | Versão testada | Download |
|------------|---------------|----------|
| Node.js | 24.14.0 (LTS 18+) | https://nodejs.org |
| Python | 3.11.5 | https://python.org |
| Git | qualquer | https://git-scm.com |
| npm | (vem com Node) | — |

---

## Estrutura do projeto

```
Sistema Avaliei/
├── avaliei/          ← Frontend React (esta pasta)
└── Avaliei_AI/       ← Backend Python/FastAPI
```

---

## 1. Frontend (avaliei/)

### Instalar dependências

```bash
cd avaliei
npm install
```

### Configurar variáveis de ambiente

Crie o arquivo `avaliei/.env` com o seguinte conteúdo:

```env
# URL do backend de correção IA
VITE_API_BASE_URL="http://localhost:8000"

# Deve ser IDÊNTICA ao API_SECRET_KEY do backend
VITE_API_SECRET_KEY="avalsk-change-me"

# Credenciais do Supabase (pegar no painel do projeto)
VITE_SUPABASE_PROJECT_ID="<seu_project_id>"
VITE_SUPABASE_PUBLISHABLE_KEY="<sua_anon_key>"
VITE_SUPABASE_URL="https://<seu_project_id>.supabase.co"
```

> As credenciais do Supabase estão disponíveis em:
> Supabase Dashboard → Project Settings → API

### Rodar em desenvolvimento

```bash
npm run dev
# Acesse: http://localhost:8080
```

### Build para produção

```bash
npm run build
npm run preview
```

---

## 2. Backend (Avaliei_AI/)

### Criar e ativar virtualenv

```bash
cd Avaliei_AI

# Criar virtualenv
python -m venv .

# Ativar (Windows CMD/PowerShell)
Scripts\activate.bat
# ou no bash/git bash:
source Scripts/activate
```

### Instalar dependências Python

```bash
pip install -r requirements.txt
```

> O arquivo `requirements.txt` contém todas as dependências com versões fixas.

### Configurar variáveis de ambiente

Crie o arquivo `Avaliei_AI/.env`:

```env
# Chave da OpenAI — gere em https://platform.openai.com/api-keys
OPENAI_API_KEY=sk-proj-...

# Banco de dados local (não alterar)
DATABASE_URL=sqlite+aiosqlite:///./avaliei.db

# Chave de autenticação da API — deve ser igual ao VITE_API_SECRET_KEY do frontend
API_SECRET_KEY=avalsk-change-me
```

### Rodar o servidor

```bash
cd Avaliei_AI
python -m uvicorn main:app --reload --port 8000

# Docs interativos: http://localhost:8000/docs
```

---

## 3. Ordem de inicialização

1. Subir o **backend** primeiro (porta 8000)
2. Subir o **frontend** (porta 8080)

---

## 4. Serviços externos necessários

| Serviço | Uso | Onde configurar |
|---------|-----|----------------|
| **Supabase** | Banco de dados + Auth + Storage | https://supabase.com |
| **OpenAI** | Correção por IA (GPT) | https://platform.openai.com |
| **ngrok** (opcional) | Expor backend localmente para testes remotos | https://ngrok.com |

### Supabase — buckets de storage necessários

O bucket `answer-pdfs` deve existir e ser **público** no projeto Supabase:
- Supabase Dashboard → Storage → New bucket → Nome: `answer-pdfs` → Public: ✅

---

## 5. Roles de usuário

| Role | Acesso |
|------|--------|
| `teacher` | Criar/aplicar provas, revisar correções |
| `student` | Responder provas, ver notas |
| `staff` | Dashboard analítico |
| `admin_school` | Administração da escola |

Para criar usuários de teste, use o Supabase Dashboard → Authentication → Users.

---

## 6. Portas utilizadas

| Serviço | Porta |
|---------|-------|
| Frontend (Vite) | 8080 |
| Backend (FastAPI) | 8000 |
| Supabase (cloud) | — |

---

## 7. Segurança — checklist antes de produção

- [ ] Trocar `API_SECRET_KEY` por uma string aleatória longa (ex: `openssl rand -hex 32`)
- [ ] Revogar e regenerar a chave OpenAI exposta anteriormente
- [ ] Definir `ALLOWED_ORIGINS` no backend com o domínio real do frontend
- [ ] Habilitar RLS (Row Level Security) em todas as tabelas do Supabase
- [ ] Não commitar arquivos `.env` (já no `.gitignore`)

---

## 8. Setup rápido em computador novo (copiar e colar)

```bash
# 1. Clonar o repositório
git clone <url-do-repo> "Sistema Avaliei"
cd "Sistema Avaliei"

# 2. Backend
cd Avaliei_AI
python -m venv .
source Scripts/activate      # Windows bash
# ou: Scripts\activate.bat   # Windows CMD
pip install -r requirements.txt

# Criar .env (preencher com suas chaves)
cp .env.example .env         # ou criar manualmente (ver seção 2)

# Subir backend
python -m uvicorn main:app --reload --port 8000

# 3. Frontend (em outro terminal)
cd ../avaliei
npm install

# Criar .env (preencher com suas chaves)
cp .env.example .env         # ou criar manualmente (ver seção 1)

# Subir frontend
npm run dev
```

### Checklist pós-setup

- [ ] Backend rodando em http://localhost:8000/docs
- [ ] Frontend rodando em http://localhost:8080
- [ ] `.env` do backend tem `OPENAI_API_KEY` e `API_SECRET_KEY`
- [ ] `.env` do frontend tem `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` e `VITE_API_SECRET_KEY`
- [ ] Bucket `answer-pdfs` existe no Supabase Storage
