<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mercadin-lockup-dark.svg" />
    <img src="assets/brand/mercadin-lockup-light.svg" alt="Mercadin" width="260" />
  </picture>
</p>

<p align="center">
  <strong>PDV (Ponto de Venda) e gestão de estoque open source, local-first e agnóstico de nuvem para mercadinhos e comércios de bairro.</strong><br />
  <sub>Open-source, local-first, cloud-agnostic POS &amp; inventory manager for neighborhood grocery stores.</sub>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-161614.svg" /></a>
  <img alt="Node.js 20+" src="https://img.shields.io/badge/node-%3E%3D20-161614.svg" />
  <img alt="Vue 3" src="https://img.shields.io/badge/frontend-Vue%203-161614.svg" />
  <img alt="SQLite" src="https://img.shields.io/badge/database-SQLite-161614.svg" />
</p>

<p align="center">
  <strong><img src="assets/flags/br.svg" alt="BR" width="18" /> Português</strong> · <a href="README.en.md"><img src="assets/flags/ca.svg" alt="CA" width="18" /> English</a>
</p>

> **Escolha como rodar o Mercadin**
>
> - **No seu computador/tablet (100% local e gratuito):**
>   - Não é técnico(a)? → **[COMECE-AQUI.md](COMECE-AQUI.md)** *(guia passo a passo com texto pronto para pedir à IA instalar para você)*
>   - É dev? → **[Quickstart em 2 comandos](#quickstart-local-2-comandos-sem-conta-em-nuvem)** (`pnpm install` + `pnpm dev`)
> - **Na sua própria nuvem / servidor (clonando o repo ou via Docker):**
>   - **[Guias de Deploy (`docs/deploy/`)](docs/deploy/README.md)** — Docker, Google Cloud Run, VPS (Caddy), Fly.io e Railway.

---

## Quickstart Local (2 comandos, sem conta em nuvem)

Pré-requisitos: **Node.js >= 20** e **pnpm** via Corepack (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Abra o endereço exibido pelo Vite no navegador (por padrão `http://localhost:5173`). O banco SQLite roda localmente no navegador via WebAssembly (`sql.js`) com persistência automática em IndexedDB — nenhuma conta em nuvem ou servidor externo é necessário.

> **Windows PowerShell:** se a política de execução bloquear scripts `.ps1`, use `corepack.cmd pnpm ...` no lugar de `pnpm ...`.

### Backend HTTP opcional (`apps/api`)

Para cenários que desejam SQLite em arquivo no disco e backups/snapshots plugáveis:

```bash
pnpm dev:api
```

### Docker (opcional)

```bash
docker build -t mercadin:local .
docker run --rm -p 8787:8787 -v mercadin-data:/data mercadin:local
```

Acesse `http://localhost:8787` (e o healthcheck em `http://localhost:8787/health`). Veja os guias completos em [docs/deploy/](docs/deploy/README.md).

---

## Catálogo de Features

| Domínio | Recursos |
| --- | --- |
| **Frente de Caixa (PDV)** | Busca rápida; leitor de código de barras via câmera (`@zxing/browser`); venda por peso com teclado dedicado; pagamento misto (Dinheiro com troco, Pix e Cartão); venda **nunca bloqueia** com estoque zerado ou negativo (exibe aviso discreto); compras salvas; edição/estorno de vendas recentes; compartilhamento de recibo; simulação e cálculo de impostos. |
| **Produtos e Estoque** | Cadastro com SKU/EAN; importação CSV segura (proteção contra formula injection); ledger de estoque imutável (`entrada_compra`, `saida_venda`, `ajuste_manual`, `estorno`); custo médio ponderado (WAC) automático com reset limpo ao recuperar de estoque zerado/negativo. |
| **Sessão de Caixa e Resumo Diário** | Abertura com troco inicial; sangria; reforço; saldo esperado em tempo real; fechamento com apuração de diferença; painel de resumo diário. |
| **Clientes e Fidelidade (CRM)** | Cadastro de clientes; telefone normalizado em E.164 com seletor de país; programa de fidelidade integrado ao checkout e pós-venda; templates e disparo via SMS/WhatsApp. |
| **Controle de Acesso e Auditoria** | Autenticação opt-in (`@mercadin/auth`); RBAC por perfil; login com PIN pad; aprovação de supervisor para ações sensíveis; suporte a WebAuthn; audit log. |
| **Entrada por IA (Human-in-the-Loop)** | Camada isolada (`@mercadin/ai`) com Gemini Flash (BYOK), suporte a Ollama e matcher fuzzy determinístico. Gera sempre rascunhos para revisão humana obrigatória — nunca escreve diretamente no banco. |
| **Administração, Tema e Offline** | 6 presets de tema (`emerald`, `blue`, `violet`, `amber`, `rose`, `slate`) + cor customizada via CSS vars `brand-*`; suporte a dark mode opcional; i18n; operação 100% local-first. |
| **Backend HTTP Opcional (`apps/api`)** | Reaproveita 100% do `@mercadin/core` (`better-sqlite3`), SQLite em disco local por padrão, `/health`, logs estruturados, CORS/rate limiting, validação `zod` e interface plugável `SnapshotStorage` (local, GCS, S3/R2). |

---

## Princípios de Engenharia

- **Precisão inteira:** dinheiro sempre em centavos (`*_cents`) e quantidades em milésimos (`*_milli`) — sem ponto flutuante em cálculos financeiros ou de estoque.
- **Ledger imutável:** toda movimentação de estoque deixa rastro auditável.
- **Agnóstico de nuvem:** roda localmente em 2 comandos; integrações com nuvem são opcionais e plugáveis.
- **Pacotes independentes de framework:** `@mercadin/core`, `@mercadin/auth` e `@mercadin/ai` não dependem do Vue.
- **Segurança por padrão:** nenhum segredo no repositório, endpoints administrativos em fail-closed (`API_ADMIN_TOKEN`) e sanitização CSV/HTML.

---

## Estrutura do Monorepo

```text
mercadin/
├── apps/
│   ├── pos/                    # @mercadin/pos — Frontend Vue 3 + TypeScript + Vite + Tailwind
│   └── api/                    # @mercadin/api — Backend HTTP opcional (SQLite local + SnapshotStorage)
├── packages/
│   ├── core/                   # @mercadin/core — Domínio puro, schema SQLite, migrations e adapters
│   ├── auth/                   # @mercadin/auth — Autenticação opt-in, RBAC, WebAuthn e audit log
│   └── ai/                     # @mercadin/ai — Gemini BYOK, Ollama e matcher fuzzy determinístico
├── e2e/                        # Suíte Playwright E2E de paridade funcional
├── assets/brand/               # Kit oficial de logotipo SVG (claro, escuro, ícone)
├── docs/
│   ├── adr/                    # Architecture Decision Records (001–005)
│   └── deploy/                 # Guias genéricos: Docker, Cloud Run, VPS/Fly/Railway
├── .env.example                # Referência de variáveis de ambiente (sem segredos)
├── Dockerfile                  # Build multi-stage agnóstico de provedor
├── DESIGN.md                   # Contrato visual e tokens semânticos
├── COMECE-AQUI.md              # Guia simples para donos de mercadinho (com prompt para IA)
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE                     # Apache License 2.0
```

---

## Comandos Úteis

| Comando | Descrição |
| --- | --- |
| `pnpm dev` | Inicia o frontend Vue 3 (`@mercadin/pos`) em modo desenvolvimento |
| `pnpm dev:api` | Compila e inicia o backend HTTP opcional (`@mercadin/api`) |
| `pnpm typecheck` | Verificação de tipos em todo o monorepo |
| `pnpm test` | Executa testes unitários e de integração (Vitest) |
| `pnpm test:e2e` | Executa a suíte E2E no navegador (Playwright) |
| `pnpm build` | Build de produção de todos os pacotes e apps |
| `pnpm security:scan` | Varredura local contra segredos em arquivos rastreados pelo Git |

---

## Deploy (Opcional e Agnóstico de Nuvem)

Guias genéricos e independentes de provedor em [`docs/deploy/`](docs/deploy/README.md):

- [Visão geral e matriz de opções](docs/deploy/README.md)
- [Docker e Docker Compose](docs/deploy/docker.md)
- [Google Cloud Run](docs/deploy/gcp-cloud-run.md)
- [VPS (Caddy), Fly.io e Railway](docs/deploy/vps-fly-railway.md)

Variáveis de ambiente documentadas em [`.env.example`](.env.example).

---

## Documentação e Arquitetura

- [DESIGN.md](DESIGN.md) — Sistema visual, tipografia, tokens e acessibilidade
- [ADR 001 — Monorepo e Arquitetura Local-First](docs/adr/001-monorepo-local-first.md)
- [ADR 002 — DbAdapter Assíncrono e Precisão Inteira](docs/adr/002-async-db-adapter-integer-precision.md)
- [ADR 003 — Ledger Imutável, Custo Médio Ponderado e Estoque Negativo](docs/adr/003-immutable-stock-ledger-wac-negative-stock.md)
- [ADR 004 — Camada de IA Isolada (BYOK) e Revisão Humana Obrigatória](docs/adr/004-isolated-ai-byok-human-in-the-loop.md)
- [ADR 005 — Autenticação Opt-In, RBAC e Audit Log](docs/adr/005-opt-in-auth-rbac-audit-log.md)

## Comunidade e Contribuição

- [COMECE-AQUI.md](COMECE-AQUI.md) — Guia simples para quem não é técnico (com prompt assistido por IA)
- [CONTRIBUTING.md](CONTRIBUTING.md) — Como configurar o ambiente, padrões e fluxo de PR
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — Código de Conduta da comunidade
- [SECURITY.md](SECURITY.md) — Política de segurança e reporte privado de vulnerabilidades

## Licença

Distribuído sob a [Apache License 2.0](LICENSE).
