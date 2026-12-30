import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AuthUser, UserRole } from '@mercadin/auth';
import {
  ArrowLeft,
  Check,
  Copy,
  Fingerprint,
  Hash,
  KeyRound,
  Lock,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import { useStoreSettings } from '../lib/settings';
import { PinPad } from './PinPad';

export interface LoginScreenProps {
  storeName: string;
  storeSubtitle?: string;
  logoDataUrl?: string | null;
}

type AuthMode = 'pin' | 'biometry' | 'password';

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

function getRoleBadgeDarkClass(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'bg-white/15 text-white border-white/20';
    case 'manager':
      return 'bg-brand-500/20 text-brand-200 border-brand-400/30';
    case 'staff':
    default:
      return 'bg-white/[0.06] text-stone-300 border-white/10';
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function pickDefaultMode(user: AuthUser | null, biometryAvailable: boolean): AuthMode {
  if (!user) return 'password';
  if (user.hasPin) return 'pin';
  if (biometryAvailable && user.biometricCount > 0) return 'biometry';
  return 'password';
}

export function LoginScreen({ storeName, storeSubtitle, logoDataUrl }: LoginScreenProps) {
  const {
    users,
    biometryAvailable,
    loginWithPassword,
    loginWithPin,
    loginWithBiometric,
    recoverOwnerPassword,
  } = useAuth();
  const { language } = useStoreSettings();

  const t = (key: string, vars?: Record<string, string | number>) =>
    getAuthText(language, key, vars);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    () => users[0]?.id ?? null,
  );
  const [manualEntry, setManualEntry] = useState<boolean>(users.length === 0);
  const [mode, setMode] = useState<AuthMode>(() =>
    pickDefaultMode(users[0] ?? null, biometryAvailable),
  );

  // Password form
  const [username, setUsername] = useState<string>(users[0]?.username ?? '');
  const [password, setPassword] = useState<string>('');

  // PIN form
  const [pin, setPin] = useState<string>('');

  // Status
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Recovery flow
  const [view, setView] = useState<'login' | 'recovery'>('login');
  const [recoveryUsername, setRecoveryUsername] = useState<string>('');
  const [recoveryCode, setRecoveryCode] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [rotatedCode, setRotatedCode] = useState<string | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const selectedUser = useMemo(
    () => (manualEntry ? null : users.find((u) => u.id === selectedUserId) ?? null),
    [manualEntry, users, selectedUserId],
  );

  useEffect(() => {
    if (users.length === 0) {
      setManualEntry(true);
      setSelectedUserId(null);
      setMode('password');
      return;
    }
    if (!manualEntry && !users.some((u) => u.id === selectedUserId)) {
      const first = users[0];
      setSelectedUserId(first.id);
      setUsername(first.username);
      setMode(pickDefaultMode(first, biometryAvailable));
    }
  }, [users, manualEntry, selectedUserId, biometryAvailable]);

  const availableModes = useMemo<AuthMode[]>(() => {
    if (!selectedUser) return ['password'];
    const list: AuthMode[] = [];
    if (selectedUser.hasPin) list.push('pin');
    if (biometryAvailable && selectedUser.biometricCount > 0) list.push('biometry');
    list.push('password');
    return list;
  }, [selectedUser, biometryAvailable]);

  const handleSelectUser = (user: AuthUser) => {
    setManualEntry(false);
    setSelectedUserId(user.id);
    setUsername(user.username);
    setPassword('');
    setPin('');
    setError(null);
    setMode(pickDefaultMode(user, biometryAvailable));
    if (view === 'recovery' && !rotatedCode) {
      setView('login');
    }
  };

  const handleSwitchManual = () => {
    setManualEntry(true);
    setSelectedUserId(null);
    setUsername('');
    setPassword('');
    setPin('');
    setError(null);
    setMode('password');
  };

  const handleModeChange = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setPin('');
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const targetUsername = selectedUser ? selectedUser.username : username.trim();
    if (!targetUsername || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      await loginWithPassword(targetUsername, password);
    } catch (err) {
      setError(formatAuthError(language, err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePinSubmit = async (enteredPin: string) => {
    if (!selectedUser) return;
    setSubmitting(true);
    setError(null);
    try {
      await loginWithPin(selectedUser.id, enteredPin);
    } catch (err) {
      setError(formatAuthError(language, err));
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometryLogin = async () => {
    if (!selectedUser) return;
    setSubmitting(true);
    setError(null);
    try {
      await loginWithBiometric(selectedUser.id);
    } catch (err) {
      setError(formatAuthError(language, err));
    } finally {
      setSubmitting(false);
    }
  };

  const openRecoveryView = () => {
    const ownerCandidate =
      (selectedUser?.role === 'owner' ? selectedUser : null) ??
      users.find((u) => u.role === 'owner') ??
      null;
    setRecoveryUsername(ownerCandidate?.username ?? '');
    setRecoveryCode('');
    setNewPassword('');
    setConfirmPassword('');
    setRotatedCode(null);
    setSavedConfirmed(false);
    setCopiedCode(false);
    setError(null);
    setView('recovery');
  };

  const handleRecoverySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError(t('recovery.passwordTooShort'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('recovery.passwordMismatch'));
      return;
    }
    setSubmitting(true);
    try {
      const result = await recoverOwnerPassword(
        recoveryUsername.trim(),
        recoveryCode.trim(),
        newPassword,
      );
      setRotatedCode(result.recoveryCode);
      setUsername(result.owner.username);
    } catch (err) {
      setError(formatAuthError(language, err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyRotatedCode = async () => {
    if (!rotatedCode) return;
    try {
      await navigator.clipboard.writeText(rotatedCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const finishRecovery = () => {
    setView('login');
    setRotatedCode(null);
    setSavedConfirmed(false);
    setPassword('');
    setError(null);
    setMode('password');
  };

  return (
    <div className="min-h-screen w-full bg-paper flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl rounded-lg border border-hairline bg-white overflow-hidden grid grid-cols-1 md:grid-cols-[320px_1fr]">
        {/* Left charcoal rail — store identity & quick-switch user list */}
        <aside className="bg-charcoal text-white flex flex-col justify-between p-6 border-b md:border-b-0 md:border-r border-white/10">
          <div>
            <div className="flex items-center gap-3 pb-6 border-b border-white/10">
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt={storeName}
                  className="w-10 h-10 rounded-md object-cover bg-white/10 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-md bg-brand-600 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-base font-bold tracking-tight text-white truncate">
                  {storeName}
                </h1>
                {storeSubtitle && (
                  <p className="text-xs text-stone-400 truncate">{storeSubtitle}</p>
                )}
              </div>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  {t('login.usersHeading')}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-stone-500">
                  {users.length}
                </span>
              </div>

              {users.length === 0 ? (
                <p className="text-xs text-stone-400 py-3">{t('login.noUsersFound')}</p>
              ) : (
                <div className="divide-y divide-white/[0.08] max-h-[340px] overflow-y-auto -mx-2 px-2">
                  {users.map((user) => {
                    const isSelected = !manualEntry && user.id === selectedUserId;
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => handleSelectUser(user)}
                        className={`relative w-full text-left flex items-center gap-3 py-2.5 px-2.5 rounded-md transition-colors ${
                          isSelected
                            ? 'bg-white/[0.08] text-white'
                            : 'text-stone-300 hover:bg-white/[0.04]'
                        }`}
                      >
                        {isSelected && (
                          <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-brand-500" />
                        )}
                        <div className="w-8 h-8 rounded-md bg-white/10 text-xs font-semibold flex items-center justify-center shrink-0">
                          {getInitials(user.displayName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">
                              {user.displayName}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-[11px] font-mono text-stone-400 truncate">
                              @{user.username}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border leading-none ${getRoleBadgeDarkClass(
                                user.role,
                              )}`}
                            >
                              {t(`role.${user.role}`)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 text-stone-400">
                          {user.hasPin && (
                            <Hash
                              className="w-3.5 h-3.5"
                              aria-label={t('login.pinConfigured')}
                            />
                          )}
                          {biometryAvailable && user.biometricCount > 0 && (
                            <Fingerprint
                              className="w-3.5 h-3.5 text-brand-400"
                              aria-label={t('login.bioCount', { count: user.biometricCount })}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="pt-5 mt-5 border-t border-white/10">
            {users.length > 0 && (
              <button
                type="button"
                onClick={manualEntry ? () => handleSelectUser(users[0]) : handleSwitchManual}
                className="w-full flex items-center justify-center gap-2 h-9 rounded-md border border-white/15 text-xs font-medium text-stone-300 hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                <UserRound className="w-3.5 h-3.5" />
                {manualEntry ? t('login.backToUsers') : t('login.otherAccount')}
              </button>
            )}
          </div>
        </aside>

        {/* Right flat white auth panel */}
        <main className="p-6 sm:p-8 flex flex-col justify-center">
          {view === 'login' ? (
            <div className="w-full max-w-sm mx-auto">
              <div className="pb-5 border-b border-stone-200">
                <h2 className="text-xl font-bold text-charcoal tracking-tight">
                  {t('login.title')}
                </h2>
                <p className="text-sm text-stone-500 mt-1">{t('login.subtitle')}</p>

                {selectedUser && (
                  <div className="mt-4 flex items-center justify-between gap-3 pt-3 border-t border-dashed border-stone-200">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-wider font-medium text-stone-400">
                        {t('login.selectedUser')}
                      </p>
                      <p className="text-sm font-semibold text-charcoal truncate mt-0.5">
                        {selectedUser.displayName}{' '}
                        <span className="font-mono font-normal text-stone-500 text-xs">
                          @{selectedUser.username}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2 py-1 rounded-md border shrink-0 ${getRoleBadgeClass(
                        selectedUser.role,
                      )}`}
                    >
                      {t(`role.${selectedUser.role}`)}
                    </span>
                  </div>
                )}
              </div>

              {/* Segmented mode switcher when multiple methods are available */}
              {selectedUser && availableModes.length > 1 && (
                <div className="mt-5 grid gap-1 p-1 rounded-md bg-paper border border-stone-200"
                  style={{ gridTemplateColumns: `repeat(${availableModes.length}, minmax(0, 1fr))` }}
                >
                  {availableModes.map((m) => {
                    const active = mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleModeChange(m)}
                        className={`h-9 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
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

              <div className="mt-5">
                {mode === 'pin' && selectedUser ? (
                  <PinPad
                    value={pin}
                    onChange={(next) => {
                      setPin(next);
                      if (error) setError(null);
                    }}
                    onSubmit={(entered) => void handlePinSubmit(entered)}
                    minLength={4}
                    maxLength={6}
                    disabled={submitting}
                    error={error}
                    pinLabel={t('login.pin')}
                    digitsHint={t('pinpad.digitsHint', { min: 4, max: 6 })}
                    clearLabel={t('pinpad.clear')}
                    backspaceLabel={t('pinpad.backspace')}
                    submitLabel={submitting ? t('login.signingIn') : t('login.submit')}
                  />
                ) : mode === 'biometry' && selectedUser ? (
                  <div className="py-4 text-center">
                    <div className="w-16 h-16 mx-auto rounded-lg border border-stone-200 bg-paper flex items-center justify-center text-brand-600">
                      <Fingerprint className="w-8 h-8" />
                    </div>
                    <h3 className="text-base font-semibold text-charcoal mt-4">
                      {t('login.biometryTitle')}
                    </h3>
                    <p className="text-xs text-stone-500 mt-1 max-w-xs mx-auto">
                      {t('login.biometryPrompt')}
                    </p>
                    {error && (
                      <p className="mt-4 text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                        {error}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleBiometryLogin()}
                      className="mt-5 w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-colors"
                    >
                      <Fingerprint className="w-4 h-4" />
                      {submitting ? t('login.biometryWaiting') : t('login.biometryButton')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
                    {!selectedUser && (
                      <div>
                        <label
                          htmlFor="login-username"
                          className="block text-xs font-medium text-stone-600 mb-1.5"
                        >
                          {t('login.username')}
                        </label>
                        <input
                          id="login-username"
                          type="text"
                          autoComplete="username"
                          autoFocus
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
                        htmlFor="login-password"
                        className="block text-xs font-medium text-stone-600 mb-1.5"
                      >
                        {t('login.password')}
                      </label>
                      <input
                        id="login-password"
                        type="password"
                        autoComplete="current-password"
                        autoFocus={Boolean(selectedUser)}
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

                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !(selectedUser ? selectedUser.username : username.trim()) ||
                        !password
                      }
                      className="w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      {submitting ? t('login.signingIn') : t('login.submit')}
                    </button>
                  </form>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-stone-200 text-center">
                <button
                  type="button"
                  onClick={openRecoveryView}
                  className="text-xs font-medium text-stone-500 hover:text-charcoal underline underline-offset-4 transition-colors"
                >
                  {t('login.forgotOwnerPassword')}
                </button>
              </div>
            </div>
          ) : (
            /* Owner Recovery Code flow */
            <div className="w-full max-w-sm mx-auto">
              {!rotatedCode ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setView('login');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-charcoal mb-4"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {t('recovery.backToLogin')}
                  </button>

                  <div className="pb-4 border-b border-stone-200">
                    <h2 className="text-xl font-bold text-charcoal tracking-tight">
                      {t('recovery.title')}
                    </h2>
                    <p className="text-xs text-stone-500 mt-1">{t('recovery.subtitle')}</p>
                  </div>

                  <form
                    onSubmit={(e) => void handleRecoverySubmit(e)}
                    className="mt-5 space-y-3.5"
                  >
                    <div>
                      <label
                        htmlFor="rec-username"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        {t('recovery.username')}
                      </label>
                      <input
                        id="rec-username"
                        type="text"
                        required
                        value={recoveryUsername}
                        onChange={(e) => setRecoveryUsername(e.target.value)}
                        className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rec-code"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        {t('recovery.code')}
                      </label>
                      <input
                        id="rec-code"
                        type="text"
                        required
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                        placeholder={t('recovery.codePlaceholder')}
                        className="w-full h-10 px-3 rounded-md border border-stone-300 font-mono text-sm uppercase tracking-wider text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rec-new-pw"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        {t('recovery.newPassword')}
                      </label>
                      <input
                        id="rec-new-pw"
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rec-confirm-pw"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        {t('recovery.confirmPassword')}
                      </label>
                      <input
                        id="rec-confirm-pw"
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full h-10 px-3 rounded-md border border-stone-300 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                      />
                    </div>

                    {error && (
                      <p className="text-xs text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 transition-colors"
                    >
                      {submitting ? t('recovery.resetting') : t('recovery.submit')}
                    </button>
                  </form>
                </>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-start gap-3 pb-4 border-b border-stone-200">
                    <div className="w-9 h-9 rounded-md bg-brand-50 text-brand-700 border border-brand-200 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-lg font-bold text-charcoal tracking-tight">
                        {t('recovery.successTitle')}
                      </h2>
                      <p className="text-xs text-stone-500 mt-1">
                        {t('recovery.successSubtitle')}
                      </p>
                    </div>
                  </div>

                  <div className="py-4 px-4 rounded-md bg-paper border border-dashed border-stone-300 text-center">
                    <p className="font-mono text-lg font-bold tracking-widest text-charcoal select-all break-all">
                      {rotatedCode}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyRotatedCode()}
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs font-medium text-charcoal hover:bg-stone-50 transition-colors"
                    >
                      {copiedCode ? (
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

                  <label className="flex items-start gap-2.5 cursor-pointer text-xs text-stone-700">
                    <input
                      type="checkbox"
                      checked={savedConfirmed}
                      onChange={(e) => setSavedConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span>{t('recovery.savedCheckbox')}</span>
                  </label>

                  <button
                    type="button"
                    disabled={!savedConfirmed}
                    onClick={finishRecovery}
                    className="w-full h-11 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {t('recovery.continueToLogin')}
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
