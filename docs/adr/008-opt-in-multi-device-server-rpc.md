# ADR 008: Modo Multi-Dispositivo Opt-in via Server RPC (`POST /api/v1/rpc`)

- **Status:** Aceito
- **Data:** 2027-01-01
- **Contexto:** Quando o Mercadin é servido pelo `apps/api` (ex.: Docker, VPS ou Cloud Run com snapshots GCS), múltiplos dispositivos (desktop, tablet, celular) precisam enxergar o mesmo estoque, caixa, vendas, clientes e usuários (`@mercadin/auth`).

## Problema

Por padrão, o `apps/pos` usa SQLite local no navegador (`SqlJsAdapter` sobre IndexedDB). Isso garante execução local-first em 2 comandos sem servidor, mas isola os dados por dispositivo quando hospedado na nuvem.

## Decisão

Adicionar um modo **servidor multi-dispositivo opt-in e automático**, sem quebrar o padrão local-first:

1. **Detecção automática em runtime:** no boot de produção, `apps/pos` consulta `GET /api/v1/info`. Se responder `storageMode: "server"`, cria proxies tipados (`createRemoteServiceProxy`) para `MercadinService` e `AuthService` apontando para `POST /api/v1/rpc`. Caso contrário (`pnpm dev` standalone, `file://`, E2E ou `SERVER_SYNC_ENABLED=false`), cai automaticamente para o `SqlJsAdapter` local.
2. **Allowlist estrita de métodos:** `apps/api/src/rpc.ts` mantém listas explícitas (`CORE_RPC_METHODS` e `AUTH_RPC_METHODS`). Chamadas para qualquer método fora da lista (incluindo propriedades de protótipo) são rejeitadas com HTTP 400. Nunca há SQL arbitrário exposto ao navegador.
3. **Isolamento do modo de simulação:** `profile === 'simulation'` continua sempre em IndexedDB local, nunca gravando no banco central do servidor.
4. **Fail-closed em produção:**
   - Quando `APP_ACCESS_PASSWORD` está definido, o cookie `__session` (`HttpOnly`, HMAC-SHA256) protege `POST /api/v1/rpc`.
   - Em `NODE_ENV=production` sem `APP_ACCESS_PASSWORD`, `POST /api/v1/rpc` exige `API_ADMIN_TOKEN` via Bearer.
5. **Rate limiting adequado ao PDV:** `POST /api/v1/rpc` usa um bucket dedicado (`rpcLimiter`, mínimo 300 req/min) para não bloquear fluxos normais de venda/caixa no limite `sensitiveLimiter` (20 req/min).

## Consequências

- **Positivas:** mesmo estoque, vendas, caixa, fidelidade e contas de usuários (`owner`/`manager`/`staff`) em todos os dispositivos; zero regressão no modo local-first; nenhuma dependência externa adicionada.
- **Limitações:** suporta single-writer SQLite (`max-instances=1` no Cloud Run). Para múltiplas lojas ou alto volume concorrente no futuro, evoluir via ADR para Postgres/Cloud SQL ou libSQL.
