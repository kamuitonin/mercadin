<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  OWNER_LOCKED_PERMISSIONS,
  type AuthUser,
  type Permission,
} from '@mercadin/auth';
import { authenticateBiometric } from '@mercadin/auth/webauthn';
import { Fingerprint, Hash, KeyRound, ShieldAlert, X } from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import PinPad from './PinPad.vue';

const props = defineProps<{
  requiredPermission: Permission;
  title?: string;
  description?: string;
}>();

const emit = defineEmits<{
  authorized: [authorizer: AuthUser];
  cancel: [];
}>();

type OverrideMode = 'pin' | 'biometry' | 'password';

const { authService, users, rolePermissions, biometryAvailable } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

function pickDefaultMode(user: AuthUser | null, bioOk: boolean): OverrideMode {
  if (!user) return 'password';
  if (user.hasPin) return 'pin';
  if (bioOk && user.biometricCount > 0) return 'biometry';
  return 'password';
}

const eligibleUsers = computed(() =>
  users.value.filter((u) => {
    if (!u.isActive) return false;
    if (u.role === 'owner' && OWNER_LOCKED_PERMISSIONS.includes(props.requiredPermission)) {
      return true;
    }
    return rolePermissions.value[u.role]?.includes(props.requiredPermission) ?? false;
  }),
);

const manualEntry = ref<boolean>(eligibleUsers.value.length === 0);
const selectedUserId = ref<string | null>(eligibleUsers.value[0]?.id ?? null);
const mode = ref<OverrideMode>(
  pickDefaultMode(eligibleUsers.value[0] ?? null, biometryAvailable.value),
);
const username = ref<string>(eligibleUsers.value[0]?.username ?? '');
const password = ref<string>('');
const pin = ref<string>('');
const submitting = ref<boolean>(false);
const error = ref<string | null>(null);

// Client-side rate limiting on supervisor override attempts (defense in depth)
const MAX_OVERRIDE_FAILURES = 5;
const BASE_OVERRIDE_LOCKOUT_MS = 30_000;
const MAX_OVERRIDE_LOCKOUT_MS = 15 * 60_000;
let overrideFailures = 0;
let overrideLockUntil = 0;

function checkOverrideLockout(): number {
  const remainingMs = overrideLockUntil - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

function recordOverrideFailure(): number {
  overrideFailures += 1;
  if (overrideFailures >= MAX_OVERRIDE_FAILURES) {
    const step = Math.min(overrideFailures - MAX_OVERRIDE_FAILURES, 5);
    overrideLockUntil = Date.now() + Math.min(BASE_OVERRIDE_LOCKOUT_MS * 2 ** step, MAX_OVERRIDE_LOCKOUT_MS);
    return Math.ceil((overrideLockUntil - Date.now()) / 1000);
  }
  return 0;
}

function resetOverrideFailures(): void {
  overrideFailures = 0;
  overrideLockUntil = 0;
}

function overrideLockoutMessage(seconds: number): string {
  return language.value === 'en'
    ? `Too many failed override attempts. Wait ${seconds}s.`
    : `Muitas tentativas inválidas. Aguarde ${seconds}s.`;
}

const selectedUser = computed<AuthUser | null>(() =>
  manualEntry.value
    ? null
    : eligibleUsers.value.find((u) => u.id === selectedUserId.value) ?? null,
);

const availableModes = computed<OverrideMode[]>(() => {
  if (!selectedUser.value) return ['password'];
  const list: OverrideMode[] = [];
  if (selectedUser.value.hasPin) list.push('pin');
  if (biometryAvailable.value && selectedUser.value.biometricCount > 0) list.push('biometry');
  list.push('password');
  return list;
});

function handleEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && !submitting.value) {
    emit('cancel');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleEsc);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleEsc);
});

function handleSelectSupervisor(userId: string) {
  if (userId === '__manual__') {
    manualEntry.value = true;
    selectedUserId.value = null;
    username.value = '';
    password.value = '';
    pin.value = '';
    error.value = null;
    mode.value = 'password';
    return;
  }
  const found = eligibleUsers.value.find((u) => u.id === userId) ?? null;
  manualEntry.value = false;
  selectedUserId.value = found?.id ?? null;
  username.value = found?.username ?? '';
  password.value = '';
  pin.value = '';
  error.value = null;
  mode.value = pickDefaultMode(found, biometryAvailable.value);
}

