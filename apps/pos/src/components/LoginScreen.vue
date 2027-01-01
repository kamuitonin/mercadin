<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { AuthUser, UserRole } from '@mercadin/auth';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Hash,
  KeyRound,
  Lock,
  ShieldCheck,
  UserRound,
} from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import { getRoleBadgeClass, getRoleBadgeDarkClass } from './access/helpers';
import PinPad from './PinPad.vue';

defineProps<{
  storeName: string;
  storeSubtitle?: string | null;
  logoDataUrl?: string | null;
}>();

type AuthMode = 'pin' | 'biometry' | 'password';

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
  getAuthText(language.value, key, vars);

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function pickDefaultMode(user: AuthUser | null, bioOk: boolean): AuthMode {
  if (!user) return 'password';
  if (user.hasPin) return 'pin';
  if (bioOk && user.biometricCount > 0) return 'biometry';
  return 'password';
}

const selectedUserId = ref<string | null>(users.value[0]?.id ?? null);
const manualEntry = ref<boolean>(users.value.length === 0);
const mode = ref<AuthMode>(pickDefaultMode(users.value[0] ?? null, biometryAvailable.value));

// Password form
const username = ref<string>(users.value[0]?.username ?? '');
const password = ref<string>('');

// PIN form
const pin = ref<string>('');

// Status
const submitting = ref<boolean>(false);
const error = ref<string | null>(null);

// Recovery flow
const view = ref<'login' | 'recovery'>('login');
const recoveryUsername = ref<string>('');
const recoveryCode = ref<string>('');
const newPassword = ref<string>('');
const confirmPassword = ref<string>('');
const rotatedCode = ref<string | null>(null);
const showRotatedCode = ref<boolean>(false);
const savedConfirmed = ref<boolean>(false);
const copiedCode = ref<boolean>(false);

// Client-side brute-force throttle (defense in depth; canonical limit belongs in @mercadin/auth)
const MAX_AUTH_FAILURES = 5;
const BASE_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 15 * 60_000;
const authAttempts = new Map<string, { failures: number; lockUntil: number }>();

