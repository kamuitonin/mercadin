<script setup lang="ts">
import { formatQtyMilli, formatTaxRateBps, type Product } from '@mercadin/core';
import {
  ArrowDownToLine,
  Edit3,
  Package,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-vue-next';
import { useStoreSettings } from '../../composables/useStoreSettings';

defineProps<{
  products: Product[];
  search: string;
  canViewCost: boolean;
  canStockEntry: boolean;
  canStockAdjust: boolean;
  canManageProducts: boolean;
  locale: string;
}>();

const emit = defineEmits<{
  'update:search': [value: string];
  entry: [product: Product];
  adjust: [product: Product];
  edit: [product: Product];
  delete: [product: Product];
}>();

const { formatMoney, t } = useStoreSettings();
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-border-hairline bg-surface-card">
    <div class="flex items-center justify-between gap-3 border-b border-border-hairline px-4 py-3">
      <div class="relative w-full max-w-sm">
        <Search
          class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
        />
        <input
          type="text"
          :value="search"
          :placeholder="t('stock.searchPlaceholder')"
          class="w-full rounded-md border border-border-hairline bg-surface-subtle py-2 pl-9 pr-8 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:bg-surface-card focus:outline-none"
          data-testid="catalog-search-input"
          @input="emit('update:search', ($event.target as HTMLInputElement).value)"
        />
        <button
          v-if="search"
          type="button"
          class="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:text-ink-primary"
          :aria-label="t('common.clear')"
          @click="emit('update:search', '')"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm">
        <thead
          class="bg-surface-subtle border-b border-border-hairline text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
        >
          <tr>
            <th class="px-4 py-3">{{ t('common.product') }}</th>
            <th class="px-4 py-3">{{ t('common.unit') }}</th>
            <th class="px-4 py-3 text-right">{{ t('common.price') }}</th>
            <th v-if="canViewCost" class="px-4 py-3 text-right">{{ t('stock.avgCost') }}</th>
            <th class="px-4 py-3 text-right">{{ t('common.stock') }}</th>
            <th class="px-4 py-3">{{ t('common.status') }}</th>
            <th class="px-4 py-3 text-right">{{ t('common.actions') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border-hairline">
          <tr v-if="products.length === 0">
            <td :colspan="canViewCost ? 7 : 6" class="px-4 py-8 text-center text-ink-muted">
              {{ t('stock.noResults') }}
            </td>
          </tr>
          <tr
            v-for="p in products"
            :key="p.id"
            class="hover:bg-surface-subtle/50 transition-colors"
          >
            <td class="px-4 py-3">
              <div class="flex items-center gap-2.5">
                <img
                  v-if="p.imageUrl"
                  :src="p.imageUrl"
                  :alt="p.name"
                  class="h-9 w-9 shrink-0 rounded-md object-cover border border-border-hairline bg-surface-card"
                />
                <div
                  v-else
                  class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-ink-muted"
                >
                  <Package class="h-4 w-4" />
                </div>
                <div>
                  <div class="flex items-center gap-1.5">
                    <Star
                      v-if="p.isFavorite"
                      class="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0"
                    />
                    <span class="font-bold text-ink-primary">{{ p.name }}</span>
                  </div>
                  <div
                    v-if="p.sku || p.ean"
                    class="flex flex-wrap items-center gap-2 font-numeric text-xs text-ink-muted"
                  >
                    <span
                      v-if="p.sku"
                      class="rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] text-ink-secondary"
                    >
                      SKU: {{ p.sku }}
                    </span>
                    <span v-if="p.ean">{{ p.ean }}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="px-4 py-3 uppercase text-xs font-semibold text-ink-muted">
              {{ p.unit }}
            </td>
            <td class="px-4 py-3 text-right font-bold font-numeric text-ink-primary">
              <div>{{ formatMoney(p.priceCents) }}</div>
              <div
                v-if="p.isTaxable && p.taxRateBps > 0"
                class="mt-0.5 text-[11px] font-semibold text-[var(--status-warning-fg)]"
              >
                {{ t('stock.taxBadge', { rate: formatTaxRateBps(p.taxRateBps, locale) }) }}
              </div>
            </td>
            <td v-if="canViewCost" class="px-4 py-3 text-right font-numeric text-ink-secondary">
              {{ formatMoney(p.costCents) }}
            </td>
            <td class="px-4 py-3 text-right font-bold font-numeric text-ink-primary">
              {{ formatQtyMilli(p.stockMilli, p.unit) }}
            </td>
            <td class="px-4 py-3">
              <span
                class="inline-flex rounded-md px-2.5 py-0.5 text-xs font-bold border"
                :class="
                  p.stockMilli <= 0
                    ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)]'
                    : p.stockMilli <= p.minStockMilli
                      ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]'
                      : 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)]'
                "
              >
                {{
                  p.stockMilli <= 0
                    ? t('stock.statusOut')
                    : p.stockMilli <= p.minStockMilli
                      ? t('stock.statusLow')
                      : t('stock.statusOk')
                }}
              </span>
            </td>
            <td class="px-4 py-3">
              <div class="flex items-center justify-end gap-1.5">
                <button
                  v-if="canStockEntry"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-bold text-ink-secondary hover:border-[var(--brand-accent-border)] hover:text-[var(--brand-accent-text)] transition"
                  :data-testid="`stock-entry-btn-${p.name}`"
                  @click="emit('entry', p)"
                >
                  <ArrowDownToLine class="h-3.5 w-3.5" />
                  {{ t('stock.entryBtn') }}
                </button>
                <button
                  v-if="canStockAdjust"
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-bold text-ink-secondary hover:bg-surface-subtle transition"
                  @click="emit('adjust', p)"
                >
                  <SlidersHorizontal class="h-3.5 w-3.5" />
                  {{ t('stock.adjustBtn') }}
                </button>
                <template v-if="canManageProducts">
                  <button
                    type="button"
                    class="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
                    :data-testid="`edit-product-btn-${p.name}`"
                    @click="emit('edit', p)"
                  >
                    <Edit3 class="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    class="rounded-md p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                    @click="emit('delete', p)"
                  >
                    <Trash2 class="h-4 w-4" />
                  </button>
                </template>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