async function handlePinAuthorize(enteredPin: string) {
  if (!authService.value || !selectedUser.value) return;
  const lockedSec = checkOverrideLockout();
  if (lockedSec > 0) {
    error.value = overrideLockoutMessage(lockedSec);
    pin.value = '';
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    const authorizer = await authService.value.verifySupervisorOverride({
      userId: selectedUser.value.id,
      pin: enteredPin,
      requiredPermission: props.requiredPermission,
    });
    resetOverrideFailures();
    emit('authorized', authorizer);
  } catch (err) {
    const waitSec = recordOverrideFailure();
    error.value =
      waitSec > 0 ? overrideLockoutMessage(waitSec) : formatAuthError(language.value, err);
    pin.value = '';
  } finally {
    submitting.value = false;
  }
}

async function handlePasswordAuthorize() {
  if (!authService.value) return;
  const lockedSec = checkOverrideLockout();
  if (lockedSec > 0) {
    error.value = overrideLockoutMessage(lockedSec);
    return;
  }
  const targetUsername = selectedUser.value ? selectedUser.value.username : username.value.trim();
  if (!targetUsername || !password.value) return;
  submitting.value = true;
  error.value = null;
  try {
    const authorizer = await authService.value.verifySupervisorOverride({
      ...(selectedUser.value ? { userId: selectedUser.value.id } : { username: targetUsername }),
      password: password.value,
      requiredPermission: props.requiredPermission,
    });
    resetOverrideFailures();
    emit('authorized', authorizer);
  } catch (err) {
    const waitSec = recordOverrideFailure();
    error.value =
      waitSec > 0 ? overrideLockoutMessage(waitSec) : formatAuthError(language.value, err);
    password.value = '';
  } finally {
    submitting.value = false;
  }
}

