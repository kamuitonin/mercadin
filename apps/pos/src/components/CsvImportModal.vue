<script setup lang="ts">
import { computed, ref } from 'vue';
import type { GuardedMercadinService } from '@mercadin/auth';
import {
  buildImportPreview,
  detectCsvPreset,
  formatQtyMilli,
  generateMercadinCsvTemplate,
  parseCsvText,
  type BulkImportConflictPolicy,
  type BulkImportProductsResult,
  type CsvCanonicalField,
  type CsvColumnMapping,
  type CsvPreset,
  type MercadinService,
  type ParsedCsv,
  type Product,
} from '@mercadin/core';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  SlidersHorizontal,
  UploadCloud,
  X,
} from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';
import type { TranslationKey } from '../lib/i18n';

const props = defineProps<{
  service: MercadinService | GuardedMercadinService;
  existingProducts: Product[];
}>();

const emit = defineEmits<{
  close: [];
  'data-changed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

type WizardStep = 'upload' | 'review' | 'done';

const MAPPING_FIELDS: Array<{ key: CsvCanonicalField; labelKey: TranslationKey }> = [
  { key: 'name', labelKey: 'csv.fieldName' },
  { key: 'sku', labelKey: 'csv.fieldSku' },
  { key: 'ean', labelKey: 'csv.fieldEan' },
  { key: 'price', labelKey: 'csv.fieldPrice' },
  { key: 'cost', labelKey: 'csv.fieldCost' },
  { key: 'stock', labelKey: 'csv.fieldStock' },
  { key: 'unit', labelKey: 'csv.fieldUnit' },
  { key: 'minStock', labelKey: 'csv.fieldMinStock' },
  { key: 'isFavorite', labelKey: 'csv.fieldFavorite' },
  { key: 'imageUrl', labelKey: 'csv.fieldImageUrl' },
];

const MAX_CSV_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_CSV_ROWS = 5000;

function sanitizeCsvCellValue(value: string | null | undefined): string | null | undefined {
  if (typeof value !== 'string') return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const { formatMoney, t, language } = useStoreSettings();
const fileInputRef = ref<HTMLInputElement | null>(null);

const step = ref<WizardStep>('upload');
const dragging = ref(false);
const fileName = ref('');
const parsed = ref<ParsedCsv | null>(null);
const preset = ref<CsvPreset>('generic');
const mapping = ref<CsvColumnMapping>({});
const showMapping = ref(false);
const policy = ref<BulkImportConflictPolicy>('upsert');
const busy = ref(false);
const importResult = ref<BulkImportProductsResult | null>(null);

const existingRefs = computed(() =>
  props.existingProducts.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    ean: p.ean,
  })),
);

const preview = computed(() => {
  if (!parsed.value) return [];
  return buildImportPreview(parsed.value, {
    preset: preset.value,
    mapping: mapping.value,
    existingProducts: existingRefs.value,
  });
});

const stats = computed(() => {
  let newCount = 0;
  let updateCount = 0;
  let errorCount = 0;
  for (const item of preview.value) {
    if (item.status === 'new') newCount++;
    else if (item.status === 'update') updateCount++;
    else errorCount++;
  }
  const skippedByPolicy =
    policy.value === 'skip'
      ? updateCount
      : policy.value === 'update'
        ? newCount
        : 0;
  const actionableCount =
    policy.value === 'upsert'
      ? newCount + updateCount
      : policy.value === 'skip'
        ? newCount
        : updateCount;
  return { newCount, updateCount, errorCount, skippedByPolicy, actionableCount };
});

const presetLabel = (p: CsvPreset) => {
  if (p === 'shopify') return t('csv.presetShopify');
  if (p === 'mercadin') return t('csv.presetMercadin');
  return t('csv.presetGeneric');
};

