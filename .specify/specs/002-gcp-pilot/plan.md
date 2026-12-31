# Implementation Plan: Piloto em Nuvem no Google Cloud

**Spec**: [spec.md](spec.md) | **Depende de**: [001-mercadin-open-source](../001-mercadin-open-source/plan.md)

## Arquitetura do Piloto

```text
Navegador (Tablet / Desktop do Colega)
            │ HTTPS
            ▼
Google Cloud Run (apps/api + static Vue 3 build)
  - min-instances: 0 (scale-to-zero)
  - max-instances: 1 (single-writer SQLite)
  - /health, logs estruturados (Cloud Logging), rate limiting
  - Proxy Gemini API (tier gratuito) + Feature Requests -> GitHub Issues
            │
            ├── SQLite local (/tmp ou volume local do container) via @mercadin/core
            └── SnapshotStorage (GCS Adapter)
                      │
                      ▼
            Google Cloud Storage (bucket privado versionado)
              - backups automáticos (antes de migrations, periódico, SIGTERM)
              - rollback manual/rápido para snapshot anterior
```

## Onde Vivem os Arquivos de Infra do Piloto
- **No repo público (genérico):** apenas o adapter opcional `GcsSnapshotStorage` em `apps/api` (ativado somente se `SNAPSHOT_STORAGE=gcs`), o `Dockerfile` genérico e o guia neutro `docs/deploy/gcp-cloud-run.md`.
- **Fora do repo público (ou em repo privado de infra):** IDs reais do projeto GCP, nomes de buckets, domínios, secrets, `.env.staging`, `.env.prod` e dados reais do mercadinho.

## Riscos e Mitigações
- **Single-instance SQLite:** fixar `max-instances=1` no Cloud Run; se o uso crescer para múltiplos caixas/unidades simultâneas no futuro, avaliar evolução via ADR para banco gerenciado (ex.: Cloud SQL / Postgres ou Turso/libSQL).
- **Perda de dados em restart do container:** restaurar o snapshot mais recente do GCS no startup antes de aceitar tráfego e fazer upload síncrono no shutdown gracioso (`SIGTERM`) + backups periódicos.
- **Custos inesperados:** configurar alertas de orçamento (budget alerts) no GCP antes de liberar acesso ao colega.