async function handleBiometryAuthorize() {
  if (!authService.value) return;
  const lockedSec = checkOverrideLockout();
  if (lockedSec > 0) {
    error.value = overrideLockoutMessage(lockedSec);
    return;
  }
  // Require a specific selected supervisor; never aggregate credentials across all users
  if (!selectedUser.value) {
    error.value =
      language.value === 'en'
        ? 'Select a supervisor before using biometry.'
        : 'Selecione um supervisor antes de usar biometria.';
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    const list = await authService.value.listBiometrics(selectedUser.value.id);
    const credentialIds = list.map((b) => b.credentialId);
    if (credentialIds.length === 0) {
      throw new Error('No biometric credentials available');
    }
    const { credentialId } = await authenticateBiometric(credentialIds);
    const authorizer = await authService.value.verifySupervisorOverride({
      userId: selectedUser.value.id,
      credentialId,
      requiredPermission: props.requiredPermission,
    });
    resetOverrideFailures();
    emit('authorized', authorizer);
  } catch (err) {
    const waitSec = recordOverrideFailure();
    error.value =
      waitSec > 0 ? overrideLockoutMessage(waitSec) : formatAuthError(language.value, err);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
    role="dialog"
    aria-modal="true"
  >
    <div class="w-full max-w-md rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
      <!-- Header -->
      <div class="px-5 py-4 border-b border-border-hairline flex items-start justify-between gap-3">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-9 h-9 rounded-md bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)] flex items-center justify-center shrink-0">
            <ShieldAlert class="w-5 h-5" />
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-bold text-ink-primary tracking-tight">
              {{ title ?? t('override.defaultTitle') }}
            </h2>
            <p class="text-xs text-ink-secondary mt-0.5">
              {{ description ?? t('override.defaultDesc') }}
            </p>
          </div>
        </div>
        <button
          type="button"
          :disabled="submitting"
          :aria-label="t('common.close')"
          class="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-subtle disabled:opacity-40 transition-colors"
          @click="emit('cancel')"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <!-- Required permission band -->
      <div class="px-5 py-2.5 bg-surface-subtle border-b border-border-hairline flex items-center justify-between gap-2 text-xs">
        <span class="text-ink-secondary font-medium">
          {{ t('override.requiredPermission') }}
        </span>
        <span class="font-mono font-medium text-ink-primary bg-surface-card border border-border-hairline rounded-md px-2 py-0.5">
          {{ requiredPermission }}
        </span>
      </div>

      <div class="p-5 space-y-4">
        <!-- Supervisor selector -->
        <div v-if="eligibleUsers.length > 0">
          <label
            for="override-supervisor"
            class="block text-xs font-medium text-ink-secondary mb-1.5"
          >
            {{ t('override.selectSupervisor') }}
          </label>
          <select
            id="override-supervisor"
            :disabled="submitting"
            :value="manualEntry ? '__manual__' : selectedUserId ?? '__manual__'"
            class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="handleSelectSupervisor(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="user in eligibleUsers" :key="user.id" :value="user.id">
              {{ user.displayName }} (@{{ user.username }}) — {{ t(`role.${user.role}`) }}
            </option>
            <option value="__manual__">{{ t('override.orCredentials') }}</option>
          </select>
        </div>
        <p
          v-else
          class="text-xs text-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] rounded-md px-3 py-2"
        >
          {{ t('override.noEligibleUsers') }}
        </p>

        <!-- Mode tabs -->
        <div
          v-if="selectedUser && availableModes.length > 1"
          class="grid gap-1 p-1 rounded-md bg-surface-subtle border border-border-hairline"
          :style="{
            gridTemplateColumns: `repeat(${availableModes.length}, minmax(0, 1fr))`,
          }"
        >
          <button
            v-for="m in availableModes"
            :key="m"
            type="button"
            :disabled="submitting"
            class="h-8 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            :class="
              mode === m
                ? 'bg-surface-card text-ink-primary border border-border-hairline'
                : 'text-ink-muted hover:text-ink-primary border border-transparent'
            "
            @click="
              mode = m;
              error = null;
              pin = '';
            "
          >
            <Hash v-if="m === 'pin'" class="w-3.5 h-3.5" />
            <Fingerprint v-else-if="m === 'biometry'" class="w-3.5 h-3.5" />
            <KeyRound v-else class="w-3.5 h-3.5" />
            {{ t(`method.${m}`) }}
          </button>
        </div>

        <!-- Credential input -->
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
          :submit-label="submitting ? t('override.authorizing') : t('override.authorize')"
          @update:value="
            (next) => {
              pin = next;
              if (error) error = null;
            }
          "
          @submit="(entered) => void handlePinAuthorize(entered)"
        />

        <div v-else-if="mode === 'biometry' && selectedUser" class="py-3 text-center">
          <div class="w-14 h-14 mx-auto rounded-lg border border-border-hairline bg-surface-subtle flex items-center justify-center text-[var(--brand-accent-text)]">
            <Fingerprint class="w-7 h-7" />
          </div>
          <p class="text-xs text-ink-secondary mt-3">{{ t('override.biometryPrompt') }}</p>
          <p
            v-if="error"
            class="mt-3 text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
          >
            {{ error }}
          </p>
          <button
            type="button"
            :disabled="submitting"
            class="mt-4 w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
            @click="void handleBiometryAuthorize()"
          >
            <Fingerprint class="w-4 h-4" />
            {{ submitting ? t('override.authorizing') : t('override.biometryButton') }}
          </button>
        </div>

        <form v-else class="space-y-3.5" @submit.prevent="void handlePasswordAuthorize()">
          <div v-if="!selectedUser">
            <label
              for="override-username"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('login.username') }}
            </label>
            <input
              id="override-username"
              v-model="username"
              type="text"
              required
              :placeholder="t('login.usernamePlaceholder')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
              @input="error && (error = null)"
            />
          </div>

          <div>
            <label
              for="override-password"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('login.password') }}
            </label>
            <input
              id="override-password"
              v-model="password"
              type="password"
              required
              autofocus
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

          <div class="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              :disabled="submitting"
              class="h-10 px-4 rounded-lg border border-border-strong bg-surface-card text-sm font-medium text-ink-secondary hover:bg-surface-subtle disabled:opacity-40 transition-colors"
              @click="emit('cancel')"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="submitting || !password"
              class="h-10 px-4 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 transition-colors"
            >
              {{ submitting ? t('override.authorizing') : t('override.authorize') }}
            </button>
          </div>
        </form>
      </div>

      <!-- Footer cancel for PIN / Biometry modes -->
      <div
        v-if="mode !== 'password'"
        class="px-5 py-3 bg-surface-subtle border-t border-border-hairline flex justify-end"
      >
        <button
          type="button"
          :disabled="submitting"
          class="h-9 px-4 rounded-lg border border-border-strong bg-surface-card text-xs font-medium text-ink-secondary hover:bg-surface-subtle disabled:opacity-40 transition-colors"
          @click="emit('cancel')"
        >
          {{ t('common.cancel') }}
        </button>
      </div>
    </div>
  </div>
</template>
