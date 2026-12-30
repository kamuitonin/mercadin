import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  type AuditLogEntry,
  type AuditLogFilter,
  type AuthUser,
  type Permission,
  type PermissionCategory,
  type RolePermissionsMap,
  type UserBiometric,
  type UserRole,
} from '@mercadin/auth';
import { enrollBiometric } from '@mercadin/auth/webauthn';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileText,
  Fingerprint,
  Hash,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import { useStoreSettings } from '../lib/settings';

export interface AccessControlScreenProps {
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

type AccessTab = 'users' | 'permissions' | 'audit';

const AUDIT_PAGE_SIZE = 50;

const AUTO_LOCK_OPTIONS = [0, 5, 10, 15, 30, 60] as const;

const AUDIT_ACTION_OPTIONS: readonly string[] = [
  'auth.enabled',
  'auth.disabled',
  'auth.settings_updated',
  'auth.login',
  'auth.login_pin',
  'auth.login_biometric',
  'auth.login_failed',
  'auth.owner_recovered',
  'user.created',
  'user.updated',
  'user.biometric_added',
  'user.biometric_removed',
  'permissions.updated',
  'sale.created',
  'sale.voided',
  'cash.opened',
  'cash.movement_recorded',
  'cash.closed',
  'product.created',
  'product.updated',
  'product.deleted',
  'product.bulk_imported',
  'stock.entry_recorded',
  'stock.adjusted',
  'settings.updated',
];

function getRoleBadgeClass(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'bg-charcoal text-white border-charcoal';
    case 'manager':
      return 'bg-brand-50 text-brand-700 border-brand-200';
    case 'staff':
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

function formatTimestamp(iso: string | null, language: 'pt' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(language === 'en' ? 'en-US' : 'pt-BR', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function summarizeMetadata(metadataJson: string | null): string {
  if (!metadataJson) return '';
  try {
    const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return metadataJson;
    return Object.entries(parsed)
      .slice(0, 4)
      .map(([k, v]) => {
        if (Array.isArray(v)) return `${k}: ${v.join(', ')}`;
        if (typeof v === 'object' && v !== null) return `${k}: {...}`;
        return `${k}: ${String(v)}`;
      })
      .join(' · ');
  } catch {
    return metadataJson;
  }
}

function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function arraysEqualAsSets(a: Permission[], b: Permission[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function AccessControlScreen({ onNotify }: AccessControlScreenProps) {
  const {
    authService,
    authEnabled,
    hasOwner,
    autoLockMinutes,
    currentUser,
    rolePermissions,
    biometryAvailable,
    can,
    enableAuth,
    disableAuth,
    updateAutoLockMinutes,
    refreshAuth,
    logout,
  } = useAuth();
  const { language, settings } = useStoreSettings();

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      getAuthText(language, key, vars),
    [language],
  );

  // One-time recovery confirmation shown right after enabling auth
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(null);
  const [recoverySavedConfirmed, setRecoverySavedConfirmed] = useState<boolean>(false);
  const [copiedRecovery, setCopiedRecovery] = useState<boolean>(false);

  // Active sub-tab when auth is enabled
  const [activeTab, setActiveTab] = useState<AccessTab>('users');

  // Opt-in setup form state
  const [setupUsername, setSetupUsername] = useState<string>('owner');
  const [setupDisplayName, setSetupDisplayName] = useState<string>('');
  const [setupPassword, setSetupPassword] = useState<string>('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState<string>('');
  const [setupPin, setSetupPin] = useState<string>('');
  const [setupSubmitting, setSetupSubmitting] = useState<boolean>(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Users tab state
  const canManageUsers = can('admin.users');
  const canEditPermissions = can('admin.permissions');
  const canViewAudit = can('audit.view');
  const canExportAudit = can('audit.export');
  const isOwner = currentUser?.role === 'owner';

  const [allUsers, setAllUsers] = useState<AuthUser[]>([]);
  const [usersLoading, setUsersLoading] = useState<boolean>(false);
  const [showInactive, setShowInactive] = useState<boolean>(false);
  const [userSearch, setUserSearch] = useState<string>('');

  // Create / Edit User modal
  const [userModalOpen, setUserModalOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [formUsername, setFormUsername] = useState<string>('');
  const [formDisplayName, setFormDisplayName] = useState<string>('');
  const [formRole, setFormRole] = useState<UserRole>('staff');
  const [formPassword, setFormPassword] = useState<string>('');
  const [formPin, setFormPin] = useState<string>('');
  const [formClearPin, setFormClearPin] = useState<boolean>(false);
  const [formSubmitting, setFormSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Biometry modal
  const [bioTargetUser, setBioTargetUser] = useState<AuthUser | null>(null);
  const [bioList, setBioList] = useState<UserBiometric[]>([]);
  const [bioLoading, setBioLoading] = useState<boolean>(false);
  const [bioLabel, setBioLabel] = useState<string>('');
  const [bioBusy, setBioBusy] = useState<boolean>(false);
  const [bioError, setBioError] = useState<string | null>(null);

  // Security controls (Owner)
  const [autoLockDraft, setAutoLockDraft] = useState<number>(autoLockMinutes);
  const [savingAutoLock, setSavingAutoLock] = useState<boolean>(false);
  const [disableModalOpen, setDisableModalOpen] = useState<boolean>(false);
  const [disablePassword, setDisablePassword] = useState<string>('');
  const [disableError, setDisableError] = useState<string | null>(null);
  const [disabling, setDisabling] = useState<boolean>(false);

  // Permissions tab state
  const [permDraft, setPermDraft] = useState<RolePermissionsMap>(() => ({
    owner: [...rolePermissions.owner],
    manager: [...rolePermissions.manager],
    staff: [...rolePermissions.staff],
  }));
  const [savingPerms, setSavingPerms] = useState<boolean>(false);

  // Audit Log tab state
  const [auditItems, setAuditItems] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState<number>(0);
  const [auditLoading, setAuditLoading] = useState<boolean>(false);
  const [auditPage, setAuditPage] = useState<number>(0);
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [auditActorId, setAuditActorId] = useState<string>('');
  const [auditAction, setAuditAction] = useState<string>('');
  const [auditFromDate, setAuditFromDate] = useState<string>('');
  const [auditToDate, setAuditToDate] = useState<string>('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState<boolean>(false);

  useEffect(() => {
    setAutoLockDraft(autoLockMinutes);
  }, [autoLockMinutes]);

  useEffect(() => {
    setPermDraft({
      owner: [...rolePermissions.owner],
      manager: [...rolePermissions.manager],
      staff: [...rolePermissions.staff],
    });
  }, [rolePermissions]);

  const loadUsersList = useCallback(async () => {
    if (!authService || !authEnabled) return;
    setUsersLoading(true);
    try {
      const list = await authService.listUsers({ includeInactive: true });
      setAllUsers(list);
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    } finally {
      setUsersLoading(false);
    }
  }, [authService, authEnabled, language, onNotify]);

  useEffect(() => {
    if (authEnabled && (activeTab === 'users' || activeTab === 'audit')) {
      void loadUsersList();
    }
  }, [authEnabled, activeTab, loadUsersList]);

  const buildAuditFilter = useCallback(
    (includePagination: boolean): AuditLogFilter => {
      const filter: AuditLogFilter = {};
      if (auditSearch.trim()) filter.search = auditSearch.trim();
      if (auditActorId) filter.actorUserId = auditActorId;
      if (auditAction) filter.action = auditAction;
      if (auditFromDate) {
        filter.fromIso = new Date(`${auditFromDate}T00:00:00`).toISOString();
      }
      if (auditToDate) {
        filter.toIso = new Date(`${auditToDate}T23:59:59.999`).toISOString();
      }
      if (includePagination) {
        filter.limit = AUDIT_PAGE_SIZE;
        filter.offset = auditPage * AUDIT_PAGE_SIZE;
      }
      return filter;
    },
    [auditSearch, auditActorId, auditAction, auditFromDate, auditToDate, auditPage],
  );

  const loadAuditLogs = useCallback(async () => {
    if (!authService || !authEnabled || !canViewAudit) return;
    setAuditLoading(true);
    try {
      const res = await authService.listAuditLogs(buildAuditFilter(true));
      setAuditItems(res.items);
      setAuditTotal(res.total);
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    } finally {
      setAuditLoading(false);
    }
  }, [authService, authEnabled, canViewAudit, buildAuditFilter, language, onNotify]);

  useEffect(() => {
    if (authEnabled && activeTab === 'audit' && canViewAudit) {
      void loadAuditLogs();
    }
  }, [authEnabled, activeTab, canViewAudit, loadAuditLogs]);

  // Reset username default when switching between fresh setup and re-enable
  useEffect(() => {
    if (!authEnabled) {
      setSetupUsername(hasOwner ? '' : 'owner');
    }
  }, [authEnabled, hasOwner]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (!showInactive && !u.isActive) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [allUsers, showInactive, userSearch]);

  const permissionsByCategory = useMemo(() => {
    const groups = new Map<PermissionCategory, typeof ALL_PERMISSIONS[number][]>();
    for (const meta of ALL_PERMISSIONS) {
      const list = groups.get(meta.category) ?? [];
      list.push(meta);
      groups.set(meta.category, list);
    }
    return Array.from(groups.entries());
  }, []);

  const managerDirty = !arraysEqualAsSets(permDraft.manager, rolePermissions.manager);
  const staffDirty = !arraysEqualAsSets(permDraft.staff, rolePermissions.staff);
  const permsDirty = managerDirty || staffDirty;

  // ---------------------------------------------------------------------------
  // Handlers — Setup & Recovery
  // ---------------------------------------------------------------------------
  const handleEnableSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSetupError(null);
    if (!authService) {
      setSetupError(t('error.authServiceMissing'));
      return;
    }

    if (!hasOwner) {
      if (setupPassword.length < 6) {
        setSetupError(t('error.passwordMin'));
        return;
      }
      if (setupPassword !== setupConfirmPassword) {
        setSetupError(t('recovery.passwordMismatch'));
        return;
      }
      if (setupPin && !/^\d{4,6}$/.test(setupPin.trim())) {
        setSetupError(t('error.pinInvalidFormat'));
        return;
      }
    }

    setSetupSubmitting(true);
    try {
      const res = await enableAuth({
        username: setupUsername.trim(),
        displayName: hasOwner ? setupUsername.trim() : setupDisplayName.trim(),
        password: setupPassword,
        ...(setupPin.trim() ? { pin: setupPin.trim() } : {}),
      });
      setPendingRecoveryCode(res.recoveryCode);
      setRecoverySavedConfirmed(false);
      setCopiedRecovery(false);
      setSetupPassword('');
      setSetupConfirmPassword('');
      setSetupPin('');
    } catch (err) {
      setSetupError(formatAuthError(language, err));
    } finally {
      setSetupSubmitting(false);
    }
  };

  const handleCopyRecoveryCode = async () => {
    if (!pendingRecoveryCode) return;
    try {
      await navigator.clipboard.writeText(pendingRecoveryCode);
      setCopiedRecovery(true);
      window.setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      onNotify(t('common.copy'), 'warning');
    }
  };

  const handleDismissRecovery = () => {
    setPendingRecoveryCode(null);
    setRecoverySavedConfirmed(false);
    setActiveTab('users');
  };

  // ---------------------------------------------------------------------------
  // Handlers — Users CRUD
  // ---------------------------------------------------------------------------
  const openCreateUser = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormDisplayName('');
    setFormRole('staff');
    setFormPassword('');
    setFormPin('');
    setFormClearPin(false);
    setFormError(null);
    setUserModalOpen(true);
  };

  const openEditUser = (user: AuthUser) => {
    setEditingUser(user);
    setFormUsername(user.username);
    setFormDisplayName(user.displayName);
    setFormRole(user.role);
    setFormPassword('');
    setFormPin('');
    setFormClearPin(false);
    setFormError(null);
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!authService || !currentUser) return;
    setFormError(null);

    const trimmedPin = formPin.trim();
    if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
      setFormError(t('error.pinInvalidFormat'));
      return;
    }

    setFormSubmitting(true);
    try {
      if (editingUser) {
        await authService.updateUser(currentUser, editingUser.id, {
          displayName: formDisplayName.trim(),
          role: formRole,
          ...(formPassword ? { password: formPassword } : {}),
          ...(formClearPin ? { pin: null } : trimmedPin ? { pin: trimmedPin } : {}),
        });
        onNotify(t('users.savedToast'), 'success');
      } else {
        await authService.createUser(currentUser, {
          username: formUsername.trim(),
          displayName: formDisplayName.trim(),
          role: formRole,
          password: formPassword,
          ...(trimmedPin ? { pin: trimmedPin } : {}),
        });
        onNotify(t('users.createdToast'), 'success');
      }
      setUserModalOpen(false);
      await Promise.all([loadUsersList(), refreshAuth()]);
    } catch (err) {
      setFormError(formatAuthError(language, err));
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleToggleUserActive = async (user: AuthUser) => {
    if (!authService || !currentUser) return;
    try {
      await authService.updateUser(currentUser, user.id, {
        isActive: !user.isActive,
      });
      onNotify(t('users.statusUpdatedToast'), 'success');
      await Promise.all([loadUsersList(), refreshAuth()]);
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers — Biometry
  // ---------------------------------------------------------------------------
  const openBiometryModal = async (user: AuthUser) => {
    if (!authService) return;
    setBioTargetUser(user);
    setBioLabel('');
    setBioError(null);
    setBioLoading(true);
    try {
      const list = await authService.listBiometrics(user.id);
      setBioList(list);
    } catch (err) {
      setBioError(formatAuthError(language, err));
      setBioList([]);
    } finally {
      setBioLoading(false);
    }
  };

  const handleEnrollBiometry = async (e: FormEvent) => {
    e.preventDefault();
    if (!authService || !currentUser || !bioTargetUser) return;
    const label = bioLabel.trim() || `${settings.storeName} Device`;
    setBioBusy(true);
    setBioError(null);
    try {
      const { credentialId } = await enrollBiometric(
        {
          id: bioTargetUser.id,
          username: bioTargetUser.username,
          displayName: bioTargetUser.displayName,
        },
        settings.storeName,
      );
      await authService.registerBiometric(currentUser, bioTargetUser.id, credentialId, label);
      const refreshed = await authService.listBiometrics(bioTargetUser.id);
      setBioList(refreshed);
      setBioLabel('');
      onNotify(t('bio.enrolledToast'), 'success');
      await Promise.all([loadUsersList(), refreshAuth()]);
    } catch (err) {
      setBioError(formatAuthError(language, err));
    } finally {
      setBioBusy(false);
    }
  };

  const handleRemoveBiometry = async (biometricId: string) => {
    if (!authService || !currentUser || !bioTargetUser) return;
    setBioBusy(true);
    setBioError(null);
    try {
      await authService.removeBiometric(currentUser, biometricId);
      const refreshed = await authService.listBiometrics(bioTargetUser.id);
      setBioList(refreshed);
      onNotify(t('bio.removedToast'), 'success');
      await Promise.all([loadUsersList(), refreshAuth()]);
    } catch (err) {
      setBioError(formatAuthError(language, err));
    } finally {
      setBioBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers — Security settings
  // ---------------------------------------------------------------------------
  const handleSaveAutoLock = async () => {
    setSavingAutoLock(true);
    try {
      await updateAutoLockMinutes(autoLockDraft);
      onNotify(t('security.autoLockSaved'), 'success');
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    } finally {
      setSavingAutoLock(false);
    }
  };

  const handleDisableAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setDisableError(null);
    setDisabling(true);
    try {
      await disableAuth(disablePassword);
      setDisableModalOpen(false);
      setDisablePassword('');
      onNotify(t('security.disabledToast'), 'success');
    } catch (err) {
      setDisableError(formatAuthError(language, err));
    } finally {
      setDisabling(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers — Permissions Matrix
  // ---------------------------------------------------------------------------
  const togglePermission = (role: 'manager' | 'staff', permission: Permission) => {
    if (!canEditPermissions) return;
    setPermDraft((prev) => {
      const has = prev[role].includes(permission);
      const next = has
        ? prev[role].filter((p) => p !== permission)
        : [...prev[role], permission];
      return { ...prev, [role]: next };
    });
  };

  const handleResetPermissionsDraft = () => {
    setPermDraft({
      owner: [...DEFAULT_ROLE_PERMISSIONS.owner],
      manager: [...DEFAULT_ROLE_PERMISSIONS.manager],
      staff: [...DEFAULT_ROLE_PERMISSIONS.staff],
    });
  };

  const handleSavePermissions = async () => {
    if (!authService || !currentUser || !canEditPermissions) return;
    setSavingPerms(true);
    try {
      if (managerDirty) {
        await authService.updateRolePermissions(currentUser, 'manager', permDraft.manager);
      }
      if (staffDirty) {
        await authService.updateRolePermissions(currentUser, 'staff', permDraft.staff);
      }
      await refreshAuth();
      onNotify(t('permissions.savedToast'), 'success');
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    } finally {
      setSavingPerms(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers — Audit Log
  // ---------------------------------------------------------------------------
  const handleClearAuditFilters = () => {
    setAuditSearch('');
    setAuditActorId('');
    setAuditAction('');
    setAuditFromDate('');
    setAuditToDate('');
    setAuditPage(0);
  };

  const handleExportAuditCsv = async () => {
    if (!authService || !canExportAudit) return;
    setExportingCsv(true);
    try {
      const csv = await authService.exportAuditLogsCsv(buildAuditFilter(false));
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsvFile(`mercadin-audit-${stamp}.csv`, csv);
      onNotify(t('audit.exportedToast'), 'success');
    } catch (err) {
      onNotify(formatAuthError(language, err), 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  // ---------------------------------------------------------------------------
  // View 1: One-time Recovery Code confirmation (right after enabling auth)
  // ---------------------------------------------------------------------------
  if (pendingRecoveryCode) {
    return (
      <div className="min-h-full bg-paper p-4 sm:p-8 flex items-start justify-center">
        <div className="w-full max-w-lg rounded-lg border border-hairline bg-white overflow-hidden mt-4">
          <div className="px-6 py-5 border-b border-stone-200 flex items-start gap-3">
            <div className="w-10 h-10 rounded-md bg-brand-50 text-brand-700 border border-brand-200 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-charcoal tracking-tight">
                {t('recoveryModal.title')}
              </h1>
              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                {t('recoveryModal.warning')}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-2">
                {t('recoveryModal.codeLabel')}
              </p>
              <div className="py-5 px-4 rounded-md bg-paper border border-dashed border-stone-300 text-center">
                <p className="font-mono text-xl font-bold tracking-widest text-charcoal select-all break-all">
                  {pendingRecoveryCode}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyRecoveryCode()}
                  className="mt-3 inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-stone-300 bg-white text-xs font-medium text-charcoal hover:bg-stone-50 transition-colors"
                >
                  {copiedRecovery ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-brand-600" />
                      {t('common.copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {t('common.copy')}
                    </>
                  )}
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer text-sm text-stone-700">
              <input
                type="checkbox"
                checked={recoverySavedConfirmed}
                onChange={(e) => setRecoverySavedConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
              />
              <span>{t('recoveryModal.checkbox')}</span>
            </label>

            <button
              type="button"
              disabled={!recoverySavedConfirmed}
              onClick={handleDismissRecovery}
              className="w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t('recoveryModal.done')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // View 2: Opt-in Setup / Re-enable screen (when !authEnabled)
  // ---------------------------------------------------------------------------
  if (!authEnabled) {
    return (
      <div className="min-h-full bg-paper p-4 sm:p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          <header className="pb-5 border-b border-hairline">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand-700 bg-brand-50 border border-brand-200 rounded-md px-2 py-0.5">
              <Shield className="w-3 h-3" />
              {t('setup.badge')}
            </span>
            <h1 className="text-2xl font-bold text-charcoal tracking-tight mt-2">
              {t('setup.title')}
            </h1>
            <p className="text-sm text-stone-500 mt-1 max-w-2xl">{t('setup.subtitle')}</p>
          </header>

          {!authService && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t('access.simulationNotice')}
            </div>
          )}

          <div className="rounded-lg border border-hairline bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-[1fr_380px]">
            {/* Left column — feature breakdown separated by hairlines */}
            <div className="p-6 divide-y divide-stone-200 border-b lg:border-b-0 lg:border-r border-stone-200">
              <div className="pb-5 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-md border border-stone-200 bg-paper text-charcoal flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-charcoal">
                    {t('setup.feature.rbac.title')}
                  </h2>
                  <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                    {t('setup.feature.rbac.desc')}
                  </p>
                </div>
              </div>

              <div className="py-5 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-md border border-stone-200 bg-paper text-charcoal flex items-center justify-center shrink-0">
                  <Fingerprint className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-charcoal">
                    {t('setup.feature.auth.title')}
                  </h2>
                  <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                    {t('setup.feature.auth.desc')}
                  </p>
                </div>
              </div>

              <div className="pt-5 flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-md border border-stone-200 bg-paper text-charcoal flex items-center justify-center shrink-0">
                  <ScrollText className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-charcoal">
                    {t('setup.feature.audit.title')}
                  </h2>
                  <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                    {t('setup.feature.audit.desc')}
                  </p>
                </div>
              </div>
            </div>

            {/* Right column — owner creation or re-enable form */}
            <form onSubmit={(e) => void handleEnableSubmit(e)} className="p-6 space-y-4">
              <div className="pb-3 border-b border-stone-200">
                <h2 className="text-base font-bold text-charcoal tracking-tight">
                  {hasOwner ? t('setup.reenableTitle') : t('setup.createOwnerTitle')}
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  {hasOwner ? t('setup.reenableDesc') : t('setup.createOwnerDesc')}
                </p>
              </div>

              <div>
                <label
                  htmlFor="setup-username"
                  className="block text-xs font-medium text-stone-600 mb-1"
                >
                  {t('setup.username')}
                </label>
                <input
                  id="setup-username"
                  type="text"
                  required
                  disabled={!authService || setupSubmitting}
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  placeholder={t('setup.usernamePlaceholder')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-stone-50"
                />
              </div>

              {!hasOwner && (
                <div>
                  <label
                    htmlFor="setup-display-name"
                    className="block text-xs font-medium text-stone-600 mb-1"
                  >
                    {t('setup.displayName')}
                  </label>
                  <input
                    id="setup-display-name"
                    type="text"
                    required
                    disabled={!authService || setupSubmitting}
                    value={setupDisplayName}
                    onChange={(e) => setSetupDisplayName(e.target.value)}
                    placeholder={t('setup.displayNamePlaceholder')}
                    className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-stone-50"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="setup-password"
                  className="block text-xs font-medium text-stone-600 mb-1"
                >
                  {t('setup.password')}
                </label>
                <input
                  id="setup-password"
                  type="password"
                  required
                  disabled={!authService || setupSubmitting}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder={t('setup.passwordHint')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-stone-50"
                />
              </div>

              {!hasOwner && (
                <>
                  <div>
                    <label
                      htmlFor="setup-confirm-password"
                      className="block text-xs font-medium text-stone-600 mb-1"
                    >
                      {t('setup.confirmPassword')}
                    </label>
                    <input
                      id="setup-confirm-password"
                      type="password"
                      required
                      disabled={!authService || setupSubmitting}
                      value={setupConfirmPassword}
                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                      className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-stone-50"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setup-pin"
                      className="block text-xs font-medium text-stone-600 mb-1"
                    >
                      {t('setup.pinOptional')}
                    </label>
                    <input
                      id="setup-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      disabled={!authService || setupSubmitting}
                      value={setupPin}
                      onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={t('setup.pinHint')}
                      className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white font-mono text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-stone-50"
                    />
                  </div>
                </>
              )}

              {setupError && (
                <p className="text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {setupError}
                </p>
              )}

              <button
                type="submit"
                disabled={!authService || setupSubmitting}
                className="w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {setupSubmitting
                  ? t('setup.enabling')
                  : hasOwner
                    ? t('setup.reenableButton')
                    : t('setup.enableButton')}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // View 3: Active Access Control (Users / Permissions / Audit Log)
  // ---------------------------------------------------------------------------
  const totalPages = Math.max(1, Math.ceil(auditTotal / AUDIT_PAGE_SIZE));
  const rangeStart = auditTotal === 0 ? 0 : auditPage * AUDIT_PAGE_SIZE + 1;
  const rangeEnd = Math.min(auditTotal, (auditPage + 1) * AUDIT_PAGE_SIZE);

  return (
    <div className="min-h-full bg-paper p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-hairline">
          <div>
            <h1 className="text-2xl font-bold text-charcoal tracking-tight">
              {t('access.title')}
            </h1>
            <p className="text-sm text-stone-500 mt-1">{t('access.subtitle')}</p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {currentUser && (
              <div className="flex items-center gap-2 px-3 h-9 rounded-md border border-stone-200 bg-white text-xs">
                <span className="font-semibold text-charcoal">{currentUser.displayName}</span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none ${getRoleBadgeClass(
                    currentUser.role,
                  )}`}
                >
                  {t(`role.${currentUser.role}`)}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={logout}
              className="h-9 px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-charcoal hover:bg-stone-50 inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('access.lockNow')}
            </button>
          </div>
        </header>

        {/* Sub-navigation segmented tabs */}
        <nav className="inline-flex p-1 rounded-md bg-white border border-hairline gap-1">
          {(
            [
              { id: 'users', label: t('access.tab.users'), icon: Users },
              { id: 'permissions', label: t('access.tab.permissions'), icon: Shield },
              { id: 'audit', label: t('access.tab.audit'), icon: ScrollText },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-charcoal text-white'
                    : 'text-stone-600 hover:text-charcoal hover:bg-paper'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </nav>

        {/* ================================================================= */}
        {/* TAB: USERS                                                        */}
        {/* ================================================================= */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            {canManageUsers ? (
              <section className="rounded-lg border border-hairline bg-white overflow-hidden">
                {/* Toolbar */}
                <div className="px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative">
                      <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder={t('users.searchPlaceholder')}
                        className="h-9 pl-9 pr-3 w-56 rounded-md border border-stone-300 bg-white text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-stone-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showInactive}
                        onChange={(e) => setShowInactive(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                      />
                      {t('users.showInactive')}
                    </label>
                    <span className="text-xs font-mono tabular-nums text-stone-400">
                      {t('users.count', { count: filteredUsers.length })}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateUser}
                    className="h-9 px-4 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('users.newUser')}
                  </button>
                </div>

                {/* Users table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 bg-paper/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                        <th className="py-2.5 px-5">{t('users.col.user')}</th>
                        <th className="py-2.5 px-4">{t('users.col.role')}</th>
                        <th className="py-2.5 px-4">{t('users.col.methods')}</th>
                        <th className="py-2.5 px-4">{t('users.col.status')}</th>
                        <th className="py-2.5 px-4">{t('users.col.lastLogin')}</th>
                        <th className="py-2.5 px-5 text-right">{t('users.col.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 text-sm">
                      {usersLoading && filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-xs text-stone-400">
                            {t('common.loading')}
                          </td>
                        </tr>
                      ) : filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-xs text-stone-400">
                            {t('users.empty')}
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((user) => {
                          const canModifyTarget = user.role !== 'owner' || isOwner;
                          const isSelf = currentUser?.id === user.id;
                          return (
                            <tr
                              key={user.id}
                              className={`hover:bg-paper/50 transition-colors ${
                                !user.isActive ? 'opacity-60' : ''
                              }`}
                            >
                              <td className="py-3 px-5">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-charcoal">
                                    {user.displayName}
                                  </span>
                                  {isSelf && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-50 text-brand-700 border border-brand-200">
                                      {t('users.youBadge')}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs font-mono text-stone-500">
                                  @{user.username}
                                </p>
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border ${getRoleBadgeClass(
                                    user.role,
                                  )}`}
                                >
                                  {t(`role.${user.role}`)}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-1.5 text-[11px] font-medium">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-stone-200 bg-paper text-stone-700">
                                    <KeyRound className="w-3 h-3" />
                                    {t('method.password')}
                                  </span>
                                  {user.hasPin && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-stone-200 bg-paper text-stone-700">
                                      <Hash className="w-3 h-3" />
                                      PIN
                                    </span>
                                  )}
                                  {user.biometricCount > 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-brand-200 bg-brand-50 text-brand-700 font-mono tabular-nums">
                                      <Fingerprint className="w-3 h-3" />
                                      {user.biometricCount}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                    user.isActive ? 'text-emerald-700' : 'text-stone-500'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      user.isActive ? 'bg-emerald-600' : 'bg-stone-400'
                                    }`}
                                  />
                                  {user.isActive ? t('common.active') : t('common.inactive')}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-xs font-mono tabular-nums text-stone-600">
                                {user.lastLoginAt
                                  ? formatTimestamp(user.lastLoginAt, language)
                                  : t('common.never')}
                              </td>
                              <td className="py-3 px-5">
                                <div className="flex items-center justify-end gap-1.5">
                                  {(canModifyTarget || isSelf) && (
                                    <button
                                      type="button"
                                      onClick={() => void openBiometryModal(user)}
                                      className="h-8 px-2.5 rounded-md border border-stone-200 bg-white text-xs font-medium text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1 transition-colors"
                                      title={t('bio.manage')}
                                    >
                                      <Fingerprint className="w-3.5 h-3.5" />
                                      <span className="hidden xl:inline">{t('bio.manage')}</span>
                                    </button>
                                  )}
                                  {canModifyTarget && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openEditUser(user)}
                                        className="h-8 px-2.5 rounded-md border border-stone-200 bg-white text-xs font-medium text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1 transition-colors"
                                        title={t('common.edit')}
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                        <span className="hidden xl:inline">{t('common.edit')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleUserActive(user)}
                                        className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                                          user.isActive
                                            ? 'border-stone-200 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-200'
                                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        }`}
                                        title={
                                          user.isActive
                                            ? t('users.deactivate')
                                            : t('users.activate')
                                        }
                                      >
                                        {user.isActive ? (
                                          <UserX className="w-3.5 h-3.5" />
                                        ) : (
                                          <UserCheck className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              /* Non-admin self account panel */
              <section className="rounded-lg border border-hairline bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-charcoal">
                      {t('users.selfProfileTitle')}
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {t('users.selfProfileNotice')}
                    </p>
                  </div>
                  {currentUser && (
                    <button
                      type="button"
                      onClick={() => void openBiometryModal(currentUser)}
                      className="h-9 px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-charcoal hover:bg-stone-50 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Fingerprint className="w-3.5 h-3.5" />
                      {t('bio.manage')}
                    </button>
                  )}
                </div>
                {currentUser && (
                  <div className="px-6 py-5 flex flex-wrap items-center gap-6 text-sm">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                        {t('users.col.user')}
                      </p>
                      <p className="font-semibold text-charcoal mt-0.5">
                        {currentUser.displayName}{' '}
                        <span className="font-mono font-normal text-stone-500 text-xs">
                          @{currentUser.username}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                        {t('users.col.role')}
                      </p>
                      <span
                        className={`inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${getRoleBadgeClass(
                          currentUser.role,
                        )}`}
                      >
                        {t(`role.${currentUser.role}`)}
                      </span>
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                        {t('users.col.methods')}
                      </p>
                      <p className="text-xs text-stone-700 mt-1 font-mono tabular-nums">
                        {t('method.password')}
                        {currentUser.hasPin ? ' · PIN' : ''}
                        {currentUser.biometricCount > 0
                          ? ` · ${currentUser.biometricCount} bio`
                          : ''}
                      </p>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Owner-only Security Controls */}
            {isOwner && (
              <section className="rounded-lg border border-hairline bg-white overflow-hidden">
                <div className="px-5 py-4 border-b border-stone-200">
                  <h2 className="text-base font-bold text-charcoal tracking-tight">
                    {t('security.title')}
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">{t('security.subtitle')}</p>
                </div>

                <div className="divide-y divide-stone-200">
                  {/* Auto-lock */}
                  <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-charcoal">
                        {t('security.autoLockLabel')}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {t('security.autoLockDesc')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={autoLockDraft}
                        onChange={(e) => setAutoLockDraft(Number(e.target.value))}
                        className="h-9 px-3 rounded-md border border-stone-300 bg-white font-mono text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      >
                        {AUTO_LOCK_OPTIONS.map((mins) => (
                          <option key={mins} value={mins}>
                            {mins === 0
                              ? t('security.autoLockOff')
                              : mins === 60
                                ? t('security.autoLockHour')
                                : t('security.autoLockMinutes', { minutes: mins })}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={savingAutoLock || autoLockDraft === autoLockMinutes}
                        onClick={() => void handleSaveAutoLock()}
                        className="h-9 px-3 rounded-lg bg-charcoal text-white text-xs font-semibold hover:bg-stone-800 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {t('common.save')}
                      </button>
                    </div>
                  </div>

                  {/* Disable Auth */}
                  <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-charcoal">
                        {t('security.disableTitle')}
                      </p>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {t('security.disableDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDisablePassword('');
                        setDisableError(null);
                        setDisableModalOpen(true);
                      }}
                      className="h-9 px-3.5 rounded-lg border border-rose-300 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
                    >
                      <PowerOff className="w-3.5 h-3.5" />
                      {t('security.disableButton')}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB: PERMISSIONS                                                  */}
        {/* ================================================================= */}
        {activeTab === 'permissions' && (
          <section className="rounded-lg border border-hairline bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-charcoal tracking-tight">
                  {t('permissions.heading')}
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  {canEditPermissions
                    ? t('permissions.subtitle')
                    : t('permissions.readOnlyNotice')}
                </p>
              </div>

              {canEditPermissions && (
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  {permsDirty && (
                    <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                      {t('permissions.unsavedChanges')}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={savingPerms}
                    onClick={handleResetPermissionsDraft}
                    className="h-9 px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {t('permissions.resetDefaults')}
                  </button>
                  <button
                    type="button"
                    disabled={savingPerms || !permsDirty}
                    onClick={() => void handleSavePermissions()}
                    className="h-9 px-4 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingPerms ? t('common.saving') : t('permissions.saveChanges')}
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-paper/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    <th className="py-2.5 px-5">{t('permissions.col.permission')}</th>
                    <th className="py-2.5 px-4 text-center w-32">{t('role.owner')}</th>
                    <th className="py-2.5 px-4 text-center w-32">{t('role.manager')}</th>
                    <th className="py-2.5 px-4 text-center w-32">{t('role.staff')}</th>
                  </tr>
                </thead>
                <tbody>
                  {permissionsByCategory.map(([category, perms]) => (
                    <CategorySection
                      key={category}
                      categoryLabel={t(`cat.${category}`)}
                      perms={perms}
                      permDraft={permDraft}
                      canEdit={canEditPermissions}
                      getPermLabel={(p) => t(`perm.${p}`)}
                      lockedLabel={t('permissions.lockedBadge')}
                      onToggle={togglePermission}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ================================================================= */}
        {/* TAB: AUDIT LOG                                                    */}
        {/* ================================================================= */}
        {activeTab === 'audit' && (
          <section className="rounded-lg border border-hairline bg-white overflow-hidden">
            {!canViewAudit ? (
              <div className="p-10 text-center">
                <Lock className="w-8 h-8 text-stone-300 mx-auto" />
                <p className="text-sm text-stone-600 mt-3">{t('audit.noPermission')}</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-charcoal tracking-tight">
                      {t('audit.heading')}
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">{t('audit.subtitle')}</p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      type="button"
                      disabled={auditLoading}
                      onClick={() => void loadAuditLogs()}
                      className="h-9 px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
                      {t('common.refresh')}
                    </button>
                    {canExportAudit && (
                      <button
                        type="button"
                        disabled={exportingCsv}
                        onClick={() => void handleExportAuditCsv()}
                        className="h-9 px-3.5 rounded-lg bg-charcoal text-white text-xs font-semibold hover:bg-stone-800 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {exportingCsv ? t('audit.exporting') : t('audit.exportCsv')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Filters */}
                <div className="px-5 py-3.5 bg-paper/60 border-b border-stone-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_0.9fr_0.9fr_auto] gap-2.5 items-end">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                      {t('common.search')}
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={auditSearch}
                        onChange={(e) => {
                          setAuditSearch(e.target.value);
                          setAuditPage(0);
                        }}
                        placeholder={t('audit.filter.search')}
                        className="w-full h-9 pl-8 pr-2.5 rounded-md border border-stone-300 bg-white text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                      {t('audit.filter.user')}
                    </label>
                    <select
                      value={auditActorId}
                      onChange={(e) => {
                        setAuditActorId(e.target.value);
                        setAuditPage(0);
                      }}
                      className="w-full h-9 px-2.5 rounded-md border border-stone-300 bg-white text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                    >
                      <option value="">{t('common.all')}</option>
                      {allUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.displayName} (@{u.username})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                      {t('audit.filter.action')}
                    </label>
                    <select
                      value={auditAction}
                      onChange={(e) => {
                        setAuditAction(e.target.value);
                        setAuditPage(0);
                      }}
                      className="w-full h-9 px-2.5 rounded-md border border-stone-300 bg-white text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                    >
                      <option value="">{t('common.all')}</option>
                      {AUDIT_ACTION_OPTIONS.map((action) => (
                        <option key={action} value={action}>
                          {t(`action.${action}`)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                      {t('audit.filter.from')}
                    </label>
                    <input
                      type="date"
                      value={auditFromDate}
                      onChange={(e) => {
                        setAuditFromDate(e.target.value);
                        setAuditPage(0);
                      }}
                      className="w-full h-9 px-2.5 rounded-md border border-stone-300 bg-white font-mono text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                      {t('audit.filter.to')}
                    </label>
                    <input
                      type="date"
                      value={auditToDate}
                      onChange={(e) => {
                        setAuditToDate(e.target.value);
                        setAuditPage(0);
                      }}
                      className="w-full h-9 px-2.5 rounded-md border border-stone-300 bg-white font-mono text-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleClearAuditFilters}
                    className="h-9 px-3 rounded-md border border-stone-300 bg-white text-xs font-medium text-stone-600 hover:text-charcoal hover:bg-stone-50 transition-colors"
                  >
                    {t('common.clear')}
                  </button>
                </div>

                {/* Audit Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 bg-paper/40 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                        <th className="py-2.5 px-4">{t('audit.col.timestamp')}</th>
                        <th className="py-2.5 px-4">{t('audit.col.actor')}</th>
                        <th className="py-2.5 px-4">{t('audit.col.authorizer')}</th>
                        <th className="py-2.5 px-4">{t('audit.col.action')}</th>
                        <th className="py-2.5 px-4">{t('audit.col.entity')}</th>
                        <th className="py-2.5 px-4">{t('audit.col.details')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 text-xs">
                      {auditLoading && auditItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-stone-400">
                            {t('common.loading')}
                          </td>
                        </tr>
                      ) : auditItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-stone-400">
                            <FileText className="w-6 h-6 text-stone-300 mx-auto mb-2" />
                            {t('audit.empty')}
                          </td>
                        </tr>
                      ) : (
                        auditItems.map((entry) => {
                          const isExpanded = expandedAuditId === entry.id;
                          const isFailed = entry.action.includes('failed');
                          const summary = summarizeMetadata(entry.metadataJson);
                          return (
                            <tr
                              key={entry.id}
                              className="align-top hover:bg-paper/40 transition-colors"
                            >
                              <td className="py-3 px-4 font-mono tabular-nums text-stone-600 whitespace-nowrap">
                                {formatTimestamp(entry.createdAt, language)}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {entry.actorUsername ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-medium text-charcoal">
                                      @{entry.actorUsername}
                                    </span>
                                    {entry.actorRole && (
                                      <span
                                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border leading-none ${getRoleBadgeClass(
                                          entry.actorRole,
                                        )}`}
                                      >
                                        {t(`role.${entry.actorRole}`)}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-stone-400">{t('common.none')}</span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {entry.authorizerUsername ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 leading-none">
                                      {t('audit.overrideBadge')}
                                    </span>
                                    <span className="font-mono font-medium text-charcoal">
                                      @{entry.authorizerUsername}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-stone-400">{t('common.none')}</span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <p
                                  className={`font-semibold ${
                                    isFailed ? 'text-rose-700' : 'text-charcoal'
                                  }`}
                                >
                                  {t(`action.${entry.action}`)}
                                </p>
                                <p className="font-mono text-[10px] text-stone-400 mt-0.5">
                                  {entry.action}
                                </p>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {entry.entityType ? (
                                  <div>
                                    <p className="text-stone-700 font-medium">
                                      {entry.entityType}
                                    </p>
                                    {entry.entityId && (
                                      <p className="font-mono text-[10px] text-stone-400">
                                        {entry.entityId.slice(0, 12)}
                                        {entry.entityId.length > 12 ? '…' : ''}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-stone-400">{t('common.none')}</span>
                                )}
                              </td>
                              <td className="py-3 px-4 min-w-[200px] max-w-[340px]">
                                {entry.metadataJson ? (
                                  <div>
                                    <p className="text-stone-600 break-words font-mono text-[11px] leading-relaxed">
                                      {isExpanded ? entry.metadataJson : summary}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedAuditId(isExpanded ? null : entry.id)
                                      }
                                      className="mt-1 text-[10px] font-semibold text-brand-700 hover:underline"
                                    >
                                      {isExpanded ? t('audit.hideRaw') : t('audit.viewRaw')}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-stone-400">{t('common.none')}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="px-5 py-3 border-t border-stone-200 bg-paper/40 flex items-center justify-between gap-3 text-xs">
                  <span className="font-mono tabular-nums text-stone-500">
                    {t('audit.showingRange', {
                      from: rangeStart,
                      to: rangeEnd,
                      total: auditTotal,
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={auditPage === 0 || auditLoading}
                      onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
                      className="h-8 px-2.5 rounded-md border border-stone-300 bg-white font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      {t('audit.prevPage')}
                    </button>
                    <span className="font-mono tabular-nums text-stone-600 px-1">
                      {auditPage + 1} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={auditPage + 1 >= totalPages || auditLoading}
                      onClick={() => setAuditPage((p) => Math.min(totalPages - 1, p + 1))}
                      className="h-8 px-2.5 rounded-md border border-stone-300 bg-white font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                    >
                      {t('audit.nextPage')}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL: Create / Edit User                                         */}
      {/* ================================================================= */}
      {userModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-hairline bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-charcoal tracking-tight">
                {editingUser ? t('users.editUser') : t('users.createUser')}
              </h2>
              <button
                type="button"
                disabled={formSubmitting}
                onClick={() => setUserModalOpen(false)}
                className="p-1.5 rounded-md text-stone-400 hover:text-charcoal hover:bg-stone-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveUser(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {t('setup.username')}
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingUser) || formSubmitting}
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  placeholder={t('login.usernamePlaceholder')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 font-mono text-sm text-charcoal disabled:bg-stone-50 disabled:text-stone-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
                {editingUser && (
                  <p className="text-[11px] text-stone-400 mt-1">{t('users.usernameLocked')}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {t('setup.displayName')}
                </label>
                <input
                  type="text"
                  required
                  disabled={formSubmitting}
                  value={formDisplayName}
                  onChange={(e) => setFormDisplayName(e.target.value)}
                  placeholder={t('setup.displayNamePlaceholder')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {t('users.col.role')}
                </label>
                <select
                  disabled={formSubmitting}
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as UserRole)}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                >
                  <option value="staff">
                    {t('role.staff')} — {t('role.staff.desc')}
                  </option>
                  <option value="manager">
                    {t('role.manager')} — {t('role.manager.desc')}
                  </option>
                  {isOwner && (
                    <option value="owner">
                      {t('role.owner')} — {t('role.owner.desc')}
                    </option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {editingUser ? t('users.newPasswordOptional') : t('setup.password')}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  disabled={formSubmitting}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={t('setup.passwordHint')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-stone-600">
                    {editingUser ? t('users.newPinOptional') : t('setup.pinOptional')}
                  </label>
                  {editingUser?.hasPin && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormClearPin((prev) => !prev);
                        setFormPin('');
                      }}
                      className="text-[11px] font-medium text-rose-700 hover:underline"
                    >
                      {formClearPin ? t('users.pinUndoClear') : t('users.clearPin')}
                    </button>
                  )}
                </div>
                {formClearPin ? (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                    {t('users.pinWillClear')}
                  </p>
                ) : (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={formSubmitting}
                    value={formPin}
                    onChange={(e) => setFormPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={t('setup.pinHint')}
                    className="w-full h-10 px-3 rounded-md border border-stone-300 font-mono text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  />
                )}
              </div>

              {formError && (
                <p className="text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  disabled={formSubmitting}
                  onClick={() => setUserModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="h-10 px-4 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40"
                >
                  {formSubmitting ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Biometry Enrollment / Management                           */}
      {/* ================================================================= */}
      {bioTargetUser && (
        <div
          className="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-hairline bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-charcoal tracking-tight">
                  {t('bio.title', { name: bioTargetUser.displayName })}
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">{t('bio.subtitle')}</p>
              </div>
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => setBioTargetUser(null)}
                className="p-1.5 rounded-md text-stone-400 hover:text-charcoal hover:bg-stone-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {!biometryAvailable && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  {t('bio.unavailable')}
                </div>
              )}

              {/* Enroll form */}
              <form
                onSubmit={(e) => void handleEnrollBiometry(e)}
                className="flex items-center gap-2 pb-4 border-b border-stone-200"
              >
                <input
                  type="text"
                  disabled={!biometryAvailable || bioBusy}
                  value={bioLabel}
                  onChange={(e) => setBioLabel(e.target.value)}
                  placeholder={t('bio.labelPlaceholder')}
                  className="flex-1 h-9 px-3 rounded-md border border-stone-300 bg-white text-xs text-charcoal disabled:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
                <button
                  type="submit"
                  disabled={!biometryAvailable || bioBusy}
                  className="h-9 px-3.5 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  {bioBusy ? t('bio.enrolling') : t('bio.enrollButton')}
                </button>
              </form>

              {bioError && (
                <p className="text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {bioError}
                </p>
              )}

              {/* Enrolled credentials list */}
              <div className="divide-y divide-stone-200 max-h-60 overflow-y-auto">
                {bioLoading ? (
                  <p className="py-6 text-center text-xs text-stone-400">{t('common.loading')}</p>
                ) : bioList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-stone-400">{t('bio.empty')}</p>
                ) : (
                  bioList.map((cred) => (
                    <div
                      key={cred.id}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-charcoal truncate">
                          {cred.label}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-stone-400">
                          {t('bio.createdAt', {
                            date: formatTimestamp(cred.createdAt, language),
                          })}
                        </p>
                        {cred.lastUsedAt && (
                          <p className="text-[11px] font-mono tabular-nums text-stone-500">
                            {t('bio.lastUsedAt', {
                              date: formatTimestamp(cred.lastUsedAt, language),
                            })}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={bioBusy}
                        onClick={() => void handleRemoveBiometry(cred.id)}
                        aria-label={t('common.remove')}
                        className="h-8 px-2.5 rounded-md border border-stone-200 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-200 inline-flex items-center gap-1 text-xs font-medium shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-paper border-t border-stone-200 flex justify-end">
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => setBioTargetUser(null)}
                className="h-9 px-4 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Confirm Disable Auth                                       */}
      {/* ================================================================= */}
      {disableModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-lg border border-hairline bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-charcoal tracking-tight">
                {t('security.disableModalTitle')}
              </h2>
              <button
                type="button"
                disabled={disabling}
                onClick={() => setDisableModalOpen(false)}
                className="p-1.5 rounded-md text-stone-400 hover:text-charcoal hover:bg-stone-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleDisableAuthSubmit(e)} className="p-5 space-y-4">
              <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md px-3 py-2.5 leading-relaxed">
                {t('security.disableModalWarning')}
              </p>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {t('login.password')}
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  disabled={disabling}
                  value={disablePassword}
                  onChange={(e) => {
                    setDisablePassword(e.target.value);
                    if (disableError) setDisableError(null);
                  }}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-600"
                />
              </div>

              {disableError && (
                <p className="text-xs text-rose-700 font-medium">{disableError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200">
                <button
                  type="button"
                  disabled={disabling}
                  onClick={() => setDisableModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={disabling || !disablePassword}
                  className="h-10 px-4 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-40"
                >
                  {disabling ? t('common.saving') : t('security.disableButton')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface CategorySectionProps {
  categoryLabel: string;
  perms: readonly { key: Permission; category: PermissionCategory; ownerLocked?: boolean }[];
  permDraft: RolePermissionsMap;
  canEdit: boolean;
  getPermLabel: (permission: Permission) => string;
  lockedLabel: string;
  onToggle: (role: 'manager' | 'staff', permission: Permission) => void;
}

function CategorySection({
  categoryLabel,
  perms,
  permDraft,
  canEdit,
  getPermLabel,
  lockedLabel,
  onToggle,
}: CategorySectionProps) {
  return (
    <>
      <tr className="border-y border-stone-200 bg-paper">
        <td
          colSpan={4}
          className="py-2 px-5 text-[11px] font-bold uppercase tracking-wider text-stone-600"
        >
          {categoryLabel}
        </td>
      </tr>
      {perms.map((meta) => {
        const isOwnerLocked =
          meta.ownerLocked === true || OWNER_LOCKED_PERMISSIONS.includes(meta.key);
        const managerChecked = permDraft.manager.includes(meta.key);
        const staffChecked = permDraft.staff.includes(meta.key);

        return (
          <tr
            key={meta.key}
            className="border-b border-stone-200 hover:bg-paper/40 transition-colors"
          >
            <td className="py-3 px-5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-charcoal">
                  {getPermLabel(meta.key)}
                </span>
                {isOwnerLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-stone-500 bg-stone-100 border border-stone-200 rounded px-1.5 py-0.5 leading-none">
                    <Lock className="w-2.5 h-2.5" />
                    {lockedLabel}
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-stone-400 mt-0.5">{meta.key}</p>
            </td>

            {/* Owner column — always granted, locked badge on critical permissions */}
            <td className="py-3 px-4 text-center">
              <span
                className={`inline-flex items-center justify-center w-6 h-6 rounded-md border ${
                  isOwnerLocked
                    ? 'bg-charcoal text-white border-charcoal'
                    : 'bg-stone-100 text-stone-600 border-stone-200'
                }`}
                title={isOwnerLocked ? lockedLabel : undefined}
              >
                {isOwnerLocked ? (
                  <Lock className="w-3 h-3" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
              </span>
            </td>

            {/* Manager column */}
            <td className="py-3 px-4 text-center">
              <button
                type="button"
                role="switch"
                aria-checked={managerChecked}
                disabled={!canEdit}
                onClick={() => onToggle('manager', meta.key)}
                className={`w-9 h-5 rounded-full relative transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  managerChecked ? 'bg-brand-600' : 'bg-stone-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    managerChecked ? 'left-[18px]' : 'left-0.5'
                  }`}
                />
              </button>
            </td>

            {/* Staff column */}
            <td className="py-3 px-4 text-center">
              <button
                type="button"
                role="switch"
                aria-checked={staffChecked}
                disabled={!canEdit}
                onClick={() => onToggle('staff', meta.key)}
                className={`w-9 h-5 rounded-full relative transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  staffChecked ? 'bg-brand-600' : 'bg-stone-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    staffChecked ? 'left-[18px]' : 'left-0.5'
                  }`}
                />
              </button>
            </td>
          </tr>
        );
      })}
    </>
  );
}
