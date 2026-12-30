import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  OWNER_LOCKED_PERMISSIONS,
  type AuthUser,
  type Permission,
} from '@mercadin/auth';
import { authenticateBiometric } from '@mercadin/auth/webauthn';
import { Fingerprint, Hash, KeyRound, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import { useStoreSettings } from '../lib/settings';
import { PinPad } from './PinPad';

export interface SupervisorOverrideModalProps {
  requiredPermission: Permission;
  title?: string;
  description?: string;
  onAuthorized: (authorizer: AuthUser) => void | Promise<void>;
  onCancel: () => void;
}

type OverrideMode = 'pin' | 'biometry' | 'password';

function pickDefaultMode(user: AuthUser | null, biometryAvailable: boolean): OverrideMode {
  if (!user) return 'password';
  if (user.hasPin) return 'pin';
  if (biometryAvailable && user.biometricCount > 0) return 'biometry';
  return 'password';
}

export function SupervisorOverrideModal({
  requiredPermission,
  title,
  description,
  onAuthorized,
  onCancel,
}: SupervisorOverrideModalProps) {
  const { authService, users, rolePermissions, biometryAvailable } = useAuth();
  const { language } = useStoreSettings();

  const t = (key: string, vars?: Record<string, string | number>) =>
    getAuthText(language, key, vars);

  const eligibleUsers = useMemo(() => {
    return users.filter((u) => {
      if (!u.isActive) return false;
      if (u.role === 'owner' && OWNER_LOCKED_PERMISSIONS.includes(requiredPermission)) {
        return true;
      }
      return rolePermissions[u.role]?.includes(requiredPermission) ?? false;
    });
  }, [users, rolePermissions, requiredPermission]);

  const [manualEntry, setManualEntry] = useState<boolean>(eligibleUsers.length === 0);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    () => eligibleUsers[0]?.id ?? null,
  );
  const [mode, setMode] = useState<OverrideMode>(() =>
    pickDefaultMode(eligibleUsers[0] ?? null, biometryAvailable),
  );
  const [username, setUsername] = useState<string>(eligibleUsers[0]?.username ?? '');
  const [password, setPassword] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUser = useMemo(
    () =>
      manualEntry
        ? null
        : eligibleUsers.find((u) => u.id === selectedUserId) ?? null,
    [manualEntry, eligibleUsers, selectedUserId],
  );

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onCancel, submitting]);

  const availableModes = useMemo<OverrideMode[]>(() => {
    if (!selectedUser) return ['password'];
    const list: OverrideMode[] = [];
    if (selectedUser.hasPin) list.push('pin');
    if (biometryAvailable && selectedUser.biometricCount > 0) list.push('biometry');
    list.push('password');
    return list;
  }, [selectedUser, biometryAvailable]);

  const handleSelectSupervisor = (userId: string) => {
    if (userId === '__manual__') {
      setManualEntry(true);
      setSelectedUserId(null);
      setUsername('');
      setPassword('');
      setPin('');
      setError(null);
      setMode('password');
      return;
    }
    const found = eligibleUsers.find((u) => u.id === userId) ?? null;
    setManualEntry(false);
    setSelectedUserId(found?.id ?? null);
    setUsername(found?.username ?? '');
    setPassword('');
    setPin('');
    setError(null);
    setMode(pickDefaultMode(found, biometryAvailable));
  };

  const handlePinAuthorize = async (enteredPin: string) => {
    if (!authService || !selectedUser) return;
    setSubmitting(true);
    setError(null);
    try {
      const authorizer = await authService.verifySupervisorOverride({
        userId: selectedUser.id,
        pin: enteredPin,
        requiredPermission,
      });
      await onAuthorized(authorizer);
    } catch (err) {
      setError(formatAuthError(language, err));
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordAuthorize = async (e: FormEvent) => {
    e.preventDefault();
    if (!authService) return;
    const targetUsername = selectedUser ? selectedUser.username : username.trim();
    if (!targetUsername || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const authorizer = await authService.verifySupervisorOverride({
        ...(selectedUser ? { userId: selectedUser.id } : { username: targetUsername }),
        password,
        requiredPermission,
      });
      await onAuthorized(authorizer);
    } catch (err) {
      setError(formatAuthError(language, err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometryAuthorize = async () => {
    if (!authService) return;
    setSubmitting(true);
    setError(null);
    try {
      let credentialIds: string[] = [];
      if (selectedUser) {
        const list = await authService.listBiometrics(selectedUser.id);
        credentialIds = list.map((b) => b.credentialId);
      } else {
        const bioUsers = eligibleUsers.filter((u) => u.biometricCount > 0);
        const nested = await Promise.all(
          bioUsers.map((u) => authService.listBiometrics(u.id)),
        );
        credentialIds = nested.flat().map((b) => b.credentialId);
      }
      if (credentialIds.length === 0) {
        throw new Error('No biometric credentials available');
      }
      const { credentialId } = await authenticateBiometric(credentialIds);
      const authorizer = await authService.verifySupervisorOverride({
        credentialId,
        requiredPermission,
      });
      await onAuthorized(authorizer);
    } catch (err) {
      setError(formatAuthError(language, err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-lg border border-hairline bg-white overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-charcoal tracking-tight">
                {title ?? t('override.defaultTitle')}
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                {description ?? t('override.defaultDesc')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label={t('common.close')}
            className="p-1.5 rounded-md text-stone-400 hover:text-charcoal hover:bg-stone-100 disabled:opacity-40 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Required permission band */}
        <div className="px-5 py-2.5 bg-paper border-b border-stone-200 flex items-center justify-between gap-2 text-xs">
          <span className="text-stone-500 font-medium">
            {t('override.requiredPermission')}
          </span>
          <span className="font-mono font-medium text-charcoal bg-white border border-stone-200 rounded-md px-2 py-0.5">
            {requiredPermission}
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Supervisor selector */}
          {eligibleUsers.length > 0 ? (
            <div>
              <label
                htmlFor="override-supervisor"
                className="block text-xs font-medium text-stone-600 mb-1.5"
              >
                {t('override.selectSupervisor')}
              </label>
              <select
                id="override-supervisor"
                disabled={submitting}
                value={manualEntry ? '__manual__' : selectedUserId ?? '__manual__'}
                onChange={(e) => handleSelectSupervisor(e.target.value)}
                className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
              >
                {eligibleUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.displayName} (@{user.username}) — {t(`role.${user.role}`)}
                  </option>
                ))}
                <option value="__manual__">{t('override.orCredentials')}</option>
              </select>
            </div>
          ) : (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
              {t('override.noEligibleUsers')}
            </p>
          )}

          {/* Mode tabs */}
          {selectedUser && availableModes.length > 1 && (
            <div
              className="grid gap-1 p-1 rounded-md bg-paper border border-stone-200"
              style={{
                gridTemplateColumns: `repeat(${availableModes.length}, minmax(0, 1fr))`,
              }}
            >
              {availableModes.map((m) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setMode(m);
                      setError(null);
                      setPin('');
                    }}
                    className={`h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-white text-charcoal border border-stone-200'
                        : 'text-stone-500 hover:text-charcoal border border-transparent'
                    }`}
                  >
                    {m === 'pin' && <Hash className="w-3.5 h-3.5" />}
                    {m === 'biometry' && <Fingerprint className="w-3.5 h-3.5" />}
                    {m === 'password' && <KeyRound className="w-3.5 h-3.5" />}
                    {t(`method.${m}`)}
                  </button>
                );
              })}
            </div>
          )}

          {/* Credential input */}
          {mode === 'pin' && selectedUser ? (
            <PinPad
              value={pin}
              onChange={(next) => {
                setPin(next);
                if (error) setError(null);
              }}
              onSubmit={(entered) => void handlePinAuthorize(entered)}
              minLength={4}
              maxLength={6}
              disabled={submitting}
              error={error}
              pinLabel={t('login.pin')}
              digitsHint={t('pinpad.digitsHint', { min: 4, max: 6 })}
              clearLabel={t('pinpad.clear')}
              backspaceLabel={t('pinpad.backspace')}
              submitLabel={submitting ? t('override.authorizing') : t('override.authorize')}
            />
          ) : mode === 'biometry' && selectedUser ? (
            <div className="py-3 text-center">
              <div className="w-14 h-14 mx-auto rounded-lg border border-stone-200 bg-paper flex items-center justify-center text-brand-600">
                <Fingerprint className="w-7 h-7" />
              </div>
              <p className="text-xs text-stone-500 mt-3">{t('override.biometryPrompt')}</p>
              {error && (
                <p className="mt-3 text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {error}
                </p>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleBiometryAuthorize()}
                className="mt-4 w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
              >
                <Fingerprint className="w-4 h-4" />
                {submitting ? t('override.authorizing') : t('override.biometryButton')}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handlePasswordAuthorize(e)} className="space-y-3.5">
              {!selectedUser && (
                <div>
                  <label
                    htmlFor="override-username"
                    className="block text-xs font-medium text-stone-600 mb-1"
                  >
                    {t('login.username')}
                  </label>
                  <input
                    id="override-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={t('login.usernamePlaceholder')}
                    className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="override-password"
                  className="block text-xs font-medium text-stone-600 mb-1"
                >
                  {t('login.password')}
                </label>
                <input
                  id="override-password"
                  type="password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={t('login.passwordPlaceholder')}
                  className="w-full h-10 px-3 rounded-md border border-stone-300 bg-white text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              {error && (
                <p className="text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onCancel}
                  className="h-10 px-4 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || !password}
                  className="h-10 px-4 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 transition-colors"
                >
                  {submitting ? t('override.authorizing') : t('override.authorize')}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer cancel for PIN / Biometry modes */}
        {mode !== 'password' && (
          <div className="px-5 py-3 bg-paper border-t border-stone-200 flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              className="h-9 px-4 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40 transition-colors"
            >
              {t('common.cancel')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
