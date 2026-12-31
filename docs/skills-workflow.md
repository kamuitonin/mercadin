# Fluxo de Skills e Ferramentas — Mercadin

**Branch de Referência**: `feat/evolution-open-source`
**Fase**: Fase 2 — Skills e Ferramentas de Evolução (`T008`–`T014`)
**Spec**: [.specify/specs/001-mercadin-open-source/spec.md](../.specify/specs/001-mercadin-open-source/spec.md)

---

## 1. Inventário do Ambiente (`T008`)

### Já disponíveis antes da Fase 2
| Recurso | Escopo / Local | Papel |
| --- | --- | --- |
| **Spec-Kit** (`specify.exe`) | Workspace (`.specify/` e `.gemini/commands/speckit.*.toml`) | Fonte da verdade de constituição, specs, planos e checklists (`001-mercadin-open-source`, `002-gcp-pilot`). |
| **`security-audit`** | Global (`~/.gemini/config/skills/security-audit`) | Auditoria de segurança e revisão de vulnerabilidades (Fase 4). |
| **Plugins / Built-ins** | Antigravity (`github`/`gh`, `cloudflare`, `coderabbit`) | Operações de repositório/PR, revisão de código e guias de plataforma. |

### Instaladas na Fase 2 (`T009`–`T013`)
| Skill / Ferramenta | Origem | Local | Tamanho local | Status |
| --- | --- | --- | --- | --- |
| **Ponytail** | `DietrichGebert/ponytail` | `.agents/skills/ponytail/` | ~3,5 KB (1 arquivo) | Instalada (obrigatória) |
| **Impeccable** | `pbakaus/impeccable` | `.agents/skills/impeccable/` | ~2,2 MB (68 arquivos) | Instalada (obrigatória) |
| **`logo-design`** (`logo-design-skill`) | `kaankiziltug/logo-design-skill` | `.agents/skills/logo-design/` | ~10,6 MB (1.462 arquivos) | Instalada (obrigatória) |
| **Archify** | `tt-a1i/archify` | `.agents/skills/archify/` | ~27,1 MB (814 arquivos) | Instalada (complementar) |
| **Playwright (`@playwright/test`)** | npm (`1.66.1`) | `package.json`, `playwright.config.ts`, `e2e/` | `devDependency` + Chromium | Configurado (complementar) |

---

## 2. Instalação Reprodutível e Higiene do Repositório

Para manter o repositório open source leve e sem ~40 MB (2.345 arquivos) de código de terceiros versionado no Git:

- `.agents/skills/` está listado no `.gitignore`.
- [`skills-lock.json`](../skills-lock.json) é **versionado no Git** com o `commit` e o `computedHash` exatos de cada skill.
- Qualquer pessoa ou ambiente pode restaurar exatamente as mesmas skills com:

```bash
npx -y skills@latest install
```

> **Nota de segurança:** skills executam instruções com permissões do agente. Sempre revisar o diff e os avisos do `skills.sh` antes de atualizar `skills-lock.json`. Em especial, **não permitir** que nenhuma skill altere arquivos de configuração global (`CLAUDE.md`, `GEMINI.md` global ou `~/.gemini/`) automaticamente.

Avaliações registradas na instalação via `skills.sh`:
- `ponytail`: Gen `Safe` · Socket `0 alerts` · Snyk `Low`
- `logo-design`: Gen `Safe` · Socket `0 alerts` · Snyk `Low`
- `impeccable`: Gen `Safe` · Socket `1 alert (gptAnomaly)` · Snyk `Medium`
- `archify`: Gen `Medium` (menciona edição de config global, download de ícones e scripts locais — revisar antes de atualizar) · Socket `0 alerts` · Snyk `Low`

---

## 3. Papel de Cada Skill no Fluxo do Mercadin

| Ferramenta | Gatilho / Quando usar | Fases | Entregáveis no projeto |
| --- | --- | --- | --- |
| **Spec-Kit** | Início de fase, mudança de escopo, atualização de requisitos ou ADR. | Todas (1–7) | `.specify/memory/constitution.md`, `spec.md`, `plan.md`, `tasks.md`. |
| **Ponytail** | Qualquer tarefa de implementação, refatoração, revisão de dependências ou código. | Todas (2–7) | Mudanças mínimas, sem over-engineering nem abstrações desnecessárias (YAGNI). |
| **Impeccable** | Criação/evolução de UI, revisão visual, acessibilidade, tokens e dark mode. | 3, 3.5, 5 | `DESIGN.md`, tokens WCAG AA, UI Vue 3 anti-slop (Warm Paper `#F6F5F1` + Charcoal `#161614` + `tabular-nums`). |
| **`logo-design`** | Criação e refinamento de marca, ícone, favicon e lockups SVG. | 3, 5 | Logo SVG (claro/escuro), ícone quadrado, favicon e uso no `README.md`. |
| **Playwright** | Antes e depois de migrar telas React → Vue 3 e no pipeline CI. | 3.5, 4 | `e2e/smoke.spec.ts` (Fase 2), suíte E2E de contrato (Fase 3.5) e validação CI (Fase 4). |
| **Archify** | Mapear arquitetura do monorepo TypeScript (`apps/*`, `packages/*`), fluxos e revisão de PRs. | 2, 3.5, 4, 7 | Diagramas HTML/SVG determinísticos com evidência de código em `docs/`. |

---

## 4. Avaliação: Graphify vs. Archify (`T013`)

| Critério | Graphify (`Graphify-Labs/graphify`) | Archify (`tt-a1i/archify`) |
| --- | --- | --- |
| **Runtime / Instalação** | Python 3.11+, `uv`/`pip` e grammars `tree-sitter` (etapas extras no Windows/CI). | **Node.js nativo** (`>= 18`), alinhado ao ecossistema TypeScript/`pnpm` do Mercadin. |
| **Análise TypeScript** | AST local via `tree-sitter`, voltada a grafo consultável (`graph.json` + MCP). | Análise estática local de imports, chamadas e fronteiras entre módulos (sem envio para nuvem). |
| **Saída Principal** | Knowledge graph (`graph.json`, `GRAPH_REPORT.md`, `graph.html`) para consulta contínua do agente. | Diagramas HTML/SVG **interativos e validados deterministicamente** com referências às linhas de código. |
| **Uso no Mercadin** | Melhor se o repo crescer para centenas de módulos e precisarmos de servidor MCP de busca em grafo. | **Ideal agora** para documentar o monorepo open source (`core`, `auth`, `ai`, `pos`, `api`), guiar a migração React → Vue 3 e apoiar revisões de PR. |

**Decisão:** adotar **Archify** na Fase 2. O Graphify pode ser reavaliado futuramente caso o repositório exija um grafo persistente consultável via MCP.

---

## 5. Fora de Escopo por Ora

- **Tasteskill:** explicitamente mantida **fora de escopo** nesta fase para evitar sobreposição com o **Impeccable** e o contrato visual já estabelecido em `DESIGN.md`.

---

## 6. Como Validar Localmente

```powershell
# Listar skills instaladas no workspace
npx.cmd -y skills@latest list

# Restaurar skills a partir de skills-lock.json (em um clone novo)
npx.cmd -y skills@latest install

# Rodar checks do monorepo (no Windows PowerShell sem shim pnpm no PATH)
corepack.cmd pnpm -r typecheck
corepack.cmd pnpm -r test
corepack.cmd pnpm -r build

# Rodar smoke test E2E (Playwright / Chromium)
corepack.cmd pnpm test:e2e
```

> Em ambientes Linux/macOS ou Windows com `pnpm` no `PATH`, substitua `corepack.cmd pnpm` por `pnpm`.