const presetBadgeClass = (p: CsvPreset) => {
  if (p === 'shopify') {
    return 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)]';
  }
  if (p === 'mercadin') {
    return 'bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border-[var(--brand-accent-border)]';
  }
  return 'bg-surface-subtle text-ink-secondary border-border-hairline';
};

const stepOrder = ['upload', 'review', 'done'] as const;

const stepLabel = (s: WizardStep) => {
  if (s === 'upload') return t('csv.stepUpload');
  if (s === 'review') return t('csv.stepReview');
  return t('csv.stepDone');
};

const isStepPassed = (s: WizardStep) =>
  (s === 'upload' && step.value !== 'upload') || (s === 'review' && step.value === 'done');

const policyOptions = computed(() => [
  { id: 'upsert' as const, label: t('csv.policyUpsertShort'), title: t('csv.policyUpsert') },
  { id: 'skip' as const, label: t('csv.policySkipShort'), title: t('csv.policySkip') },
  { id: 'update' as const, label: t('csv.policyUpdateShort'), title: t('csv.policyUpdate') },
]);

const willRowSkip = (status: 'new' | 'update' | 'error') =>
  (policy.value === 'skip' && status === 'update') ||
  (policy.value === 'update' && status === 'new');

const processFile = async (file: File) => {
  if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv')) {
    emit('notify', t('csv.invalidFileType'), 'error');
    return;
  }
  if (file.size > MAX_CSV_FILE_BYTES) {
    emit(
      'notify',
      language.value === 'en'
        ? 'CSV file is too large (max 5 MB).'
        : 'Arquivo CSV muito grande (máximo 5 MB).',
      'error',
    );
    return;
  }
  try {
    const text = await file.text();
    const result = parseCsvText(text);
    if (result.headers.length === 0 || result.rows.length === 0) {
      emit('notify', t('csv.emptyCsv'), 'warning');
      return;
    }
    if (result.rows.length > MAX_CSV_ROWS) {
      emit(
        'notify',
        language.value === 'en'
          ? `CSV has too many rows (max ${MAX_CSV_ROWS}).`
          : `CSV possui linhas demais (máximo ${MAX_CSV_ROWS}).`,
        'error',
      );
      return;
    }
    const detected = detectCsvPreset(result.headers);
    fileName.value = file.name;
    parsed.value = result;
    preset.value = detected.preset;
    mapping.value = detected.mapping;
    showMapping.value = detected.preset === 'generic';
    policy.value = 'upsert';
    importResult.value = null;
    step.value = 'review';
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : t('csv.invalidFileType'), 'error');
  }
};

const handleFileChange = (e: Event) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) {
    void processFile(file);
  }
  input.value = '';
};

const handleDrop = (e: DragEvent) => {
  dragging.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    void processFile(file);
  }
};

const handleDownloadTemplate = () => {
  const csv = generateMercadinCsvTemplate(language.value);
  const name = language.value === 'en' ? 'mercadin-template.csv' : 'mercadin-modelo.csv';
  triggerCsvDownload(name, csv);
  emit('notify', t('csv.templateDownloaded'), 'success');
};

const handleMappingChange = (field: CsvCanonicalField, header: string) => {
  mapping.value = {
    ...mapping.value,
    [field]: header || null,
  };
};

const handleReset = () => {
  step.value = 'upload';
  fileName.value = '';
  parsed.value = null;
  mapping.value = {};
  importResult.value = null;
  showMapping.value = false;
};

