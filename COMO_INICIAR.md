# Como iniciar o Sistema Avaliei

## Pré-requisitos

| Ferramenta | Versão utilizada |
|------------|-----------------|
| Node.js    | v24.14.0        |
| npm        | 10.3.0          |
| Python     | 3.11.5          |

---

## Estrutura do projeto

```
Sistema Avaliei/
├── avaliei/         ← Frontend (Vite + React + TypeScript)
└── Avaliei_AI/      ← Backend  (FastAPI + SQLite)
```

---

## 1. Backend (FastAPI)

### 1.1 Abra um terminal e navegue até a pasta do backend

```bash
cd "C:\Users\manu_\Documents\Projetos\Sistema Avaliei\Avaliei_AI"
```

### 1.2 Ative o ambiente virtual (venv)

O projeto já possui um ambiente virtual na própria pasta `Avaliei_AI`.

```bash
# Windows (CMD)
Scripts\activate

# Windows (PowerShell)
.\Scripts\Activate.ps1

# Windows (Git Bash / MSYS2)
source Scripts/activate
```

### 1.3 (Apenas na primeira vez) Instale as dependências

```bash
pip install -r requirements.txt
```

### 1.4 Verifique o arquivo `.env`

O arquivo `.env` já deve existir na raiz de `Avaliei_AI/` com as seguintes variáveis:

```
OPENAI_API_KEY=<sua chave da OpenAI>
DATABASE_URL=sqlite+aiosqlite:///./avaliei.db
API_SECRET_KEY=<chave secreta compartilhada com o frontend>
```

### 1.5 Inicie o servidor

```bash
uvicorn main:app --reload --port 8000
```

Você verá no terminal:

```
INFO:     Uvicorn running on http://127.0.0.1:8000
INFO:     Started reloader process using WatchFiles
```

O backend estará acessível em **http://localhost:8000**.
A documentação interativa da API fica em **http://localhost:8000/docs**.

---

## 2. Frontend (Vite + React)

### 2.1 Abra um **segundo terminal** e navegue até a pasta do frontend

```bash
cd "C:\Users\manu_\Documents\Projetos\Sistema Avaliei\avaliei"
```

### 2.2 (Apenas na primeira vez) Instale as dependências

```bash
npm install
```

### 2.3 Verifique o arquivo `.env`

O arquivo `.env` já deve existir na raiz de `avaliei/` com:

```
VITE_API_BASE_URL="http://localhost:8000"
VITE_API_SECRET_KEY="<mesma chave definida no backend>"
```

### 2.4 Inicie o servidor de desenvolvimento

```bash
npm run dev
```

Você verá no terminal:

```
VITE v5.x.x  ready in XXX ms

➜  Local:   http://localhost:8080/
```

---

## 3. Acesse o sistema

Abra o navegador e acesse **http://localhost:8080**.

---

## Resumo rápido (dois terminais)

```
# Terminal 1 — Backend
cd "C:\Users\manu_\Documents\Projetos\Sistema Avaliei\Avaliei_AI"
Scripts\activate
uvicorn main:app --reload --port 8000

# Terminal 2 — Frontend
cd "C:\Users\manu_\Documents\Projetos\Sistema Avaliei\avaliei"
npm run dev
```

---

## Parando os servidores

Em cada terminal, pressione `Ctrl + C` para encerrar o servidor.
