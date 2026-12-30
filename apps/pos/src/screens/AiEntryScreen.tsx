import { useEffect, useState } from 'react';
import {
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
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { centsToInputValue, parseBRLToCents, parseQtyToMilli } from '../lib/money';
import { buildSimulatedAiDraft } from '../lib/simulation';
import { useStoreSettings } from '../lib/settings';

const API_KEY_STORAGE = 'mercadin_gemini_api_key';
const OLLAMA_URL_STORAGE = 'mercadin_ollama_base_url';
const OLLAMA_MODEL_STORAGE = 'mercadin_ollama_model';
const AI_PROVIDER_STORAGE = 'mercadin_ai_provider';

interface AiEntryScreenProps {
  service: MercadinService;
  products: Product[];
  incomingDraft?: StockEntryDraft | null;
  onIncomingDraftConsumed?: () => void;
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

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
        : item.matchedProduct?.costCents ?? 0);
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

export function AiEntryScreen({
  service,
  products,
  incomingDraft,
  onIncomingDraftConsumed,
  onDataChanged,
  onNotify,
}: AiEntryScreenProps) {
  const { currencySymbol, t, language } = useStoreSettings();
  const { can } = useAuth();
  const canUseAi = can('ai.entry');

  const [provider, setProvider] = useState<AiProvider>(() => {
    try {
      const saved = window.localStorage.getItem(AI_PROVIDER_STORAGE);
      return saved === 'ollama' ? 'ollama' : 'gemini';
    } catch {
      return 'gemini';
    }
  });

  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem(API_KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  });
  const [showKey, setShowKey] = useState(false);

  const [ollamaUrl, setOllamaUrl] = useState<string>(() => {
    try {
      return window.localStorage.getItem(OLLAMA_URL_STORAGE) ?? DEFAULT_OLLAMA_BASE_URL;
    } catch {
      return DEFAULT_OLLAMA_BASE_URL;
    }
  });
  const [ollamaModel, setOllamaModel] = useState<string>(() => {
    try {
      return window.localStorage.getItem(OLLAMA_MODEL_STORAGE) ?? DEFAULT_OLLAMA_MODEL;
    } catch {
      return DEFAULT_OLLAMA_MODEL;
    }
  });
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<string | null>(null);
  const [testingOllama, setTestingOllama] = useState(false);

  const [inputMode, setInputMode] = useState<'text' | 'image'>('text');
  const [rawText, setRawText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<StockEntryDraft | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if (incomingDraft) {
      setDraft(incomingDraft);
      setRows(draftToRows(incomingDraft));
      onIncomingDraftConsumed?.();
    }
  }, [incomingDraft, onIncomingDraftConsumed]);

  const hasGeminiKey = apiKey.trim().length > 0;
  const canExtract = provider === 'ollama' ? ollamaUrl.trim().length > 0 : hasGeminiKey;

  const handleSelectProvider = (next: AiProvider) => {
    setProvider(next);
    setError(null);
    try {
      window.localStorage.setItem(AI_PROVIDER_STORAGE, next);
    } catch {
      // ignore
    }
  };

  const handleSaveKey = (val: string) => {
    setApiKey(val);
    try {
      if (val.trim()) window.localStorage.setItem(API_KEY_STORAGE, val.trim());
      else window.localStorage.removeItem(API_KEY_STORAGE);
    } catch {
      // ignore
    }
  };

  const handleSaveOllamaUrl = (val: string) => {
    setOllamaUrl(val);
    try {
      window.localStorage.setItem(OLLAMA_URL_STORAGE, val.trim());
    } catch {
      // ignore
    }
  };

  const handleSaveOllamaModel = (val: string) => {
    setOllamaModel(val);
    try {
      window.localStorage.setItem(OLLAMA_MODEL_STORAGE, val.trim());
    } catch {
      // ignore
    }
  };

  const handleTestOllama = async () => {
    setTestingOllama(true);
    setOllamaStatus(null);
    try {
      const res = await checkOllamaConnection({ baseUrl: ollamaUrl.trim() });
      if (res.ok) {
        setOllamaModels(res.models);
        if (res.models.length > 0 && !res.models.includes(ollamaModel)) {
          handleSaveOllamaModel(res.models[0]);
        }
        setOllamaStatus(
          language === 'en'
            ? `Connected! ${res.models.length} model(s) found.`
            : `Conectado! ${res.models.length} modelo(s) encontrado(s).`,
        );
      } else {
        setOllamaModels([]);
        setOllamaStatus(
          language === 'en'
            ? `Connection failed: ${res.error ?? 'check URL and OLLAMA_ORIGINS=*'}`
            : `Falha ao conectar: ${res.error ?? 'verifique URL e OLLAMA_ORIGINS=*'}`,
        );
      }
    } finally {
      setTestingOllama(false);
    }
  };

  const handleLoadDemoDraft = () => {
    const demo = buildSimulatedAiDraft(products);
    setDraft(demo);
    setRows(draftToRows(demo));
    setError(null);
    onNotify(t('ai.loadDemoBtn'), 'success');
  };

  const handleExtract = async () => {
    if (!canExtract) return;
    setError(null);
    setLoading(true);
    try {
      const input =
        inputMode === 'text'
          ? { kind: 'text' as const, text: rawText.trim() }
          : await (async () => {
              if (!selectedFile) throw new Error('Select a receipt image.');
              const { base64, mimeType } = await readFileAsBase64(selectedFile);
              return { kind: 'image' as const, imageBase64: base64, mimeType };
            })();

      if (input.kind === 'text' && !input.text) {
        setLoading(false);
        return;
      }

      const result =
        provider === 'ollama'
          ? await createStockEntryDraft({
              provider: 'ollama',
              baseUrl: ollamaUrl.trim(),
              model: ollamaModel.trim() || DEFAULT_OLLAMA_MODEL,
              input,
              catalogProducts: products,
            })
          : await createStockEntryDraft({
              provider: 'gemini',
              apiKey: apiKey.trim(),
              input,
              catalogProducts: products,
            });

      setDraft(result);
      setRows(draftToRows(result));
      onNotify(t('ai.reviewTitle', { count: result.items.length }), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  const updateRow = (index: number, patch: Partial<ReviewRow>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const handleCommit = async () => {
    if (!canUseAi) return;
    const selected = rows.filter((r) => r.include && r.productId);
    if (selected.length === 0) return;

    setCommitting(true);
    try {
      for (const row of selected) {
        const qtyMilli = parseQtyToMilli(row.qtyInput);
        const unitCostCents = parseBRLToCents(row.unitCostInput) ?? 0;
        if (!qtyMilli || qtyMilli <= 0) continue;

        await service.recordStockEntry({
          productId: row.productId,
          qtyMilli,
          unitCostCents,
          reason: `AI entry${draft?.supplierName ? ` (${draft.supplierName})` : ''}`,
        });
      }

      await onDataChanged();
      setDraft(null);
      setRows([]);
      setRawText('');
      setSelectedFile(null);
      onNotify(t('ai.commitBtn'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setCommitting(false);
    }
  };

  if (!canUseAi) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-[#E5E3DC] bg-white p-8 text-center space-y-2">
        <ShieldAlert className="mx-auto h-7 w-7 text-stone-400" />
        <h2 className="text-base font-semibold text-[#181816]">{t('auth.noPermissionTitle')}</h2>
        <p className="text-sm text-stone-500">{t('auth.noPermissionHint')}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      {/* Header & Provider Card */}
      <section className="rounded-lg border border-[#E5E3DC] bg-white p-5  space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#161614] text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#181816]">{t('ai.title')}</h2>
              <p className="text-sm text-stone-500">{t('ai.subtitle')}</p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 border border-[#E5E3DC] px-3 py-1 text-xs font-bold text-stone-700">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-600" />
            {t('ai.humanReviewBadge')}
          </span>
        </div>

        {/* Provider Selector */}
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1 max-w-md">
          <button
            type="button"
            onClick={() => handleSelectProvider('gemini')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold transition ${
              provider === 'gemini' ? 'bg-white text-[#181816] ' : 'text-stone-600'
            }`}
            data-testid="ai-provider-gemini"
          >
            <Sparkles className="h-4 w-4" />
            {t('ai.providerGemini')}
          </button>
          <button
            type="button"
            onClick={() => handleSelectProvider('ollama')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold transition ${
              provider === 'ollama' ? 'bg-white text-[#181816] ' : 'text-stone-600'
            }`}
            data-testid="ai-provider-ollama"
          >
            <Cpu className="h-4 w-4" />
            {t('ai.providerOllama')}
          </button>
        </div>

        {provider === 'gemini' ? (
          <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-4 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-stone-700">
              <KeyRound className="h-3.5 w-3.5" />
              {t('ai.geminiKeyLabel')}
            </label>
            <div className="flex gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => handleSaveKey(e.target.value)}
                placeholder="AIzaSy..."
                className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-mono focus:border-brand-500 focus:outline-none"
                data-testid="ai-api-key-input"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-stone-600 hover:bg-stone-100"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('ai.ollamaUrlLabel')}
                </label>
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => handleSaveOllamaUrl(e.target.value)}
                  placeholder="http://localhost:11434"
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-mono focus:border-brand-500 focus:outline-none"
                  data-testid="ai-ollama-url-input"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  {t('ai.ollamaModelLabel')}
                </label>
                {ollamaModels.length > 0 ? (
                  <select
                    value={ollamaModel}
                    onChange={(e) => handleSaveOllamaModel(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-mono focus:border-brand-500 focus:outline-none"
                  >
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => handleSaveOllamaModel(e.target.value)}
                    placeholder="llama3.2"
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-mono focus:border-brand-500 focus:outline-none"
                    data-testid="ai-ollama-model-input"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={testingOllama}
                onClick={handleTestOllama}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                data-testid="ai-ollama-test-btn"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testingOllama ? 'animate-spin' : ''}`} />
                {t('ai.ollamaTestBtn')}
              </button>
              <span className="text-[11px] text-stone-500">
                {t('ai.ollamaCorsTip')}{' '}
                <code className="rounded bg-stone-200 px-1">OLLAMA_ORIGINS=*</code>
              </span>
            </div>

            {ollamaStatus && (
              <p className="text-xs font-semibold text-stone-700" data-testid="ai-ollama-status">
                {ollamaStatus}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Graceful Offline Fallback when Gemini has no API key */}
      {provider === 'gemini' && !hasGeminiKey ? (
        <section
          className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center space-y-3"
          data-testid="ai-no-key-fallback"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-600">
            <WifiOff className="h-6 w-6" />
          </div>
          <h3 className="text-lg font-bold text-[#181816]">{t('ai.offlineTitle')}</h3>
          <p className="mx-auto max-w-md text-sm text-stone-600">{t('ai.offlineBody')}</p>
          <div className="pt-1">
            <button
              type="button"
              onClick={handleLoadDemoDraft}
              className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-stone-800 hover:border-brand-400 hover:bg-[#F6F5F1]"
              data-testid="ai-load-demo-draft-btn"
            >
              <Sparkles className="h-4 w-4 text-brand-600" />
              {t('ai.loadDemoBtn')}
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-lg border border-[#E5E3DC] bg-white p-5  space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => setInputMode('text')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold transition ${
                  inputMode === 'text' ? 'bg-white text-[#181816] ' : 'text-stone-600'
                }`}
              >
                <FileText className="h-4 w-4" />
                {t('ai.modeText')}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('image')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold transition ${
                  inputMode === 'image' ? 'bg-white text-[#181816] ' : 'text-stone-600'
                }`}
              >
                <ImageIcon className="h-4 w-4" />
                {t('ai.modeImage')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleLoadDemoDraft}
              className="text-xs font-bold text-brand-700 hover:underline"
              data-testid="ai-load-demo-draft-btn"
            >
              {t('ai.loadDemoBtn')}
            </button>
          </div>

          {inputMode === 'text' ? (
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={t('ai.textPlaceholder')}
              className="w-full rounded-lg border border-stone-300 px-3.5 py-3 text-sm focus:border-brand-500 focus:outline-none"
              data-testid="ai-text-input"
            />
          ) : (
            <div className="rounded-lg border-2 border-dashed border-stone-300 bg-[#F6F5F1] p-6 text-center">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="text-sm text-stone-600"
              />
              {selectedFile && (
                <p className="mt-2 text-xs font-semibold text-brand-700">
                  {t('ai.selectedFile', { name: selectedFile.name })}
                </p>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleExtract}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-bold text-white  hover:bg-brand-700 disabled:opacity-50"
            data-testid="ai-extract-btn"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? t('ai.extracting') : t('ai.extractBtn')}
          </button>
        </section>
      )}

      {/* Mandatory Human Review Table */}
      {draft && rows.length > 0 && (
        <section
          className="rounded-lg border border-[#E5E3DC] bg-white p-5  space-y-4"
          data-testid="ai-review-section"
        >
          <div>
            <h3 className="text-lg font-bold text-[#181816]">
              {t('ai.reviewTitle', { count: rows.length })}
            </h3>
            {draft.supplierName && (
              <p className="text-xs text-stone-500">
                {t('ai.supplierDetected', { name: draft.supplierName })}
              </p>
            )}
            {draft.rawNotes && (
              <p className="text-xs text-stone-600 mt-0.5">{draft.rawNotes}</p>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F5F1] border-b border-[#E5E3DC] text-xs font-bold uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-3 py-2.5">{t('ai.colInclude')}</th>
                  <th className="px-3 py-2.5">{t('ai.colRaw')}</th>
                  <th className="px-3 py-2.5">{t('ai.colMatch')}</th>
                  <th className="px-3 py-2.5">{t('ai.colCatalog')}</th>
                  <th className="px-3 py-2.5">{t('common.qty')}</th>
                  <th className="px-3 py-2.5">{t('ai.colUnitCost', { symbol: currencySymbol })}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row, idx) => {
                  const badge =
                    row.matchReason === 'ean_exact'
                      ? { label: t('ai.matchEan'), className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' }
                      : row.matchReason === 'name_fuzzy'
                        ? { label: t('ai.matchFuzzy'), className: 'bg-amber-50 text-amber-800 border border-amber-200' }
                        : { label: t('ai.matchNone'), className: 'bg-red-50 text-red-700 border border-red-200' };
                  return (
                    <tr key={`${row.rawName}-${idx}`}>
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={row.include}
                          onChange={(e) => updateRow(idx, { include: e.target.checked })}
                          className="h-4 w-4 rounded border-stone-300 text-brand-600"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-medium text-stone-800">{row.rawName}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${badge.className}`}
                        >
                          {badge.label} ({Math.round(row.confidence * 100)}%)
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <select
                          value={row.productId}
                          onChange={(e) => {
                            const prod = products.find((p) => p.id === e.target.value);
                            updateRow(idx, {
                              productId: e.target.value,
                              include: Boolean(e.target.value),
                              unit: prod?.unit ?? row.unit,
                            });
                          }}
                          className="w-full min-w-[180px] rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
                        >
                          <option value="">{t('ai.selectProduct')}</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.unit})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          value={row.qtyInput}
                          onChange={(e) => updateRow(idx, { qtyInput: e.target.value })}
                          className="w-20 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          value={row.unitCostInput}
                          onChange={(e) => updateRow(idx, { unitCostInput: e.target.value })}
                          className="w-24 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-bold font-mono tabular-nums"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setRows([]);
              }}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700"
            >
              {t('ai.discardBtn')}
            </button>
            <button
              type="button"
              disabled={committing}
              onClick={handleCommit}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-bold text-white  hover:bg-brand-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {committing ? t('ai.committing') : t('ai.commitBtn')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