const handleCommit = async () => {
  const validRows = preview.value
    .filter((item) => item.status !== 'error' && item.data)
    .map((item) => {
      const row = item.data!;
      return {
        ...row,
        name: sanitizeCsvCellValue(row.name) ?? row.name,
        sku: sanitizeCsvCellValue(row.sku),
        ean: sanitizeCsvCellValue(row.ean),
        imageUrl: sanitizeCsvCellValue(row.imageUrl),
      };
    });

  if (validRows.length === 0 || stats.value.actionableCount === 0) {
    emit('notify', t('csv.noValidRows'), 'warning');
    return;
  }

  busy.value = true;
  try {
    const result = await props.service.bulkImportProducts({
      rows: validRows,
      conflictPolicy: policy.value,
      reason: t('csv.ledgerReason', { preset: presetLabel(preset.value) }),
    });
    importResult.value = result;
    step.value = 'done';
    emit('data-changed');
    emit(
      'notify',
      t('csv.toastDone', {
        created: result.created,
        updated: result.updated,
        skipped: result.skipped,
      }),
      result.errors.length > 0 ? 'warning' : 'success',
    );
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    data-testid="csv-import-modal"
  >
    <div
      class="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl"
    >
      <!-- Header -->
      <div
        class="flex items-start justify-between gap-4 border-b border-border-hairline px-6 py-4 shrink-0"
      >
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <FileSpreadsheet class="h-5 w-5 text-[var(--brand-accent-text)]" />
            <h3 class="text-lg font-bold text-ink-primary">{{ t('csv.modalTitle') }}</h3>
          </div>
          <p class="text-xs text-ink-muted">{{ t('csv.modalSubtitle') }}</p>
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

      <!-- Step Indicator -->
      <div
        class="flex items-center gap-2 border-b border-border-hairline bg-surface-subtle px-6 py-2.5 text-xs font-semibold shrink-0"
      >
        <div v-for="(s, idx) in stepOrder" :key="s" class="flex items-center gap-2">
          <span v-if="idx > 0" class="text-ink-muted/50">/</span>
          <span
            :class="
              step === s
                ? 'text-ink-primary font-bold'
                : isStepPassed(s)
                  ? 'text-[var(--brand-accent-text)]'
                  : 'text-ink-muted'
            "
          >
            {{ stepLabel(s) }}
          </span>
        </div>
      </div>

      <!-- Body -->
      <div class="flex-1 overflow-y-auto p-6">
        <div v-if="step === 'upload'" class="space-y-5">
          <div
            class="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition"
            :class="
              dragging
                ? 'border-[var(--brand-accent)] bg-[var(--brand-accent-soft)]'
                : 'border-border-strong bg-surface-canvas hover:border-ink-muted'
            "
            data-testid="csv-dropzone"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="handleDrop"
            @click="fileInputRef?.click()"
          >
            <div
              class="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-border-hairline bg-surface-card text-[var(--brand-accent-text)]"
            >
              <UploadCloud class="h-6 w-6" />
            </div>
            <p class="text-sm font-bold text-ink-primary">{{ t('csv.dropTitle') }}</p>
            <p class="mt-1 text-xs text-ink-muted">{{ t('csv.dropHint') }}</p>
            <span
              class="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-2 text-xs font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)]"
            >
              {{ t('csv.selectFileBtn') }}
            </span>
            <input
              ref="fileInputRef"
              type="file"
              accept=".csv,text/csv"
              class="hidden"
              data-testid="csv-file-input"
              @change="handleFileChange"
            />
          </div>

          <div class="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <div
              class="flex flex-1 items-start gap-2.5 rounded-lg border border-border-hairline bg-surface-canvas p-3.5 text-xs text-ink-secondary"
            >
              <Info class="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success-fg)]" />
              <div>
                <p class="font-bold text-ink-primary">{{ t('csv.shopifyNoteTitle') }}</p>
                <p class="mt-0.5 leading-relaxed">{{ t('csv.shopifyNoteBody') }}</p>
              </div>
            </div>

            <button
              type="button"
              class="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 text-xs font-bold text-ink-primary hover:border-border-strong hover:bg-surface-subtle transition"
              data-testid="csv-download-template-btn"
              @click="handleDownloadTemplate"
            >
              <Download class="h-4 w-4 text-[var(--brand-accent-text)]" />
              {{ t('csv.downloadTemplateBtn') }}
            </button>
          </div>
        </div>

        <div v-else-if="step === 'review' && parsed" class="space-y-4">
          <!-- Top Meta & Preset -->
          <div
            class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-hairline bg-surface-canvas px-4 py-3"
          >
            <div class="flex flex-wrap items-center gap-2.5">
              <span
                class="inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-bold"
                :class="presetBadgeClass(preset)"
                data-testid="csv-preset-badge"
              >
                {{ t('csv.presetLabel') }} {{ presetLabel(preset) }}
              </span>
              <span class="font-numeric text-xs text-ink-muted">
                {{
                  t('csv.fileMeta', {
                    name: fileName,
                    rows: parsed.rows.length,
                    delimiter: parsed.delimiter,
                  })
                }}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary"
                data-testid="csv-toggle-mapping-btn"
                @click="showMapping = !showMapping"
              >
                <SlidersHorizontal class="h-3.5 w-3.5" />
                {{ t('csv.toggleMapping') }} ({{
                  showMapping ? t('csv.mappingHide') : t('csv.mappingShow')
                }})
                <ChevronUp v-if="showMapping" class="h-3.5 w-3.5" />
                <ChevronDown v-else class="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                class="rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary"
                @click="handleReset"
              >
                {{ t('csv.changeFile') }}
              </button>
            </div>
          </div>

          <!-- Collapsible Column Mapping -->
          <div
            v-if="showMapping"
            class="grid grid-cols-2 gap-3 rounded-lg border border-border-hairline bg-surface-card p-4 sm:grid-cols-3 lg:grid-cols-5"
            data-testid="csv-mapping-panel"
          >
            <div v-for="field in MAPPING_FIELDS" :key="field.key">
              <label
                class="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t(field.labelKey) }}
              </label>
              <select
                :value="mapping[field.key] ?? ''"
                class="w-full rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                @change="
                  handleMappingChange(
                    field.key,
                    ($event.target as HTMLSelectElement).value,
                  )
                "
              >
                <option value="">{{ t('csv.fieldNone') }}</option>
                <option v-for="header in parsed.headers" :key="header" :value="header">
                  {{ header }}
                </option>
              </select>
            </div>
          </div>

          <!-- Conflict Policy & Summary Counters -->
          <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div class="space-y-1.5">
              <span
                class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t('csv.policyLabel') }}
              </span>
              <div
                class="inline-flex flex-wrap rounded-md border border-border-hairline bg-surface-subtle p-1 gap-1"
              >
                <button
                  v-for="opt in policyOptions"
                  :key="opt.id"
                  type="button"
                  :title="opt.title"
                  class="rounded-[4px] px-3 py-1.5 text-xs font-bold transition"
                  :class="
                    policy === opt.id
                      ? 'bg-[#161614] text-white dark:bg-stone-100 dark:text-[#161614]'
                      : 'text-ink-secondary hover:bg-surface-card'
                  "
                  :data-testid="`csv-policy-${opt.id}`"
                  @click="policy = opt.id"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <div
                class="rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-1.5 text-xs"
              >
                <span class="font-semibold text-[var(--status-success-fg)]">
                  {{ t('csv.summaryNew') }}:
                </span>
                <span class="font-numeric font-bold text-[var(--status-success-fg)]">
                  {{ stats.newCount }}
                </span>
              </div>
              <div
                class="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-xs"
              >
                <span class="font-semibold text-[var(--status-warning-fg)]">
                  {{ t('csv.summaryUpdate') }}:
                </span>
                <span class="font-numeric font-bold text-[var(--status-warning-fg)]">
                  {{ stats.updateCount }}
                </span>
              </div>
              <div
                class="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-1.5 text-xs"
              >
                <span class="font-semibold text-[var(--status-danger-fg)]">
                  {{ t('csv.summaryErrors') }}:
                </span>
                <span class="font-numeric font-bold text-[var(--status-danger-fg)]">
                  {{ stats.errorCount }}
                </span>
              </div>
              <span
                v-if="stats.skippedByPolicy > 0"
                class="text-[11px] font-medium text-ink-muted"
              >
                ({{ t('csv.summarySkippedPolicy', { count: stats.skippedByPolicy }) }})
              </span>
            </div>
          </div>

          <!-- Scrollable Preview Table -->
          <div class="overflow-hidden rounded-lg border border-border-hairline bg-surface-card">
            <div class="max-h-[340px] overflow-auto">
              <table class="w-full text-left text-xs">
                <thead
                  class="sticky top-0 z-10 border-b border-border-hairline bg-surface-subtle text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  <tr>
                    <th class="px-3 py-2.5 text-right">{{ t('csv.colRow') }}</th>
                    <th class="px-3 py-2.5">{{ t('csv.colName') }}</th>
                    <th class="px-3 py-2.5">{{ t('csv.colSku') }}</th>
                    <th class="px-3 py-2.5">{{ t('csv.colEan') }}</th>
                    <th class="px-3 py-2.5 text-right">{{ t('csv.colPrice') }}</th>
                    <th class="px-3 py-2.5 text-right">{{ t('csv.colCost') }}</th>
                    <th class="px-3 py-2.5 text-right">{{ t('csv.colStock') }}</th>
                    <th class="px-3 py-2.5">{{ t('csv.colUnit') }}</th>
                    <th class="px-3 py-2.5">{{ t('csv.colStatus') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-hairline">
                  <tr
                    v-for="item in preview"
                    :key="item.rowIndex"
                    :class="
                      item.status === 'error'
                        ? 'bg-[var(--status-danger-bg)]/40'
                        : willRowSkip(item.status)
                          ? 'opacity-50'
                          : 'hover:bg-surface-subtle/50'
                    "
                  >
                    <td class="px-3 py-2 text-right font-numeric text-ink-muted">
                      {{ item.rowIndex }}
                    </td>
                    <td class="px-3 py-2 font-semibold text-ink-primary">
                      {{ item.data?.name ?? '—' }}
                      <div
                        v-if="item.error"
                        class="mt-0.5 text-[11px] font-medium text-[var(--status-danger-fg)]"
                      >
                        {{ item.error }}
                      </div>
                    </td>
                    <td class="px-3 py-2 font-numeric text-ink-secondary">
                      {{ item.data?.sku ?? '—' }}
                    </td>
                    <td class="px-3 py-2 font-numeric text-ink-muted">
                      {{ item.data?.ean ?? '—' }}
                    </td>
                    <td class="px-3 py-2 text-right font-numeric font-bold text-ink-primary">
                      {{ item.data ? formatMoney(item.data.priceCents) : '—' }}
                    </td>
                    <td class="px-3 py-2 text-right font-numeric text-ink-secondary">
                      {{
                        item.data?.costCents !== undefined
                          ? formatMoney(item.data.costCents)
                          : '—'
                      }}
                    </td>
                    <td class="px-3 py-2 text-right font-numeric text-ink-primary">
                      {{
                        item.data?.stockMilli !== undefined
                          ? formatQtyMilli(item.data.stockMilli, item.data.unit ?? 'un')
                          : '—'
                      }}
                    </td>
                    <td class="px-3 py-2 uppercase font-semibold text-ink-muted">
                      {{ item.data?.unit ?? '—' }}
                    </td>
                    <td class="px-3 py-2 whitespace-nowrap">
                      <span
                        v-if="item.status === 'error'"
                        class="inline-flex items-center gap-1 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--status-danger-fg)]"
                      >
                        <AlertCircle class="h-3 w-3" />
                        {{ t('csv.statusError') }}
                      </span>
                      <span
                        v-else-if="willRowSkip(item.status)"
                        class="inline-flex rounded-md border border-border-hairline bg-surface-subtle px-2 py-0.5 text-[11px] font-bold text-ink-muted"
                      >
                        {{ t('csv.statusWillSkip') }}
                      </span>
                      <span
                        v-else-if="item.status === 'new'"
                        class="inline-flex rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--status-success-fg)]"
                      >
                        {{ t('csv.statusNew') }}
                      </span>
                      <span
                        v-else
                        class="inline-flex rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--status-warning-fg)]"
                      >
                        {{ t('csv.statusUpdate') }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div
          v-else-if="step === 'done' && importResult"
          class="mx-auto max-w-xl space-y-5 py-4"
          data-testid="csv-import-result"
        >
          <div class="flex flex-col items-center text-center">
            <div
              class="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]"
            >
              <CheckCircle2 class="h-6 w-6" />
            </div>
            <h4 class="text-lg font-bold text-ink-primary">{{ t('csv.resultTitle') }}</h4>
            <p class="mt-1 text-xs text-ink-muted">{{ fileName }}</p>
          </div>

          <!-- Unified Horizontal Result Ledger Band -->
          <div
            class="grid grid-cols-2 sm:grid-cols-4 rounded-lg border border-border-hairline bg-surface-card divide-y sm:divide-y-0 sm:divide-x divide-border-hairline"
          >
            <div class="p-4 text-center">
              <div class="font-numeric text-2xl font-bold text-[var(--status-success-fg)]">
                {{ importResult.created }}
              </div>
              <div
                class="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t('csv.resultCreated') }}
              </div>
            </div>
            <div class="p-4 text-center border-l border-border-hairline sm:border-l-0">
              <div class="font-numeric text-2xl font-bold text-[var(--status-warning-fg)]">
                {{ importResult.updated }}
              </div>
              <div
                class="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t('csv.resultUpdated') }}
              </div>
            </div>
            <div class="p-4 text-center">
              <div class="font-numeric text-2xl font-bold text-ink-secondary">
                {{ importResult.skipped }}
              </div>
              <div
                class="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t('csv.resultSkipped') }}
              </div>
            </div>
            <div class="p-4 text-center border-l border-border-hairline sm:border-l-0">
              <div class="font-numeric text-2xl font-bold text-[var(--status-danger-fg)]">
                {{ importResult.errors.length }}
              </div>
              <div
                class="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                {{ t('csv.resultErrors') }}
              </div>
            </div>
          </div>

          <div
            v-if="importResult.errors.length > 0"
            class="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3.5 text-xs text-[var(--status-danger-fg)]"
          >
            <ul class="space-y-1">
              <li v-for="(err, idx) in importResult.errors" :key="idx" class="font-numeric">
                #{{ err.rowIndex + 1 }}: {{ err.message }}
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div
        class="flex flex-wrap items-center justify-end gap-2 border-t border-border-hairline bg-surface-card px-6 py-3.5 shrink-0"
      >
        <template v-if="step === 'upload'">
          <button
            type="button"
            class="rounded-lg border border-border-strong bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
            @click="emit('close')"
          >
            {{ t('common.cancel') }}
          </button>
        </template>

        <template v-else-if="step === 'review'">
          <button
            type="button"
            class="rounded-lg border border-border-strong bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
            @click="emit('close')"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="button"
            :disabled="busy || stats.actionableCount === 0"
            class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="csv-commit-btn"
            @click="handleCommit"
          >
            <Loader2 v-if="busy" class="h-4 w-4 animate-spin" />
            {{
              busy
                ? t('csv.committing')
                : t('csv.commitBtn', { count: stats.actionableCount })
            }}
          </button>
        </template>

        <template v-else>
          <button
            type="button"
            class="rounded-lg border border-border-strong bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
            @click="handleReset"
          >
            {{ t('csv.importMoreBtn') }}
          </button>
          <button
            type="button"
            class="rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)]"
            data-testid="csv-done-btn"
            @click="emit('close')"
          >
            {{ t('csv.doneBtn') }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>
