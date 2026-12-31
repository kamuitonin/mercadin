# Deploy em VPS, Fly.io e Railway

Guias genéricos para hospedar o container do **Mercadin** (`apps/api` + frontend Vue 3 estático) fora do Google Cloud.

---

## Opção A — VPS Linux (Docker + Caddy)

1. Instale Docker, Docker Compose e Caddy no servidor.
2. Clone o repositório (ou copie apenas `docker-compose.yml` apontando para `ghcr.io/kamuitonin/mercadin:latest`).
3. Crie `.env` baseado em [`.env.example`](../../.env.example):
   - `NODE_ENV=production`
   - `TRUST_PROXY=true`
   - `CORS_ORIGINS=https://<seu-dominio>`
   - `API_ADMIN_TOKEN=<token-aleatorio-forte>`
   - `SNAPSHOT_STORAGE=local` (ou `s3` para backups externos em S3/R2/MinIO)
4. Siga o passo a passo de [docker.md](docker.md) para subir o container com volume persistente em `/data` e HTTPS automático no Caddy.

---

## Opção B — Fly.io

1. Instale a CLI `flyctl` e faça login (`fly auth login`).
2. Crie o app (sem fazer deploy ainda) e um volume persistente para o SQLite:

```bash
fly apps create <nome-do-app>
fly volumes create mercadin_data --size 1 --region <regiao>
```

3. Configure os segredos:

```bash
fly secrets set API_ADMIN_TOKEN="<token-aleatorio-forte>"
```

4. Crie um `fly.toml` básico na raiz (exemplo):

```toml
app = "<nome-do-app>"
primary_region = "<regiao>"

[build]
  dockerfile = "Dockerfile"

[env]
  NODE_ENV = "production"
  HOST = "0.0.0.0"
  PORT = "8787"
  TRUST_PROXY = "true"
  DATABASE_PATH = "/data/mercadin.sqlite"
  SNAPSHOT_STORAGE = "local"
  SNAPSHOT_LOCAL_DIR = "/data/snapshots"
  STATIC_DIR = "/app/public"
  CORS_ORIGINS = "https://<nome-do-app>.fly.dev"

[mounts]
  source = "mercadin_data"
  destination = "/data"

[http_service]
  internal_port = 8787
  force_https = true
  auto_stop_machines = "stop"
  auto_start_machines = true
  min_machines_running = 0

  [[http_service.checks]]
    interval = "30s"
    timeout = "5s"
    method = "GET"
    path = "/health"
```

5. Faça o deploy:

```bash
fly deploy
```

> Mantenha apenas **1 machine** gravando no mesmo volume SQLite.

---

## Opção C — Railway

1. Crie um novo projeto no Railway conectado ao seu fork ou repositório.
2. O Railway detectará automaticamente o [`Dockerfile`](../../Dockerfile) na raiz.
3. Adicione um **Volume** persistente montado em `/data`.
4. Configure as variáveis de ambiente (Variables):
   - `NODE_ENV=production`
   - `HOST=0.0.0.0`
   - `PORT=8787`
   - `TRUST_PROXY=true`
   - `DATABASE_PATH=/data/mercadin.sqlite`
   - `SNAPSHOT_STORAGE=local`
   - `SNAPSHOT_LOCAL_DIR=/data/snapshots`
   - `STATIC_DIR=/app/public`
   - `CORS_ORIGINS=https://<seu-dominio-railway>`
   - `API_ADMIN_TOKEN=<token-aleatorio-forte>`
5. Em **Settings → Healthcheck**, configure o caminho `/health`.
6. Faça deploy e valide `https://<seu-dominio-railway>/health`.
