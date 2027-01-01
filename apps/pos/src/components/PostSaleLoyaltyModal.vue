<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Customer, SaleWithDetails } from '@mercadin/core';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Gift,
  MessageCircle,
  MessageSquare,
  Sparkles,
  X,
} from 'lucide-vue-next';
import {
  buildLoyaltySmsUrl,
  buildLoyaltyWhatsAppUrl,
  formatLoyaltyWhatsAppMessage,
  sendLoyaltyWebhook,
} from '../lib/loyaltyDispatch';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  customer: Customer;
  sale: SaleWithDetails;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { settings, formatMoney, language, t } = useStoreSettings();
const loyaltyConfig = computed(() => settings.value.loyaltyConfig);
const threshold = computed(() => loyaltyConfig.value.spendThresholdCents);

const earnedCents = computed(() => props.sale.loyaltyEarnedCents);
const unlockedNow = computed(() => props.sale.loyaltyRewardsUnlocked);
const redeemedNow = computed(() => props.sale.loyaltyRewardsRedeemed);

const progressCents = computed(() => props.customer.loyaltyProgressCents);
const progressPct = computed(() =>
  threshold.value > 0
    ? Math.min(100, Math.round((progressCents.value / threshold.value) * 100))
    : 0,
);
const remainingToNext = computed(() =>
  threshold.value > 0 ? Math.max(0, threshold.value - progressCents.value) : 0,
);

const webhookStatus = ref<'idle' | 'sent' | 'failed'>('idle');
const webhookError = ref('');
let webhookFired = false;

const whatsappUrl = computed(() => {
  if (!props.customer.whatsappOptIn) return null;
  return buildLoyaltyWhatsAppUrl({
    customer: props.customer,
    loyaltyConfig: loyaltyConfig.value,
    currencyCode: settings.value.currencyCode,
    storeName: settings.value.storeName,
    formatMoney,
    language: language.value,
    unlockedNow: unlockedNow.value,
    redeemedNow: redeemedNow.value,
  });
});

const smsUrl = computed(() => {
  if (!props.customer.whatsappOptIn) return null;
  return buildLoyaltySmsUrl({
    customer: props.customer,
    loyaltyConfig: loyaltyConfig.value,
    currencyCode: settings.value.currencyCode,
    storeName: settings.value.storeName,
    formatMoney,
    language: language.value,
    unlockedNow: unlockedNow.value,
    redeemedNow: redeemedNow.value,
  });
});

function handleKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault();
    emit('close');
    return;
  }
  if (e.key === 'Enter') {
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'A' || tag === 'BUTTON') return;
    e.preventDefault();
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKey);

  // Automatic webhook dispatch strictly guarded by whatsappOptIn and configured URL
  if (webhookFired) return;
  if (!props.customer.whatsappOptIn) return;
  if (!settings.value.dispatchConfig?.webhookUrl?.trim()) return;

  webhookFired = true;
  const summaryText = formatLoyaltyWhatsAppMessage({
    storeName: settings.value.storeName,
    customer: props.customer,
    loyaltyConfig: loyaltyConfig.value,
    formatMoney,
    language: language.value,
    unlockedNow: unlockedNow.value,
    redeemedNow: redeemedNow.value,
  });

  void sendLoyaltyWebhook({
    dispatchConfig: settings.value.dispatchConfig,
    getCurrentConfig: () => settings.value.dispatchConfig,
    customer: props.customer,
    loyaltyConfig: loyaltyConfig.value,
    storeName: settings.value.storeName,
    currencyCode: settings.value.currencyCode,
    summaryText,
    eventDetail: {
      saleId: props.sale.id,
      earnedCents: earnedCents.value,
      unlockedNow: unlockedNow.value,
      redeemedNow: redeemedNow.value,
    },
  }).then((res) => {
    if (res.skipped) return;
    if (res.ok) {
      webhookStatus.value = 'sent';
    } else {
      webhookError.value = res.error ?? 'Unknown error';
      webhookStatus.value = 'failed';
    }
  });
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-[2px]"
    role="dialog"
    aria-modal="true"
    :aria-label="t('loyalty.postSale.title')"
    data-testid="post-sale-loyalty-modal"
  >
    <div class="flex w-full max-w-md flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card">
      <!-- Header -->
      <div class="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-fg)]">
            <Award class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-bold text-ink-primary">
              {{ t('loyalty.postSale.title') }}
            </h2>
            <p class="truncate text-xs text-ink-muted">
              <span class="font-semibold text-ink-secondary">
                {{ customer.name || customer.phone }}
              </span>
              {{ ' · ' }}{{ t('loyalty.postSale.subtitle') }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <!-- Body -->
      <div class="space-y-4 p-5">
        <!-- Unified horizontal ledger band -->
        <div class="grid grid-cols-3 divide-x divide-[var(--border-hairline)] border border-border-hairline rounded-md">
          <div class="p-2.5 text-center">
            <p class="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {{ t('loyalty.postSale.earned') }}
            </p>
            <p class="mt-0.5 font-numeric text-sm font-bold text-ink-primary">
              {{ formatMoney(earnedCents) }}
            </p>
          </div>
          <div class="p-2.5 text-center">
            <p class="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {{ t('loyalty.postSale.unlocked') }}
            </p>
            <p
              class="mt-0.5 font-numeric text-sm font-bold"
              :class="
                unlockedNow > 0 ? 'text-[var(--status-success-fg)]' : 'text-ink-primary'
              "
            >
              {{ unlockedNow > 0 ? `+${unlockedNow}` : '0' }}
            </p>
          </div>
          <div class="p-2.5 text-center">
            <p class="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {{ t('loyalty.postSale.redeemed') }}
            </p>
            <p class="mt-0.5 font-numeric text-sm font-bold text-ink-primary">
              {{ redeemedNow }}
            </p>
          </div>
        </div>

        <!-- Progress bar -->
        <div class="border-t border-b border-border-hairline py-3.5 space-y-2">
          <div class="flex items-center justify-between text-xs">
            <span class="font-semibold text-ink-secondary">
              {{ t('loyalty.postSale.progress') }}
            </span>
            <span class="font-numeric font-bold text-ink-primary">
              {{ formatMoney(progressCents) }} / {{ formatMoney(threshold) }}
            </span>
          </div>
          <div class="h-2.5 w-full overflow-hidden rounded bg-surface-subtle">
            <div
              class="h-full rounded bg-[var(--brand-accent)] transition-all duration-300"
              :style="{ width: `${progressPct}%` }"
            />
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
            <span v-if="threshold > 0">
              {{ t('loyalty.postSale.nextRewardIn') }}:
              <strong class="font-numeric text-ink-primary">
                {{ formatMoney(remainingToNext) }}
              </strong>
            </span>
            <span class="inline-flex items-center gap-1 font-semibold text-ink-primary">
              <Sparkles
                v-if="customer.loyaltyRewardsAvailable > 0"
                class="h-3.5 w-3.5 text-[var(--status-success-fg)]"
              />
              <Gift v-else class="h-3.5 w-3.5 text-ink-muted" />
              {{ t('loyalty.postSale.availableRewards') }}:
              <span class="font-numeric">{{ customer.loyaltyRewardsAvailable }}</span>
            </span>
          </div>
        </div>

        <!-- WhatsApp / Opt-in section -->
        <div v-if="customer.whatsappOptIn && whatsappUrl" class="space-y-2">
          <a
            :href="whatsappUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition"
            data-testid="post-sale-whatsapp-btn"
          >
            <MessageCircle class="h-4 w-4" />
            <span>{{ t('loyalty.postSale.sendWhatsApp') }}</span>
            <ExternalLink class="h-3.5 w-3.5 opacity-80" />
          </a>

          <a
            v-if="smsUrl"
            :href="smsUrl"
            class="flex w-full items-center justify-center gap-2 rounded-lg border border-border-hairline bg-surface-subtle px-4 py-2.5 text-sm font-semibold text-ink-primary hover:border-border-strong transition"
            data-testid="post-sale-sms-btn"
          >
            <MessageSquare class="h-4 w-4 text-ink-secondary" />
            <span>{{ t('loyalty.postSale.sendSms') }}</span>
          </a>

          <p
            v-if="webhookStatus === 'sent'"
            class="flex items-center justify-center gap-1.5 text-xs font-medium text-[var(--status-success-fg)]"
            data-testid="post-sale-webhook-sent"
          >
            <CheckCircle2 class="h-3.5 w-3.5" />
            {{ t('loyalty.postSale.webhookSent') }}
          </p>
          <p
            v-if="webhookStatus === 'failed'"
            class="text-center text-xs font-medium text-[var(--status-warning-fg)]"
            data-testid="post-sale-webhook-failed"
          >
            {{ t('loyalty.postSale.webhookFailed', { error: webhookError }) }}
          </p>
        </div>
        <div
          v-else
          class="rounded-md border border-border-hairline bg-surface-subtle px-3.5 py-2.5 text-xs text-ink-secondary"
          data-testid="post-sale-no-optin"
        >
          {{ t('loyalty.postSale.noOptInNote') }}
        </div>
      </div>

      <!-- Footer -->
      <div class="border-t border-border-hairline px-5 py-3.5">
        <button
          type="button"
          class="w-full rounded-lg bg-charcoal px-4 py-2.5 text-sm font-bold text-white hover:opacity-90 transition"
          data-testid="post-sale-done-btn"
          @click="emit('close')"
        >
          {{ t('loyalty.postSale.done') }}
        </button>
      </div>
    </div>
  </div>
</template>
