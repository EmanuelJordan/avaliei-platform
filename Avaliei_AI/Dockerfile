# Backend FastAPI — imagem Docker reproduzível para o Railway.
# Debian slim resolve o pyzbar (libzbar0 via apt) sem as dores do
# Nixpacks/Railpack com bibliotecas nativas.
FROM python:3.11-slim

# Lib nativa exigida pelo pyzbar (leitura de QR em PDFs escaneados).
RUN apt-get update \
    && apt-get install -y --no-install-recommends libzbar0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependências primeiro (camada cacheável entre builds).
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Código da aplicação.
COPY . .

# O Railway injeta $PORT em runtime; fallback 8000 para rodar local.
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
