# Auditoria de Segurança — Fase 4 (`T025`)

**Branch**: `feat/evolution-open-source`
**Data**: 2026-12-31
**Escopo**: Backend opcional `apps/api`, sanitização CSV/DOM do frontend/core, configuração de ambiente e varredura de segredos em arquivos versionados.

---

## 1. Controles Verificados no Código

| Controle | Evidência / Local | Status |
| --- | --- | --- |
| **Headers HTTP de segurança** | `apps/api/src/security.ts` (`applySecurityHeaders`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Resource-Policy: same-origin` e `Content-Security-Policy` restritiva (`default-src 'none'` na API; CSP compatível com WASM/fontes no SPA). | Verificado (teste automatizado) |
| **CORS por allowlist estrita** | `apps/api/src/security.ts` (`handleCors`): emite `Access-Control-Allow-Origin` apenas quando `Origin` consta em `CORS_ORIGINS`; nunca reflete origem arbitrária nem usa `*`. | Verificado (teste automatizado) |
| **Validação de entrada (`zod`)** | `apps/api/src/config.ts` (variáveis de ambiente) e `apps/api/src/server.ts` (`ListProductsQuerySchema`, `CreateProductBodySchema`). Limite de payload JSON em `1 MiB` (`HTTP 413`). | Verificado (teste automatizado) |
| **Rate limiting** | `apps/api/src/security.ts` (`RateLimiter`): janela configurável por IP (geral e sensível para mutações e `/api/v1/snapshots`), limpeza periódica de buckets expirados e header `Retry-After` no `HTTP 429`. | Verificado (teste automatizado) |
| **Autenticação fail-closed em snapshots** | `apps/api/src/server.ts` (`requireSnapshotAuth`): retorna `503` se `API_ADMIN_TOKEN` não estiver definido; valida Bearer token via `crypto.timingSafeEqual` sobre hash SHA-256 (`verifyBearerToken`). | Verificado (teste automatizado) |
| **Proteção contra path traversal** | `apps/api/src/storage/local.ts` (`resolveSafePath` + regex estrita `^[a-zA-Z0-9._-]+\.sqlite$`) e `apps/api/src/server.ts` (`resolveStaticFile` com bloqueio de null bytes e contenção por `path.resolve`). | Verificado (teste automatizado) |
| **Redação de segredos em logs** | `apps/api/src/logger.ts` (`redactSensitive`): mascara recursivamente chaves `token`, `secret`, `password`, `apikey`, `api_key`, `authorization`, `cookie` e `pin` como `[REDACTED]`. | Verificado (teste automatizado) |
| **Sanitização CSV (formula injection)** | `packages/core/src/csv.ts` (`escapeCsvCell`): prefixa com `'` células iniciadas por `=`, `+`, `-`, `@`, `\t` ou `\r` (exceto números assinados válidos) e escapa aspas/delimitadores RFC 4180. | Verificado |
| **Higiene DOM / XSS** | Varredura em `apps/pos/src`, `packages/core/src`, `packages/auth/src` e `packages/ai/src`: **0** ocorrências de `v-html`, `innerHTML`, `dangerouslySetInnerHTML`, `eval(` ou `new Function`. | Verificado |
| **Container non-root** | `Dockerfile`: executa como usuário `mercadin` (UID `1001`), build multi-stage sem `devDependencies` nem toolchains de compilação na imagem final. | Configurado |
| **Varredura de segredos (git)** | `scripts/secret-scan.mjs` (`pnpm security:scan`): verifica arquivos rastreados contra padrões de chaves Google/Gemini, GitHub PAT, AWS, Slack, chaves privadas e tokens `sk-*`. Integrado ao CI. | Verificado (0 achados) |

---

## 2. Itens Dependentes de Deploy (`needs_validation`)

Os controles abaixo pertencem à infraestrutura de implantação e **não podem ser garantidos apenas pelo código do repositório**:

1. **Terminação TLS (HTTPS):** configurar proxy reverso / plataforma (Cloud Run, Nginx, Caddy, Fly.io) com redirecionamento HTTPS e HSTS.
2. **`TRUST_PROXY`:** manter `false` em execução direta; ativar (`true`) somente atrás de proxy reverso confiável que sobrescreva `X-Forwarded-For` (evita spoofing de IP no rate limiter).
3. **Gestão de segredos:** injetar `API_ADMIN_TOKEN`, `GEMINI_API_KEY` e `GITHUB_ISSUES_TOKEN` via Secret Manager/variáveis seguras do provedor — nunca em `.env` versionado ou argumentos de build do Docker.
4. **Backup em nuvem (`gcs` / `s3`):** o núcleo open source permanece agnóstico e sem SDKs de nuvem; adapters de produção devem ser validados com bucket privado, versionamento e IAM de menor privilégio.
5. **Regras de firewall/rede:** ao usar Docker localmente, publicar a porta apenas em `127.0.0.1` quando não houver proxy reverso.

---

## 3. Como Reexecutar Localmente

```powershell
corepack.cmd pnpm security:scan
corepack.cmd pnpm -r test
```
