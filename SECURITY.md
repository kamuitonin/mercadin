# Política de Segurança

A segurança do **Mercadin** e de quem o utiliza em comércios reais é prioridade. Obrigado por ajudar a manter o projeto seguro.

## Versões Suportadas

| Versão / Branch | Status |
| --- | --- |
| Branch de desenvolvimento ativa / último release `v0.1.x` | Suportada |
| Versões anteriores | Não suportadas |

## Como Reportar uma Vulnerabilidade

**Não abra uma issue pública** para relatar falhas de segurança.

Use o canal privado de avisos de segurança do GitHub:

- **Reportar privadamente:** https://github.com/kamuitonin/mercadin/security/advisories/new

Inclua, quando possível:

- Descrição clara do problema e impacto potencial.
- Passos para reproduzir ou prova de conceito (PoC) mínima.
- Versão/commit afetado e modo de execução (local-first no navegador, `apps/api` ou Docker).
- Sugestão de mitigação, se tiver.

**Não inclua** segredos reais, tokens ativos ou dados reais de clientes no relato.

### Prazo esperado de resposta

- Confirmação de recebimento: até **5 dias úteis**.
- Avaliação inicial e plano de correção: conforme severidade e disponibilidade dos mantenedores.
- Divulgação coordenada: somente após publicação de correção ou mitigação.

## Práticas de Segurança do Projeto

- **Local-first por padrão:** os dados do PDV ficam no dispositivo do usuário (`sql.js` + IndexedDB) sem envio automático para servidores externos.
- **Zero segredos no repositório:** `.env.example` contém apenas placeholders e o comando `pnpm security:scan` é executado em CI.
- **Endpoint de snapshots em fail-closed:** em `apps/api`, `/api/v1/snapshots` exige `API_ADMIN_TOKEN` (Bearer) e fica desabilitado (HTTP 503) quando não configurado.
- **Controles HTTP:** validação com `zod`, CORS configurável por lista de origens (`CORS_ORIGINS`), rate limiting por IP e `TRUST_PROXY` desligado por padrão.
- **Proteção contra CSV formula injection:** importação/exportação sanitizada no `@mercadin/core`.
- **IA isolada (human-in-the-loop):** prompts e respostas passam por validação e revisão humana obrigatória antes de qualquer escrita no banco.

## Escopo de Implantação

Para orientações de endurecimento em produção (HTTPS, `TRUST_PROXY`, gestão de segredos e `CORS_ORIGINS`), consulte [docs/deploy/README.md](docs/deploy/README.md).
