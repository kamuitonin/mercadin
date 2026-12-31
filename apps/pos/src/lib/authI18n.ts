export const AUTH_MESSAGES: Record<'pt' | 'en', Record<string, string>> = {
  pt: {
    // Common
    'common.cancel': 'Cancelar',
    'common.confirm': 'Confirmar',
    'common.save': 'Salvar',
    'common.saving': 'Salvando...',
    'common.close': 'Fechar',
    'common.copy': 'Copiar',
    'common.copied': 'Copiado!',
    'common.search': 'Buscar',
    'common.clear': 'Limpar',
    'common.refresh': 'Atualizar',
    'common.edit': 'Editar',
    'common.remove': 'Remover',
    'common.active': 'Ativo',
    'common.inactive': 'Inativo',
    'common.never': 'Nunca',
    'common.loading': 'Carregando...',
    'common.none': '—',
    'common.all': 'Todos',
    'common.back': 'Voltar',
    'common.continue': 'Continuar',
    'common.retry': 'Tentar novamente',
    'common.show': 'Mostrar',
    'common.hide': 'Ocultar',

    // Roles
    'role.owner': 'Proprietário',
    'role.manager': 'Gerente',
    'role.staff': 'Operador',
    'role.owner.desc': 'Acesso total ao sistema, usuários, permissões e auditoria.',
    'role.manager.desc': 'Gerencia caixa, produtos, estoque, resumos e visualiza auditoria.',
    'role.staff.desc': 'Opera o PDV, abre/fecha caixa e consulta produtos.',

    // Auth methods
    'method.pin': 'PIN',
    'method.biometry': 'Biometria',
    'method.password': 'Senha',

    // Login screen
    'login.title': 'Acesso ao Sistema',
    'login.subtitle': 'Selecione seu usuário e informe sua credencial.',
    'login.usersHeading': 'Usuários ativos',
    'login.otherAccount': 'Entrar com outro usuário',
    'login.backToUsers': 'Selecionar da lista',
    'login.username': 'Usuário',
    'login.usernamePlaceholder': 'ex: maria',
    'login.password': 'Senha',
    'login.passwordPlaceholder': 'Digite sua senha',
    'login.pin': 'PIN (4 a 6 dígitos)',
    'login.pinEnter': 'Digite seu PIN',
    'login.submit': 'Entrar',
    'login.signingIn': 'Verificando...',
    'login.biometryTitle': 'Autenticação Biométrica',
    'login.biometryPrompt': 'Use Touch ID, Face ID, Windows Hello ou digital deste dispositivo.',
    'login.biometryButton': 'Usar biometria',
    'login.biometryWaiting': 'Aguardando confirmação...',
    'login.biometryUnavailable': 'Biometria não disponível neste navegador ou contexto (requer HTTPS ou localhost).',
    'login.biometryNotEnrolled': 'Nenhuma biometria cadastrada para este usuário.',
    'login.pinNotConfigured': 'Este usuário ainda não possui PIN cadastrado.',
    'login.noUsersFound': 'Nenhum usuário ativo encontrado.',
    'login.forgotOwnerPassword': 'Esqueci a senha do proprietário',
    'login.selectedUser': 'Usuário selecionado',
    'login.pinConfigured': 'PIN ativo',
    'login.bioCount': '{count} bio',

    // Recovery flow
    'recovery.title': 'Recuperar senha do proprietário',
    'recovery.subtitle': 'Use seu código de recuperação único para redefinir a senha. Um novo código será gerado.',
    'recovery.username': 'Usuário do proprietário',
    'recovery.code': 'Código de recuperação',
    'recovery.codePlaceholder': 'XXXX-XXXX-XXXX-XXXX',
    'recovery.newPassword': 'Nova senha',
    'recovery.confirmPassword': 'Confirmar nova senha',
    'recovery.submit': 'Redefinir senha',
    'recovery.resetting': 'Redefinindo...',
    'recovery.passwordMismatch': 'As senhas não coincidem.',
    'recovery.passwordTooShort': 'A senha deve ter pelo menos 6 caracteres.',
    'recovery.successTitle': 'Senha redefinida com sucesso',
    'recovery.successSubtitle': 'Seu código anterior foi invalidado. Salve o novo código abaixo em local seguro:',
    'recovery.savedCheckbox': 'Salvei meu novo código de recuperação em local seguro.',
    'recovery.backToLogin': 'Voltar para o login',
    'recovery.continueToLogin': 'Ir para o login',

    // PinPad
    'pinpad.clear': 'Limpar',
    'pinpad.backspace': 'Apagar',
    'pinpad.submit': 'Confirmar',
    'pinpad.digitsHint': '{min}–{max} dígitos',

    // Supervisor Override Modal
    'override.defaultTitle': 'Autorização de Supervisor',
    'override.defaultDesc': 'Um usuário autorizado precisa confirmar esta ação. Sua sessão atual não será alterada.',
    'override.requiredPermission': 'Permissão necessária',
    'override.selectSupervisor': 'Autorizador',
    'override.noEligibleUsers': 'Nenhum usuário com esta permissão está na lista. Use usuário e senha.',
    'override.authorize': 'Autorizar ação',
    'override.authorizing': 'Verificando...',
    'override.biometryPrompt': 'Confirme a biometria do supervisor autorizado.',
    'override.biometryButton': 'Autorizar com biometria',
    'override.orCredentials': 'Informar usuário manualmente',

    // Access Control Screen
    'access.title': 'Acesso e Auditoria',
    'access.subtitle': 'Controle de usuários, permissões por perfil e histórico imutável de ações.',
    'access.tab.users': 'Usuários',
    'access.tab.permissions': 'Permissões',
    'access.tab.audit': 'Auditoria',
    'access.simulationNotice': 'O modo de simulação roda sem autenticação para testes rápidos.',
    'access.lockNow': 'Bloquear agora',

    // Opt-in setup
    'setup.badge': 'Recurso opcional',
    'setup.title': 'Ativar controle de acesso',
    'setup.subtitle': 'Por padrão o Mercadin funciona sem login. Ative apenas quando precisar de múltiplos operadores, aprovações ou auditoria.',
    'setup.feature.rbac.title': 'Perfis e permissões (RBAC)',
    'setup.feature.rbac.desc': 'Separe ações de Proprietário, Gerente e Operador com matriz editável.',
    'setup.feature.auth.title': 'Login rápido com PIN ou Biometria',
    'setup.feature.auth.desc': 'Troca rápida no caixa com PIN numérico ou autenticador do dispositivo (HTTPS/localhost).',
    'setup.feature.audit.title': 'Log de auditoria imutável',
    'setup.feature.audit.desc': 'Registre vendas, estornos com supervisor, ajustes de estoque e exporte em CSV.',
    'setup.createOwnerTitle': 'Criar conta de Proprietário',
    'setup.createOwnerDesc': 'Esta conta terá acesso administrativo total e receberá um código de recuperação único.',
    'setup.reenableTitle': 'Reativar controle de acesso',
    'setup.reenableDesc': 'Confirme a senha de uma conta de Proprietário existente. Um novo código de recuperação será gerado.',
    'setup.username': 'Usuário',
    'setup.usernamePlaceholder': 'ex: admin',
    'setup.displayName': 'Nome completo',
    'setup.displayNamePlaceholder': 'ex: Carlos Silva',
    'setup.password': 'Senha',
    'setup.passwordHint': 'Mínimo de 6 caracteres',
    'setup.confirmPassword': 'Confirmar senha',
    'setup.pinOptional': 'PIN rápido (opcional)',
    'setup.pinHint': '4 a 6 dígitos numéricos',
    'setup.enableButton': 'Ativar controle de acesso',
    'setup.reenableButton': 'Reativar controle de acesso',
    'setup.enabling': 'Ativando...',

    // One-time Recovery Code confirmation
    'recoveryModal.title': 'Guarde seu código de recuperação',
    'recoveryModal.warning': 'Este código aparece apenas uma vez. Ele é a única forma de recuperar a senha do proprietário se você esquecê-la (o Mercadin é 100% local).',
    'recoveryModal.codeLabel': 'Código de recuperação único',
    'recoveryModal.checkbox': 'Confirmo que salvei meu código de recuperação em local seguro.',
    'recoveryModal.done': 'Concluir ativação',

    // Users tab
    'users.heading': 'Usuários',
    'users.count': '{count} usuário(s)',
    'users.newUser': 'Novo usuário',
    'users.showInactive': 'Mostrar inativos',
    'users.searchPlaceholder': 'Filtrar por nome ou usuário...',
    'users.col.user': 'Usuário',
    'users.col.role': 'Perfil',
    'users.col.methods': 'Métodos',
    'users.col.status': 'Status',
    'users.col.lastLogin': 'Último acesso',
    'users.col.actions': 'Ações',
    'users.empty': 'Nenhum usuário encontrado.',
    'users.editUser': 'Editar usuário',
    'users.createUser': 'Criar usuário',
    'users.usernameLocked': 'O nome de usuário não pode ser alterado após a criação.',
    'users.newPasswordOptional': 'Nova senha (deixe em branco para manter)',
    'users.newPinOptional': 'Novo PIN (deixe em branco para manter)',
    'users.clearPin': 'Remover PIN',
    'users.pinWillClear': 'O PIN será removido ao salvar.',
    'users.pinUndoClear': 'Desfazer remoção',
    'users.activate': 'Reativar',
    'users.deactivate': 'Desativar',
    'users.savedToast': 'Usuário salvo com sucesso.',
    'users.createdToast': 'Usuário criado com sucesso.',
    'users.statusUpdatedToast': 'Status do usuário atualizado.',
    'users.selfProfileTitle': 'Sua conta',
    'users.selfProfileNotice': 'O gerenciamento de outros usuários requer a permissão admin.users.',
    'users.youBadge': 'Você',

    // Biometry modal
    'bio.title': 'Biometria — {name}',
    'bio.manage': 'Biometria',
    'bio.subtitle': 'Credenciais WebAuthn vinculadas localmente a este dispositivo.',
    'bio.unavailable': 'Biometria não disponível neste contexto. Use HTTPS ou localhost em um dispositivo compatível.',
    'bio.labelPlaceholder': 'Ex: MacBook Touch ID, Windows Hello',
    'bio.enrollButton': 'Cadastrar biometria',
    'bio.enrolling': 'Aguardando dispositivo...',
    'bio.empty': 'Nenhuma credencial biométrica cadastrada.',
    'bio.createdAt': 'Criada em {date}',
    'bio.lastUsedAt': 'Último uso: {date}',
    'bio.enrolledToast': 'Biometria cadastrada com sucesso.',
    'bio.removedToast': 'Biometria removida.',

    // Security controls (Auto-lock & Disable Auth)
    'security.title': 'Configurações de segurança',
    'security.subtitle': 'Disponível apenas para contas de Proprietário.',
    'security.autoLockLabel': 'Bloqueio automático por inatividade',
    'security.autoLockDesc': 'Encerra a sessão atual automaticamente após o período sem uso.',
    'security.autoLockOff': 'Desativado',
    'security.autoLockMinutes': '{minutes} min',
    'security.autoLockHour': '1 hora',
    'security.autoLockSaved': 'Tempo de bloqueio atualizado.',
    'security.disableTitle': 'Desativar controle de acesso',
    'security.disableDesc': 'Volta ao modo aberto sem login. Os usuários e o histórico de auditoria são preservados.',
    'security.disableButton': 'Desativar autenticação',
    'security.disableModalTitle': 'Confirmar desativação',
    'security.disableModalWarning': 'Qualquer pessoa com acesso a este dispositivo poderá usar o PDV e alterar configurações sem senha. Confirme sua senha de proprietário para continuar.',
    'security.disabledToast': 'Controle de acesso desativado.',

    // Permissions tab
    'permissions.heading': 'Matriz de permissões',
    'permissions.subtitle': 'Configure o que Gerentes e Operadores podem executar. Permissões administrativas críticas do Proprietário são protegidas.',
    'permissions.readOnlyNotice': 'Modo somente leitura. Editar permissões requer a permissão admin.permissions.',
    'permissions.col.permission': 'Permissão',
    'permissions.lockedBadge': 'Bloqueada',
    'permissions.resetDefaults': 'Restaurar padrão',
    'permissions.saveChanges': 'Salvar permissões',
    'permissions.savedToast': 'Permissões atualizadas com sucesso.',
    'permissions.unsavedChanges': 'Alterações não salvas',

    // Permission categories (all 9)
    'cat.pos': 'PDV / Vendas',
    'cat.cash': 'Caixa',
    'cat.products': 'Produtos',
    'cat.stock': 'Estoque',
    'cat.ai': 'Entrada com IA',
    'cat.summary': 'Resumo Diário',
    'cat.customers': 'Clientes e Fidelidade',
    'cat.admin': 'Administração',
    'cat.audit': 'Auditoria',

    // All 20 permissions
    'perm.pos.sell': 'Registrar vendas',
    'perm.pos.void_sale': 'Estornar vendas',
    'perm.cash.open_close': 'Abrir e fechar caixa',
    'perm.cash.movements': 'Sangria e suprimento',
    'perm.products.view': 'Visualizar produtos',
    'perm.products.view_cost': 'Ver preço de custo e margem',
    'perm.products.manage': 'Criar, editar e excluir produtos',
    'perm.stock.entry': 'Registrar entrada de estoque',
    'perm.stock.adjust': 'Ajustar estoque manualmente',
    'perm.ai.entry': 'Usar entrada inteligente (IA)',
    'perm.summary.view_sales': 'Ver resumo de vendas',
    'perm.summary.view_profit': 'Ver lucro e custos',
    'perm.customers.view': 'Visualizar clientes e fidelidade',
    'perm.customers.manage': 'Cadastrar, editar e excluir clientes',
    'perm.loyalty.adjust': 'Ajustar saldo de fidelidade manualmente',
    'perm.admin.settings': 'Alterar configurações da loja',
    'perm.admin.users': 'Gerenciar usuários',
    'perm.admin.permissions': 'Editar matriz de permissões',
    'perm.audit.view': 'Visualizar log de auditoria',
    'perm.audit.export': 'Exportar log de auditoria (CSV)',

    // Audit Log tab
    'audit.heading': 'Log de auditoria',
    'audit.subtitle': 'Registros somente-leitura de autenticação, vendas, estoque, caixa e alterações administrativas.',
    'audit.noPermission': 'Seu perfil não possui permissão para visualizar o log de auditoria.',
    'audit.exportCsv': 'Exportar CSV',
    'audit.exporting': 'Exportando...',
    'audit.exportedToast': 'Log de auditoria exportado em CSV.',
    'audit.filter.search': 'Buscar ação, usuário, ID ou detalhe...',
    'audit.filter.user': 'Usuário',
    'audit.filter.action': 'Ação',
    'audit.filter.from': 'De',
    'audit.filter.to': 'Até',
    'audit.col.timestamp': 'Data / Hora',
    'audit.col.actor': 'Executor',
    'audit.col.authorizer': 'Autorizador',
    'audit.col.action': 'Ação',
    'audit.col.entity': 'Entidade',
    'audit.col.details': 'Detalhes',
    'audit.empty': 'Nenhum registro encontrado com os filtros atuais.',
    'audit.overrideBadge': 'Override',
    'audit.showingRange': 'Mostrando {from}–{to} de {total}',
    'audit.prevPage': 'Anterior',
    'audit.nextPage': 'Próxima',
    'audit.viewRaw': 'Ver JSON',
    'audit.hideRaw': 'Ocultar',

    // Audit actions
    'action.auth.enabled': 'Acesso ativado',
    'action.auth.enable_failed': 'Falha ao ativar acesso',
    'action.auth.disabled': 'Acesso desativado',
    'action.auth.disable_failed': 'Falha ao desativar acesso',
    'action.auth.settings_updated': 'Configuração de acesso alterada',
    'action.auth.login': 'Login (senha)',
    'action.auth.login_pin': 'Login (PIN)',
    'action.auth.login_biometric': 'Login (biometria)',
    'action.auth.login_failed': 'Falha de login',
    'action.auth.owner_recovered': 'Recuperação de proprietário',
    'action.auth.owner_recovery_failed': 'Falha na recuperação',
    'action.user.created': 'Usuário criado',
    'action.user.updated': 'Usuário atualizado',
    'action.user.biometric_added': 'Biometria cadastrada',
    'action.user.biometric_removed': 'Biometria removida',
    'action.permissions.updated': 'Permissões atualizadas',
    'action.product.created': 'Produto criado',
    'action.product.updated': 'Produto atualizado',
    'action.product.deleted': 'Produto excluído',
    'action.product.bulk_imported': 'Importação em lote',
    'action.stock.entry_recorded': 'Entrada de estoque',
    'action.stock.adjusted': 'Ajuste de estoque',
    'action.cash.opened': 'Caixa aberto',
    'action.cash.movement_recorded': 'Movimento de caixa',
    'action.cash.closed': 'Caixa fechado',
    'action.sale.created': 'Venda registrada',
    'action.sale.voided': 'Venda estornada',
    'action.customer.created': 'Cliente cadastrado',
    'action.customer.updated': 'Cliente atualizado',
    'action.customer.deleted': 'Cliente excluído',
    'action.loyalty.reward_redeemed': 'Recompensa resgatada',
    'action.loyalty.adjusted': 'Saldo de fidelidade ajustado',
    'action.settings.updated': 'Configuração da loja alterada',

    // Errors
    'error.generic': 'Não foi possível concluir a operação.',
    'error.invalidCredentials': 'Usuário ou senha inválidos.',
    'error.invalidPin': 'PIN inválido.',
    'error.invalidOwnerCredentials': 'Credenciais de proprietário inválidas.',
    'error.invalidRecoveryCode': 'Usuário do proprietário ou código de recuperação inválidos.',
    'error.invalidSupervisorCredentials': 'Credenciais do supervisor inválidas.',
    'error.supervisorPinMissing': 'O supervisor selecionado não possui PIN cadastrado.',
    'error.supervisorLacksPermission': 'O supervisor não possui a permissão necessária.',
    'error.biometryUnavailable': 'Biometria não disponível neste contexto.',
    'error.biometryNotFound': 'Credencial biométrica não reconhecida.',
    'error.lastOwner': 'Não é possível desativar ou rebaixar o último proprietário ativo.',
    'error.usernameInUse': 'Este nome de usuário já está em uso.',
    'error.usernameMin': 'O usuário deve ter pelo menos 2 caracteres.',
    'error.usernameSpaces': 'O usuário não pode conter espaços.',
    'error.displayNameRequired': 'O nome completo é obrigatório.',
    'error.passwordMin': 'A senha deve ter pelo menos 6 caracteres.',
    'error.pinInvalidFormat': 'O PIN deve conter de 4 a 6 dígitos numéricos.',
    'error.permissionDenied': 'Você não tem permissão para realizar esta ação.',
    'error.authServiceMissing': 'Serviço de autenticação indisponível.',
  },
  en: {
    // Common
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.save': 'Save',
    'common.saving': 'Saving...',
    'common.close': 'Close',
    'common.copy': 'Copy',
    'common.copied': 'Copied!',
    'common.search': 'Search',
    'common.clear': 'Clear',
    'common.refresh': 'Refresh',
    'common.edit': 'Edit',
    'common.remove': 'Remove',
    'common.active': 'Active',
    'common.inactive': 'Inactive',
    'common.never': 'Never',
    'common.loading': 'Loading...',
    'common.none': '—',
    'common.all': 'All',
    'common.back': 'Back',
    'common.continue': 'Continue',
    'common.retry': 'Try again',
    'common.show': 'Show',
    'common.hide': 'Hide',

    // Roles
    'role.owner': 'Owner',
    'role.manager': 'Manager',
    'role.staff': 'Staff',
    'role.owner.desc': 'Full access to store settings, users, permissions, and audit log.',
    'role.manager.desc': 'Manages cash, products, stock, summaries, and views audit log.',
    'role.staff.desc': 'Operates POS, opens/closes cash register, and views products.',

    // Auth methods
    'method.pin': 'PIN',
    'method.biometry': 'Biometry',
    'method.password': 'Password',

    // Login screen
    'login.title': 'Sign in',
    'login.subtitle': 'Select your account and verify your credentials.',
    'login.usersHeading': 'Active users',
    'login.otherAccount': 'Sign in with another account',
    'login.backToUsers': 'Select from list',
    'login.username': 'Username',
    'login.usernamePlaceholder': 'e.g. maria',
    'login.password': 'Password',
    'login.passwordPlaceholder': 'Enter your password',
    'login.pin': 'PIN (4–6 digits)',
    'login.pinEnter': 'Enter your PIN',
    'login.submit': 'Sign in',
    'login.signingIn': 'Verifying...',
    'login.biometryTitle': 'Biometric Sign-in',
    'login.biometryPrompt': 'Use Touch ID, Face ID, Windows Hello, or fingerprint on this device.',
    'login.biometryButton': 'Use biometry',
    'login.biometryWaiting': 'Waiting for confirmation...',
    'login.biometryUnavailable': 'Biometry is not available in this browser or context (requires HTTPS or localhost).',
    'login.biometryNotEnrolled': 'No biometric credential enrolled for this user.',
    'login.pinNotConfigured': 'This user has no PIN configured yet.',
    'login.noUsersFound': 'No active users found.',
    'login.forgotOwnerPassword': 'Forgot owner password?',
    'login.selectedUser': 'Selected user',
    'login.pinConfigured': 'PIN active',
    'login.bioCount': '{count} bio',

    // Recovery flow
    'recovery.title': 'Recover owner password',
    'recovery.subtitle': 'Use your one-time recovery code to reset the password. A new code will be issued.',
    'recovery.username': 'Owner username',
    'recovery.code': 'Recovery code',
    'recovery.codePlaceholder': 'XXXX-XXXX-XXXX-XXXX',
    'recovery.newPassword': 'New password',
    'recovery.confirmPassword': 'Confirm new password',
    'recovery.submit': 'Reset password',
    'recovery.resetting': 'Resetting...',
    'recovery.passwordMismatch': 'Passwords do not match.',
    'recovery.passwordTooShort': 'Password must be at least 6 characters.',
    'recovery.successTitle': 'Password reset successfully',
    'recovery.successSubtitle': 'Your previous code was invalidated. Save the new code below in a safe place:',
    'recovery.savedCheckbox': 'I saved my new recovery code in a safe place.',
    'recovery.backToLogin': 'Back to sign in',
    'recovery.continueToLogin': 'Go to sign in',

    // PinPad
    'pinpad.clear': 'Clear',
    'pinpad.backspace': 'Delete',
    'pinpad.submit': 'Confirm',
    'pinpad.digitsHint': '{min}–{max} digits',

    // Supervisor Override Modal
    'override.defaultTitle': 'Supervisor Authorization',
    'override.defaultDesc': 'An authorized user must approve this action. Your current session will not change.',
    'override.requiredPermission': 'Required permission',
    'override.selectSupervisor': 'Authorizer',
    'override.noEligibleUsers': 'No eligible users found in cache. Enter username and password manually.',
    'override.authorize': 'Authorize action',
    'override.authorizing': 'Verifying...',
    'override.biometryPrompt': 'Confirm biometry for an authorized supervisor.',
    'override.biometryButton': 'Authorize with biometry',
    'override.orCredentials': 'Enter username manually',

    // Access Control Screen
    'access.title': 'Access & Audit',
    'access.subtitle': 'Manage users, role permissions, and the immutable audit log.',
    'access.tab.users': 'Users',
    'access.tab.permissions': 'Permissions',
    'access.tab.audit': 'Audit Log',
    'access.simulationNotice': 'Simulation sandbox runs without authentication for fast testing.',
    'access.lockNow': 'Lock now',

    // Opt-in setup
    'setup.badge': 'Opt-in feature',
    'setup.title': 'Enable access control',
    'setup.subtitle': 'Mercadin runs open by default. Enable authentication only when you need multiple operators, supervisor overrides, or audit trails.',
    'setup.feature.rbac.title': 'Roles & permissions (RBAC)',
    'setup.feature.rbac.desc': 'Separate Owner, Manager, and Staff capabilities with an editable matrix.',
    'setup.feature.auth.title': 'Quick PIN & Biometry sign-in',
    'setup.feature.auth.desc': 'Fast cashier switching using numeric PIN or device platform authenticator (HTTPS/localhost).',
    'setup.feature.audit.title': 'Immutable audit log',
    'setup.feature.audit.desc': 'Track sales, supervisor voids, stock adjustments, and export to CSV.',
    'setup.createOwnerTitle': 'Create Owner account',
    'setup.createOwnerDesc': 'This account has full administrative access and will receive a one-time recovery code.',
    'setup.reenableTitle': 'Re-enable access control',
    'setup.reenableDesc': 'Verify an existing Owner account password. A new recovery code will be issued.',
    'setup.username': 'Username',
    'setup.usernamePlaceholder': 'e.g. admin',
    'setup.displayName': 'Display name',
    'setup.displayNamePlaceholder': 'e.g. Alex Morgan',
    'setup.password': 'Password',
    'setup.passwordHint': 'Minimum 6 characters',
    'setup.confirmPassword': 'Confirm password',
    'setup.pinOptional': 'Quick PIN (optional)',
    'setup.pinHint': '4 to 6 numeric digits',
    'setup.enableButton': 'Enable access control',
    'setup.reenableButton': 'Re-enable access control',
    'setup.enabling': 'Enabling...',

    // One-time Recovery Code confirmation
    'recoveryModal.title': 'Save your recovery code',
    'recoveryModal.warning': 'This code is shown only once. Because Mercadin is 100% local, it is the only way to recover the owner password if forgotten.',
    'recoveryModal.codeLabel': 'One-time recovery code',
    'recoveryModal.checkbox': 'I confirm I have saved my recovery code in a safe place.',
    'recoveryModal.done': 'Finish setup',

    // Users tab
    'users.heading': 'Users',
    'users.count': '{count} user(s)',
    'users.newUser': 'New user',
    'users.showInactive': 'Show inactive',
    'users.searchPlaceholder': 'Filter by name or username...',
    'users.col.user': 'User',
    'users.col.role': 'Role',
    'users.col.methods': 'Methods',
    'users.col.status': 'Status',
    'users.col.lastLogin': 'Last sign-in',
    'users.col.actions': 'Actions',
    'users.empty': 'No users found.',
    'users.editUser': 'Edit user',
    'users.createUser': 'Create user',
    'users.usernameLocked': 'Username cannot be changed after creation.',
    'users.newPasswordOptional': 'New password (leave blank to keep)',
    'users.newPinOptional': 'New PIN (leave blank to keep)',
    'users.clearPin': 'Remove PIN',
    'users.pinWillClear': 'PIN will be cleared on save.',
    'users.pinUndoClear': 'Undo removal',
    'users.activate': 'Activate',
    'users.deactivate': 'Deactivate',
    'users.savedToast': 'User updated successfully.',
    'users.createdToast': 'User created successfully.',
    'users.statusUpdatedToast': 'User status updated.',
    'users.selfProfileTitle': 'Your account',
    'users.selfProfileNotice': 'Managing other users requires the admin.users permission.',
    'users.youBadge': 'You',

    // Biometry modal
    'bio.title': 'Biometry — {name}',
    'bio.manage': 'Biometry',
    'bio.subtitle': 'Local WebAuthn credentials bound to this device.',
    'bio.unavailable': 'Biometry is not available in this context. Use HTTPS or localhost on a supported device.',
    'bio.labelPlaceholder': 'e.g. MacBook Touch ID, Windows Hello',
    'bio.enrollButton': 'Enroll biometry',
    'bio.enrolling': 'Waiting for device...',
    'bio.empty': 'No biometric credentials enrolled.',
    'bio.createdAt': 'Created {date}',
    'bio.lastUsedAt': 'Last used: {date}',
    'bio.enrolledToast': 'Biometric credential enrolled.',
    'bio.removedToast': 'Biometric credential removed.',

    // Security controls (Auto-lock & Disable Auth)
    'security.title': 'Security settings',
    'security.subtitle': 'Owner accounts only.',
    'security.autoLockLabel': 'Idle auto-lock timeout',
    'security.autoLockDesc': 'Automatically signs out the current user after a period of inactivity.',
    'security.autoLockOff': 'Disabled',
    'security.autoLockMinutes': '{minutes} min',
    'security.autoLockHour': '1 hour',
    'security.autoLockSaved': 'Auto-lock timeout updated.',
    'security.disableTitle': 'Disable access control',
    'security.disableDesc': 'Returns to open mode without sign-in. Users and audit history are preserved.',
    'security.disableButton': 'Disable authentication',
    'security.disableModalTitle': 'Confirm disabling',
    'security.disableModalWarning': 'Anyone with access to this device will be able to operate the POS and change settings without signing in. Confirm your owner password to proceed.',
    'security.disabledToast': 'Access control disabled.',

    // Permissions tab
    'permissions.heading': 'Permission matrix',
    'permissions.subtitle': 'Configure what Managers and Staff can do. Critical Owner administrative permissions are locked.',
    'permissions.readOnlyNotice': 'Read-only view. Editing permissions requires the admin.permissions permission.',
    'permissions.col.permission': 'Permission',
    'permissions.lockedBadge': 'Locked',
    'permissions.resetDefaults': 'Reset to defaults',
    'permissions.saveChanges': 'Save permissions',
    'permissions.savedToast': 'Permissions updated successfully.',
    'permissions.unsavedChanges': 'Unsaved changes',

    // Permission categories (all 9)
    'cat.pos': 'POS / Sales',
    'cat.cash': 'Cash Register',
    'cat.products': 'Products',
    'cat.stock': 'Stock',
    'cat.ai': 'AI Entry',
    'cat.summary': 'Daily Summary',
    'cat.customers': 'Customers & Loyalty',
    'cat.admin': 'Administration',
    'cat.audit': 'Audit Log',

    // All 20 permissions
    'perm.pos.sell': 'Create sales',
    'perm.pos.void_sale': 'Void sales',
    'perm.cash.open_close': 'Open and close cash register',
    'perm.cash.movements': 'Cash-in and cash-out movements',
    'perm.products.view': 'View products',
    'perm.products.view_cost': 'View cost price & margin',
    'perm.products.manage': 'Create, edit, and delete products',
    'perm.stock.entry': 'Record stock entries',
    'perm.stock.adjust': 'Adjust stock manually',
    'perm.ai.entry': 'Use AI-assisted entry',
    'perm.summary.view_sales': 'View sales summary',
    'perm.summary.view_profit': 'View profit and costs',
    'perm.customers.view': 'View customers & loyalty',
    'perm.customers.manage': 'Create, edit, and delete customers',
    'perm.loyalty.adjust': 'Manually adjust loyalty balance',
    'perm.admin.settings': 'Edit store settings',
    'perm.admin.users': 'Manage users',
    'perm.admin.permissions': 'Edit permission matrix',
    'perm.audit.view': 'View audit log',
    'perm.audit.export': 'Export audit log (CSV)',

    // Audit Log tab
    'audit.heading': 'Audit log',
    'audit.subtitle': 'Read-only records of authentication, sales, stock, cash register, and administrative actions.',
    'audit.noPermission': 'Your role does not have permission to view the audit log.',
    'audit.exportCsv': 'Export CSV',
    'audit.exporting': 'Exporting...',
    'audit.exportedToast': 'Audit log exported as CSV.',
    'audit.filter.search': 'Search action, user, ID, or details...',
    'audit.filter.user': 'User',
    'audit.filter.action': 'Action',
    'audit.filter.from': 'From',
    'audit.filter.to': 'To',
    'audit.col.timestamp': 'Timestamp',
    'audit.col.actor': 'Actor',
    'audit.col.authorizer': 'Authorizer',
    'audit.col.action': 'Action',
    'audit.col.entity': 'Entity',
    'audit.col.details': 'Details',
    'audit.empty': 'No audit entries match the current filters.',
    'audit.overrideBadge': 'Override',
    'audit.showingRange': 'Showing {from}–{to} of {total}',
    'audit.prevPage': 'Previous',
    'audit.nextPage': 'Next',
    'audit.viewRaw': 'View JSON',
    'audit.hideRaw': 'Hide',

    // Audit actions
    'action.auth.enabled': 'Auth enabled',
    'action.auth.enable_failed': 'Auth enable failed',
    'action.auth.disabled': 'Auth disabled',
    'action.auth.disable_failed': 'Auth disable failed',
    'action.auth.settings_updated': 'Auth settings updated',
    'action.auth.login': 'Sign in (password)',
    'action.auth.login_pin': 'Sign in (PIN)',
    'action.auth.login_biometric': 'Sign in (biometry)',
    'action.auth.login_failed': 'Sign-in failed',
    'action.auth.owner_recovered': 'Owner recovered',
    'action.auth.owner_recovery_failed': 'Recovery failed',
    'action.user.created': 'User created',
    'action.user.updated': 'User updated',
    'action.user.biometric_added': 'Biometry enrolled',
    'action.user.biometric_removed': 'Biometry removed',
    'action.permissions.updated': 'Permissions updated',
    'action.product.created': 'Product created',
    'action.product.updated': 'Product updated',
    'action.product.deleted': 'Product deleted',
    'action.product.bulk_imported': 'Bulk product import',
    'action.stock.entry_recorded': 'Stock entry',
    'action.stock.adjusted': 'Stock adjustment',
    'action.cash.opened': 'Cash opened',
    'action.cash.movement_recorded': 'Cash movement',
    'action.cash.closed': 'Cash closed',
    'action.sale.created': 'Sale created',
    'action.sale.voided': 'Sale voided',
    'action.customer.created': 'Customer created',
    'action.customer.updated': 'Customer updated',
    'action.customer.deleted': 'Customer deleted',
    'action.loyalty.reward_redeemed': 'Loyalty reward redeemed',
    'action.loyalty.adjusted': 'Loyalty balance adjusted',
    'action.settings.updated': 'Store settings updated',

    // Errors
    'error.generic': 'Could not complete the operation.',
    'error.invalidCredentials': 'Invalid username or password.',
    'error.invalidPin': 'Invalid PIN.',
    'error.invalidOwnerCredentials': 'Invalid owner credentials.',
    'error.invalidRecoveryCode': 'Invalid owner username or recovery code.',
    'error.invalidSupervisorCredentials': 'Invalid supervisor credentials.',
    'error.supervisorPinMissing': 'Selected supervisor has no PIN configured.',
    'error.supervisorLacksPermission': 'Supervisor lacks the required permission.',
    'error.biometryUnavailable': 'Biometry is not available in this context.',
    'error.biometryNotFound': 'Biometric credential not recognized.',
    'error.lastOwner': 'Cannot deactivate or demote the last active owner.',
    'error.usernameInUse': 'That username is already in use.',
    'error.usernameMin': 'Username must be at least 2 characters.',
    'error.usernameSpaces': 'Username cannot contain spaces.',
    'error.displayNameRequired': 'Display name is required.',
    'error.passwordMin': 'Password must be at least 6 characters.',
    'error.pinInvalidFormat': 'PIN must be 4 to 6 numeric digits.',
    'error.permissionDenied': 'You do not have permission to perform this action.',
    'error.authServiceMissing': 'Authentication service is unavailable.',
  },
};

