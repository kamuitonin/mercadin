<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  Check,
  Copy,
  Fingerprint,
  ScrollText,
  Shield,
  ShieldCheck,
  Users,
} from 'lucide-vue-next';
import { useAuth } from '../../composables/useAuth';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../../lib/authI18n';

const props = defineProps<{
  pendingRecoveryCode: string | null;
  onEnableAuth: (input: {
    username: string;
    displayName: string;
    password: string;
    pin?: string;
  }) => Promise<string>;
}>();

const emit = defineEmits<{
  'recovery-dismissed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { authService, authEnabled, hasOwner } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const setupUsername = ref<string>(hasOwner.value ? '' : 'owner');
const setupDisplayName = ref<string>('');
const setupPassword = ref<string>('');
const setupConfirmPassword = ref<string>('');
const setupPin = ref<string>('');
const setupSubmitting = ref<boolean>(false);
const setupError = ref<string | null>(null);

const recoverySavedConfirmed = ref<boolean>(false);
const copiedRecovery = ref<boolean>(false);

watch(
  [authEnabled, hasOwner],
  ([enabled, ownerExists]) => {
    if (!enabled) {
      setupUsername.value = ownerExists ? '' : 'owner';
    }
  },
  { immediate: true },
);

watch(
  () => props.pendingRecoveryCode,
  () => {
    recoverySavedConfirmed.value = false;
    copiedRecovery.value = false;
  },
);

async function handleEnableSubmit() {
  setupError.value = null;
  if (!authService.value) {
    setupError.value = t('error.authServiceMissing');
    return;
  }

  if (!hasOwner.value) {
    if (setupPassword.value.length < 6) {
      setupError.value = t('error.passwordMin');
      return;
    }
    if (setupPassword.value !== setupConfirmPassword.value) {
      setupError.value = t('recovery.passwordMismatch');
      return;
    }
    if (setupPin.value && !/^\d{4,6}$/.test(setupPin.value.trim())) {
      setupError.value = t('error.pinInvalidFormat');
      return;
    }
  }

  setupSubmitting.value = true;
  try {
    await props.onEnableAuth({
      username: setupUsername.value.trim(),
      displayName: hasOwner.value ? setupUsername.value.trim() : setupDisplayName.value.trim(),
      password: setupPassword.value,
      ...(setupPin.value.trim() ? { pin: setupPin.value.trim() } : {}),
    });
    setupPassword.value = '';
    setupConfirmPassword.value = '';
    setupPin.value = '';
  } catch (err) {
    setupError.value = formatAuthError(language.value, err);
  } finally {
    setupSubmitting.value = false;
  }
}

async function handleCopyRecoveryCode() {
  if (!props.pendingRecoveryCode) return;
  try {
    await navigator.clipboard.writeText(props.pendingRecoveryCode);
    copiedRecovery.value = true;
    window.setTimeout(() => {
      copiedRecovery.value = false;
    }, 2000);
  } catch {
    emit('notify', t('common.copy'), 'warning');
  }
}

function handlePinInput(e: Event) {
  const input = e.target as HTMLInputElement;
  setupPin.value = input.value.replace(/\D/g, '').slice(0, 6);
}
</script>

<template>
  <!-- One-time Recovery Code confirmation (right after enabling auth) -->
  <div
    v-if="pendingRecoveryCode"
    class="min-h-full bg-surface-canvas p-4 sm:p-8 flex items-start justify-center"
  >
    <div class="w-full max-w-lg rounded-lg border border-border-hairline bg-surface-card overflow-hidden mt-4">
      <div class="px-6 py-5 border-b border-border-hairline flex items-start gap-3">
        <div class="w-10 h-10 rounded-md bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border border-[var(--brand-accent-border)] flex items-center justify-center shrink-0">
          <ShieldCheck class="w-5 h-5" />
        </div>
        <div>
          <h1 class="text-lg font-bold text-ink-primary tracking-tight">
            {{ t('recoveryModal.title') }}
          </h1>
          <p class="text-xs text-ink-secondary mt-1 leading-relaxed">
            {{ t('recoveryModal.warning') }}
          </p>
        </div>
      </div>

      <div class="p-6 space-y-5">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">
            {{ t('recoveryModal.codeLabel') }}
          </p>
          <div class="py-5 px-4 rounded-md bg-surface-subtle border border-dashed border-[var(--border-receipt)] text-center">
            <p class="font-numeric text-xl font-bold tracking-widest text-ink-primary select-all break-all">
              {{ pendingRecoveryCode }}
            </p>
            <button
              type="button"
              class="mt-3 inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border-strong bg-surface-card text-xs font-medium text-ink-primary hover:bg-surface-subtle transition-colors"
              @click="void handleCopyRecoveryCode()"
            >
              <template v-if="copiedRecovery">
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

        <label class="flex items-start gap-2.5 cursor-pointer text-sm text-ink-secondary">
          <input
            v-model="recoverySavedConfirmed"
            type="checkbox"
            class="mt-0.5 h-4 w-4 rounded border-border-strong text-brand-600 focus:ring-brand-500"
          />
          <span>{{ t('recoveryModal.checkbox') }}</span>
        </label>

        <button
          type="button"
          :disabled="!recoverySavedConfirmed"
          class="w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          @click="emit('recovery-dismissed')"
        >
          {{ t('recoveryModal.done') }}
        </button>
      </div>
    </div>
  </div>

  <!-- Opt-in Setup / Re-enable screen -->
  <div v-else class="min-h-full bg-surface-canvas p-4 sm:p-8">
    <div class="max-w-4xl mx-auto space-y-6">
      <header class="pb-5 border-b border-border-hairline">
        <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--brand-accent-text)] bg-[var(--brand-accent-soft)] border border-[var(--brand-accent-border)] rounded-md px-2 py-0.5">
          <Shield class="w-3 h-3" />
          {{ t('setup.badge') }}
        </span>
        <h1 class="text-2xl font-bold text-ink-primary tracking-tight mt-2">
          {{ t('setup.title') }}
        </h1>
        <p class="text-sm text-ink-secondary mt-1 max-w-2xl">{{ t('setup.subtitle') }}</p>
      </header>

      <div
        v-if="!authService"
        class="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]"
      >
        {{ t('access.simulationNotice') }}
      </div>

      <div class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden grid grid-cols-1 lg:grid-cols-[1fr_380px]">
        <!-- Left column — feature breakdown separated by hairlines -->
        <div class="p-6 divide-y divide-border-hairline border-b lg:border-b-0 lg:border-r border-border-hairline">
          <div class="pb-5 flex items-start gap-3.5">
            <div class="w-9 h-9 rounded-md border border-border-hairline bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
              <Users class="w-4 h-4" />
            </div>
            <div>
              <h2 class="text-sm font-bold text-ink-primary">
                {{ t('setup.feature.rbac.title') }}
              </h2>
              <p class="text-xs text-ink-secondary mt-1 leading-relaxed">
                {{ t('setup.feature.rbac.desc') }}
              </p>
            </div>
          </div>

          <div class="py-5 flex items-start gap-3.5">
            <div class="w-9 h-9 rounded-md border border-border-hairline bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
              <Fingerprint class="w-4 h-4" />
            </div>
            <div>
              <h2 class="text-sm font-bold text-ink-primary">
                {{ t('setup.feature.auth.title') }}
              </h2>
              <p class="text-xs text-ink-secondary mt-1 leading-relaxed">
                {{ t('setup.feature.auth.desc') }}
              </p>
            </div>
          </div>

          <div class="pt-5 flex items-start gap-3.5">
            <div class="w-9 h-9 rounded-md border border-border-hairline bg-surface-subtle text-ink-primary flex items-center justify-center shrink-0">
              <ScrollText class="w-4 h-4" />
            </div>
            <div>
              <h2 class="text-sm font-bold text-ink-primary">
                {{ t('setup.feature.audit.title') }}
              </h2>
              <p class="text-xs text-ink-secondary mt-1 leading-relaxed">
                {{ t('setup.feature.audit.desc') }}
              </p>
            </div>
          </div>
        </div>

        <!-- Right column — owner creation or re-enable form -->
        <form class="p-6 space-y-4" @submit.prevent="void handleEnableSubmit()">
          <div class="pb-3 border-b border-border-hairline">
            <h2 class="text-base font-bold text-ink-primary tracking-tight">
              {{ hasOwner ? t('setup.reenableTitle') : t('setup.createOwnerTitle') }}
            </h2>
            <p class="text-xs text-ink-secondary mt-1">
              {{ hasOwner ? t('setup.reenableDesc') : t('setup.createOwnerDesc') }}
            </p>
          </div>

          <div>
            <label
              for="setup-username"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('setup.username') }}
            </label>
            <input
              id="setup-username"
              v-model="setupUsername"
              type="text"
              required
              :disabled="!authService || setupSubmitting"
              :placeholder="t('setup.usernamePlaceholder')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-surface-subtle"
            />
          </div>

          <div v-if="!hasOwner">
            <label
              for="setup-display-name"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('setup.displayName') }}
            </label>
            <input
              id="setup-display-name"
              v-model="setupDisplayName"
              type="text"
              required
              :disabled="!authService || setupSubmitting"
              :placeholder="t('setup.displayNamePlaceholder')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-surface-subtle"
            />
          </div>

          <div>
            <label
              for="setup-password"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('setup.password') }}
            </label>
            <input
              id="setup-password"
              v-model="setupPassword"
              type="password"
              required
              :disabled="!authService || setupSubmitting"
              :placeholder="t('setup.passwordHint')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-surface-subtle"
            />
          </div>

          <template v-if="!hasOwner">
            <div>
              <label
                for="setup-confirm-password"
                class="block text-xs font-medium text-ink-secondary mb-1"
              >
                {{ t('setup.confirmPassword') }}
              </label>
              <input
                id="setup-confirm-password"
                v-model="setupConfirmPassword"
                type="password"
                required
                :disabled="!authService || setupSubmitting"
                class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-surface-subtle"
              />
            </div>

            <div>
              <label
                for="setup-pin"
                class="block text-xs font-medium text-ink-secondary mb-1"
              >
                {{ t('setup.pinOptional') }}
              </label>
              <input
                id="setup-pin"
                :value="setupPin"
                type="password"
                inputmode="numeric"
                maxlength="6"
                :disabled="!authService || setupSubmitting"
                :placeholder="t('setup.pinHint')"
                class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card font-numeric text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600 disabled:bg-surface-subtle"
                @input="handlePinInput"
              />
            </div>
          </template>

          <p
            v-if="setupError"
            class="text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
          >
            {{ setupError }}
          </p>

          <button
            type="submit"
            :disabled="!authService || setupSubmitting"
            class="w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {{
              setupSubmitting
                ? t('setup.enabling')
                : hasOwner
                  ? t('setup.reenableButton')
                  : t('setup.enableButton')
            }}
          </button>
        </form>
      </div>
    </div>
  </div>
</template>
