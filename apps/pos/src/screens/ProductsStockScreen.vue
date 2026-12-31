<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { GuardedMercadinService } from '@mercadin/auth';
import {
  exportProductsToCsv,
  type MercadinService,
  type Product,
  type StockLedgerEntry,
} from '@mercadin/core';
import { BookOpen, Download, Package, Plus, Upload } from 'lucide-vue-next';
import CameraScannerModal from '../components/CameraScannerModal.vue';
import CsvImportModal from '../components/CsvImportModal.vue';
import ProductFormModal, {
  type ProductFormPayload,
} from '../components/stock/ProductFormModal.vue';
import StockAdjustModal from '../components/stock/StockAdjustModal.vue';
import StockCatalogTable from '../components/stock/StockCatalogTable.vue';
import StockEntryModal, {
  type StockEntrySubmitPayload,
} from '../components/stock/StockEntryModal.vue';
import StockLedgerTable from '../components/stock/StockLedgerTable.vue';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  service: MercadinService | GuardedMercadinService;
  products: Product[];
  refreshTick: number;
  initialSubTab: 'catalog' | 'ledger';
}>();

const emit = defineEmits<{
  'data-changed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { t, language } = useStoreSettings();
const { can } = useAuth();

const canViewCost = computed(() => can('products.view_cost'));
const canManageProducts = computed(() => can('products.manage'));
const canStockEntry = computed(() => can('stock.entry'));
const canStockAdjust = computed(() => can('stock.adjust'));
const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));

const subTab = ref<'catalog' | 'ledger'>(props.initialSubTab ?? 'catalog');
const ledger = ref<StockLedgerEntry[]>([]);
const catalogSearch = ref('');
const showCsvImport = ref(false);

const productModalOpen = ref(false);
const editingProduct = ref<Product | null>(null);
const showEanCamera = ref(false);
const scannedEan = ref<string | null>(null);

const entryProduct = ref<Product | null>(null);
const adjustProduct = ref<Product | null>(null);
const busy = ref(false);

watch(
  () => props.initialSubTab,
  (next) => {
    if (next) {
      subTab.value = next;
    }
  },
);

let ledgerLoadSeq = 0;

watch(
  [subTab, () => props.refreshTick, () => props.service],
  ([tab, , svc]) => {
    if (tab !== 'ledger') return;
    const seq = ++ledgerLoadSeq;
    svc.listStockLedger({ limit: 150 }).then((entries) => {
      if (seq === ledgerLoadSeq) {
        ledger.value = entries;
      }
    });
  },
  { immediate: true },
);

const productById = computed(() => {
  const map = new Map<string, Product>();
  for (const p of props.products) {
    map.set(p.id, p);
  }
  return map;
});

const filteredProducts = computed(() => {
  const q = catalogSearch.value.trim().toLowerCase();
  if (!q) return props.products;
  return props.products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.ean && p.ean.toLowerCase().includes(q)),
  );
});

const handleExportCsv = () => {
  if (!canViewCost.value) return;
  const delimiter = language.value === 'en' ? ',' : ';';
  const csv = exportProductsToCsv(props.products, delimiter);
  const datePart = new Date().toISOString().slice(0, 10);
  const filename =
    language.value === 'en'
      ? `mercadin-products-${datePart}.csv`
      : `mercadin-produtos-${datePart}.csv`;
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  emit('notify', t('stock.exportedToast', { count: props.products.length }), 'success');
};

const openCreateModal = () => {
  editingProduct.value = null;
  scannedEan.value = null;
  productModalOpen.value = true;
};

const openEditModal = (product: Product) => {
  editingProduct.value = product;
  scannedEan.value = null;
  productModalOpen.value = true;
};

const closeProductModal = () => {
  showEanCamera.value = false;
  productModalOpen.value = false;
  editingProduct.value = null;
};