export function getAuthText(
  language: 'pt' | 'en',
  key: string,
  vars?: Record<string, string | number>,
): string {
  const dict = AUTH_MESSAGES[language] ?? AUTH_MESSAGES.pt;
  let template = dict[key] ?? AUTH_MESSAGES.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return template;
}

export function formatAuthError(language: 'pt' | 'en', err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('invalid username or password')) {
    return getAuthText(language, 'error.invalidCredentials');
  }
  if (lower.includes('invalid pin')) {
    return getAuthText(language, 'error.invalidPin');
  }
  if (lower.includes('invalid owner credentials')) {
    return getAuthText(language, 'error.invalidOwnerCredentials');
  }
  if (lower.includes('invalid owner username or recovery code')) {
    return getAuthText(language, 'error.invalidRecoveryCode');
  }
  if (lower.includes('invalid supervisor credentials')) {
    return getAuthText(language, 'error.invalidSupervisorCredentials');
  }
  if (lower.includes('supervisor pin is not configured')) {
    return getAuthText(language, 'error.supervisorPinMissing');
  }
  if (lower.includes('supervisor lacks required permission')) {
    return getAuthText(language, 'error.supervisorLacksPermission');
  }
  if (lower.includes('platform biometry is not available')) {
    return getAuthText(language, 'error.biometryUnavailable');
  }
  if (lower.includes('biometric credential not recognized')) {
    return getAuthText(language, 'error.biometryNotFound');
  }
  if (lower.includes('last active owner')) {
    return getAuthText(language, 'error.lastOwner');
  }
  if (lower.includes('already in use')) {
    return getAuthText(language, 'error.usernameInUse');
  }
  if (lower.includes('username must be at least')) {
    return getAuthText(language, 'error.usernameMin');
  }
  if (lower.includes('cannot contain whitespace')) {
    return getAuthText(language, 'error.usernameSpaces');
  }
  if (lower.includes('display name is required')) {
    return getAuthText(language, 'error.displayNameRequired');
  }
  if (lower.includes('password must be at least')) {
    return getAuthText(language, 'error.passwordMin');
  }
  if (lower.includes('pin must be 4 to 6')) {
    return getAuthText(language, 'error.pinInvalidFormat');
  }
  if (lower.includes('permission denied')) {
    return getAuthText(language, 'error.permissionDenied');
  }
  return raw || getAuthText(language, 'error.generic');
}
