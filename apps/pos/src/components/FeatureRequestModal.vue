<script setup lang="ts">
import { computed, ref } from 'vue';
import { CheckCircle2, ExternalLink, MessageSquarePlus, Send, X } from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';
import { getCurrentAppVersion } from '../lib/updateChecker';

type SubmissionType = 'feature' | 'bug';
type Category = 'pos' | 'stock' | 'cash' | 'customers' | 'ai' | 'other';

const emit = defineEmits<{
  close: [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { t } = useStoreSettings();
const appVersion = getCurrentAppVersion();

const submissionType = ref<SubmissionType>('feature');
const title = ref('');
const category = ref<Category>('pos');
const description = ref('');
const contact = ref('');
const website = ref(''); // honeypot
const submitting = ref(false);
const errorMsg = ref<string | null>(null);
const fallbackReason = ref<'local' | 'server_unconfigured' | null>(null);
const createdIssue = ref<{ number: number | null; url: string | null } | null>(null);

const apiBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(
  /\/$/,
  '',
);

const isBug = computed(() => submissionType.value === 'bug');

const githubFallbackUrl = computed(() => {
  const url = new URL('https://github.com/kamuitonin/mercadin/issues/new');
  url.searchParams.set('labels', isBug.value ? 'bug,triage:pending' : 'feature-request,triage:pending');
  url.searchParams.set('title', `${isBug.value ? '[Bug]' : '[Feature]'} ${title.value.trim() || ''}`);
  url.searchParams.set(
    'body',
    [
      `**Tipo:** ${isBug.value ? 'Bug' : 'Sugestão de melhoria'}`,
      `**Categoria:** ${category.value}`,
      `**Versão do app:** ${appVersion}`,
      contact.value.trim() ? `**Contato (opcional):** ${contact.value.trim()}` : null,
      '',
      description.value.trim(),
    ]
      .filter((line): line is string => line !== null)
      .join('\n'),
  );
  return url.toString();
});

const canSubmit = computed(
  () => title.value.trim().length >= 5 && description.value.trim().length >= 10,
);

async function handleSubmit() {
  if (!canSubmit.value || submitting.value) return;
  submitting.value = true;
  errorMsg.value = null;
  fallbackReason.value = null;

  try {
    const res = await fetch(`${apiBase}/api/v1/feature-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: submissionType.value,
        title: title.value.trim(),
        category: category.value,
        description: description.value.trim(),
        contact: contact.value.trim() || undefined,
        appVersion,
        website: website.value,
      }),
    });

    if (res.status === 503) {
      fallbackReason.value = 'server_unconfigured';
      return;
    }

    if (res.status === 404) {
      fallbackReason.value = 'local';
      return;
    }

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      errorMsg.value = data.error ?? t('featureReq.errorGeneric');
      return;
    }

    const data = (await res.json()) as { issueNumber?: number | null; issueUrl?: string | null };
    createdIssue.value = {
      number: data.issueNumber ?? null,
      url: data.issueUrl ?? null,
    };
    emit('notify', t('featureReq.successToast'), 'success');
  } catch {
    fallbackReason.value = 'local';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    role="dialog"
    aria-modal="true"
    data-testid="feature-request-modal"
    @click.self="emit('close')"
  >
    <div
      class="w-full max-w-lg rounded-xl border border-border-hairline bg-surface-card p-6 shadow-xl space-y-4"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-[var(--brand-accent-text)]"
          >
            <MessageSquarePlus class="h-4 w-4" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-ink-primary">
              {{ t('featureReq.title') }}
            </h2>
            <p class="text-xs text-ink-muted">
              {{ t('featureReq.subtitle') }}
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
        v-if="createdIssue"
        class="rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-4 space-y-3"
      >
        <div class="flex items-center gap-2 text-sm font-semibold text-[var(--status-success-fg)]">
          <CheckCircle2 class="h-4 w-4 shrink-0" />
          <span>{{ t('featureReq.successTitle') }}</span>
        </div>
        <p class="text-xs text-[var(--status-success-fg)] opacity-90">
          {{ isBug ? t('featureReq.bugSuccessHint') : t('featureReq.successHint') }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <a
            v-if="createdIssue.url"
            :href="createdIssue.url"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-accent-hover)]"
          >
            <ExternalLink class="h-3.5 w-3.5" />
            {{ t('featureReq.viewIssueBtn') }}
            <span v-if="createdIssue.number">#{{ createdIssue.number }}</span>
          </a>
          <button
            type="button"
            class="rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
            @click="emit('close')"
          >
            {{ t('common.close') }}
          </button>
        </div>
      </div>

      <form v-else class="space-y-3.5" @submit.prevent="void handleSubmit()">
        <div>
          <label class="mb-1 block text-xs font-semibold text-ink-secondary">
            {{ t('featureReq.fieldType') }}
          </label>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="feature-request-type-feature"
              class="rounded-md border px-3 py-2 text-xs font-semibold transition"
              :class="
                !isBug
                  ? 'border-[var(--brand-accent)] bg-surface-subtle text-[var(--brand-accent-text)]'
                  : 'border-border-hairline bg-surface-card text-ink-secondary hover:text-ink-primary'
              "
              @click="submissionType = 'feature'"
            >
              {{ t('featureReq.typeFeature') }}
            </button>
            <button
              type="button"
              data-testid="feature-request-type-bug"
              class="rounded-md border px-3 py-2 text-xs font-semibold transition"
              :class="
                isBug
                  ? 'border-[var(--brand-accent)] bg-surface-subtle text-[var(--brand-accent-text)]'
                  : 'border-border-hairline bg-surface-card text-ink-secondary hover:text-ink-primary'
              "
              @click="submissionType = 'bug'"
            >
              {{ t('featureReq.typeBug') }}
            </button>
          </div>
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold text-ink-secondary">
            {{ t('featureReq.fieldTitle') }}
          </label>
          <input
            v-model="title"
            type="text"
            maxlength="120"
            required
            :placeholder="isBug ? t('featureReq.bugTitlePlaceholder') : t('featureReq.fieldTitlePlaceholder')"
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="feature-request-title-input"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-secondary">
              {{ t('featureReq.fieldCategory') }}
            </label>
            <select
              v-model="category"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            >
              <option value="pos">{{ t('nav.pos') }}</option>
              <option value="stock">{{ t('nav.stock') }}</option>
              <option value="cash">{{ t('nav.cash') }}</option>
              <option value="customers">{{ t('nav.customers') }}</option>
              <option value="ai">{{ t('nav.ai') }}</option>
              <option value="other">{{ t('featureReq.catOther') }}</option>
            </select>
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-secondary">
              {{ t('featureReq.fieldContact') }}
            </label>
            <input
              v-model="contact"
              type="text"
              maxlength="120"
              :placeholder="t('featureReq.fieldContactPlaceholder')"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label class="mb-1 block text-xs font-semibold text-ink-secondary">
            {{ t('featureReq.fieldDesc') }}
          </label>
          <textarea
            v-model="description"
            rows="4"
            maxlength="2000"
            required
            :placeholder="isBug ? t('featureReq.bugDescPlaceholder') : t('featureReq.fieldDescPlaceholder')"
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="feature-request-desc-input"
          />
        </div>

        <!-- Honeypot -->
        <input
          v-model="website"
          type="text"
          tabindex="-1"
          autocomplete="off"
          aria-hidden="true"
          class="hidden"
        />

        <p
          v-if="errorMsg"
          class="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
        >
          {{ errorMsg }}
        </p>

        <div
          v-if="fallbackReason !== null"
          class="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)] space-y-2"
          data-testid="feature-request-github-fallback"
        >
          <p>
            {{
              fallbackReason === 'server_unconfigured'
                ? t('featureReq.fallbackServerNotConfigured')
                : t('featureReq.fallbackNotice')
            }}
          </p>
          <a
            :href="githubFallbackUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-warning-border)] bg-surface-card px-3 py-1.5 font-semibold text-ink-primary hover:bg-surface-subtle"
          >
            <ExternalLink class="h-3.5 w-3.5" />
            {{ t('featureReq.openGithubBtn') }}
          </a>
        </div>

        <div class="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            class="rounded-md border border-border-hairline bg-surface-card px-4 py-2 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
            @click="emit('close')"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="submit"
            :disabled="!canSubmit || submitting"
            class="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
            data-testid="feature-request-submit-btn"
          >
            <Send class="h-3.5 w-3.5" />
            {{ submitting ? t('featureReq.submitting') : t('featureReq.submitBtn') }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