function getLockoutRemainingSec(key: string): number {
  const entry = authAttempts.get(key);
  if (!entry) return 0;
  const remainingMs = entry.lockUntil - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

function recordAuthFailure(key: string): number {
  const prev = authAttempts.get(key) ?? { failures: 0, lockUntil: 0 };
  const failures = prev.failures + 1;
  let lockUntil = 0;
  if (failures >= MAX_AUTH_FAILURES) {
    const step = Math.min(failures - MAX_AUTH_FAILURES, 5);
    lockUntil = Date.now() + Math.min(BASE_LOCKOUT_MS * 2 ** step, MAX_LOCKOUT_MS);
  }
  authAttempts.set(key, { failures, lockUntil });
  return lockUntil > 0 ? Math.ceil((lockUntil - Date.now()) / 1000) : 0;
}

function clearAuthFailures(key: string): void {
  authAttempts.delete(key);
}

function formatLockoutMessage(seconds: number): string {
  return language.value === 'en'
    ? `Too many failed attempts. Wait ${seconds}s before trying again.`
    : `Muitas tentativas inválidas. Aguarde ${seconds}s antes de tentar novamente.`;
}

onBeforeUnmount(() => {
  rotatedCode.value = null;
  showRotatedCode.value = false;
});

const selectedUser = computed<AuthUser | null>(() =>
  manualEntry.value ? null : users.value.find((u) => u.id === selectedUserId.value) ?? null,
);

watch(
  [users, biometryAvailable],
  ([list, bioOk]) => {
    if (list.length === 0) {
      manualEntry.value = true;
      selectedUserId.value = null;
      mode.value = 'password';
      return;
    }
    if (!manualEntry.value && !list.some((u) => u.id === selectedUserId.value)) {
      const first = list[0];
      selectedUserId.value = first.id;
      username.value = first.username;
      mode.value = pickDefaultMode(first, bioOk);
    }
  },
  { immediate: true },
);

const availableModes = computed<AuthMode[]>(() => {
  if (!selectedUser.value) return ['password'];
  const list: AuthMode[] = [];
  if (selectedUser.value.hasPin) list.push('pin');
  if (biometryAvailable.value && selectedUser.value.biometricCount > 0) list.push('biometry');
  list.push('password');
  return list;
});

function handleSelectUser(user: AuthUser) {
  manualEntry.value = false;
  selectedUserId.value = user.id;
  username.value = user.username;
  password.value = '';
  pin.value = '';
  error.value = null;
  mode.value = pickDefaultMode(user, biometryAvailable.value);
  if (view.value === 'recovery' && !rotatedCode.value) {
    view.value = 'login';
  }
}

function handleSwitchManual() {
  manualEntry.value = true;
  selectedUserId.value = null;
  username.value = '';
  password.value = '';
  pin.value = '';
  error.value = null;
  mode.value = 'password';
}

function handleModeChange(next: AuthMode) {
  mode.value = next;
  error.value = null;
  pin.value = '';
}

async function handlePasswordSubmit() {
  const targetUsername = selectedUser.value ? selectedUser.value.username : username.value.trim();
  if (!targetUsername || !password.value) return;
  const key = `login:${targetUsername.toLowerCase()}`;
  const lockedSec = getLockoutRemainingSec(key);
  if (lockedSec > 0) {
    error.value = formatLockoutMessage(lockedSec);
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    await loginWithPassword(targetUsername, password.value);
    clearAuthFailures(key);
  } catch (err) {
    const waitSec = recordAuthFailure(key);
    error.value =
      waitSec > 0 ? formatLockoutMessage(waitSec) : formatAuthError(language.value, err);
    password.value = '';
  } finally {
    submitting.value = false;
  }
}

async function handlePinSubmit(enteredPin: string) {
  if (!selectedUser.value) return;
  const key = `login:${selectedUser.value.id}`;
  const lockedSec = getLockoutRemainingSec(key);
  if (lockedSec > 0) {
    error.value = formatLockoutMessage(lockedSec);
    pin.value = '';
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    await loginWithPin(selectedUser.value.id, enteredPin);
    clearAuthFailures(key);
  } catch (err) {
    const waitSec = recordAuthFailure(key);
    error.value =
      waitSec > 0 ? formatLockoutMessage(waitSec) : formatAuthError(language.value, err);
    pin.value = '';
  } finally {
    submitting.value = false;
  }
}

async function handleBiometryLogin() {
  if (!selectedUser.value) return;
  submitting.value = true;
  error.value = null;
  try {
    await loginWithBiometric(selectedUser.value.id);
  } catch (err) {
    error.value = formatAuthError(language.value, err);
  } finally {
    submitting.value = false;
  }
}

function openRecoveryView() {
  const ownerCandidate =
    (selectedUser.value?.role === 'owner' ? selectedUser.value : null) ??
    users.value.find((u) => u.role === 'owner') ??
    null;
  recoveryUsername.value = ownerCandidate?.username ?? '';
  recoveryCode.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
  rotatedCode.value = null;
  savedConfirmed.value = false;
  copiedCode.value = false;
  error.value = null;
  view.value = 'recovery';
}

async function handleRecoverySubmit() {
  error.value = null;
  const key = `recovery:${recoveryUsername.value.trim().toLowerCase()}`;
  const lockedSec = getLockoutRemainingSec(key);
  if (lockedSec > 0) {
    error.value = formatLockoutMessage(lockedSec);
    return;
  }
  if (newPassword.value.length < 6) {
    error.value = t('recovery.passwordTooShort');
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    error.value = t('recovery.passwordMismatch');
    return;
  }
  submitting.value = true;
  try {
    const result = await recoverOwnerPassword(
      recoveryUsername.value.trim(),
      recoveryCode.value.trim(),
      newPassword.value,
    );
    clearAuthFailures(key);
    rotatedCode.value = result.recoveryCode;
    showRotatedCode.value = false;
    username.value = result.owner.username;
  } catch (err) {
    const waitSec = recordAuthFailure(key);
    error.value =
      waitSec > 0 ? formatLockoutMessage(waitSec) : formatAuthError(language.value, err);
  } finally {
    submitting.value = false;
  }
}

async function handleCopyRotatedCode() {
  if (!rotatedCode.value) return;
  try {
    await navigator.clipboard.writeText(rotatedCode.value);
    copiedCode.value = true;
    window.setTimeout(() => {
      copiedCode.value = false;
    }, 2000);
  } catch {
    copiedCode.value = false;
  }
}

function finishRecovery() {
  view.value = 'login';
  rotatedCode.value = null;
  showRotatedCode.value = false;
  savedConfirmed.value = false;
  password.value = '';
  error.value = null;
  mode.value = 'password';
}

function roleLabel(role: UserRole): string {
  return t(`role.${role}`);
}
</script>

<template>
  <div class="min-h-screen w-full bg-surface-canvas flex items-center justify-center p-4 sm:p-6">
    <div class="w-full max-w-4xl rounded-lg border border-border-hairline bg-surface-card overflow-hidden grid grid-cols-1 md:grid-cols-[320px_1fr]">
      <!-- Left charcoal rail — store identity & quick-switch user list -->
      <aside class="bg-surface-sidebar text-white flex flex-col justify-between p-6 border-b md:border-b-0 md:border-r border-white/10">
        <div>
          <div class="flex items-center gap-3 pb-6 border-b border-white/10">
            <img
              v-if="logoDataUrl"
              :src="logoDataUrl"
              :alt="storeName"
              class="w-10 h-10 rounded-md object-cover bg-white/10 shrink-0"
            />
            <div
              v-else
              class="w-10 h-10 rounded-md bg-[var(--brand-accent)] text-[var(--brand-on-accent)] flex items-center justify-center shrink-0"
            >
              <Lock class="w-5 h-5" />
            </div>
            <div class="min-w-0">
              <h1 class="text-base font-bold tracking-tight text-white truncate">
                {{ storeName }}
              </h1>
              <p v-if="storeSubtitle" class="text-xs text-stone-400 truncate">
                {{ storeSubtitle }}
              </p>
            </div>
          </div>

          <div class="mt-5">
            <div class="flex items-center justify-between mb-2.5">
              <span class="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                {{ t('login.usersHeading') }}
              </span>
              <span class="text-[11px] font-numeric text-stone-500">
                {{ users.length }}
              </span>
            </div>

            <p v-if="users.length === 0" class="text-xs text-stone-400 py-3">
              {{ t('login.noUsersFound') }}
            </p>
            <div
              v-else
              class="divide-y divide-white/[0.08] max-h-[340px] overflow-y-auto -mx-2 px-2"
            >
              <button
                v-for="user in users"
                :key="user.id"
                type="button"
                class="relative w-full text-left flex items-center gap-3 py-2.5 px-2.5 rounded-md transition-colors"
                :class="
                  !manualEntry && user.id === selectedUserId
                    ? 'bg-white/[0.08] text-white'
                    : 'text-stone-300 hover:bg-white/[0.04]'
                "
                @click="handleSelectUser(user)"
              >
                <span
                  v-if="!manualEntry && user.id === selectedUserId"
                  class="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-brand-400"
                />
                <div class="w-8 h-8 rounded-md bg-white/10 text-xs font-semibold flex items-center justify-center shrink-0">
                  {{ getInitials(user.displayName) }}
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="text-sm font-medium truncate">
                      {{ user.displayName }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2 mt-0.5">
                    <span class="text-[11px] font-mono text-stone-400 truncate">
                      @{{ user.username }}
                    </span>
                    <span
                      class="text-[10px] font-semibold px-1.5 py-0.5 rounded border leading-none"
                      :class="getRoleBadgeDarkClass(user.role)"
                    >
                      {{ roleLabel(user.role) }}
                    </span>
                  </div>
                </div>
                <div class="flex items-center gap-1 shrink-0 text-stone-400">
                  <Hash
                    v-if="user.hasPin"
                    class="w-3.5 h-3.5"
                    :aria-label="t('login.pinConfigured')"
                  />
                  <Fingerprint
                    v-if="biometryAvailable && user.biometricCount > 0"
                    class="w-3.5 h-3.5 text-brand-400"
                    :aria-label="t('login.bioCount', { count: user.biometricCount })"
                  />
                </div>
              </button>
            </div>
          </div>
        </div>

        <div class="pt-5 mt-5 border-t border-white/10">
          <button
            v-if="users.length > 0"
            type="button"
            class="w-full flex items-center justify-center gap-2 h-9 rounded-md border border-white/15 text-xs font-medium text-stone-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            @click="manualEntry ? handleSelectUser(users[0]) : handleSwitchManual()"
          >
            <UserRound class="w-3.5 h-3.5" />
            {{ manualEntry ? t('login.backToUsers') : t('login.otherAccount') }}
          </button>
        </div>
      </aside>

      <!-- Right auth panel -->
      <main class="p-6 sm:p-8 flex flex-col justify-center bg-surface-card">
        <div v-if="view === 'login'" class="w-full max-w-sm mx-auto">
          <div class="pb-5 border-b border-border-hairline">
            <h2 class="text-xl font-bold text-ink-primary tracking-tight">
              {{ t('login.title') }}
            </h2>
            <p class="text-sm text-ink-secondary mt-1">{{ t('login.subtitle') }}</p>

            <div
              v-if="selectedUser"
              class="mt-4 flex items-center justify-between gap-3 pt-3 border-t border-dashed border-[var(--border-receipt)]"
            >
              <div class="min-w-0">
                <p class="text-[11px] uppercase tracking-wider font-medium text-ink-muted">
                  {{ t('login.selectedUser') }}
                </p>
                <p class="text-sm font-semibold text-ink-primary truncate mt-0.5">
                  {{ selectedUser.displayName }}
                  <span class="font-mono font-normal text-ink-secondary text-xs">
                    @{{ selectedUser.username }}
                  </span>
                </p>
              </div>
              <span
                class="text-[11px] font-semibold px-2 py-1 rounded-md border shrink-0"
                :class="getRoleBadgeClass(selectedUser.role)"
              >
                {{ roleLabel(selectedUser.role) }}
              </span>
            </div>
          </div>

          <!-- Segmented mode switcher when multiple methods are available -->
          <div
            v-if="selectedUser && availableModes.length > 1"
            class="mt-5 grid gap-1 p-1 rounded-md bg-surface-subtle border border-border-hairline"
            :style="{
              gridTemplateColumns: `repeat(${availableModes.length}, minmax(0, 1fr))`,
            }"
          >
            <button
              v-for="m in availableModes"
              :key="m"
              type="button"
              class="h-9 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              :class="
                mode === m
                  ? 'bg-surface-card text-ink-primary border border-border-hairline'
                  : 'text-ink-muted hover:text-ink-primary border border-transparent'
              "
              @click="handleModeChange(m)"
            >
              <Hash v-if="m === 'pin'" class="w-3.5 h-3.5" />
              <Fingerprint v-else-if="m === 'biometry'" class="w-3.5 h-3.5" />
              <KeyRound v-else class="w-3.5 h-3.5" />
              {{ t(`method.${m}`) }}
            </button>
          </div>

          <div class="mt-5">
            <PinPad
              v-if="mode === 'pin' && selectedUser"
              :value="pin"
              :min-length="4"
              :max-length="6"
              :disabled="submitting"
              :error="error"
              :pin-label="t('login.pin')"
              :digits-hint="t('pinpad.digitsHint', { min: 4, max: 6 })"
              :clear-label="t('pinpad.clear')"
              :backspace-label="t('pinpad.backspace')"
              :submit-label="submitting ? t('login.signingIn') : t('login.submit')"
              @update:value="
                (next) => {
                  pin = next;
                  if (error) error = null;
                }
              "
              @submit="(entered) => void handlePinSubmit(entered)"
            />

            <div v-else-if="mode === 'biometry' && selectedUser" class="py-4 text-center">
              <div class="w-16 h-16 mx-auto rounded-lg border border-border-hairline bg-surface-subtle flex items-center justify-center text-[var(--brand-accent-text)]">
                <Fingerprint class="w-8 h-8" />
              </div>
              <h3 class="text-base font-semibold text-ink-primary mt-4">
                {{ t('login.biometryTitle') }}
              </h3>
              <p class="text-xs text-ink-secondary mt-1 max-w-xs mx-auto">
                {{ t('login.biometryPrompt') }}
              </p>
              <p
                v-if="error"
                class="mt-4 text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
              >
                {{ error }}
              </p>
              <button
                type="button"
                :disabled="submitting"
                class="mt-5 w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-colors"
                @click="void handleBiometryLogin()"
              >
                <Fingerprint class="w-4 h-4" />
                {{ submitting ? t('login.biometryWaiting') : t('login.biometryButton') }}
              </button>
            </div>

            <form v-else class="space-y-4" @submit.prevent="void handlePasswordSubmit()">
              <div v-if="!selectedUser">
                <label
                  for="login-username"
                  class="block text-xs font-medium text-ink-secondary mb-1.5"
                >
                  {{ t('login.username') }}
                </label>
                <input
                  id="login-username"
                  v-model="username"
                  type="text"
                  autocomplete="username"
                  autofocus
                  :placeholder="t('login.usernamePlaceholder')"
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  @input="error && (error = null)"
                />
              </div>

              <div>
                <label
                  for="login-password"
                  class="block text-xs font-medium text-ink-secondary mb-1.5"
                >
                  {{ t('login.password') }}
                </label>
                <input
                  id="login-password"
                  v-model="password"
                  type="password"
                  autocomplete="current-password"
                  :autofocus="Boolean(selectedUser)"
                  :placeholder="t('login.passwordPlaceholder')"
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  @input="error && (error = null)"
                />
              </div>

              <p
                v-if="error"
                class="text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
              >
                {{ error }}
              </p>

              <button
                type="submit"
                :disabled="
                  submitting ||
                  !(selectedUser ? selectedUser.username : username.trim()) ||
                  !password
                "
                class="w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {{ submitting ? t('login.signingIn') : t('login.submit') }}
              </button>
            </form>
          </div>

          <div class="mt-6 pt-4 border-t border-border-hairline text-center">
            <button
              type="button"
              class="text-xs font-medium text-ink-muted hover:text-ink-primary underline underline-offset-4 transition-colors"
              @click="openRecoveryView"
            >
              {{ t('login.forgotOwnerPassword') }}
            </button>
          </div>
        </div>

        <!-- Owner Recovery Code flow -->
        <div v-else class="w-full max-w-sm mx-auto">
          <template v-if="!rotatedCode">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink-primary mb-4"
              @click="
                view = 'login';
                error = null;
              "
            >
              <ArrowLeft class="w-3.5 h-3.5" />
              {{ t('recovery.backToLogin') }}
            </button>

            <div class="pb-4 border-b border-border-hairline">
              <h2 class="text-xl font-bold text-ink-primary tracking-tight">
                {{ t('recovery.title') }}
              </h2>
              <p class="text-xs text-ink-secondary mt-1">{{ t('recovery.subtitle') }}</p>
            </div>

            <form class="mt-5 space-y-3.5" @submit.prevent="void handleRecoverySubmit()">
              <div>
                <label
                  for="rec-username"
                  class="block text-xs font-medium text-ink-secondary mb-1"
                >
                  {{ t('recovery.username') }}
                </label>
                <input
                  id="rec-username"
                  v-model="recoveryUsername"
                  type="text"
                  required
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <div>
                <label
                  for="rec-code"
                  class="block text-xs font-medium text-ink-secondary mb-1"
                >
                  {{ t('recovery.code') }}
                </label>
                <input
                  id="rec-code"
                  v-model="recoveryCode"
                  type="text"
                  required
                  :placeholder="t('recovery.codePlaceholder')"
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card font-numeric text-sm uppercase tracking-wider text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <div>
                <label
                  for="rec-new-pw"
                  class="block text-xs font-medium text-ink-secondary mb-1"
                >
                  {{ t('recovery.newPassword') }}
                </label>
                <input
                  id="rec-new-pw"
                  v-model="newPassword"
                  type="password"
                  required
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <div>
                <label
                  for="rec-confirm-pw"
                  class="block text-xs font-medium text-ink-secondary mb-1"
                >
                  {{ t('recovery.confirmPassword') }}
                </label>
                <input
                  id="rec-confirm-pw"
                  v-model="confirmPassword"
                  type="password"
                  required
                  class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>

              <p
                v-if="error"
                class="text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
              >
                {{ error }}
              </p>

              <button
                type="submit"
                :disabled="submitting"
                class="w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 transition-colors"
              >
                {{ submitting ? t('recovery.resetting') : t('recovery.submit') }}
              </button>
            </form>
          </template>

          <div v-else class="space-y-5">
            <div class="flex items-start gap-3 pb-4 border-b border-border-hairline">
              <div class="w-9 h-9 rounded-md bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border border-[var(--brand-accent-border)] flex items-center justify-center shrink-0">
                <ShieldCheck class="w-5 h-5" />
              </div>
              <div>
                <h2 class="text-lg font-bold text-ink-primary tracking-tight">
                  {{ t('recovery.successTitle') }}
                </h2>
                <p class="text-xs text-ink-secondary mt-1">
                  {{ t('recovery.successSubtitle') }}
                </p>
              </div>
            </div>

            <div class="py-4 px-4 rounded-md bg-surface-subtle border border-dashed border-[var(--border-receipt)] text-center">
              <p
                class="font-numeric text-lg font-bold tracking-widest text-ink-primary break-all"
                :class="showRotatedCode ? 'select-all' : 'select-none'"
              >
                {{ showRotatedCode ? rotatedCode : '••••-••••-••••-••••' }}
              </p>
              <div class="mt-3 flex items-center justify-center gap-2">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border-strong bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle transition-colors"
                  @click="showRotatedCode = !showRotatedCode"
                >
                  <EyeOff v-if="showRotatedCode" class="w-3.5 h-3.5" />
                  <Eye v-else class="w-3.5 h-3.5" />
                  {{ showRotatedCode ? (language === 'en' ? 'Hide' : 'Ocultar') : (language === 'en' ? 'Show' : 'Mostrar') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border-strong bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle transition-colors"
                  @click="void handleCopyRotatedCode()"
                >
                  <template v-if="copiedCode">
                    <Check class="w-3.5 h-3.5 text-[var(--brand-accent-text)]" />
                    {{ t('common.copied') }}
                  </template>
                  <template v-else>
                    <Copy class="w-3.5 h-3.5" />
                    {{ t('common.copy') }}
                  </template>
                </button>
              </div>
            </div>

            <label class="flex items-start gap-2.5 cursor-pointer text-xs text-ink-secondary">
              <input
                v-model="savedConfirmed"
                type="checkbox"
                class="mt-0.5 h-4 w-4 rounded border-border-strong text-brand-600 focus:ring-brand-500"
              />
              <span>{{ t('recovery.savedCheckbox') }}</span>
            </label>

            <button
              type="button"
              :disabled="!savedConfirmed"
              class="w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              @click="finishRecovery"
            >
              {{ t('recovery.continueToLogin') }}
            </button>
          </div>
        </div>
      </main>
    </div>
  </div>
</template>
