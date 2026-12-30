# ADR 005 — Autenticação Opt-in, RBAC Flexível e Log de Auditoria Imutável

## Status

Accepted

## Contexto

O Mercadin nasceu como um PDV local-first de atrito zero para pequenos mercadinhos familiares. Em muitos estabelecimentos, o próprio dono opera o caixa e não precisa de telas de login. Porém, à medida que a loja contrata funcionários (caixa, estoquista, gerente), surgem necessidades de responsabilização:
- Saber quem registrou cada venda, sangria, ajuste de estoque ou cancelamento.
- Restringir operações sensíveis (custo de compra, lucro estimado, configurações da loja, gestão de usuários) sem engessar o fluxo do balcão.
- Permitir desbloqueio rápido no caixa (PIN ou biometria do dispositivo) e liberação pontual de supervisor (override) sem encerrar a sessão do operador.
- Manter um histórico de auditoria imutável para conferência e exportação em CSV.

## Decisão

1. **Isolamento em pacote dedicado (`@mercadin/auth`):**
   - `@mercadin/core` e `@mercadin/ai` permanecem desacoplados e sem conhecimento de autenticação ou usuários.
   - `@mercadin/auth` utiliza sua própria tabela de controle de versão (`auth_schema_migrations`), deixando `schema_migrations` do core intacta.
   - As migrações criam `auth_config`, `users`, `role_permissions`, `user_biometrics` e `audit_logs` no mesmo SQLite local (`DbAdapter`), compatível tanto com `better-sqlite3` quanto com `sql.js`.

2. **Opt-in por padrão (zero atrito):**
   - Em novas instalações, `auth_config.enabled = 0`.
   - `createGuardedMercadinService` delega todas as chamadas diretamente ao `MercadinService` quando `enabled = false`, sem exigir login.
   - Ao ativar, cria-se a conta do proprietário (`owner`) e gera-se um código de recuperação (`XXXX-XXXX-XXXX-XXXX`) exibido uma única vez; apenas seu hash é salvo.
   - Desativar a autenticação exige papel `owner` e confirmação de senha.

3. **RBAC flexível com proteção contra bloqueio acidental:**
   - Três papéis: `owner`, `manager`, `staff`.
   - 17 permissões granulares persistidas em `role_permissions`, configuráveis em matriz pelo proprietário.
   - `OWNER_LOCKED_PERMISSIONS` (`admin.users`, `admin.permissions`, `admin.settings`, `audit.view`, `audit.export`) nunca podem ser removidas de `owner`.
   - O sistema impede desativar ou rebaixar o último `owner` ativo.

4. **Múltiplos métodos locais (zero dependências externas de cripto):**
   - Senha e PIN (4–6 dígitos) e código de recuperação são protegidos com **PBKDF2-SHA256** (100.000 iterações, salt aleatório de 16 bytes) via Web Crypto API (`globalThis.crypto.subtle`) e comparação em tempo constante.
   - Biometria local via **WebAuthn** (`@mercadin/auth/webauthn`), estritamente detectada por capacidade (`window.isSecureContext` + `PublicKeyCredential` + autenticador de plataforma). Funciona em `localhost`/HTTPS e degrada silenciosamente para senha/PIN em `file://`.
   - **Override de supervisor** (`verifySupervisorOverride` + `voidSaleWithOverride`) valida um superior sem trocar o operador logado e registra ambos (`actor_*` e `authorizer_*`) no log.

5. **Log de auditoria append-only:**
   - Toda mutação executada através do `GuardedMercadinService` (quando ativo) e todo evento de autenticação/RBAC gera um registro imutável em `audit_logs` com UUIDv7, timestamp ISO, ator, autorizador (quando aplicável), entidade e metadados JSON sem segredos.
   - Suporte a filtros, paginação e exportação em CSV RFC-4180 com BOM UTF-8.

6. **Isolamento do modo de simulação:**
   - Bancos de simulação/sandbox devem permanecer completamente isolados dos registros reais de autenticação e auditoria da loja.

## Consequências

- **Positivas:** preserva a experiência de abertura instantânea para quem não quer login; oferece segurança local robusta e auditável para quem opera com equipe; zero dependências nativas ou externas de criptografia; compatibilidade total com `better-sqlite3` e `sql.js`.
- **Negativas / Trade-offs:** em ambiente puramente local sem servidor, quem tiver acesso físico irrestrito ao arquivo SQLite/navegador pode manipular o armazenamento local. A proteção tem como foco responsabilização operacional e controle de acesso na interface do PDV, não resistência contra adversário com acesso root ao dispositivo. Biometria WebAuthn não está disponível em builds `file://`.
