import { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { useStoreSettings } from '../lib/settings';
import type { TranslationKey } from '../lib/i18n';

interface CsvImportModalProps {
  service: MercadinService;
  existingProducts: Product[];
  onClose: () => void;
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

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

export function CsvImportModal({
  service,
  existingProducts,
  onClose,
  onDataChanged,
  onNotify,
}: CsvImportModalProps) {
  const { formatMoney, t, language } = useStoreSettings();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<WizardStep>('upload');
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [preset, setPreset] = useState<CsvPreset>('generic');
  const [mapping, setMapping] = useState<CsvColumnMapping>({});
  const [showMapping, setShowMapping] = useState(false);
  const [policy, setPolicy] = useState<BulkImportConflictPolicy>('upsert');
  const [busy, setBusy] = useState(false);
  const [importResult, setImportResult] = useState<BulkImportProductsResult | null>(null);

  const existingRefs = useMemo(
    () =>
      existingProducts.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        ean: p.ean,
      })),
    [existingProducts],
  );

  const preview = useMemo(() => {
    if (!parsed) return [];
    return buildImportPreview(parsed, {
      preset,
      mapping,
      existingProducts: existingRefs,
    });
  }, [parsed, preset, mapping, existingRefs]);

  const stats = useMemo(() => {
    let newCount = 0;
    let updateCount = 0;
    let errorCount = 0;
    for (const item of preview) {
      if (item.status === 'new') newCount++;
      else if (item.status === 'update') updateCount++;
      else errorCount++;
    }
    const skippedByPolicy =
      policy === 'skip' ? updateCount : policy === 'update' ? newCount : 0;
    const actionableCount =
      policy === 'upsert'
        ? newCount + updateCount
        : policy === 'skip'
          ? newCount
          : updateCount;
    return { newCount, updateCount, errorCount, skippedByPolicy, actionableCount };
  }, [preview, policy]);

  const presetLabel = (p: CsvPreset) => {
    if (p === 'shopify') return t('csv.presetShopify');
    if (p === 'mercadin') return t('csv.presetMercadin');
    return t('csv.presetGeneric');
  };

  const presetBadgeClass = (p: CsvPreset) => {
    if (p === 'shopify') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (p === 'mercadin') return 'bg-brand-50 text-brand-700 border-brand-200';
    return 'bg-stone-100 text-stone-700 border-[#E5E3DC]';
  };

  const processFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv')) {
      onNotify(t('csv.invalidFileType'), 'error');
      return;
    }
    try {
      const text = await file.text();
      const result = parseCsvText(text);
      if (result.headers.length === 0 || result.rows.length === 0) {
        onNotify(t('csv.emptyCsv'), 'warning');
        return;
      }
      const detected = detectCsvPreset(result.headers);
      setFileName(file.name);
      setParsed(result);
      setPreset(detected.preset);
      setMapping(detected.mapping);
      setShowMapping(detected.preset === 'generic');
      setPolicy('upsert');
      setImportResult(null);
      setStep('review');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : t('csv.invalidFileType'), 'error');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = generateMercadinCsvTemplate(language);
    const name = language === 'en' ? 'mercadin-template.csv' : 'mercadin-modelo.csv';
    triggerCsvDownload(name, csv);
    onNotify(t('csv.templateDownloaded'), 'success');
  };

  const handleMappingChange = (field: CsvCanonicalField, header: string) => {
    setMapping((prev) => ({
      ...prev,
      [field]: header || null,
    }));
  };

  const handleReset = () => {
    setStep('upload');
    setFileName('');
    setParsed(null);
    setMapping({});
    setImportResult(null);
    setShowMapping(false);
  };

  const handleCommit = async () => {
    const validRows = preview
      .filter((item) => item.status !== 'error' && item.data)
      .map((item) => item.data!);

    if (validRows.length === 0 || stats.actionableCount === 0) {
      onNotify(t('csv.noValidRows'), 'warning');
      return;
    }

    setBusy(true);
    try {
      const result = await service.bulkImportProducts({
        rows: validRows,
        conflictPolicy: policy,
        reason: t('csv.ledgerReason', { preset: presetLabel(preset) }),
      });
      setImportResult(result);
      setStep('done');
      await onDataChanged();
      onNotify(
        t('csv.toastDone', {
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
        }),
        result.errors.length > 0 ? 'warning' : 'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      data-testid="csv-import-modal"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#E5E3DC] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E3DC] px-6 py-4 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-brand-600" />
              <h3 className="text-lg font-bold text-[#181816]">{t('csv.modalTitle')}</h3>
            </div>
            <p className="text-xs text-stone-500">{t('csv.modalSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="flex items-center gap-2 border-b border-[#E5E3DC] bg-[#F6F5F1] px-6 py-2.5 text-xs font-semibold shrink-0">
          {(['upload', 'review', 'done'] as const).map((s, idx) => {
            const label =
              s === 'upload'
                ? t('csv.stepUpload')
                : s === 'review'
                  ? t('csv.stepReview')
                  : t('csv.stepDone');
            const isActive = step === s;
            const isPassed =
              (s === 'upload' && step !== 'upload') || (s === 'review' && step === 'done');
            return (
              <div key={s} className="flex items-center gap-2">
                {idx > 0 && <span className="text-stone-300">/</span>}
                <span
                  className={
                    isActive
                      ? 'text-[#181816] font-bold'
                      : isPassed
                        ? 'text-brand-700'
                        : 'text-stone-400'
                  }
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 'upload' && (
            <div className="space-y-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition ${
                  dragging
                    ? 'border-brand-600 bg-brand-50/40'
                    : 'border-[#E5E3DC] bg-[#F6F5F1]/60 hover:border-stone-400'
                }`}
                data-testid="csv-dropzone"
              >
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-[#E5E3DC] bg-white text-brand-600">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="text-sm font-bold text-[#181816]">{t('csv.dropTitle')}</p>
                <p className="mt-1 text-xs text-stone-500">{t('csv.dropHint')}</p>
                <span className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700">
                  {t('csv.selectFileBtn')}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                  data-testid="csv-file-input"
                />
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
                <div className="flex flex-1 items-start gap-2.5 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-3.5 text-xs text-stone-600">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <div>
                    <p className="font-bold text-[#181816]">{t('csv.shopifyNoteTitle')}</p>
                    <p className="mt-0.5 leading-relaxed">{t('csv.shopifyNoteBody')}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 text-xs font-bold text-[#181816] hover:border-stone-400 hover:bg-[#F6F5F1] transition"
                  data-testid="csv-download-template-btn"
                >
                  <Download className="h-4 w-4 text-brand-600" />
                  {t('csv.downloadTemplateBtn')}
                </button>
              </div>
            </div>
          )}

          {step === 'review' && parsed && (
            <div className="space-y-4">
              {/* Top Meta & Preset */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${presetBadgeClass(preset)}`}
                    data-testid="csv-preset-badge"
                  >
                    {t('csv.presetLabel')} {presetLabel(preset)}
                  </span>
                  <span className="font-mono text-xs text-stone-500">
                    {t('csv.fileMeta', {
                      name: fileName,
                      rows: parsed.rows.length,
                      delimiter: parsed.delimiter,
                    })}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMapping((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400"
                    data-testid="csv-toggle-mapping-btn"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {t('csv.toggleMapping')} ({showMapping ? t('csv.mappingHide') : t('csv.mappingShow')})
                    {showMapping ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="rounded-lg border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 hover:border-stone-400 hover:text-[#181816]"
                  >
                    {t('csv.changeFile')}
                  </button>
                </div>
              </div>

              {/* Collapsible Column Mapping */}
              {showMapping && (
                <div
                  className="grid grid-cols-2 gap-3 rounded-lg border border-[#E5E3DC] bg-white p-4 sm:grid-cols-3 lg:grid-cols-5"
                  data-testid="csv-mapping-panel"
                >
                  {MAPPING_FIELDS.map(({ key, labelKey }) => (
                    <div key={key}>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-500">
                        {t(labelKey)}
                      </label>
                      <select
                        value={mapping[key] ?? ''}
                        onChange={(e) => handleMappingChange(key, e.target.value)}
                        className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-[#181816] focus:border-brand-600 focus:outline-none"
                      >
                        <option value="">{t('csv.fieldNone')}</option>
                        {parsed.headers.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {/* Conflict Policy & Summary Counters */}
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wide text-stone-500">
                    {t('csv.policyLabel')}
                  </span>
                  <div className="inline-flex flex-wrap rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-1 gap-1">
                    {([
                      { id: 'upsert', label: t('csv.policyUpsertShort'), title: t('csv.policyUpsert') },
                      { id: 'skip', label: t('csv.policySkipShort'), title: t('csv.policySkip') },
                      { id: 'update', label: t('csv.policyUpdateShort'), title: t('csv.policyUpdate') },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.title}
                        onClick={() => setPolicy(opt.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                          policy === opt.id
                            ? 'bg-[#161614] text-white'
                            : 'text-stone-600 hover:bg-white'
                        }`}
                        data-testid={`csv-policy-${opt.id}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs">
                    <span className="font-semibold text-emerald-700">{t('csv.summaryNew')}: </span>
                    <span className="font-mono font-bold tabular-nums text-emerald-900">
                      {stats.newCount}
                    </span>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs">
                    <span className="font-semibold text-amber-800">{t('csv.summaryUpdate')}: </span>
                    <span className="font-mono font-bold tabular-nums text-amber-950">
                      {stats.updateCount}
                    </span>
                  </div>
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs">
                    <span className="font-semibold text-red-700">{t('csv.summaryErrors')}: </span>
                    <span className="font-mono font-bold tabular-nums text-red-900">
                      {stats.errorCount}
                    </span>
                  </div>
                  {stats.skippedByPolicy > 0 && (
                    <span className="text-[11px] font-medium text-stone-500">
                      ({t('csv.summarySkippedPolicy', { count: stats.skippedByPolicy })})
                    </span>
                  )}
                </div>
              </div>

              {/* Scrollable Preview Table */}
              <div className="overflow-hidden rounded-lg border border-[#E5E3DC] bg-white">
                <div className="max-h-[340px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-[#E5E3DC] bg-[#F6F5F1] text-[11px] font-bold uppercase tracking-wide text-stone-500">
                      <tr>
                        <th className="px-3 py-2.5 text-right">{t('csv.colRow')}</th>
                        <th className="px-3 py-2.5">{t('csv.colName')}</th>
                        <th className="px-3 py-2.5">{t('csv.colSku')}</th>
                        <th className="px-3 py-2.5">{t('csv.colEan')}</th>
                        <th className="px-3 py-2.5 text-right">{t('csv.colPrice')}</th>
                        <th className="px-3 py-2.5 text-right">{t('csv.colCost')}</th>
                        <th className="px-3 py-2.5 text-right">{t('csv.colStock')}</th>
                        <th className="px-3 py-2.5">{t('csv.colUnit')}</th>
                        <th className="px-3 py-2.5">{t('csv.colStatus')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {preview.map((item) => {
                        const willSkip =
                          (policy === 'skip' && item.status === 'update') ||
                          (policy === 'update' && item.status === 'new');
                        const rowData = item.data;
                        return (
                          <tr
                            key={item.rowIndex}
                            className={
                              item.status === 'error'
                                ? 'bg-red-50/40'
                                : willSkip
                                  ? 'opacity-50'
                                  : 'hover:bg-[#F6F5F1]/60'
                            }
                          >
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-stone-400">
                              {item.rowIndex}
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#181816]">
                              {rowData?.name ?? '—'}
                              {item.error && (
                                <div className="mt-0.5 text-[11px] font-medium text-red-700">
                                  {item.error}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-stone-600">
                              {rowData?.sku ?? '—'}
                            </td>
                            <td className="px-3 py-2 font-mono text-stone-500">
                              {rowData?.ean ?? '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#181816]">
                              {rowData ? formatMoney(rowData.priceCents) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-stone-600">
                              {rowData?.costCents !== undefined
                                ? formatMoney(rowData.costCents)
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-stone-700">
                              {rowData?.stockMilli !== undefined
                                ? formatQtyMilli(rowData.stockMilli, rowData.unit ?? 'un')
                                : '—'}
                            </td>
                            <td className="px-3 py-2 uppercase font-semibold text-stone-500">
                              {rowData?.unit ?? '—'}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {item.status === 'error' ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                                  <AlertCircle className="h-3 w-3" />
                                  {t('csv.statusError')}
                                </span>
                              ) : willSkip ? (
                                <span className="inline-flex rounded-full border border-[#E5E3DC] bg-stone-100 px-2 py-0.5 text-[11px] font-bold text-stone-500">
                                  {t('csv.statusWillSkip')}
                                </span>
                              ) : item.status === 'new' ? (
                                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                                  {t('csv.statusNew')}
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                  {t('csv.statusUpdate')}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === 'done' && importResult && (
            <div className="mx-auto max-w-xl space-y-5 py-4" data-testid="csv-import-result">
              <div className="flex flex-col items-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h4 className="text-lg font-bold text-[#181816]">{t('csv.resultTitle')}</h4>
                <p className="mt-1 text-xs text-stone-500">{fileName}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-center">
                  <div className="font-mono text-2xl font-bold tabular-nums text-emerald-800">
                    {importResult.created}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                    {t('csv.resultCreated')}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-center">
                  <div className="font-mono text-2xl font-bold tabular-nums text-amber-900">
                    {importResult.updated}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">
                    {t('csv.resultUpdated')}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-3 text-center">
                  <div className="font-mono text-2xl font-bold tabular-nums text-stone-700">
                    {importResult.skipped}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                    {t('csv.resultSkipped')}
                  </div>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-center">
                  <div className="font-mono text-2xl font-bold tabular-nums text-red-800">
                    {importResult.errors.length}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-red-700">
                    {t('csv.resultErrors')}
                  </div>
                </div>
              </div>

              {importResult.errors.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50/60 p-3.5 text-xs text-red-900">
                  <ul className="space-y-1">
                    {importResult.errors.map((err, idx) => (
                      <li key={idx} className="font-mono">
                        #{err.rowIndex + 1}: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E3DC] bg-white px-6 py-3.5 shrink-0">
          {step === 'upload' && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
            >
              {t('common.cancel')}
            </button>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || stats.actionableCount === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="csv-commit-btn"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy
                  ? t('csv.committing')
                  : t('csv.commitBtn', { count: stats.actionableCount })}
              </button>
            </>
          )}

          {step === 'done' && (
            <>
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
              >
                {t('csv.importMoreBtn')}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700"
                data-testid="csv-done-btn"
              >
                {t('csv.doneBtn')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
