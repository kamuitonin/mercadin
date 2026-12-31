# Tasks Checklist: Piloto em Nuvem no Google Cloud (Fase 6)

**Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

- [ ] P001 Concluir e validar a base de `001-mercadin-open-source` (incluindo `apps/api` e `Dockerfile` genérico)
- [ ] P002 Criar ADR `docs/adr/006-optional-gcs-snapshot-storage.md` (adapter opcional e plugável)
- [ ] P003 Implementar adapter `GcsSnapshotStorage` opcional em `apps/api` (desligado por padrão)
- [ ] P004 Criar script de seed de demonstração para testes de campo
- [ ] P005 Criar `docs/gcp-pilot-checklist.md` (onboarding e roteiro de testes: produtos, estoque, caixa/vendas, fidelidade, reporte de bugs)
- [ ] P006 Solicitar confirmação explícita do mantenedor antes de criar qualquer recurso no Google Cloud
- [ ] P007 Provisionar ambiente `staging` isolado (Cloud Run `max-instances=1`, bucket GCS privado versionado, alertas de billing, secrets via Secret Manager)
- [ ] P008 Executar smoke test de `/health`, seed, venda de teste, snapshot e rollback no GCS
- [ ] P009 Entregar acesso controlado ao colega e acompanhar testes de campo
