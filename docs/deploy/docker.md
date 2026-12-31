# Deploy com Docker e Docker Compose

O repositório inclui um [`Dockerfile`](../../Dockerfile) multi-stage e agnóstico de nuvem que empacota:

- o frontend Vue 3 compilado (`apps/pos/dist` servido em `STATIC_DIR=/app/public`);
- o backend HTTP opcional (`apps/api`) com SQLite local (`better-sqlite3`);
- execução com usuário não-root (`mercadin`, UID `1001`);
- `HEALTHCHECK` configurado em `/health`.

## 1. Build e execução direta

```bash
docker build -t mercadin:local .

docker run --rm \
  --name mercadin \
  -p 8787:8787 \
  -v mercadin-data:/data \
  -e NODE_ENV=production \
  -e CORS_ORIGINS=http://localhost:8787 \
  -e API_ADMIN_TOKEN=<seu-token-admin-gerado> \
  mercadin:local
```

Ou usando a imagem publicada no GitHub Container Registry (quando um release estiver publicado):

```bash
docker pull ghcr.io/kamuitonin/mercadin:latest
```

## 2. Docker Compose (recomendado para self-hosting)

Crie um `docker-compose.yml` no seu servidor:

```yaml
services:
  mercadin:
    build: .
    # Ou use a imagem publicada:
    # image: ghcr.io/kamuitonin/mercadin:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8787:8787"
    volumes:
      - mercadin-data:/data
    env_file:
      - .env
    environment:
      NODE_ENV: production
      HOST: 0.0.0.0
      PORT: 8787
      DATABASE_PATH: /data/mercadin.sqlite
      SNAPSHOT_STORAGE: local
      SNAPSHOT_LOCAL_DIR: /data/snapshots
      STATIC_DIR: /app/public
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8787/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3

volumes:
  mercadin-data:
```

Prepare o `.env` a partir do [`.env.example`](../../.env.example):

```bash
cp .env.example .env
# Edite CORS_ORIGINS, API_ADMIN_TOKEN e TRUST_PROXY conforme seu ambiente
docker compose up -d --build
```

## 3. Reverse Proxy com HTTPS (exemplo Caddy)

Ao expor o container por um proxy reverso confiável, defina `TRUST_PROXY=true` no `.env` e `CORS_ORIGINS=https://pdv.exemplo.com`.

```caddyfile
pdv.exemplo.com {
    reverse_proxy 127.0.0.1:8787
}
```

## 4. Verificação

```bash
curl -fsS http://127.0.0.1:8787/health
docker compose logs -f mercadin
```
