<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { GuardedMercadinService } from '@mercadin/auth';
import {
  formatQtyMilli,
  type DailySummary,
  type MercadinService,
} from '@mercadin/core';
import { ShieldAlert } from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { getPaymentIconComponent, useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  service: MercadinService | GuardedMercadinService;
  refreshTick: number;
}>();

const { formatMoney, getPaymentMethodMeta, t } = useStoreSettings();
const { can } = useAuth();

const canViewSales = computed(() => can('summary.view_sales'));
const canViewProfit = computed(() => can('summary.view_profit'));

const summary = ref<DailySummary | null>(null);
const loading = ref(true);

let loadSeq = 0;

watch(
  [() => props.service, () => props.refreshTick, canViewSales, canViewProfit],
  ([svc, , viewSales, viewProfit]) => {
    const seq = ++loadSeq;
    if (!viewSales && !viewProfit) {
      loading.value = false;
      return;
    }
    loading.value = true;
    svc
      .getDailySummary()
      .then((data) => {
        if (seq === loadSeq) {
          summary.value = data;
        }
      })
      .finally(() => {
        if (seq === loadSeq) {
          loading.value = false;
        }
      });
  },
  { immediate: true },
);

const alertProducts = computed(() => {
  if (!summary.value) return [];
  return [...summary.value.negativeStockProducts, ...summary.value.lowStockProducts];
});

const kpiGridColsClass = computed(() => {
  if (canViewSales.value && canViewProfit.value) return 'lg:grid-cols-4';
  if (canViewSales.value) return 'lg:grid-cols-3';
  return 'lg:grid-cols-1';
});
</script>

