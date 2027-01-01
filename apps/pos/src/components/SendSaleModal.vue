<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { DispatchChannel } from '@mercadin/core';
import {
  Check,
  Copy,
  Info,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Send,
  Share2,
  Webhook,
  X,
} from 'lucide-vue-next';
import {
  buildMailtoUrl,
  buildSmsUrl,
  buildWhatsAppUrl,
  canNativeShare,
  copySummaryToClipboard,
  formatBatchSummaryText,
  formatPurchaseSummaryText,
  sendViaWebhook,
  shareSummaryNative,
  type DispatchEntry,
} from '../lib/dispatch';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  entries: DispatchEntry[];
  onDispatched: (channel: DispatchChannel) => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { settings, formatMoney, getPaymentMethodMeta, language, t } = useStoreSettings();

const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));
const isBatch = computed(() => props.entries.length > 1);
const singleEntry = computed(() => (props.entries.length === 1 ? props.entries[0] : null));

const initialEmail =
  singleEntry.value?.customerEmail?.trim() ||
  settings.value.dispatchConfig?.defaultEmail?.trim() ||
  '';
const initialPhone =
  singleEntry.value?.customerPhone?.trim() ||
  settings.value.dispatchConfig?.defaultPhone?.trim() ||
  '';

const buildInitialSummary = () => {
  const opts = {
    storeName: settings.value.storeName,
    formatMoney,
    formatPaymentLabel: (method: string) => getPaymentMethodMeta(method).label,
    locale: locale.value,
    language: language.value,
  };
  if (props.entries.length === 1) {
    return formatPurchaseSummaryText(props.entries[0], opts);
  }
  return formatBatchSummaryText(props.entries, opts);
};

const recipientEmail = ref(initialEmail);
const recipientPhone = ref(initialPhone);
const summaryText = ref(buildInitialSummary());
const copied = ref(false);
const sendingWebhook = ref(false);
const webhookStatus = ref<{ tone: 'success' | 'error'; message: string } | null>(null);
const WEBHOOK_COOLDOWN_MS = 5_000;
const WEBHOOK_WINDOW_MS = 60_000;
const WEBHOOK_MAX_PER_WINDOW = 5;
const webhookSendTimestamps: number[] = [];

const hasWebhook = computed(() => Boolean(settings.value.dispatchConfig?.webhookUrl?.trim()));
const nativeShareAvailable = canNativeShare();

