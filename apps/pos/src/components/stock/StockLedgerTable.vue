<script setup lang="ts">
import { computed } from 'vue';
import {
  formatQtyMilli,
  type Product,
  type StockLedgerEntry,
  type StockMovementType,
} from '@mercadin/core';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatDateTimeBR } from '../../lib/money';

const props = defineProps<{
  ledger: StockLedgerEntry[];
  productById: Map<string, Product>;
  canViewCost: boolean;
  locale: string;
}>();

const { formatMoney, t } = useStoreSettings();

const movementMeta = computed<Record<StockMovementType, { label: string; className: string }>>(
  () => ({
    entrada_compra: {
      label: t('stock.movementIn'),
      className:
        'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border border-[var(--status-success-border)]',
    },
    saida_venda: {
      label: t('stock.movementSale'),
      className: 'bg-surface-subtle text-ink-secondary border border-border-hairline',
    },
    ajuste_manual: {
      label: t('stock.movementAdjust'),
      className:
        'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)]',
    },
    estorno: {
      label: t('stock.movementVoid'),
      className:
        'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border border-[var(--status-info-border)]',
    },
  }),
);

const getEntryMeta = (type: StockMovementType) =>
  movementMeta.value[type] ?? {
    label: type,
    className: 'bg-surface-subtle text-ink-secondary border border-border-hairline',
  };

const getProduct = (productId: string) => props.productById.get(productId);
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-border-hairline bg-surface-card">
    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead
          class="bg-surface-subtle border-b border-border-hairline text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
        >
          <tr>
            <th class="px-4 py-3">{{ t('common.date') }}</th>
            <th class="px-4 py-3">{{ t('common.type') }}</th>
            <th class="px-4 py-3">{{ t('common.product') }}</th>
            <th class="px-4 py-3 text-right">{{ t('common.qty') }}</th>
            <th v-if="canViewCost" class="px-4 py-3 text-right">{{ t('stock.unitCostCol') }}</th>
            <th class="px-4 py-3">{{ t('common.reason') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border-hairline">
          <tr v-if="ledger.length === 0">
            <td :colspan="canViewCost ? 6 : 5" class="px-4 py-8 text-center text-ink-muted">
              {{ t('stock.ledgerEmpty') }}
            </td>
          </tr>
          <tr v-for="entry in ledger" :key="entry.id">
            <td class="px-4 py-2.5 whitespace-nowrap font-numeric text-xs text-ink-muted">
              {{ formatDateTimeBR(entry.createdAt, locale) }}
            </td>
            <td class="px-4 py-2.5">
              <span
                class="inline-flex rounded-md px-2 py-0.5 text-xs font-bold"
                :class="getEntryMeta(entry.type).className"
              >
                {{ getEntryMeta(entry.type).label }}
              </span>
            </td>
            <td class="px-4 py-2.5 font-semibold text-ink-primary">
              {{ getProduct(entry.productId)?.name ?? entry.productId.slice(-6) }}
            </td>
            <td
              class="px-4 py-2.5 text-right font-bold font-numeric"
              :class="
                entry.qtyMilli >= 0
                  ? 'text-[var(--status-success-fg)]'
                  : 'text-[var(--status-danger-fg)]'
              "
            >
              {{ entry.qtyMilli > 0 ? '+' : '' }}{{
                formatQtyMilli(entry.qtyMilli, getProduct(entry.productId)?.unit ?? 'un')
              }}
            </td>
            <td v-if="canViewCost" class="px-4 py-2.5 text-right font-numeric text-ink-secondary">
              {{ formatMoney(entry.unitCostCents) }}
            </td>
            <td class="px-4 py-2.5 text-xs text-ink-secondary">
              {{ entry.reason ?? '—' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
