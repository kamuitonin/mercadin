# Deploy Genérico no Google Cloud Run

Este guia descreve como publicar a imagem Docker genérica do **Mercadin** no Google Cloud Run sem acoplar o repositório a nenhum projeto ou cliente específico.

> **Atenção sobre SQLite no Cloud Run:** o sistema de arquivos local de uma instância Cloud Run é **efêmero**. Se você usar `apps/api` com `better-sqlite3`, não dependa apenas do disco do container. Configure backups via `SNAPSHOT_STORAGE=gcs` (Google Cloud Storage) e/ou monte um bucket/volume apropriado conforme sua política de disponibilidade e número de réplicas (evite múltiplas instâncias gravando simultaneamente no mesmo arquivo SQLite).

## Pré-requisitos

- Conta no Google Cloud com billing habilitado.
- `gcloud` CLI autenticado (`gcloud auth login`).
- Variáveis genéricas definidas no seu shell:

```bash
export PROJECT_ID=<seu-project-id>
export REGION=<sua-regiao> # ex.: southamerica-east1
export SERVICE_NAME=mercadin
export REPO_NAME=mercadin
export IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest"
```

## 1. Publicar imagem no Artifact Registry

```bash
gcloud artifacts repositories create "$REPO_NAME" \
  --repository-format=docker \
  --location="$REGION" \
  --project="$PROJECT_ID"

gcloud builds submit \
  --tag="$IMAGE_URI" \
  --project="$PROJECT_ID" .
```

*(Alternativa: use a imagem publicada em `ghcr.io/kamuitonin/mercadin` se estiver disponível.)*

## 2. Criar segredo para `API_ADMIN_TOKEN`

Gere um token forte e salve no Secret Manager (nunca passe tokens diretamente em linha de comando ou no Git):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" \
  | gcloud secrets create mercadin-admin-token \
      --data-file=- \
      --project="$PROJECT_ID"
```

## 3. Deploy no Cloud Run

```bash
gcloud run deploy "$SERVICE_NAME" \
  --image="$IMAGE_URI" \
  --region="$REGION" \
  --project="$PROJECT_ID" \
  --port=8787 \
  --max-instances=1 \
  --allow-unauthenticated \
  --set-env-vars="NODE_ENV=production,HOST=0.0.0.0,TRUST_PROXY=true,LOG_LEVEL=info,CORS_ORIGINS=https://<seu-dominio-ou-url-cloud-run>,SNAPSHOT_STORAGE=gcs,SNAPSHOT_GCS_BUCKET=<seu-bucket-privado>,SNAPSHOT_GCS_PREFIX=mercadin/snapshots" \
  --set-secrets="API_ADMIN_TOKEN=mercadin-admin-token:latest"
```

> **Por que `--max-instances=1`?** Enquanto o backend usar SQLite em arquivo, manter uma única instância evita corrupção por escrita concorrente entre réplicas.

## 4. (Opcional) Envio automático de sugestões e bugs para o GitHub

Para que o formulário in-app (**Sugestões e bugs**) crie issues automaticamente no GitHub sem cair no modo fallback:

1. Crie um *Fine-grained Personal Access Token* no GitHub com escopo mínimo **Issues: Read and write** apenas no repositório alvo.
2. Salve o token no Secret Manager (ex.: `mercadin-github-issues-token`).
3. Na revisão do serviço no Cloud Run (**Variables & Secrets**), configure:
   - Secret mapeado como variável de ambiente: `GITHUB_ISSUES_TOKEN` → `mercadin-github-issues-token:latest`
   - Variável de ambiente: `GITHUB_ISSUES_REPO=<owner>/<repo>` (ex.: `kamuitonin/mercadin`)

Depois do deploy, confirme que `${SERVICE_URL}/api/v1/info` retorna `"featureRequestsEnabled": true`.

## 5. Verificação

```bash
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" --region="$REGION" --project="$PROJECT_ID" --format='value(status.url)')
curl -fsS "${SERVICE_URL}/health"
```

## 6. Lembrete de Custos

Verifique os limites do free tier e configure alertas de orçamento (Budgets & Alerts) antes de colocar um serviço em produção.
