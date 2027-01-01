<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DEFAULT_AI_PROXY_URL,
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_MODEL,
  checkOllamaConnection,
  createStockEntryDraft,
  type AiProvider,
  type MatchedStockDraftItem,
  type StockEntryDraft,
} from '@mercadin/ai';
import type { MercadinService, Product } from '@mercadin/core';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  KeyRound,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { centsToInputValue, parseBRLToCents, parseQtyToMilli } from '../lib/money';
import { buildSimulatedAiDraft } from '../lib/simulation';
import { validateAiProxyUrl, validateExternalHttpUrl } from '../lib/urlValidation';

const API_KEY_STORAGE = 'mercadin_gemini_api_key';
const OLLAMA_URL_STORAGE = 'mercadin_ollama_base_url';
const OLLAMA_MODEL_STORAGE = 'mercadin_ollama_model';
const AI_PROXY_URL_STORAGE = 'mercadin_ai_proxy_url';
const AI_PROVIDER_STORAGE = 'mercadin_ai_provider';

const MAX_AI_TEXT_LENGTH = 50_000;
const MAX_AI_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const CONFIGURED_API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(
  /\/$/,
  '',
);

const DEFAULT_PROXY_ENDPOINT = (() => {
  return CONFIGURED_API_BASE ? `${CONFIGURED_API_BASE}${DEFAULT_AI_PROXY_URL}` : DEFAULT_AI_PROXY_URL;
})();

const props = withDefaults(
  defineProps<{
    service: MercadinService;
    products: Product[];
    incomingDraft?: StockEntryDraft | null;
  }>(),
  {
    incomingDraft: null,
  },
);

