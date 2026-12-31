import { useEffect, useMemo, useState } from 'react';
import {
  calculateLineTaxCents,
  calculateWeightedAverageCostCents,
  convertPackageToMilli,
  exportProductsToCsv,
  formatQtyMilli,
  formatTaxRateBps,
  type MercadinService,
  type Product,
  type ProductUnit,
  type StockLedgerEntry,
  type StockMovementType,
} from '@mercadin/core';
import {
  ArrowDownToLine,
  BookOpen,
  Camera,
  Download,
  Edit3,
  ImagePlus,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CsvImportModal } from '../components/CsvImportModal';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { useAuth } from '../lib/auth';
import {
  bpsToTaxInputValue,
  centsToInputValue,
  formatDateTimeBR,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
  parseTaxPercentToBps,
} from '../lib/money';
import { resizeImageFileToDataUrl } from '../lib/image';
import { useStoreSettings } from '../lib/settings';

interface ProductsStockScreenProps {
  service: MercadinService;
  products: Product[];
  refreshTick: number;
  initialSubTab?: 'catalog' | 'ledger';
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function ProductsStockScreen({
  service,
  products,
  refreshTick,
  initialSubTab,
  onDataChanged,
  onNotify,
}: ProductsStockScreenProps) {
  const { formatMoney, currencySymbol, t, language } = useStoreSettings();
  const { can } = useAuth();
  const canViewCost = can('products.view_cost');
  const canManageProducts = can('products.manage');
  const canStockEntry = can('stock.entry');
  const canStockAdjust = can('stock.adjust');
  const locale = language === 'en' ? 'en-US' : 'pt-BR';
  const [subTab, setSubTab] = useState<'catalog' | 'ledger'>(initialSubTab ?? 'catalog');
  const [ledger, setLedger] = useState<StockLedgerEntry[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showCsvImport, setShowCsvImport] = useState(false);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Product Form Modal
  const [productModal, setProductModal] = useState<{ open: boolean; editing: Product | null }>({
    open: false,
    editing: null,
  });
  const [pName, setPName] = useState('');
  const [pUnit, setPUnit] = useState<ProductUnit>('un');
  const [pPrice, setPPrice] = useState('');
  const [pCost, setPCost] = useState('');
  const [pSku, setPSku] = useState('');
  const [pEan, setPEan] = useState('');
  const [showEanCamera, setShowEanCamera] = useState(false);
  const [pMinStock, setPMinStock] = useState('0');
  const [pFav, setPFav] = useState(true);
  const [pImageUrl, setPImageUrl] = useState<string | null>(null);
  const [pIsTaxable, setPIsTaxable] = useState(false);
  const [pTaxRate, setPTaxRate] = useState('');

  // Stock Entry Modal
  const [entryProduct, setEntryProduct] = useState<Product | null>(null);
  const [usePackageMode, setUsePackageMode] = useState(true);
  const [pkgCount, setPkgCount] = useState('1');
  const [unitsPerPkg, setUnitsPerPkg] = useState('12');
  const [directQty, setDirectQty] = useState('1');
  const [costMode, setCostMode] = useState<'unit' | 'total'>('unit');
  const [costInput, setCostInput] = useState('');
  const [entryReason, setEntryReason] = useState('');

  // Adjustment Modal
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [busy, setBusy] = useState(false);

  const movementMeta: Record<StockMovementType, { label: string; className: string }> = {
    entrada_compra: { label: t('stock.movementIn'), className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
    saida_venda: { label: t('stock.movementSale'), className: 'bg-stone-100 text-stone-700 border border-[#E5E3DC]' },
    ajuste_manual: { label: t('stock.movementAdjust'), className: 'bg-amber-50 text-amber-800 border border-amber-200' },
    estorno: { label: t('stock.movementVoid'), className: 'bg-violet-50 text-violet-700 border border-violet-200' },
  };

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.ean && p.ean.toLowerCase().includes(q)),
    );
  }, [products, catalogSearch]);

  const handleExportCsv = () => {
    if (!canViewCost) return;
    const delimiter = language === 'en' ? ',' : ';';
    const csv = exportProductsToCsv(products, delimiter);
    const datePart = new Date().toISOString().slice(0, 10);
    const filename =
      language === 'en'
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
    onNotify(t('stock.exportedToast', { count: products.length }), 'success');
  };

  useEffect(() => {
    if (subTab === 'ledger') {
      service.listStockLedger({ limit: 150 }).then(setLedger);
    }
  }, [subTab, refreshTick, service]);

  const openCreateModal = () => {
    setProductModal({ open: true, editing: null });
    setPName('');
    setPUnit('un');
    setPPrice('');
    setPCost('');
    setPSku('');
    setPEan('');
    setPMinStock('5');
    setPFav(true);
    setPImageUrl(null);
    setPIsTaxable(false);
    setPTaxRate('');
  };

  const openEditModal = (product: Product) => {
    setProductModal({ open: true, editing: product });
    setPName(product.name);
    setPUnit(product.unit);
    setPPrice(centsToInputValue(product.priceCents));
    setPCost(centsToInputValue(product.costCents));
    setPSku(product.sku ?? '');
    setPEan(product.ean ?? '');
    setPMinStock(milliToInputValue(product.minStockMilli));
    setPFav(product.isFavorite);
    setPImageUrl(product.imageUrl ?? null);
    setPIsTaxable(Boolean(product.isTaxable));
    setPTaxRate(product.taxRateBps > 0 ? bpsToTaxInputValue(product.taxRateBps) : '');
  };

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compact = await resizeImageFileToDataUrl(file, { maxDimension: 256, quality: 0.78 });
      setPImageUrl(compact);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    }
    e.target.value = '';
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceCents = parseBRLToCents(pPrice);
    const costCents = parseBRLToCents(pCost) ?? 0;
    const minStockMilli = parseQtyToMilli(pMinStock) ?? 0;
    if (!pName.trim() || priceCents === null) return;

    let taxRateBps = 0;
    if (pIsTaxable) {
      const parsedTax = parseTaxPercentToBps(pTaxRate);
      if (parsedTax === null || parsedTax <= 0) {
        onNotify(t('stock.taxRateInvalidError'), 'warning');
        return;
      }
      taxRateBps = parsedTax;
    }

    setBusy(true);
    try {
      if (productModal.editing) {
        await service.updateProduct(productModal.editing.id, {
          name: pName.trim(),
          unit: pUnit,
          priceCents,
          costCents,
          sku: pSku.trim() || null,
          ean: pEan.trim() || null,
          minStockMilli,
          isFavorite: pFav,
          imageUrl: pImageUrl,
          isTaxable: pIsTaxable,
          taxRateBps,
        });
      } else {
        await service.createProduct({
          name: pName.trim(),
          unit: pUnit,
          priceCents,
          costCents,
          sku: pSku.trim() || null,
          ean: pEan.trim() || null,
          minStockMilli,
          isFavorite: pFav,
          imageUrl: pImageUrl,
          isTaxable: pIsTaxable,
          taxRateBps,
        });
      }
      setProductModal({ open: false, editing: null });
      await onDataChanged();
      onNotify(t('common.save'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!window.confirm(t('stock.deleteConfirm', { name: product.name }))) return;
    try {
      await service.softDeleteProduct(product.id);
      await onDataChanged();
      onNotify(t('common.remove'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const openEntryModal = (product: Product) => {
    setEntryProduct(product);
    setUsePackageMode(product.unit === 'un');
    setPkgCount('1');
    setUnitsPerPkg('12');
    setDirectQty('1');
    setCostMode('unit');
    setCostInput(centsToInputValue(product.costCents));
    setEntryReason(language === 'en' ? 'Stock purchase' : 'Compra de mercadoria');
  };

  const entryPreview = useMemo(() => {
    if (!entryProduct) return null;
    let incomingQtyMilli = 0;
    const pkgC = Number(pkgCount.replace(',', '.'));
    const uPerPkg = Number(unitsPerPkg.replace(',', '.'));

    if (usePackageMode && Number.isFinite(pkgC) && pkgC > 0 && Number.isFinite(uPerPkg) && uPerPkg > 0) {
      incomingQtyMilli = convertPackageToMilli(pkgC, uPerPkg);
    } else if (!usePackageMode) {
      incomingQtyMilli = parseQtyToMilli(directQty) ?? 0;
    }

    const rawCostCents = parseBRLToCents(costInput) ?? 0;
    const unitCostCents =
      costMode === 'unit'
        ? rawCostCents
        : incomingQtyMilli > 0
          ? Math.round((rawCostCents * 1000) / incomingQtyMilli)
          : 0;

    const newWeightedCostCents =
      incomingQtyMilli > 0
        ? calculateWeightedAverageCostCents(
            entryProduct.stockMilli,
            entryProduct.costCents,
            incomingQtyMilli,
            unitCostCents,
          )
        : entryProduct.costCents;

    return {
      incomingQtyMilli,
      unitCostCents,
      newWeightedCostCents,
      resultingStockMilli: entryProduct.stockMilli + incomingQtyMilli,
    };
  }, [entryProduct, usePackageMode, pkgCount, unitsPerPkg, directQty, costMode, costInput]);

  const handleConfirmEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryProduct || !entryPreview || entryPreview.incomingQtyMilli <= 0) return;
    setBusy(true);
    try {
      if (usePackageMode) {
        await service.recordStockEntry({
          productId: entryProduct.id,
          packageCount: Number(pkgCount.replace(',', '.')),
          unitsPerPackage: Number(unitsPerPkg.replace(',', '.')),
          unitCostCents: entryPreview.unitCostCents,
          reason: entryReason.trim() || 'Stock entry',
        });
      } else {
        await service.recordStockEntry({
          productId: entryProduct.id,
          qtyMilli: entryPreview.incomingQtyMilli,
          unitCostCents: entryPreview.unitCostCents,
          reason: entryReason.trim() || 'Stock entry',
        });
      }
      setEntryProduct(null);
      await onDataChanged();
      onNotify(t('stock.confirmEntry'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    const deltaMilli = parseQtyToMilli(adjustDelta, true);
    if (deltaMilli === null || deltaMilli === 0 || !adjustReason.trim()) return;
    setBusy(true);
    try {
      await service.recordStockAdjustment({
        productId: adjustProduct.id,
        qtyDeltaMilli: deltaMilli,
        reason: adjustReason.trim(),
      });
      setAdjustProduct(null);
      await onDataChanged();
      onNotify(t('stock.confirmAdjust'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-white p-1 border border-[#E5E3DC] ">
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
              subTab === 'catalog'
                ? 'bg-[#161614] text-white'
                : 'text-stone-600 hover:bg-[#F6F5F1]'
            }`}
            data-testid="stock-subtab-catalog"
          >
            <Package className="h-4 w-4" />
            {t('stock.tabProducts', { count: products.length })}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ledger')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold transition ${
              subTab === 'ledger'
                ? 'bg-[#161614] text-white'
                : 'text-stone-600 hover:bg-[#F6F5F1]'
            }`}
            data-testid="stock-subtab-ledger"
          >
            <BookOpen className="h-4 w-4" />
            {t('stock.tabLedger')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewCost && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2.5 text-sm font-semibold text-stone-700 hover:border-stone-400 hover:text-[#181816]"
              data-testid="export-csv-btn"
            >
              <Download className="h-4 w-4 text-stone-500" />
              {t('stock.exportCsvBtn')}
            </button>
          )}
          {canManageProducts && (
            <button
              type="button"
              onClick={() => setShowCsvImport(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2.5 text-sm font-semibold text-stone-700 hover:border-brand-400 hover:text-brand-700"
              data-testid="import-csv-btn"
            >
              <Upload className="h-4 w-4 text-brand-600" />
              {t('stock.importCsvBtn')}
            </button>
          )}
          {canManageProducts && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white  hover:bg-brand-700"
              data-testid="new-product-btn"
            >
              <Plus className="h-4 w-4" />
              {t('stock.newProduct')}
            </button>
          )}
        </div>
      </div>

      {subTab === 'catalog' ? (
        <div className="overflow-hidden rounded-lg border border-[#E5E3DC] bg-white ">
          <div className="flex items-center justify-between gap-3 border-b border-[#E5E3DC] px-4 py-3">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder={t('stock.searchPlaceholder')}
                className="w-full rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] py-2 pl-9 pr-8 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:bg-white focus:outline-none"
                data-testid="catalog-search-input"
              />
              {catalogSearch && (
                <button
                  type="button"
                  onClick={() => setCatalogSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-stone-400 hover:text-stone-700"
                  aria-label={t('common.clear')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F5F1] border-b border-[#E5E3DC] text-xs font-bold uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-3">{t('common.product')}</th>
                  <th className="px-4 py-3">{t('common.unit')}</th>
                  <th className="px-4 py-3 text-right">{t('common.price')}</th>
                  {canViewCost && <th className="px-4 py-3 text-right">{t('stock.avgCost')}</th>}
                  <th className="px-4 py-3 text-right">{t('common.stock')}</th>
                  <th className="px-4 py-3">{t('common.status')}</th>
                  <th className="px-4 py-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCost ? 7 : 6} className="px-4 py-8 text-center text-stone-400">
                      {t('stock.noResults')}
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                  const isOut = p.stockMilli <= 0;
                  const isLow = !isOut && p.stockMilli <= p.minStockMilli;
                  return (
                    <tr key={p.id} className="hover:bg-[#F6F5F1]/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="h-9 w-9 shrink-0 rounded-lg object-cover border border-[#E5E3DC] bg-white"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
                              <Package className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              {p.isFavorite && (
                                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0" />
                              )}
                              <span className="font-bold text-[#181816]">{p.name}</span>
                            </div>
                            {(p.sku || p.ean) && (
                              <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-stone-400">
                                {p.sku && (
                                  <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">
                                    SKU: {p.sku}
                                  </span>
                                )}
                                {p.ean && <span>{p.ean}</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 uppercase text-xs font-semibold text-stone-500">
                        {p.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-bold font-mono tabular-nums text-[#181816]">
                        <div>{formatMoney(p.priceCents)}</div>
                        {p.isTaxable && p.taxRateBps > 0 && (
                          <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                            {t('stock.taxBadge', { rate: formatTaxRateBps(p.taxRateBps, locale) })}
                          </div>
                        )}
                      </td>
                      {canViewCost && (
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-stone-600">
                          {formatMoney(p.costCents)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right font-bold font-mono tabular-nums text-[#181816]">
                        {formatQtyMilli(p.stockMilli, p.unit)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                            isOut
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : isLow
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {isOut
                            ? t('stock.statusOut')
                            : isLow
                              ? t('stock.statusLow')
                              : t('stock.statusOk')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {canStockEntry && (
                            <button
                              type="button"
                              onClick={() => openEntryModal(p)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-bold text-stone-700 hover:border-brand-400 hover:text-brand-700"
                              data-testid={`stock-entry-btn-${p.name}`}
                            >
                              <ArrowDownToLine className="h-3.5 w-3.5" />
                              {t('stock.entryBtn')}
                            </button>
                          )}
                          {canStockAdjust && (
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustProduct(p);
                                setAdjustDelta('');
                                setAdjustReason(
                                  language === 'en' ? 'Inventory adjustment' : 'Ajuste de inventário',
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-[#F6F5F1]"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              {t('stock.adjustBtn')}
                            </button>
                          )}
                          {canManageProducts && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-800"
                                data-testid={`edit-product-btn-${p.name}`}
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p)}
                                className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E5E3DC] bg-white ">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F5F1] border-b border-[#E5E3DC] text-xs font-bold uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-3">{t('common.date')}</th>
                  <th className="px-4 py-3">{t('common.type')}</th>
                  <th className="px-4 py-3">{t('common.product')}</th>
                  <th className="px-4 py-3 text-right">{t('common.qty')}</th>
                  {canViewCost && <th className="px-4 py-3 text-right">{t('stock.unitCostCol')}</th>}
                  <th className="px-4 py-3">{t('common.reason')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {ledger.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCost ? 6 : 5} className="px-4 py-8 text-center text-stone-400">
                      {t('stock.ledgerEmpty')}
                    </td>
                  </tr>
                ) : (
                  ledger.map((entry) => {
                    const product = productById.get(entry.productId);
                    const meta = movementMeta[entry.type] ?? {
                      label: entry.type,
                      className: 'bg-stone-100 text-stone-700',
                    };
                    return (
                      <tr key={entry.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap text-xs text-stone-500">
                          {formatDateTimeBR(entry.createdAt, locale)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-[#181816]">
                          {product?.name ?? entry.productId.slice(-6)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-bold font-mono tabular-nums ${
                            entry.qtyMilli >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {entry.qtyMilli > 0 ? '+' : ''}
                          {formatQtyMilli(entry.qtyMilli, product?.unit ?? 'un')}
                        </td>
                        {canViewCost && (
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-stone-600">
                            {formatMoney(entry.unitCostCents)}
                          </td>
                        )}
                        <td className="px-4 py-2.5 text-xs text-stone-600">
                          {entry.reason ?? '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create/Edit Product Modal */}
      {productModal.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveProduct}
            className="w-full max-w-lg rounded-lg bg-white shadow-xl overflow-hidden border border-[#E5E3DC]"
          >
            <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4">
              <h3 className="text-lg font-bold text-[#181816]">
                {productModal.editing ? t('stock.editProduct') : t('stock.newProduct')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowEanCamera(false);
                  setProductModal({ open: false, editing: null });
                }}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="flex items-center gap-4 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-3">
                {pImageUrl ? (
                  <img
                    src={pImageUrl}
                    alt=""
                    className="h-16 w-16 rounded-lg object-cover border border-[#E5E3DC] bg-white shrink-0"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-stone-200 text-stone-400 shrink-0">
                    <Package className="h-7 w-7" />
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-stone-700">{t('stock.productPhoto')}</p>
                  <div className="flex gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {t('stock.chooseImage')}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleProductImageUpload}
                        className="hidden"
                        data-testid="product-form-image-input"
                      />
                    </label>
                    {pImageUrl && (
                      <button
                        type="button"
                        onClick={() => setPImageUrl(null)}
                        className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        {t('common.remove')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">
                  {t('stock.nameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                  data-testid="product-form-name"
                />
              </div>
              <div className={`grid ${canViewCost ? 'grid-cols-3' : 'grid-cols-2'} gap-3`}>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('common.unit')}
                  </label>
                  <select
                    value={pUnit}
                    onChange={(e) => setPUnit(e.target.value as ProductUnit)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                  >
                    <option value="un">{t('stock.unitUn')}</option>
                    <option value="kg">{t('stock.unitKg')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('common.price')} ({currencySymbol})
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="decimal"
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                    data-testid="product-form-price"
                  />
                </div>
                {canViewCost && (
                  <div>
                    <label className="block text-xs font-bold text-stone-600 mb-1">
                      {t('common.cost')} ({currencySymbol})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={pCost}
                      onChange={(e) => setPCost(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                      data-testid="product-form-cost"
                    />
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('stock.skuLabel')}
                  </label>
                  <input
                    type="text"
                    value={pSku}
                    onChange={(e) => setPSku(e.target.value)}
                    placeholder={t('stock.skuPlaceholder')}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-mono focus:border-brand-500 focus:outline-none"
                    data-testid="product-form-sku"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('stock.eanLabel')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pEan}
                      onChange={(e) => setPEan(e.target.value)}
                      className="w-full min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-mono focus:border-brand-500 focus:outline-none"
                      data-testid="product-form-ean"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEanCamera(true)}
                      aria-label={t('scanner.openCamera')}
                      title={t('scanner.openCamera')}
                      className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-stone-700 hover:border-brand-500 hover:text-brand-700 shrink-0 transition"
                      data-testid="product-form-ean-camera-btn"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('stock.minStockLabel', { unit: pUnit })}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={pMinStock}
                    onChange={(e) => setPMinStock(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1]/70 p-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pIsTaxable}
                    onChange={(e) => setPIsTaxable(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                    data-testid="product-form-taxable"
                  />
                  {t('stock.taxableLabel')}
                </label>

                {pIsTaxable && (() => {
                  const previewPriceCents = parseBRLToCents(pPrice);
                  const previewTaxBps = parseTaxPercentToBps(pTaxRate);
                  const previewFinalCents =
                    previewPriceCents !== null && previewTaxBps !== null && previewTaxBps > 0
                      ? previewPriceCents +
                        calculateLineTaxCents(previewPriceCents, true, previewTaxBps)
                      : null;

                  return (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3">
                      <div className="sm:w-44">
                        <label className="block text-xs font-bold text-stone-600 mb-1">
                          {t('stock.taxRateLabel')}
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            required
                            inputMode="decimal"
                            value={pTaxRate}
                            onChange={(e) => setPTaxRate(e.target.value)}
                            placeholder={t('stock.taxRatePlaceholder')}
                            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 pr-8 text-sm font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                            data-testid="product-form-tax-rate"
                          />
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400">
                            %
                          </span>
                        </div>
                      </div>
                      {previewFinalCents !== null && (
                        <div
                          className="pb-2 text-xs font-semibold text-stone-600 font-mono tabular-nums"
                          data-testid="product-form-tax-preview"
                        >
                          {t('stock.taxFinalPricePreview', {
                            price: formatMoney(previewFinalCents),
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <label className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pFav}
                  onChange={(e) => setPFav(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                />
                {t('stock.favoriteLabel')}
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E5E3DC] bg-white px-5 py-3.5">
              <button
                type="button"
                onClick={() => {
                  setShowEanCamera(false);
                  setProductModal({ open: false, editing: null });
                }}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                data-testid="product-form-save"
              >
                {t('stock.saveProduct')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Entry Modal */}
      {entryProduct && entryPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          data-testid="stock-entry-modal"
        >
          <form
            onSubmit={handleConfirmEntry}
            className="w-full max-w-lg rounded-lg bg-white shadow-xl overflow-hidden border border-[#E5E3DC]"
          >
            <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4">
              <div>
                <h3 className="text-lg font-bold text-[#181816]">{t('stock.entryTitle')}</h3>
                <p className="text-xs text-stone-500">
                  {entryProduct.name} · {t('stock.entryCurrent')}{' '}
                  <strong>{formatQtyMilli(entryProduct.stockMilli, entryProduct.unit)}</strong>
                  {canViewCost && (
                    <>
                      {' '}· {t('stock.entryCurrentCost')}{' '}
                      <strong>{formatMoney(entryProduct.costCents)}</strong>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEntryProduct(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => setUsePackageMode(true)}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    usePackageMode ? 'bg-white text-[#181816] ' : 'text-stone-600'
                  }`}
                  data-testid="entry-mode-package"
                >
                  {t('stock.modePackage')}
                </button>
                <button
                  type="button"
                  onClick={() => setUsePackageMode(false)}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    !usePackageMode ? 'bg-white text-[#181816] ' : 'text-stone-600'
                  }`}
                  data-testid="entry-mode-direct"
                >
                  {t('stock.modeDirect', { unit: entryProduct.unit })}
                </button>
              </div>

              {usePackageMode ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-stone-600 mb-1">
                      {t('stock.packageCount')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={pkgCount}
                      onChange={(e) => setPkgCount(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                      data-testid="entry-package-count"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-600 mb-1">
                      {entryProduct.unit === 'kg'
                        ? t('stock.kgPerPackage')
                        : t('stock.unitsPerPackage')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={unitsPerPkg}
                      onChange={(e) => setUnitsPerPkg(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                      data-testid="entry-units-per-package"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-stone-600 mb-1">
                    {t('common.qty')} ({entryProduct.unit})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={directQty}
                    onChange={(e) => setDirectQty(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                    data-testid="entry-direct-qty"
                  />
                </div>
              )}

              {canViewCost && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-stone-600 mb-1">
                      {t('stock.costType')}
                    </label>
                    <select
                      value={costMode}
                      onChange={(e) => setCostMode(e.target.value as 'unit' | 'total')}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                    >
                      <option value="unit">{t('stock.costUnit', { unit: entryProduct.unit })}</option>
                      <option value="total">{t('stock.costTotal')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-600 mb-1">
                      {t('common.value')} ({currencySymbol})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={costInput}
                      onChange={(e) => setCostInput(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                      data-testid="entry-cost-input"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">
                  {t('stock.entryReasonLabel')}
                </label>
                <input
                  type="text"
                  value={entryReason}
                  onChange={(e) => setEntryReason(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-3.5 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-stone-600">{t('stock.previewConverted')}</span>
                  <span className="font-bold text-[#181816] font-mono tabular-nums" data-testid="entry-preview-qty">
                    +{formatQtyMilli(entryPreview.incomingQtyMilli, entryProduct.unit)}
                  </span>
                </div>
                {canViewCost && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-stone-600">{t('stock.previewUnitCost')}</span>
                      <span className="font-bold text-[#181816] font-mono tabular-nums">
                        {formatMoney(entryPreview.unitCostCents)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E5E3DC] pt-1">
                      <span className="text-stone-600">{t('stock.previewWac')}</span>
                      <span
                        className="font-extrabold text-brand-700 font-mono tabular-nums"
                        data-testid="entry-preview-wac"
                      >
                        {formatMoney(entryPreview.newWeightedCostCents)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <span className="text-stone-600">{t('stock.previewStock')}</span>
                  <span className="font-bold text-[#181816] font-mono tabular-nums">
                    {formatQtyMilli(entryPreview.resultingStockMilli, entryProduct.unit)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E3DC] bg-white px-5 py-3.5">
              <button
                type="button"
                onClick={() => setEntryProduct(null)}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy || entryPreview.incomingQtyMilli <= 0}
                className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                data-testid="confirm-stock-entry-btn"
              >
                {t('stock.confirmEntry')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Adjustment Modal */}
      {adjustProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmAdjustment}
            className="w-full max-w-md rounded-lg bg-white shadow-xl overflow-hidden border border-[#E5E3DC]"
          >
            <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4">
              <div>
                <h3 className="text-lg font-bold text-[#181816]">{t('stock.adjustTitle')}</h3>
                <p className="text-xs text-stone-500">
                  {adjustProduct.name} · {t('stock.entryCurrent')}{' '}
                  <strong>{formatQtyMilli(adjustProduct.stockMilli, adjustProduct.unit)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">
                  {t('stock.adjustDelta', { unit: adjustProduct.unit })}
                </label>
                <input
                  type="text"
                  required
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  placeholder="-1"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-600 mb-1">
                  {t('common.reason')}
                </label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E5E3DC] bg-white px-5 py-3.5">
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {t('stock.confirmAdjust')}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Camera Barcode Scanner for EAN field */}
      {showEanCamera && (
        <CameraScannerModal
          continuous={false}
          onScan={(code) => {
            setPEan(code.trim());
            setShowEanCamera(false);
          }}
          onClose={() => setShowEanCamera(false)}
        />
      )}
      {/* CSV / Shopify Import Modal */}
      {showCsvImport && (
        <CsvImportModal
          service={service}
          existingProducts={products}
          onClose={() => setShowCsvImport(false)}
          onDataChanged={onDataChanged}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