const emailSubject = computed(() =>
  isBatch.value
    ? `${settings.value.storeName} — ${props.entries.length} ${
        language.value === 'en' ? 'purchases summary' : 'resumo de compras'
      }`
    : `${settings.value.storeName} — ${
        singleEntry.value?.label || `#${singleEntry.value?.id.slice(0, 8).toUpperCase() ?? ''}`
      }`,
);

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && !sendingWebhook.value) emit('close');
};

onMounted(() => {
  window.addEventListener('keydown', handleKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});

const handleCopy = async () => {
  const ok = await copySummaryToClipboard(summaryText.value);
  if (ok) {
    copied.value = true;
    window.setTimeout(() => {
      copied.value = false;
    }, 2000);
    props.onNotify(t('sendModal.copiedSuccess'), 'success');
    try {
      await props.onDispatched('clipboard');
    } catch {
      // Keep clipboard success visible even if status update fails
    }
  } else {
    props.onNotify('Failed to copy text', 'error');
  }
};

const openExternal = async (channel: 'email' | 'sms' | 'whatsapp', url: string) => {
  window.open(url, channel === 'whatsapp' ? '_blank' : '_self', 'noopener,noreferrer');
  props.onNotify(t('sendModal.openedExternal', { channel }), 'success');
  try {
    await props.onDispatched(channel);
  } catch {
    // Non-fatal
  }
};

const handleEmail = () => {
  const url = buildMailtoUrl({
    to: recipientEmail.value,
    subject: emailSubject.value,
    body: summaryText.value,
  });
  void openExternal('email', url);
};

const handleSms = () => {
  const url = buildSmsUrl({
    phone: recipientPhone.value,
    body: summaryText.value,
  });
  void openExternal('sms', url);
};

const handleWhatsApp = () => {
  const url = buildWhatsAppUrl({
    phone: recipientPhone.value,
    body: summaryText.value,
  });
  void openExternal('whatsapp', url);
};

const handleNativeShare = async () => {
  const ok = await shareSummaryNative({
    title: emailSubject.value,
    text: summaryText.value,
  });
  if (ok) {
    try {
      await props.onDispatched('share');
    } catch {
      // Non-fatal
    }
  }
};

const handleWebhookSend = async () => {
  if (!hasWebhook.value) return;
  const now = Date.now();
  while (webhookSendTimestamps.length > 0 && now - webhookSendTimestamps[0] > WEBHOOK_WINDOW_MS) {
    webhookSendTimestamps.shift();
  }
  const lastSend = webhookSendTimestamps[webhookSendTimestamps.length - 1] ?? 0;
  if (
    now - lastSend < WEBHOOK_COOLDOWN_MS ||
    webhookSendTimestamps.length >= WEBHOOK_MAX_PER_WINDOW
  ) {
    const message =
      language.value === 'en'
        ? 'Please wait a few seconds before sending another webhook.'
        : 'Aguarde alguns segundos antes de enviar outro webhook.';
    webhookStatus.value = { tone: 'error', message };
    props.onNotify(message, 'warning');
    return;
  }
  webhookSendTimestamps.push(now);

  sendingWebhook.value = true;
  webhookStatus.value = null;
  const snapshotConfig = {
    webhookUrl: settings.value.dispatchConfig.webhookUrl,
    webhookAuthHeader: settings.value.dispatchConfig.webhookAuthHeader,
    defaultEmail: settings.value.dispatchConfig.defaultEmail,
    defaultPhone: settings.value.dispatchConfig.defaultPhone,
    autoSendOnValidate: settings.value.dispatchConfig.autoSendOnValidate,
  };
  const result = await sendViaWebhook({
    config: snapshotConfig,
    getCurrentConfig: () => settings.value.dispatchConfig,
    channel: 'webhook',
    recipient: recipientEmail.value.trim() || recipientPhone.value.trim() || null,
    subject: emailSubject.value,
    summaryText: summaryText.value,
    entries: props.entries,
    storeName: settings.value.storeName,
  });
  sendingWebhook.value = false;

  if (result.ok) {
    webhookStatus.value = {
      tone: 'success',
      message: t('sendModal.webhookSuccess'),
    };
    props.onNotify(t('sendModal.webhookSuccess'), 'success');
    try {
      await props.onDispatched('webhook');
    } catch {
      // Non-fatal
    }
  } else {
    const message = t('sendModal.webhookError', {
      error: result.error ?? 'Unknown error',
    });
    webhookStatus.value = { tone: 'error', message };
    props.onNotify(message, 'error');
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="
      isBatch
        ? t('sendModal.titleBatch', { count: entries.length })
        : t('sendModal.titleSingle')
    "
    data-testid="send-sale-modal"
  >
    <div class="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl">
      <!-- Header -->
      <div class="flex shrink-0 items-center justify-between border-b border-border-hairline px-5 py-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-8 w-8 items-center justify-center rounded-md border border-border-hairline bg-surface-canvas text-ink-primary">
            <Send class="h-4 w-4" />
          </div>
          <div>
            <h2 class="text-base font-bold text-ink-primary">
              {{
                isBatch
                  ? t('sendModal.titleBatch', { count: entries.length })
                  : t('sendModal.titleSingle')
              }}
            </h2>
            <p v-if="singleEntry" class="font-numeric text-xs text-ink-muted">
              {{ singleEntry.label ? `${singleEntry.label} · ` : '' }}{{ formatMoney(singleEntry.totalCents) }}
            </p>
          </div>
        </div>
        <button
          type="button"
          :disabled="sendingWebhook"
          class="rounded-lg p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-4 overflow-y-auto bg-surface-canvas/50 p-5">
        <!-- Recipients -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-secondary">
              {{ t('sendModal.recipientEmail') }}
            </label>
            <input
              v-model="recipientEmail"
              type="email"
              :placeholder="t('savedModal.customerEmailPlaceholder')"
              class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            />
          </div>
          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-secondary">
              {{ t('sendModal.recipientPhone') }}
            </label>
            <input
              v-model="recipientPhone"
              type="tel"
              :placeholder="t('savedModal.customerPhonePlaceholder')"
              class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            />
          </div>
        </div>

        <!-- Editable Text Preview -->
        <div>
          <label class="mb-1 block text-xs font-semibold text-ink-secondary">
            {{ t('sendModal.previewLabel') }}
          </label>
          <textarea
            v-model="summaryText"
            rows="9"
            class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2.5 font-mono text-xs leading-relaxed text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="send-modal-preview"
          />
        </div>

        <!-- Local-first Action Buttons -->
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg bg-[#161614] px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800"
            data-testid="send-copy-btn"
            @click="handleCopy"
          >
            <Check v-if="copied" class="h-3.5 w-3.5 text-emerald-400" />
            <Copy v-else class="h-3.5 w-3.5" />
            {{ t('sendModal.copyText') }}
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2 text-xs font-semibold text-ink-secondary hover:border-border-strong"
            @click="handleEmail"
          >
            <Mail class="h-3.5 w-3.5 text-ink-muted" />
            {{ t('sendModal.sendEmail') }}
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2 text-xs font-semibold text-ink-secondary hover:border-border-strong"
            @click="handleSms"
          >
            <MessageSquare class="h-3.5 w-3.5 text-ink-muted" />
            {{ t('sendModal.sendSms') }}
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--status-success-fg)] hover:opacity-90"
            @click="handleWhatsApp"
          >
            <MessageCircle class="h-3.5 w-3.5" />
            {{ t('sendModal.sendWhatsApp') }}
          </button>

          <button
            v-if="nativeShareAvailable"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2 text-xs font-semibold text-ink-secondary hover:border-border-strong"
            @click="handleNativeShare"
          >
            <Share2 class="h-3.5 w-3.5 text-ink-muted" />
            {{ t('sendModal.shareNative') }}
          </button>
        </div>

        <!-- Automatic Webhook Dispatch -->
        <div
          v-if="hasWebhook"
          class="space-y-2 rounded-lg border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] p-3.5"
        >
          <button
            type="button"
            :disabled="sendingWebhook"
            class="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
            data-testid="send-webhook-btn"
            @click="handleWebhookSend"
          >
            <Loader2 v-if="sendingWebhook" class="h-4 w-4 animate-spin" />
            <Webhook v-else class="h-4 w-4" />
            {{ sendingWebhook ? t('sendModal.sendingWebhook') : t('sendModal.sendWebhook') }}
          </button>
          <p
            v-if="webhookStatus"
            class="text-xs font-medium"
            :class="
              webhookStatus.tone === 'success'
                ? 'text-[var(--status-success-fg)]'
                : 'text-[var(--status-danger-fg)]'
            "
          >
            {{ webhookStatus.message }}
          </p>
        </div>
        <div
          v-else
          class="flex items-start gap-2 rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-xs text-ink-muted"
        >
          <Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{{ t('sendModal.webhookHintNotConfigured') }}</span>
        </div>

        <p class="text-[11px] text-ink-muted">{{ t('sendModal.markSentNote') }}</p>
      </div>

      <!-- Footer -->
      <div class="flex shrink-0 justify-end border-t border-border-hairline bg-surface-card px-5 py-3">
        <button
          type="button"
          :disabled="sendingWebhook"
          class="rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-canvas"
          @click="emit('close')"
        >
          {{ t('common.close') }}
        </button>
      </div>
    </div>
  </div>
</template>
