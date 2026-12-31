<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowUpCircle, Check, Copy, ExternalLink, X } from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';
import {
  buildSafeUpdatePrompt,
  dismissVersion,
  type ReleaseInfo,
} from '../lib/updateChecker';

const props = defineProps<{
  currentVersion: string;
  latest: ReleaseInfo;
}>();

const emit = defineEmits<{
  close: [];
  dismissed: [version: string];
}>();

const { t, language } = useStoreSettings();
const copied = ref(false);

const updatePrompt = computed(() =>
  buildSafeUpdatePrompt({
    currentVersion: props.currentVersion,
    latestVersion: props.latest.version,
    releaseUrl: props.latest.releaseUrl,
    language: language.value === 'en' ? 'en' : 'pt',
  }),
);

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(updatePrompt.value);
    copied.value = true;
    window.setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    // ignore clipboard errors
  }
}

function handleDismiss() {
  dismissVersion(props.latest.version);
  emit('dismissed', props.latest.version);
  emit('close');
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    role="dialog"
    aria-modal="true"
    data-testid="update-notifier-modal"
    @click.self="emit('close')"
  >
    <div
      class="w-full max-w-lg rounded-xl border border-border-hairline bg-surface-card p-6 shadow-xl space-y-4"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--status-success-bg)] text-[var(--status-success-fg)]"
          >
            <ArrowUpCircle class="h-4 w-4" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-ink-primary">
              {{ t('updates.modalTitle', { version: latest.version }) }}
            </h2>
            <p class="text-xs font-mono text-ink-muted">
              v{{ currentVersion }} → v{{ latest.version }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div
        v-if="latest.body"
        class="max-h-36 overflow-y-auto rounded-md border border-border-hairline bg-surface-subtle p-3 text-xs leading-relaxed text-ink-secondary whitespace-pre-wrap"
      >
        {{ latest.body }}
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-ink-primary">
            {{ t('updates.promptLabel') }}
          </span>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:border-[var(--brand-accent)] hover:text-ink-primary"
            data-testid="update-copy-prompt-btn"
            @click="void copyPrompt()"
          >
            <Check v-if="copied" class="h-3 w-3 text-emerald-600" />
            <Copy v-else class="h-3 w-3" />
            {{ copied ? t('updates.copiedBtn') : t('updates.copyBtn') }}
          </button>
        </div>
        <pre
          class="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md border border-border-hairline bg-surface-subtle p-3 font-mono text-[11px] leading-relaxed text-ink-secondary"
          data-testid="update-prompt-text"
        >{{ updatePrompt }}</pre>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div class="flex items-center gap-3 text-xs">
          <a
            :href="latest.releaseUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 font-semibold text-[var(--brand-accent-text)] hover:underline"
          >
            <ExternalLink class="h-3.5 w-3.5" />
            {{ t('updates.releaseLink') }}
          </a>
          <a
            href="https://github.com/kamuitonin/mercadin/blob/main/CHANGELOG.md"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 font-medium text-ink-muted hover:text-ink-primary hover:underline"
          >
            CHANGELOG
          </a>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
            @click="handleDismiss"
          >
            {{ t('updates.dismissBtn') }}
          </button>
          <button
            type="button"
            class="rounded-md bg-[var(--brand-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-accent-hover)]"
            @click="emit('close')"
          >
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