<template>
  <div
    v-if="!canViewSales && !canViewProfit"
    class="mx-auto max-w-lg rounded-lg border border-border-hairline bg-surface-card p-8 text-center space-y-2"
  >
    <ShieldAlert class="mx-auto h-7 w-7 text-ink-muted" />
    <h2 class="text-base font-semibold text-ink-primary">{{ t('auth.noPermissionTitle') }}</h2>
    <p class="text-sm text-ink-muted">{{ t('auth.noPermissionHint') }}</p>
  </div>

  <div v-else-if="loading && !summary" class="p-8 text-center text-sm text-ink-muted">
    {{ t('summary.loading') }}
  </div>

  <div v-else-if="summary" class="mx-auto max-w-5xl space-y-8 pb-10">
    <div>
      <h1 class="text-2xl font-bold tracking-tight text-ink-primary">
        {{ t('summary.title') }}
      </h1>
      <p class="mt-1 text-sm text-ink-muted">
        {{ t('summary.subtitle', { date: summary.date }) }}
      </p>
    </div>

    <!-- Unified Horizontal KPI Ledger Band -->
    <section
      class="rounded-lg border border-border-hairline bg-surface-card grid grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border-hairline"
      :class="kpiGridColsClass"
    >
      <div v-if="canViewSales" class="p-5">
        <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
          {{ t('summary.revenue') }}
        </div>
        <div
          class="mt-2 font-numeric text-2xl font-bold tracking-tight text-[var(--brand-accent-text)]"
          data-testid="summary-revenue"
        >
          {{ formatMoney(summary.revenueCents) }}
        </div>
      </div>

      <div
        v-if="canViewProfit"
        class="p-5"
        :class="canViewSales ? 'border-l border-border-hairline lg:border-l-0' : ''"
      >
        <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
          {{ t('summary.profit') }}
        </div>
        <div
          class="mt-2 font-numeric text-2xl font-bold tracking-tight text-ink-primary"
          data-testid="summary-profit"
        >
          {{ formatMoney(summary.estimatedProfitCents) }}
        </div>
        <p class="mt-1 text-[11px] text-ink-muted">{{ t('summary.profitHint') }}</p>
      </div>

      <div v-if="canViewSales" class="p-5">
        <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
          {{ t('summary.completed') }}
        </div>
        <div
          class="mt-2 font-numeric text-2xl font-bold tracking-tight text-ink-primary"
          data-testid="summary-completed-count"
        >
          {{ summary.completedSalesCount }}
        </div>
      </div>

      <div v-if="canViewSales" class="p-5 border-l border-border-hairline lg:border-l-0">
        <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
          {{ t('summary.voided') }}
        </div>
        <div
          class="mt-2 font-numeric text-2xl font-bold tracking-tight text-[var(--status-danger-fg)]"
          data-testid="summary-voided-count"
        >
          {{ summary.voidedSalesCount }}
        </div>
      </div>
    </section>

    <!-- Two-Column Hairline Breakdown Tables -->
    <div v-if="canViewSales" class="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <section>
        <h2
          class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted pb-2.5 border-b border-border-hairline"
        >
          {{ t('summary.byPayment') }}
        </h2>
        <div
          class="divide-y divide-border-hairline bg-surface-card border-x border-b border-border-hairline rounded-b-lg"
        >
          <div
            v-for="entry in summary.paymentsByMethod"
            :key="entry.method"
            class="flex items-center justify-between px-4 py-3"
          >
            <span class="inline-flex items-center gap-2.5 text-sm font-medium text-ink-primary">
              <component
                :is="getPaymentIconComponent(getPaymentMethodMeta(entry.method).icon)"
                class="h-4 w-4 text-ink-muted"
              />
              {{ getPaymentMethodMeta(entry.method).label }}
              <span class="font-numeric text-[11px] text-ink-muted">
                ({{ entry.count }})
              </span>
            </span>
            <span class="font-numeric text-sm font-semibold text-ink-primary">
              {{ formatMoney(entry.totalCents) }}
            </span>
          </div>
        </div>
      </section>

      <section>
        <h2
          class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted pb-2.5 border-b border-border-hairline"
        >
          {{ t('summary.cashMovements') }}
        </h2>
        <div
          class="divide-y divide-border-hairline bg-surface-card border-x border-b border-border-hairline rounded-b-lg"
        >
          <div class="flex items-center justify-between px-4 py-3">
            <span class="text-sm font-medium text-ink-primary">
              {{ t('summary.totalSangria') }}
            </span>
            <span class="font-numeric text-sm font-semibold text-[var(--status-danger-fg)]">
              {{ formatMoney(summary.cashMovements.sangriaTotalCents) }}
            </span>
          </div>
          <div class="flex items-center justify-between px-4 py-3">
            <span class="text-sm font-medium text-ink-primary">
              {{ t('summary.totalReforco') }}
            </span>
            <span class="font-numeric text-sm font-semibold text-[var(--status-success-fg)]">
              {{ formatMoney(summary.cashMovements.reforcoTotalCents) }}
            </span>
          </div>
        </div>
      </section>
    </div>

    <!-- Flat Hairline Stock Alerts List -->
    <section>
      <h2
        class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted pb-2.5 border-b border-border-hairline"
      >
        {{ t('summary.stockAlerts', { count: alertProducts.length }) }}
      </h2>
      <p v-if="alertProducts.length === 0" class="py-4 text-sm text-ink-muted">
        {{ t('summary.noAlerts') }}
      </p>
      <div
        v-else
        class="divide-y divide-border-hairline bg-surface-card border-x border-b border-border-hairline rounded-b-lg"
      >
        <div
          v-for="p in alertProducts"
          :key="p.id"
          class="flex items-center justify-between px-4 py-3"
        >
          <div class="min-w-0 flex items-center gap-2.5">
            <span
              class="h-2 w-2 rounded-full shrink-0"
              :class="p.stockMilli <= 0 ? 'bg-red-500' : 'bg-amber-500'"
            />
            <span class="truncate text-sm font-medium text-ink-primary">
              {{ p.name }}
            </span>
            <span class="font-numeric text-[11px] text-ink-muted">
              {{ t('summary.minPrefix') }} {{ formatQtyMilli(p.minStockMilli, p.unit) }}
            </span>
          </div>
          <span
            class="font-numeric text-sm font-semibold shrink-0"
            :class="
              p.stockMilli <= 0
                ? 'text-[var(--status-danger-fg)]'
                : 'text-[var(--status-warning-fg)]'
            "
          >
            {{ formatQtyMilli(p.stockMilli, p.unit) }}
          </span>
        </div>
      </div>
    </section>
  </div>
</template>