const handleSaveProduct = async (payload: ProductFormPayload) => {
  busy.value = true;
  try {
    if (editingProduct.value) {
      await props.service.updateProduct(editingProduct.value.id, payload);
    } else {
      await props.service.createProduct(payload);
    }
    closeProductModal();
    emit('data-changed');
    emit('notify', t('common.save'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const handleDeleteProduct = async (product: Product) => {
  if (!window.confirm(t('stock.deleteConfirm', { name: product.name }))) return;
  try {
    await props.service.softDeleteProduct(product.id);
    emit('data-changed');
    emit('notify', t('common.remove'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  }
};

const handleConfirmEntry = async (payload: StockEntrySubmitPayload) => {
  if (!entryProduct.value) return;
  busy.value = true;
  try {
    if (payload.usePackageMode) {
      await props.service.recordStockEntry({
        productId: entryProduct.value.id,
        packageCount: payload.packageCount,
        unitsPerPackage: payload.unitsPerPackage,
        unitCostCents: payload.unitCostCents,
        reason: payload.reason,
      });
    } else {
      await props.service.recordStockEntry({
        productId: entryProduct.value.id,
        qtyMilli: payload.qtyMilli,
        unitCostCents: payload.unitCostCents,
        reason: payload.reason,
      });
    }
    entryProduct.value = null;
    emit('data-changed');
    emit('notify', t('stock.confirmEntry'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const handleConfirmAdjustment = async (payload: { qtyDeltaMilli: number; reason: string }) => {
  if (!adjustProduct.value) return;
  busy.value = true;
  try {
    await props.service.recordStockAdjustment({
      productId: adjustProduct.value.id,
      qtyDeltaMilli: payload.qtyDeltaMilli,
      reason: payload.reason,
    });
    adjustProduct.value = null;
    emit('data-changed');
    emit('notify', t('stock.confirmAdjust'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const handleEanScanned = (code: string) => {
  scannedEan.value = code.trim();
  showEanCamera.value = false;
};
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-5 pb-8">
    <!-- Toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="inline-flex rounded-lg bg-surface-card p-1 border border-border-hairline">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-bold transition"
          :class="
            subTab === 'catalog'
              ? 'bg-[#161614] text-white dark:bg-stone-100 dark:text-[#161614]'
              : 'text-ink-secondary hover:bg-surface-subtle'
          "
          data-testid="stock-subtab-catalog"
          @click="subTab = 'catalog'"
        >
          <Package class="h-4 w-4" />
          {{ t('stock.tabProducts', { count: products.length }) }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-bold transition"
          :class="
            subTab === 'ledger'
              ? 'bg-[#161614] text-white dark:bg-stone-100 dark:text-[#161614]'
              : 'text-ink-secondary hover:bg-surface-subtle'
          "
          data-testid="stock-subtab-ledger"
          @click="subTab = 'ledger'"
        >
          <BookOpen class="h-4 w-4" />
          {{ t('stock.tabLedger') }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="canViewCost"
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2.5 text-sm font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary transition"
          data-testid="export-csv-btn"
          @click="handleExportCsv"
        >
          <Download class="h-4 w-4 text-ink-muted" />
          {{ t('stock.exportCsvBtn') }}
        </button>
        <button
          v-if="canManageProducts"
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2.5 text-sm font-semibold text-ink-secondary hover:border-[var(--brand-accent-border)] hover:text-[var(--brand-accent-text)] transition"
          data-testid="import-csv-btn"
          @click="showCsvImport = true"
        >
          <Upload class="h-4 w-4 text-[var(--brand-accent-text)]" />
          {{ t('stock.importCsvBtn') }}
        </button>
        <button
          v-if="canManageProducts"
          type="button"
          class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-2.5 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] transition"
          data-testid="new-product-btn"
          @click="openCreateModal"
        >
          <Plus class="h-4 w-4" />
          {{ t('stock.newProduct') }}
        </button>
      </div>
    </div>

    <StockCatalogTable
      v-if="subTab === 'catalog'"
      v-model:search="catalogSearch"
      :products="filteredProducts"
      :can-view-cost="canViewCost"
      :can-stock-entry="canStockEntry"
      :can-stock-adjust="canStockAdjust"
      :can-manage-products="canManageProducts"
      :locale="locale"
      @entry="entryProduct = $event"
      @adjust="adjustProduct = $event"
      @edit="openEditModal"
      @delete="handleDeleteProduct"
    />

    <StockLedgerTable
      v-else
      :ledger="ledger"
      :product-by-id="productById"
      :can-view-cost="canViewCost"
      :locale="locale"
    />

    <!-- Create/Edit Product Modal -->
    <ProductFormModal
      v-if="productModalOpen"
      :editing="editingProduct"
      :can-view-cost="canViewCost"
      :busy="busy"
      :scanned-ean="scannedEan"
      @close="closeProductModal"
      @save="handleSaveProduct"
      @open-ean-camera="showEanCamera = true"
      @scanned-ean-consumed="scannedEan = null"
      @notify="(msg, tone) => emit('notify', msg, tone)"
    />

    <!-- Stock Entry Modal -->
    <StockEntryModal
      v-if="entryProduct"
      :product="entryProduct"
      :can-view-cost="canViewCost"
      :busy="busy"
      @close="entryProduct = null"
      @confirm="handleConfirmEntry"
    />

    <!-- Manual Adjustment Modal -->
    <StockAdjustModal
      v-if="adjustProduct"
      :product="adjustProduct"
      :busy="busy"
      @close="adjustProduct = null"
      @confirm="handleConfirmAdjustment"
    />

    <!-- Camera Barcode Scanner for EAN field -->
    <CameraScannerModal
      v-if="showEanCamera"
      :continuous="false"
      :on-scan="handleEanScanned"
      @close="showEanCamera = false"
    />

    <!-- CSV / Shopify Import Modal -->
    <CsvImportModal
      v-if="showCsvImport"
      :service="service"
      :existing-products="products"
      @close="showCsvImport = false"
      @data-changed="emit('data-changed')"
      @notify="(msg, tone) => emit('notify', msg, tone)"
    />
  </div>
</template>
