<script setup lang="ts">
import { ref, watch } from 'vue';
import { PowerOff, Save, X } from 'lucide-vue-next';
import { useAuth } from '../../composables/useAuth';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../../lib/authI18n';
import { AUTO_LOCK_OPTIONS } from './helpers';

const emit = defineEmits<{
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { autoLockMinutes, updateAutoLockMinutes, disableAuth } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const autoLockDraft = ref<number>(autoLockMinutes.value);
const savingAutoLock = ref<boolean>(false);

const disableModalOpen = ref<boolean>(false);
const disablePassword = ref<string>('');
const disableError = ref<string | null>(null);
const disabling = ref<boolean>(false);

watch(autoLockMinutes, (val) => {
  autoLockDraft.value = val;
});

async function handleSaveAutoLock() {
  savingAutoLock.value = true;
  try {
    await updateAutoLockMinutes(autoLockDraft.value);
    emit('notify', t('security.autoLockSaved'), 'success');
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  } finally {
    savingAutoLock.value = false;
  }
}

async function handleDisableAuthSubmit() {
  disableError.value = null;
  disabling.value = true;
  try {
    await disableAuth(disablePassword.value);
    disableModalOpen.value = false;
    disablePassword.value = '';
    emit('notify', t('security.disabledToast'), 'success');
  } catch (err) {
    disableError.value = formatAuthError(language.value, err);
  } finally {
    disabling.value = false;
  }
}
</script>

<template>
  <section class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
    <div class="px-5 py-4 border-b border-border-hairline">
      <h2 class="text-base font-bold text-ink-primary tracking-tight">
        {{ t('security.title') }}
      </h2>
      <p class="text-xs text-ink-secondary mt-0.5">{{ t('security.subtitle') }}</p>
    </div>

    <div class="divide-y divide-border-hairline">
      <!-- Auto-lock -->
      <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p class="text-sm font-semibold text-ink-primary">
            {{ t('security.autoLockLabel') }}
          </p>
          <p class="text-xs text-ink-secondary mt-0.5">
            {{ t('security.autoLockDesc') }}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <select
            :value="autoLockDraft"
            :aria-label="t('security.autoLockLabel')"
            class="h-9 px-3 rounded-md border border-border-strong bg-surface-card font-numeric text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="autoLockDraft = Number(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="mins in AUTO_LOCK_OPTIONS" :key="mins" :value="mins">
              {{
                mins === 0
                  ? t('security.autoLockOff')
                  : mins === 60
                    ? t('security.autoLockHour')
                    : t('security.autoLockMinutes', { minutes: mins })
              }}
            </option>
          </select>
          <button
            type="button"
            :disabled="savingAutoLock || autoLockDraft === autoLockMinutes"
            class="h-9 px-3 rounded-lg bg-ink-primary text-[var(--surface-card)] text-xs font-semibold hover:opacity-90 disabled:opacity-40 inline-flex items-center gap-1.5 transition-opacity"
            @click="void handleSaveAutoLock()"
          >
            <Save class="w-3.5 h-3.5" />
            {{ t('common.save') }}
          </button>
        </div>
      </div>

      <!-- Disable Auth -->
      <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p class="text-sm font-semibold text-ink-primary">
            {{ t('security.disableTitle') }}
          </p>
          <p class="text-xs text-ink-secondary mt-0.5">
            {{ t('security.disableDesc') }}
          </p>
        </div>
        <button
          type="button"
          class="h-9 px-3.5 rounded-lg border border-[var(--status-danger-border)] bg-surface-card text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
          @click="
            disablePassword = '';
            disableError = null;
            disableModalOpen = true;
          "
        >
          <PowerOff class="w-3.5 h-3.5" />
          {{ t('security.disableButton') }}
        </button>
      </div>
    </div>

    <!-- Modal: Confirm Disable Auth -->
    <div
      v-if="disableModalOpen"
      class="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div class="w-full max-w-md rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
        <div class="px-5 py-4 border-b border-border-hairline flex items-center justify-between">
          <h2 class="text-base font-bold text-ink-primary tracking-tight">
            {{ t('security.disableModalTitle') }}
          </h2>
          <button
            type="button"
            :disabled="disabling"
            :aria-label="t('common.close')"
            class="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-subtle"
            @click="disableModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <form class="p-5 space-y-4" @submit.prevent="void handleDisableAuthSubmit()">
          <p class="text-xs text-[var(--status-danger-fg)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2.5 leading-relaxed">
            {{ t('security.disableModalWarning') }}
          </p>

          <div>
            <label
              for="disable-auth-password"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('login.password') }}
            </label>
            <input
              id="disable-auth-password"
              v-model="disablePassword"
              type="password"
              required
              autofocus
              :disabled="disabling"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-600"
              @input="disableError && (disableError = null)"
            />
          </div>

          <p v-if="disableError" class="text-xs text-[var(--status-danger-fg)] font-medium">
            {{ disableError }}
          </p>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border-hairline">
            <button
              type="button"
              :disabled="disabling"
              class="h-10 px-4 rounded-lg border border-border-strong bg-surface-card text-sm font-medium text-ink-secondary hover:bg-surface-subtle"
              @click="disableModalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="disabling || !disablePassword"
              class="h-10 px-4 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-40"
            >
              {{ disabling ? t('common.saving') : t('security.disableButton') }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>
