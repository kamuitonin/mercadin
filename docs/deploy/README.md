# Guias de Deploy — Mercadin

O **Mercadin** é agnóstico de nuvem. Você pode executá-lo **100% localmente no navegador** ou hospedar o container opcional (`apps/api` + build estático Vue 3) em qualquer plataforma que execute Docker.

## Comparativo de Opções

| Opção | Complexidade | Custo típico | Persistência SQLite | Guia |
| --- | --- | --- | --- | --- |
| **Local-First no navegador** | Mínima (`pnpm dev`) | Gratuito | IndexedDB no dispositivo | [README.md](../../README.md) |
| **Docker / Docker Compose** | Baixa | Depende do host | Volume Docker (`/data`) | [docker.md](docker.md) |
| **Google Cloud Run** | Média | Pay-per-use / free tier | Snapshot GCS / volume | [gcp-cloud-run.md](gcp-cloud-run.md) |
| **VPS (Caddy), Fly.io ou Railway** | Baixa–Média | Baixo | Volume persistente (`/data`) | [vps-fly-railway.md](vps-fly-railway.md) |

## Variáveis de Ambiente

Todas as variáveis suportadas estão documentadas em [`.env.example`](../../.env.example).

## Checklist de Segurança para Produção

Antes de expor o `apps/api` na internet:

1. **HTTPS obrigatório** na frente do container (via reverse proxy, Cloud Run, Fly.io ou Railway).
2. **`API_ADMIN_TOKEN`**: gere um token aleatório forte (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) e armazene no cofre de segredos da plataforma. Se vazio, `/api/v1/snapshots` permanece desabilitado (fail-closed, HTTP 503).
3. **`CORS_ORIGINS`**: liste apenas os domínios exatos do seu frontend (nunca `*` em produção).
4. **`TRUST_PROXY=true`**: habilite apenas atrás de um proxy reverso confiável que defina `X-Forwarded-For`, para que o rate limiting por IP funcione corretamente.
5. **Backups**: configure `SNAPSHOT_STORAGE` (`local`, `gcs` ou `s3`) e `SNAPSHOT_INTERVAL_MS` conforme a criticidade dos dados.
6. **Segredos fora do Git**: nunca commite arquivos `.env` reais.
