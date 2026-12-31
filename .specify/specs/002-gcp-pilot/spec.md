# Feature Specification: Piloto em Nuvem no Google Cloud (Mercadinho do Colega)

**Feature Branch**: `feat/gcp-pilot` (a criar a partir da release estável de `001-mercadin-open-source`)
**Created**: 2026-12-31
**Status**: Draft (separada do produto open source)
**Dependência**: Consome o build/imagem Docker genérica e a interface `SnapshotStorage` de [001-mercadin-open-source](../001-mercadin-open-source/spec.md).

> **Regra de Isolamento:** Este documento e qualquer configuração específica do piloto (projeto GCP, bucket, domínio, variáveis e dados do mercadinho) **não devem acoplar o core open source do Mercadin ao Google Cloud** e **nenhum segredo ou dado real do cliente pode entrar no repositório público**.

## Objetivo (Fase 6)

Disponibilizar um ambiente isolado, seguro e de custo mínimo/gratuito no **Google Cloud (GCP)** para testes reais de campo no mercadinho do colega, com:
- Banco centralizado via `apps/api` no **Cloud Run** (`max-instances=1` no piloto) + **SQLite** (`@mercadin/core` via `better-sqlite3`).
- Persistência e snapshots versionados + estratégia de rollback no **Google Cloud Storage (GCS)** usando o adapter plugável do Mercadin.
- Separação clara de variáveis (`dev` / `staging` / `prod`).
- Script de seed de demonstração, logs estruturados e endpoint `/health`.
- Checklist de onboarding e testes de campo (produtos, estoque, caixa/vendas e reporte de bugs).

## Requisitos do Piloto

1. **Hospedagem Enxuta (Tier Gratuito / Custo Mínimo):**
   - Cloud Run em região econômica com `min-instances=0` (scale-to-zero) e `max-instances=1` (garante consistência do SQLite).
   - Bucket GCS privado na mesma região com versionamento e política de lifecycle para retenção de backups.
   - Gemini API no tier gratuito (proxy em `apps/api`) com rate limiting por sessão/IP.
2. **Isolamento de Ambientes:**
   - Configurações separadas para `dev` (local), `staging` (piloto do colega) e `prod`.
   - Segredos gerenciados via Google Secret Manager ou variáveis protegidas no deploy (nunca em arquivos versionados).
3. **Resiliência e Operação:**
   - Endpoint `/health` verificando status da API e acesso ao banco SQLite.
   - Logs estruturados compatíveis com Cloud Logging.
   - Snapshot automático no GCS antes de migrations, periodicamente e no shutdown gracioso (`SIGTERM`).
   - Procedimento documentado de restore/rollback a partir de qualquer snapshot versionado.
4. **Onboarding e Testes de Campo:**
   - Seed de demonstração (produtos, categorias, estoque inicial e sessão de caixa exemplo).
   - Checklist guiado cobrindo: cadastro de produtos, leitura de código de barras, entradas/ajustes de estoque, abertura/fechamento de caixa, vendas com pagamento misto, fidelidade e fluxo de reporte de bugs/feature requests.

## Gate de Confirmação
- **Obrigatório:** solicitar confirmação explícita do mantenedor antes de criar projeto, bucket, serviço Cloud Run, Secret Manager ou qualquer recurso que possa gerar custo no Google Cloud.