const emit = defineEmits<{
  'incoming-draft-consumed': [];
  'data-changed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

interface ReviewRow {
  include: boolean;
  productId: string;
  rawName: string;
  matchReason: MatchedStockDraftItem['matchReason'];
  confidence: number;
  qtyInput: string;
  unitCostInput: string;
  unit: 'un' | 'kg';
}

function draftToRows(result: StockEntryDraft): ReviewRow[] {
  return result.items.map((item) => {
    const matchedId = item.matchedProduct?.id ?? '';
    const matchedUnit = item.matchedProduct?.unit ?? item.extracted.unit;
    const unitCostCents =
      item.extracted.unitCostCents ??
      (item.extracted.totalCostCents && item.extracted.quantity > 0
        ? Math.round(item.extracted.totalCostCents / item.extracted.quantity)
        : (item.matchedProduct?.costCents ?? 0));
    return {
      include: Boolean(matchedId),
      productId: matchedId,
      rawName: item.extracted.rawName,
      matchReason: item.matchReason,
      confidence: item.confidence,
      qtyInput: String(item.extracted.quantity).replace('.', ','),
      unitCostInput: centsToInputValue(unitCostCents),
      unit: matchedUnit,
    };
  });
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      const base64 = comma >= 0 ? result.slice(comma + 1) : result;
      resolve({ base64, mimeType: file.type || 'image/jpeg' });
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function readStorage(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function readApiKeyFromSession(): string {
  try {
    const sessionVal = window.sessionStorage.getItem(API_KEY_STORAGE);
    if (sessionVal) return sessionVal;
    // Migrate/purge any legacy plaintext API key stored in localStorage
    const legacyVal = window.localStorage.getItem(API_KEY_STORAGE);
    if (legacyVal) {
      window.sessionStorage.setItem(API_KEY_STORAGE, legacyVal);
      window.localStorage.removeItem(API_KEY_STORAGE);
      return legacyVal;
    }
    return '';
  } catch {
    return '';
  }
}

const { currencySymbol, t, language } = useStoreSettings();
const { can } = useAuth();
const canUseAi = computed(() => can('ai.entry'));

function readInitialProvider(): AiProvider {
  const saved = readStorage(AI_PROVIDER_STORAGE, 'gemini');
  if (saved === 'ollama' || saved === 'proxy') return saved;
  return 'gemini';
}

const provider = ref<AiProvider>(readInitialProvider());
const apiKey = ref(readApiKeyFromSession());
const proxyUrl = ref(readStorage(AI_PROXY_URL_STORAGE, DEFAULT_PROXY_ENDPOINT));
const showKey = ref(false);

const ollamaUrl = ref(readStorage(OLLAMA_URL_STORAGE, DEFAULT_OLLAMA_BASE_URL));
const ollamaModel = ref(readStorage(OLLAMA_MODEL_STORAGE, DEFAULT_OLLAMA_MODEL));
const ollamaModels = ref<string[]>([]);
const ollamaStatus = ref<string | null>(null);
const testingOllama = ref(false);

const inputMode = ref<'text' | 'image'>('text');
const rawText = ref('');
const selectedFile = ref<File | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const draft = ref<StockEntryDraft | null>(null);
const rows = ref<ReviewRow[]>([]);
const committing = ref(false);

watch(
  () => props.incomingDraft,
  (incoming) => {
    if (incoming) {
      draft.value = incoming;
      rows.value = draftToRows(incoming);
      emit('incoming-draft-consumed');
    }
  },
  { immediate: true },
);

const hasGeminiKey = computed(() => apiKey.value.trim().length > 0);
const canExtract = computed(() => {
  if (provider.value === 'ollama') return ollamaUrl.value.trim().length > 0;
  if (provider.value === 'proxy') return proxyUrl.value.trim().length > 0;
  return hasGeminiKey.value;
});

function handleSelectProvider(next: AiProvider) {
  provider.value = next;
  error.value = null;
  try {
    window.localStorage.setItem(AI_PROVIDER_STORAGE, next);
  } catch {
    // ignore
  }
}

function handleSaveKey(val: string) {
  apiKey.value = val;
  try {
    // Store API key in sessionStorage only so it clears when the tab closes
    window.localStorage.removeItem(API_KEY_STORAGE);
    if (val.trim()) window.sessionStorage.setItem(API_KEY_STORAGE, val.trim());
    else window.sessionStorage.removeItem(API_KEY_STORAGE);
  } catch {
    // ignore
  }
}

function handleSaveOllamaUrl(val: string) {
  ollamaUrl.value = val;
  try {
    window.localStorage.setItem(OLLAMA_URL_STORAGE, val.trim());
  } catch {
    // ignore
  }
}

function handleSaveOllamaModel(val: string) {
  ollamaModel.value = val;
  try {
    window.localStorage.setItem(OLLAMA_MODEL_STORAGE, val.trim());
  } catch {
    // ignore
  }
}

function handleSaveProxyUrl(val: string) {
  proxyUrl.value = val;
  try {
    window.localStorage.setItem(AI_PROXY_URL_STORAGE, val.trim());
  } catch {
    // ignore
  }
}

async function handleTestOllama() {
  const check = validateExternalHttpUrl(ollamaUrl.value.trim(), { allowLocalhost: true });
  if (!check.ok || !check.url) {
    ollamaModels.value = [];
    ollamaStatus.value =
      language.value === 'en'
        ? `Invalid Ollama URL: ${check.error ?? 'blocked address'}`
        : `URL do Ollama inválida: ${check.error ?? 'endereço bloqueado'}`;
    return;
  }
  testingOllama.value = true;
  ollamaStatus.value = null;
  try {
    const res = await checkOllamaConnection({ baseUrl: check.url });
    if (res.ok) {
      ollamaModels.value = res.models;
      if (res.models.length > 0 && !res.models.includes(ollamaModel.value)) {
        handleSaveOllamaModel(res.models[0]);
      }
      ollamaStatus.value =
        language.value === 'en'
          ? `Connected! ${res.models.length} model(s) found.`
          : `Conectado! ${res.models.length} modelo(s) encontrado(s).`;
    } else {
      ollamaModels.value = [];
      ollamaStatus.value =
        language.value === 'en'
          ? `Connection failed: ${res.error ?? 'check URL and OLLAMA_ORIGINS=*'}`
          : `Falha ao conectar: ${res.error ?? 'verifique URL e OLLAMA_ORIGINS=*'}`;
    }
  } finally {
    testingOllama.value = false;
  }
}

function handleLoadDemoDraft() {
  const demo = buildSimulatedAiDraft(props.products);
  draft.value = demo;
  rows.value = draftToRows(demo);
  error.value = null;
  emit('notify', t('ai.loadDemoBtn'), 'success');
}

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  if (!file) {
    selectedFile.value = null;
    return;
  }
  if (!file.type.startsWith('image/')) {
    error.value =
      language.value === 'en' ? 'Select a valid image file.' : 'Selecione um arquivo de imagem válido.';
    selectedFile.value = null;
    input.value = '';
    return;
  }
  if (file.size > MAX_AI_IMAGE_BYTES) {
    error.value =
      language.value === 'en'
        ? 'Image file is too large (max 10 MB).'
        : 'Imagem muito grande (máximo 10 MB).';
    selectedFile.value = null;
    input.value = '';
    return;
  }
  error.value = null;
  selectedFile.value = file;
}

async function handleExtract() {
  if (!canExtract.value) return;
  error.value = null;

  let validatedOllamaUrl = '';
  let validatedProxyUrl = '';
  if (provider.value === 'ollama') {
    const check = validateExternalHttpUrl(ollamaUrl.value.trim(), { allowLocalhost: true });
    if (!check.ok || !check.url) {
      error.value = check.error ?? 'Invalid Ollama URL.';
      return;
    }
    validatedOllamaUrl = check.url;
  } else if (provider.value === 'proxy') {
    const check = validateAiProxyUrl(
      proxyUrl.value.trim() || DEFAULT_PROXY_ENDPOINT,
      CONFIGURED_API_BASE || null,
    );
    if (!check.ok || !check.url) {
      error.value = check.error ?? 'Invalid AI proxy URL.';
      return;
    }
    validatedProxyUrl = check.url;
  }

  loading.value = true;
  try {
    const input =
      inputMode.value === 'text'
        ? (() => {
            const trimmedText = rawText.value.trim();
            if (trimmedText.length > MAX_AI_TEXT_LENGTH) {
              throw new Error(
                language.value === 'en'
                  ? `Text is too long (max ${MAX_AI_TEXT_LENGTH} characters).`
                  : `Texto muito longo (máximo ${MAX_AI_TEXT_LENGTH} caracteres).`,
              );
            }
            return { kind: 'text' as const, text: trimmedText };
          })()
        : await (async () => {
            if (!selectedFile.value) throw new Error('Select a receipt image.');
            if (selectedFile.value.size > MAX_AI_IMAGE_BYTES) {
              throw new Error(
                language.value === 'en'
                  ? 'Image file is too large (max 10 MB).'
                  : 'Imagem muito grande (máximo 10 MB).',
              );
            }
            const { base64, mimeType } = await readFileAsBase64(selectedFile.value);
            return { kind: 'image' as const, imageBase64: base64, mimeType };
          })();

    if (input.kind === 'text' && !input.text) {
      loading.value = false;
      return;
    }

    const result =
      provider.value === 'ollama'
        ? await createStockEntryDraft({
            provider: 'ollama',
            baseUrl: validatedOllamaUrl,
            model: ollamaModel.value.trim() || DEFAULT_OLLAMA_MODEL,
            input,
            catalogProducts: props.products,
          })
        : provider.value === 'proxy'
          ? await createStockEntryDraft({
              provider: 'proxy',
              proxyUrl: validatedProxyUrl,
              fallback: hasGeminiKey.value
                ? { provider: 'gemini', apiKey: apiKey.value.trim() }
                : undefined,
              input,
              catalogProducts: props.products,
            })
          : await createStockEntryDraft({
              provider: 'gemini',
              apiKey: apiKey.value.trim(),
              input,
              catalogProducts: props.products,
            });

    draft.value = result;
    rows.value = draftToRows(result);
    emit('notify', t('ai.reviewTitle', { count: result.items.length }), 'success');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Error';
  } finally {
    loading.value = false;
  }
}

function updateRow(index: number, patch: Partial<ReviewRow>) {
  rows.value = rows.value.map((row, i) => (i === index ? { ...row, ...patch } : row));
}

function matchBadge(row: ReviewRow) {
  if (row.matchReason === 'ean_exact') {
    return {
      label: t('ai.matchEan'),
      className:
        'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border border-[var(--status-success-border)]',
    };
  }
  if (row.matchReason === 'name_fuzzy') {
    return {
      label: t('ai.matchFuzzy'),
      className:
        'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)]',
    };
  }
  return {
    label: t('ai.matchNone'),
    className:
      'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border border-[var(--status-danger-border)]',
  };
}

async function handleCommit() {
  if (!canUseAi.value) return;
  const selected = rows.value.filter((r) => r.include && r.productId);
  if (selected.length === 0) return;

  committing.value = true;
  try {
    for (const row of selected) {
      const qtyMilli = parseQtyToMilli(row.qtyInput);
      const unitCostCents = parseBRLToCents(row.unitCostInput) ?? 0;
      if (!qtyMilli || qtyMilli <= 0) continue;

      await props.service.recordStockEntry({
        productId: row.productId,
        qtyMilli,
        unitCostCents,
        reason: `AI entry${draft.value?.supplierName ? ` (${draft.value.supplierName})` : ''}`,
      });
    }

    emit('data-changed');
    draft.value = null;
    rows.value = [];
    rawText.value = '';
    selectedFile.value = null;
    emit('notify', t('ai.commitBtn'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    committing.value = false;
  }
}
</script>

<template>
  <div
    v-if="!canUseAi"
    class="mx-auto max-w-lg rounded-lg border border-border-hairline bg-surface-card p-8 text-center space-y-2"
  >
    <ShieldAlert class="mx-auto h-7 w-7 text-ink-muted" />
    <h2 class="text-base font-semibold text-ink-primary">
      {{ t('auth.noPermissionTitle') }}
    </h2>
    <p class="text-sm text-ink-muted">{{ t('auth.noPermissionHint') }}</p>
  </div>

  <div v-else class="mx-auto max-w-5xl space-y-6 pb-8">
    <!-- Header & Provider Card -->
    <section class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex h-11 w-11 items-center justify-center rounded-lg bg-charcoal text-white">
            <Sparkles class="h-5 w-5" />
          </div>
          <div>
            <h2 class="text-xl font-bold text-ink-primary">{{ t('ai.title') }}</h2>
            <p class="text-sm text-ink-muted">{{ t('ai.subtitle') }}</p>
          </div>
        </div>

        <span class="inline-flex items-center gap-1.5 rounded-md bg-surface-subtle border border-border-hairline px-3 py-1 text-xs font-bold text-ink-secondary">
          <ShieldCheck class="h-3.5 w-3.5 text-[var(--brand-accent-text)]" />
          {{ t('ai.humanReviewBadge') }}
        </span>
      </div>

      <!-- Provider Selector -->
      <div class="grid grid-cols-3 gap-1.5 rounded-md bg-surface-subtle p-1 max-w-xl">
        <button
          type="button"
          class="inline-flex items-center justify-center gap-1.5 rounded-[4px] py-2 text-sm font-bold transition"
          :class="
            provider === 'gemini'
              ? 'bg-surface-card text-ink-primary'
              : 'text-ink-secondary hover:text-ink-primary'
          "
          data-testid="ai-provider-gemini"
          @click="handleSelectProvider('gemini')"
        >
          <Sparkles class="h-4 w-4" />
          {{ t('ai.providerGemini') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center justify-center gap-1.5 rounded-[4px] py-2 text-sm font-bold transition"
          :class="
            provider === 'proxy'
              ? 'bg-surface-card text-ink-primary'
              : 'text-ink-secondary hover:text-ink-primary'
          "
          data-testid="ai-provider-proxy"
          @click="handleSelectProvider('proxy')"
        >
          <Server class="h-4 w-4" />
          {{ t('ai.providerProxy') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center justify-center gap-1.5 rounded-[4px] py-2 text-sm font-bold transition"
          :class="
            provider === 'ollama'
              ? 'bg-surface-card text-ink-primary'
              : 'text-ink-secondary hover:text-ink-primary'
          "
          data-testid="ai-provider-ollama"
          @click="handleSelectProvider('ollama')"
        >
          <Cpu class="h-4 w-4" />
          {{ t('ai.providerOllama') }}
        </button>
      </div>

      <div
        v-if="provider === 'proxy'"
        class="border-t border-border-hairline pt-4 space-y-2"
      >
        <label class="flex items-center gap-1.5 text-xs font-bold text-ink-secondary">
          <Server class="h-3.5 w-3.5" />
          {{ t('ai.proxyUrlLabel') }}
        </label>
        <input
          type="text"
          :value="proxyUrl"
          placeholder="/api/v1/ai/extract"
          class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
          data-testid="ai-proxy-url-input"
          @input="handleSaveProxyUrl(($event.target as HTMLInputElement).value)"
        />
        <p class="text-[11px] text-ink-muted">{{ t('ai.proxyHint') }}</p>
      </div>

      <div
        v-else-if="provider === 'gemini'"
        class="border-t border-border-hairline pt-4 space-y-2"
      >
        <label class="flex items-center gap-1.5 text-xs font-bold text-ink-secondary">
          <KeyRound class="h-3.5 w-3.5" />
          {{ t('ai.geminiKeyLabel') }}
        </label>
        <div class="flex gap-2">
          <input
            :type="showKey ? 'text' : 'password'"
            :value="apiKey"
            placeholder="AIzaSy..."
            class="flex-1 rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="ai-api-key-input"
            @input="handleSaveKey(($event.target as HTMLInputElement).value)"
          />
          <button
            type="button"
            class="rounded-md border border-border-strong bg-surface-subtle px-3 py-2 text-ink-secondary hover:text-ink-primary"
            @click="showKey = !showKey"
          >
            <EyeOff v-if="showKey" class="h-4 w-4" />
            <Eye v-else class="h-4 w-4" />
          </button>
        </div>
      </div>

      <div v-else class="border-t border-border-hairline pt-4 space-y-3">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="sm:col-span-2">
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('ai.ollamaUrlLabel') }}
            </label>
            <input
              :value="ollamaUrl"
              type="text"
              placeholder="http://localhost:11434"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="ai-ollama-url-input"
              @input="handleSaveOllamaUrl(($event.target as HTMLInputElement).value)"
            />
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('ai.ollamaModelLabel') }}
            </label>
            <select
              v-if="ollamaModels.length > 0"
              :value="ollamaModel"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
              @change="handleSaveOllamaModel(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="m in ollamaModels" :key="m" :value="m">
                {{ m }}
              </option>
            </select>
            <input
              v-else
              :value="ollamaModel"
              type="text"
              placeholder="llama3.2"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="ai-ollama-model-input"
              @input="handleSaveOllamaModel(($event.target as HTMLInputElement).value)"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            :disabled="testingOllama"
            class="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-subtle px-3.5 py-2 text-xs font-bold text-ink-primary hover:opacity-90 disabled:opacity-50"
            data-testid="ai-ollama-test-btn"
            @click="void handleTestOllama()"
          >
            <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': testingOllama }" />
            {{ t('ai.ollamaTestBtn') }}
          </button>
          <span class="text-[11px] text-ink-muted">
            {{ t('ai.ollamaCorsTip') }}
            <code class="rounded bg-surface-subtle border border-border-hairline px-1 font-mono">OLLAMA_ORIGINS=*</code>
          </span>
        </div>

        <p
          v-if="ollamaStatus"
          class="text-xs font-semibold text-ink-secondary"
          data-testid="ai-ollama-status"
        >
          {{ ollamaStatus }}
        </p>
      </div>
    </section>

    <!-- Graceful Offline Fallback when Gemini has no API key -->
    <section
      v-if="provider === 'gemini' && !hasGeminiKey"
      class="rounded-lg border border-dashed border-border-strong bg-surface-card p-8 text-center space-y-3"
      data-testid="ai-no-key-fallback"
    >
      <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-subtle text-ink-secondary">
        <WifiOff class="h-6 w-6" />
      </div>
      <h3 class="text-lg font-bold text-ink-primary">{{ t('ai.offlineTitle') }}</h3>
      <p class="mx-auto max-w-md text-sm text-ink-secondary">{{ t('ai.offlineBody') }}</p>
      <div class="pt-1">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-border-strong bg-surface-card px-4 py-2 text-sm font-bold text-ink-primary hover:border-[var(--brand-accent)] hover:bg-surface-subtle"
          data-testid="ai-load-demo-draft-btn"
          @click="handleLoadDemoDraft"
        >
          <Sparkles class="h-4 w-4 text-[var(--brand-accent-text)]" />
          {{ t('ai.loadDemoBtn') }}
        </button>
      </div>
    </section>

    <section
      v-else
      class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="grid grid-cols-2 gap-1.5 rounded-md bg-surface-subtle p-1">
          <button
            type="button"
            class="inline-flex items-center justify-center gap-1.5 rounded-[4px] px-4 py-2 text-sm font-bold transition"
            :class="
              inputMode === 'text'
                ? 'bg-surface-card text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            "
            @click="inputMode = 'text'"
          >
            <FileText class="h-4 w-4" />
            {{ t('ai.modeText') }}
          </button>
          <button
            type="button"
            class="inline-flex items-center justify-center gap-1.5 rounded-[4px] px-4 py-2 text-sm font-bold transition"
            :class="
              inputMode === 'image'
                ? 'bg-surface-card text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            "
            @click="inputMode = 'image'"
          >
            <ImageIcon class="h-4 w-4" />
            {{ t('ai.modeImage') }}
          </button>
        </div>

        <button
          type="button"
          class="text-xs font-bold text-[var(--brand-accent-text)] hover:underline"
          data-testid="ai-load-demo-draft-btn"
          @click="handleLoadDemoDraft"
        >
          {{ t('ai.loadDemoBtn') }}
        </button>
      </div>

      <textarea
        v-if="inputMode === 'text'"
        v-model="rawText"
        rows="4"
        :maxlength="MAX_AI_TEXT_LENGTH"
        :placeholder="t('ai.textPlaceholder')"
        class="w-full rounded-md border border-border-strong bg-surface-card px-3.5 py-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
        data-testid="ai-text-input"
      />
      <div
        v-else
        class="rounded-lg border-2 border-dashed border-border-strong bg-surface-subtle p-6 text-center"
      >
        <input
          type="file"
          accept="image/*"
          class="text-sm text-ink-secondary"
          @change="handleFileChange"
        />
        <p
          v-if="selectedFile"
          class="mt-2 text-xs font-semibold text-[var(--brand-accent-text)]"
        >
          {{ t('ai.selectedFile', { name: selectedFile.name }) }}
        </p>
      </div>

      <div
        v-if="error"
        class="flex items-start gap-2 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-fg)]"
      >
        <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
        <span>{{ error }}</span>
      </div>

      <button
        type="button"
        :disabled="loading"
        class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
        data-testid="ai-extract-btn"
        @click="void handleExtract()"
      >
        <Sparkles class="h-4 w-4" />
        {{ loading ? t('ai.extracting') : t('ai.extractBtn') }}
      </button>
    </section>

    <!-- Mandatory Human Review Table -->
    <section
      v-if="draft && rows.length > 0"
      class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4"
      data-testid="ai-review-section"
    >
      <div>
        <h3 class="text-lg font-bold text-ink-primary">
          {{ t('ai.reviewTitle', { count: rows.length }) }}
        </h3>
        <p v-if="draft.supplierName" class="text-xs text-ink-muted">
          {{ t('ai.supplierDetected', { name: draft.supplierName }) }}
        </p>
        <p v-if="draft.rawNotes" class="text-xs text-ink-secondary mt-0.5">
          {{ draft.rawNotes }}
        </p>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead class="bg-surface-subtle border-b border-border-hairline text-xs font-bold uppercase tracking-wide text-ink-muted">
            <tr>
              <th class="px-3 py-2.5">{{ t('ai.colInclude') }}</th>
              <th class="px-3 py-2.5">{{ t('ai.colRaw') }}</th>
              <th class="px-3 py-2.5">{{ t('ai.colMatch') }}</th>
              <th class="px-3 py-2.5">{{ t('ai.colCatalog') }}</th>
              <th class="px-3 py-2.5">{{ t('common.qty') }}</th>
              <th class="px-3 py-2.5">{{ t('ai.colUnitCost', { symbol: currencySymbol }) }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-[var(--border-hairline)]">
            <tr v-for="(row, idx) in rows" :key="`${row.rawName}-${idx}`">
              <td class="px-3 py-2.5">
                <input
                  type="checkbox"
                  :checked="row.include"
                  class="h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)]"
                  @change="
                    updateRow(idx, {
                      include: ($event.target as HTMLInputElement).checked,
                    })
                  "
                />
              </td>
              <td class="px-3 py-2.5 font-medium text-ink-primary">{{ row.rawName }}</td>
              <td class="px-3 py-2.5">
                <span
                  class="inline-flex rounded px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                  :class="matchBadge(row).className"
                >
                  {{ matchBadge(row).label }} ({{ Math.round(row.confidence * 100) }}%)
                </span>
              </td>
              <td class="px-3 py-2.5">
                <select
                  :value="row.productId"
                  class="w-full min-w-[180px] rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  @change="
                    (e) => {
                      const val = (e.target as HTMLSelectElement).value;
                      const prod = products.find((p) => p.id === val);
                      updateRow(idx, {
                        productId: val,
                        include: Boolean(val),
                        unit: prod?.unit ?? row.unit,
                      });
                    }
                  "
                >
                  <option value="">{{ t('ai.selectProduct') }}</option>
                  <option v-for="p in products" :key="p.id" :value="p.id">
                    {{ p.name }} ({{ p.unit }})
                  </option>
                </select>
              </td>
              <td class="px-3 py-2.5">
                <input
                  type="text"
                  :value="row.qtyInput"
                  class="w-20 rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs font-bold font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  @input="
                    updateRow(idx, {
                      qtyInput: ($event.target as HTMLInputElement).value,
                    })
                  "
                />
              </td>
              <td class="px-3 py-2.5">
                <input
                  type="text"
                  :value="row.unitCostInput"
                  class="w-24 rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs font-bold font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  @input="
                    updateRow(idx, {
                      unitCostInput: ($event.target as HTMLInputElement).value,
                    })
                  "
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <button
          type="button"
          class="rounded-lg border border-border-strong bg-surface-card px-4 py-2.5 text-sm font-semibold text-ink-secondary hover:text-ink-primary"
          @click="
            draft = null;
            rows = [];
          "
        >
          {{ t('ai.discardBtn') }}
        </button>
        <button
          type="button"
          :disabled="committing"
          class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
          @click="void handleCommit()"
        >
          <CheckCircle2 class="h-4 w-4" />
          {{ committing ? t('ai.committing') : t('ai.commitBtn') }}
        </button>
      </div>
    </section>
  </div>
</template>
