import type { DbAdapter, DbTransaction } from './db.js';
import {
  DEFAULT_DISPATCH_CONFIG,
  DEFAULT_LOYALTY_CONFIG,
  DEFAULT_STORE_SETTINGS,
  type AdjustCustomerLoyaltyInput,
  type BulkImportProductsInput,
  type BulkImportProductsResult,
  type CashMovement,
  type CashSession,
  type CloseCashSessionInput,
  type CreateCustomerInput,
  type CreateProductInput,
  type CreateSaleInput,
  type CreateSaleItemInput,
  type CreateSalePaymentInput,
  type CreateSaleResult,
  type CreateSavedPurchaseInput,
  type Customer,
  type CustomerProfile,
  type CustomerSummary,
  type CustomerTopProduct,
  type DailySummary,
  type DispatchChannel,
  type DispatchConfig,
  type FinalizeSavedPurchaseInput,
  type ListCustomersOptions,
  type ListLoyaltyLedgerOptions,
  type ListProductsOptions,
  type ListSalesOptions,
  type ListSavedPurchasesOptions,
  type ListStockLedgerOptions,
  type LoyaltyConfig,
  type LoyaltyLedgerEntry,
  type LoyaltyLedgerType,
  type LoyaltyRewardProductConfig,
  type NegativeStockWarning,
  type OpenCashSessionInput,
  type PaymentMethod,
  type PaymentMethodConfig,
  type PaymentMethodSummary,
  type Product,
  type RecordCashMovementInput,
  type RecordStockAdjustmentInput,
  type RecordStockEntryInput,
  type RedeemCustomerRewardInput,
  type Sale,
  type SaleItem,
  type SalePayment,
  type SaleReviewStatus,
  type SaleWithDetails,
  type SavedPurchase,
  type SavedPurchaseItem,
  type SavedPurchaseStatus,
  type SavedPurchaseWithItems,
  type StockLedgerEntry,
  type StoreSettings,
  type UpdateCustomerInput,
  type UpdateProductInput,
  type UpdateSaleInput,
  type UpdateSavedPurchaseInput,
} from './types.js';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  calculateWeightedAverageCostCents,
  convertPackageToMilli,
  generateUuidV7,
  inferDefaultPhoneCountryCode,
  normalizePhone,
  normalizePhoneE164,
} from './utils.js';

// Internal SQLite row types (snake_case)
interface ProductRow {
  id: string;
  name: string;
  price_cents: number;
  cost_cents: number;
  stock_milli: number;
  unit: 'un' | 'kg';
  sku: string | null;
  ean: string | null;
  min_stock_milli: number;
  is_favorite: number;
  image_url: string | null;
  is_taxable: number;
  tax_rate_bps: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface StockLedgerRow {
  id: string;
  product_id: string;
  type: 'entrada_compra' | 'saida_venda' | 'ajuste_manual' | 'estorno';
  qty_milli: number;
  unit_cost_cents: number;
  reason: string | null;
  reference_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface CashSessionRow {
  id: string;
  opening_float_cents: number;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
  status: 'open' | 'closed';
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface CashMovementRow {
  id: string;
  cash_session_id: string;
  type: 'sangria' | 'reforco';
  amount_cents: number;
  reason: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface SaleRow {
  id: string;
  cash_session_id: string;
  customer_id: string | null;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  status: 'completed' | 'voided';
  void_reason: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  notes: string | null;
  review_status: SaleReviewStatus;
  sent_at: string | null;
  sent_via: DispatchChannel | null;
  loyalty_earned_cents: number;
  loyalty_rewards_unlocked: number;
  loyalty_rewards_redeemed: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface CustomerRow {
  id: string;
  phone: string;
  phone_normalized: string;
  name: string | null;
  email: string | null;
  birthday: string | null;
  notes: string | null;
  whatsapp_opt_in: number;
  whatsapp_opt_in_at: string | null;
  loyalty_progress_cents: number;
  loyalty_rewards_available: number;
  last_purchase_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface LoyaltyLedgerRow {
  id: string;
  customer_id: string;
  type: LoyaltyLedgerType;
  spend_delta_cents: number;
  rewards_delta: number;
  sale_id: string | null;
  product_id: string | null;
  reason: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface SavedPurchaseRow {
  id: string;
  label: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  notes: string | null;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  status: SavedPurchaseStatus;
  converted_sale_id: string | null;
  sent_at: string | null;
  sent_via: DispatchChannel | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface SavedPurchaseItemRow {
  id: string;
  saved_purchase_id: string;
  product_id: string;
  product_name: string;
  unit: 'un' | 'kg';
  qty_milli: number;
  unit_price_cents: number;
  line_total_cents: number;
  tax_rate_bps: number;
  tax_cents: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface SaleItemRow {
  id: string;
  sale_id: string;
  product_id: string;
  product_name: string;
  unit: 'un' | 'kg';
  qty_milli: number;
  unit_price_cents: number;
  unit_cost_cents: number;
  line_total_cents: number;
  tax_rate_bps: number;
  tax_cents: number;
  is_loyalty_reward: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface SalePaymentRow {
  id: string;
  sale_id: string;
  method: PaymentMethod;
  amount_cents: number;
  received_cents: number;
  change_cents: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    priceCents: row.price_cents,
    costCents: row.cost_cents,
    stockMilli: row.stock_milli,
    unit: row.unit,
    sku: row.sku ?? null,
    ean: row.ean,
    minStockMilli: row.min_stock_milli,
    isFavorite: row.is_favorite === 1,
    imageUrl: row.image_url ?? null,
    isTaxable: row.is_taxable === 1,
    taxRateBps: row.tax_rate_bps ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapStockLedger(row: StockLedgerRow): StockLedgerEntry {
  return {
    id: row.id,
    productId: row.product_id,
    type: row.type,
    qtyMilli: row.qty_milli,
    unitCostCents: row.unit_cost_cents,
    reason: row.reason,
    referenceId: row.reference_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapCashSession(row: CashSessionRow): CashSession {
  return {
    id: row.id,
    openingFloatCents: row.opening_float_cents,
    expectedCashCents: row.expected_cash_cents,
    countedCashCents: row.counted_cash_cents,
    differenceCents: row.difference_cents,
    status: row.status,
    notes: row.notes,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapCashMovement(row: CashMovementRow): CashMovement {
  return {
    id: row.id,
    cashSessionId: row.cash_session_id,
    type: row.type,
    amountCents: row.amount_cents,
    reason: row.reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSale(row: SaleRow): Sale {
  return {
    id: row.id,
    cashSessionId: row.cash_session_id,
    customerId: row.customer_id ?? null,
    subtotalCents: row.subtotal_cents ?? row.total_cents,
    taxCents: row.tax_cents ?? 0,
    totalCents: row.total_cents,
    status: row.status,
    voidReason: row.void_reason,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.customer_phone ?? null,
    notes: row.notes ?? null,
    reviewStatus: row.review_status ?? 'pending_review',
    sentAt: row.sent_at ?? null,
    sentVia: row.sent_via ?? null,
    loyaltyEarnedCents: row.loyalty_earned_cents ?? 0,
    loyaltyRewardsUnlocked: row.loyalty_rewards_unlocked ?? 0,
    loyaltyRewardsRedeemed: row.loyalty_rewards_redeemed ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    phone: row.phone,
    phoneNormalized: row.phone_normalized,
    name: row.name ?? null,
    email: row.email ?? null,
    birthday: row.birthday ?? null,
    notes: row.notes ?? null,
    whatsappOptIn: row.whatsapp_opt_in === 1,
    whatsappOptInAt: row.whatsapp_opt_in_at ?? null,
    loyaltyProgressCents: row.loyalty_progress_cents ?? 0,
    loyaltyRewardsAvailable: row.loyalty_rewards_available ?? 0,
    lastPurchaseAt: row.last_purchase_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapLoyaltyLedger(row: LoyaltyLedgerRow): LoyaltyLedgerEntry {
  return {
    id: row.id,
    customerId: row.customer_id,
    type: row.type,
    spendDeltaCents: row.spend_delta_cents ?? 0,
    rewardsDelta: row.rewards_delta ?? 0,
    saleId: row.sale_id ?? null,
    productId: row.product_id ?? null,
    reason: row.reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSavedPurchase(row: SavedPurchaseRow): SavedPurchase {
  return {
    id: row.id,
    label: row.label ?? null,
    customerName: row.customer_name ?? null,
    customerEmail: row.customer_email ?? null,
    customerPhone: row.customer_phone ?? null,
    notes: row.notes ?? null,
    subtotalCents: row.subtotal_cents ?? row.total_cents,
    taxCents: row.tax_cents ?? 0,
    totalCents: row.total_cents,
    status: row.status,
    convertedSaleId: row.converted_sale_id ?? null,
    sentAt: row.sent_at ?? null,
    sentVia: row.sent_via ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSavedPurchaseItem(row: SavedPurchaseItemRow): SavedPurchaseItem {
  return {
    id: row.id,
    savedPurchaseId: row.saved_purchase_id,
    productId: row.product_id,
    productName: row.product_name,
    unit: row.unit,
    qtyMilli: row.qty_milli,
    unitPriceCents: row.unit_price_cents,
    lineTotalCents: row.line_total_cents,
    taxRateBps: row.tax_rate_bps ?? 0,
    taxCents: row.tax_cents ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSaleItem(row: SaleItemRow): SaleItem {
  return {
    id: row.id,
    saleId: row.sale_id,
    productId: row.product_id,
    productName: row.product_name,
    unit: row.unit,
    qtyMilli: row.qty_milli,
    unitPriceCents: row.unit_price_cents,
    unitCostCents: row.unit_cost_cents,
    lineTotalCents: row.line_total_cents,
    taxRateBps: row.tax_rate_bps ?? 0,
    taxCents: row.tax_cents ?? 0,
    isLoyaltyReward: row.is_loyalty_reward === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapSalePayment(row: SalePaymentRow): SalePayment {
  return {
    id: row.id,
    saleId: row.sale_id,
    method: row.method,
    amountCents: row.amount_cents,
    receivedCents: row.received_cents,
    changeCents: row.change_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function assertInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${fieldName} must be an integer`);
  }
}

function assertTaxRateBps(value: number): void {
  assertInteger(value, 'taxRateBps');
  if (value < 0 || value > 10000) {
    throw new Error('taxRateBps must be between 0 and 10000');
  }
}

function normalizeEan(ean: string | null | undefined): string | null {
  if (ean === null || ean === undefined) return null;
  const trimmed = ean.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeSku(sku: string | null | undefined): string | null {
  if (sku === null || sku === undefined) return null;
  const trimmed = sku.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeImageUrl(imageUrl: string | null | undefined): string | null {
  if (typeof imageUrl !== 'string') return null;
  const trimmed = imageUrl.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const VALID_SALE_REVIEW_STATUSES = new Set<SaleReviewStatus>([
  'pending_review',
  'validated',
  'sent',
]);

const VALID_SAVED_PURCHASE_STATUSES = new Set<SavedPurchaseStatus>([
  'draft',
  'converted',
  'discarded',
]);

const VALID_DISPATCH_CHANNELS = new Set<DispatchChannel>([
  'clipboard',
  'email',
  'sms',
  'whatsapp',
  'share',
  'webhook',
]);

function assertSaleReviewStatus(status: string): asserts status is SaleReviewStatus {
  if (!VALID_SALE_REVIEW_STATUSES.has(status as SaleReviewStatus)) {
    throw new Error(`Invalid sale reviewStatus: ${status}`);
  }
}

function assertSavedPurchaseStatus(status: string): asserts status is SavedPurchaseStatus {
  if (!VALID_SAVED_PURCHASE_STATUSES.has(status as SavedPurchaseStatus)) {
    throw new Error(`Invalid saved purchase status: ${status}`);
  }
}

function assertDispatchChannel(channel: string): asserts channel is DispatchChannel {
  if (!VALID_DISPATCH_CHANNELS.has(channel as DispatchChannel)) {
    throw new Error(`Invalid dispatch channel: ${channel}`);
  }
}

function normalizeDispatchConfig(raw: Partial<DispatchConfig> | null | undefined): DispatchConfig {
  return {
    webhookUrl: normalizeOptionalText(raw?.webhookUrl),
    webhookAuthHeader: normalizeOptionalText(raw?.webhookAuthHeader),
    defaultEmail: normalizeOptionalText(raw?.defaultEmail),
    defaultPhone: normalizeOptionalText(raw?.defaultPhone),
    autoSendOnValidate: Boolean(raw?.autoSendOnValidate),
  };
}

function normalizeLoyaltyConfig(raw: Partial<LoyaltyConfig> | null | undefined): LoyaltyConfig {
  const spendThresholdCents =
    typeof raw?.spendThresholdCents === 'number' &&
    Number.isInteger(raw.spendThresholdCents) &&
    raw.spendThresholdCents >= 0
      ? raw.spendThresholdCents
      : DEFAULT_LOYALTY_CONFIG.spendThresholdCents;

  const expirationDays =
    typeof raw?.expirationDays === 'number' &&
    Number.isInteger(raw.expirationDays) &&
    raw.expirationDays > 0
      ? raw.expirationDays
      : null;

  const rewardProducts: LoyaltyRewardProductConfig[] = Array.isArray(raw?.rewardProducts)
    ? raw.rewardProducts
        .filter(
          (rp) =>
            rp &&
            typeof rp.productId === 'string' &&
            rp.productId.trim().length > 0 &&
            typeof rp.qtyMilli === 'number' &&
            Number.isInteger(rp.qtyMilli) &&
            rp.qtyMilli > 0,
        )
        .map((rp) => ({
          productId: rp.productId.trim(),
          qtyMilli: rp.qtyMilli,
        }))
    : [];

  const messageTemplate =
    typeof raw?.messageTemplate === 'string' && raw.messageTemplate.trim().length > 0
      ? raw.messageTemplate.trim()
      : null;

  return {
    enabled: Boolean(raw?.enabled),
    spendThresholdCents,
    expirationDays,
    defaultPhoneCountryCode: normalizeOptionalText(raw?.defaultPhoneCountryCode),
    messageTemplate,
    rewardProducts,
  };
}

const MS_PER_DAY = 86_400_000;

function normalizeAndValidatePhone(
  raw: string,
  defaultCountryCode?: string | null,
): { phone: string; phoneNormalized: string } {
  const phone = typeof raw === 'string' ? raw.trim() : '';
  const phoneNormalized = normalizePhoneE164(phone, defaultCountryCode);
  if (phoneNormalized.length < 6) {
    throw new Error('Phone number must contain at least 6 digits');
  }
  return { phone, phoneNormalized };
}

function normalizeAndValidateBirthday(raw: string | null | undefined): string | null {
  const normalized = normalizeOptionalText(raw);
  if (normalized === null) return null;
  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  const shortMatch = /^(\d{2})-(\d{2})$/.exec(normalized);
  if (fullMatch) {
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      throw new Error('Birthday must be a valid YYYY-MM-DD or MM-DD date');
    }
    return normalized;
  }
  if (shortMatch) {
    const month = Number(shortMatch[1]);
    const day = Number(shortMatch[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      throw new Error('Birthday must be a valid YYYY-MM-DD or MM-DD date');
    }
    return normalized;
  }
  throw new Error('Birthday must be formatted as YYYY-MM-DD or MM-DD');
}

function extractBirthdayMonth(birthday: string | null): number | null {
  if (!birthday) return null;
  const fullMatch = /^\d{4}-(\d{2})-\d{2}$/.exec(birthday);
  if (fullMatch) return Number(fullMatch[1]);
  const shortMatch = /^(\d{2})-\d{2}$/.exec(birthday);
  if (shortMatch) return Number(shortMatch[1]);
  return null;
}

function shouldExpireLoyalty(
  customer: CustomerRow,
  config: LoyaltyConfig,
  now: string,
): boolean {
  if (!config.enabled || config.expirationDays == null || config.expirationDays <= 0) {
    return false;
  }
  if (customer.loyalty_progress_cents <= 0 && customer.loyalty_rewards_available <= 0) {
    return false;
  }
  const refIso = customer.last_purchase_at ?? customer.created_at;
  const refMs = Date.parse(refIso);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(refMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return nowMs - refMs > config.expirationDays * MS_PER_DAY;
}

async function applyExpirationIfNeeded(
  tx: DbTransaction,
  customer: CustomerRow,
  config: LoyaltyConfig,
  now: string,
): Promise<CustomerRow> {
  if (!shouldExpireLoyalty(customer, config, now)) {
    return customer;
  }

  await tx.execute(
    `INSERT INTO loyalty_ledger (
       id, customer_id, type, spend_delta_cents, rewards_delta,
       sale_id, product_id, reason, created_at, updated_at, deleted_at
     ) VALUES (?, ?, 'expiration', ?, ?, NULL, NULL, ?, ?, ?, NULL)`,
    [
      generateUuidV7(),
      customer.id,
      -customer.loyalty_progress_cents,
      -customer.loyalty_rewards_available,
      `Loyalty expired after ${config.expirationDays} days of inactivity`,
      now,
      now,
    ],
  );

  await tx.execute(
    `UPDATE customers
     SET loyalty_progress_cents = 0, loyalty_rewards_available = 0, updated_at = ?
     WHERE id = ?`,
    [now, customer.id],
  );

  return {
    ...customer,
    loyalty_progress_cents: 0,
    loyalty_rewards_available: 0,
    updated_at: now,
  };
}

const STORE_CONFIG_KEY = 'store_config';

function normalizeStoreSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  const paymentMethods: PaymentMethodConfig[] =
    Array.isArray(raw?.paymentMethods) && raw.paymentMethods.length > 0
      ? raw.paymentMethods
          .filter((m) => m && typeof m.id === 'string' && m.id.trim().length > 0)
          .map((m) => ({
            id: m.id.trim(),
            label: (m.label ?? m.id).trim() || m.id.trim(),
            enabled: Boolean(m.enabled),
            isCashDrawer: Boolean(m.isCashDrawer),
            icon: m.icon ?? 'card',
          }))
      : DEFAULT_STORE_SETTINGS.paymentMethods.map((m) => ({ ...m }));

  return {
    storeName:
      typeof raw?.storeName === 'string' && raw.storeName.trim().length > 0
        ? raw.storeName.trim()
        : DEFAULT_STORE_SETTINGS.storeName,
    storeSubtitle:
      typeof raw?.storeSubtitle === 'string'
        ? raw.storeSubtitle.trim()
        : DEFAULT_STORE_SETTINGS.storeSubtitle,
    logoDataUrl:
      typeof raw?.logoDataUrl === 'string' && raw.logoDataUrl.trim().length > 0
        ? raw.logoDataUrl.trim()
        : null,
    themeColor:
      typeof raw?.themeColor === 'string' && raw.themeColor.trim().length > 0
        ? raw.themeColor.trim()
        : DEFAULT_STORE_SETTINGS.themeColor,
    currencyCode:
      typeof raw?.currencyCode === 'string' && raw.currencyCode.trim().length > 0
        ? raw.currencyCode.trim().toUpperCase()
        : DEFAULT_STORE_SETTINGS.currencyCode,
    currencyLocale:
      typeof raw?.currencyLocale === 'string' && raw.currencyLocale.trim().length > 0
        ? raw.currencyLocale.trim()
        : DEFAULT_STORE_SETTINGS.currencyLocale,
    currencySymbol:
      typeof raw?.currencySymbol === 'string' && raw.currencySymbol.trim().length > 0
        ? raw.currencySymbol.trim()
        : null,
    language: raw?.language === 'en' || raw?.language === 'pt' ? raw.language : DEFAULT_STORE_SETTINGS.language,
    paymentMethods:
      paymentMethods.length > 0
        ? paymentMethods
        : DEFAULT_STORE_SETTINGS.paymentMethods.map((m) => ({ ...m })),
    dispatchConfig: normalizeDispatchConfig(raw?.dispatchConfig ?? DEFAULT_DISPATCH_CONFIG),
    loyaltyConfig: normalizeLoyaltyConfig(raw?.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG),
  };
}

async function readStoreSettings(tx: DbTransaction): Promise<StoreSettings> {
  const row = await tx.queryOne<{ value_json: string }>(
    'SELECT value_json FROM store_settings WHERE key = ?',
    [STORE_CONFIG_KEY],
  );
  if (!row) {
    return {
      ...DEFAULT_STORE_SETTINGS,
      paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods.map((m) => ({ ...m })),
      dispatchConfig: { ...DEFAULT_DISPATCH_CONFIG },
      loyaltyConfig: { ...DEFAULT_LOYALTY_CONFIG, rewardProducts: [] },
    };
  }
  try {
    const parsed = JSON.parse(row.value_json) as Partial<StoreSettings>;
    return normalizeStoreSettings(parsed);
  } catch {
    return {
      ...DEFAULT_STORE_SETTINGS,
      paymentMethods: DEFAULT_STORE_SETTINGS.paymentMethods.map((m) => ({ ...m })),
      dispatchConfig: { ...DEFAULT_DISPATCH_CONFIG },
      loyaltyConfig: { ...DEFAULT_LOYALTY_CONFIG, rewardProducts: [] },
    };
  }
}

function getCashDrawerMethodIds(settings: StoreSettings): Set<string> {
  const ids = new Set<string>();
  for (const method of settings.paymentMethods) {
    if (method.isCashDrawer) {
      ids.add(method.id);
    }
  }
  if (!settings.paymentMethods.some((m) => m.id === 'cash')) {
    ids.add('cash');
  }
  return ids;
}

function isCashDrawerMethod(methodId: string, settings: StoreSettings): boolean {
  const found = settings.paymentMethods.find((m) => m.id === methodId);
  if (found) {
    return found.isCashDrawer;
  }
  return methodId === 'cash';
}

async function computeExpectedCashCents(
  tx: DbTransaction,
  cashSessionId: string,
): Promise<number> {
  const session = await tx.queryOne<CashSessionRow>(
    'SELECT * FROM cash_sessions WHERE id = ? AND deleted_at IS NULL',
    [cashSessionId],
  );
  if (!session) {
    throw new Error(`Cash session not found: ${cashSessionId}`);
  }

  const movementsRow = await tx.queryOne<{ reforco_total: number | null; sangria_total: number | null }>(
    `SELECT
       SUM(CASE WHEN type = 'reforco' THEN amount_cents ELSE 0 END) AS reforco_total,
       SUM(CASE WHEN type = 'sangria' THEN amount_cents ELSE 0 END) AS sangria_total
     FROM cash_movements
     WHERE cash_session_id = ? AND deleted_at IS NULL`,
    [cashSessionId],
  );

  const settings = await readStoreSettings(tx);
  const cashDrawerMethods = Array.from(getCashDrawerMethodIds(settings));

  let cashSales = 0;
  if (cashDrawerMethods.length > 0) {
    const placeholders = cashDrawerMethods.map(() => '?').join(', ');
    const cashSalesRow = await tx.queryOne<{ cash_sales_total: number | null }>(
      `SELECT SUM(sp.amount_cents) AS cash_sales_total
       FROM sale_payments sp
       INNER JOIN sales s ON s.id = sp.sale_id
       WHERE s.cash_session_id = ?
         AND s.status = 'completed'
         AND s.deleted_at IS NULL
         AND sp.method IN (${placeholders})
         AND sp.deleted_at IS NULL`,
      [cashSessionId, ...cashDrawerMethods],
    );
    cashSales = cashSalesRow?.cash_sales_total ?? 0;
  }

  const reforco = movementsRow?.reforco_total ?? 0;
  const sangria = movementsRow?.sangria_total ?? 0;

  return session.opening_float_cents + reforco - sangria + cashSales;
}

async function loadSaleWithDetails(
  tx: DbTransaction,
  saleRow: SaleRow,
): Promise<SaleWithDetails> {
  const itemRows = await tx.query<SaleItemRow>(
    'SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL ORDER BY id ASC',
    [saleRow.id],
  );
  const paymentRows = await tx.query<SalePaymentRow>(
    'SELECT * FROM sale_payments WHERE sale_id = ? AND deleted_at IS NULL ORDER BY id ASC',
    [saleRow.id],
  );
  return {
    ...mapSale(saleRow),
    items: itemRows.map(mapSaleItem),
    payments: paymentRows.map(mapSalePayment),
  };
}

async function loadSavedPurchaseWithItems(
  tx: DbTransaction,
  row: SavedPurchaseRow,
): Promise<SavedPurchaseWithItems> {
  const itemRows = await tx.query<SavedPurchaseItemRow>(
    'SELECT * FROM saved_purchase_items WHERE saved_purchase_id = ? AND deleted_at IS NULL ORDER BY id ASC',
    [row.id],
  );
  return {
    ...mapSavedPurchase(row),
    items: itemRows.map(mapSavedPurchaseItem),
  };
}

interface PreparedLineItem {
  product: ProductRow;
  qtyMilli: number;
  unitPriceCents: number;
  lineTotalCents: number;
  taxRateBps: number;
  taxCents: number;
  isLoyaltyReward: boolean;
}

interface PreparedPayment {
  method: PaymentMethod;
  amountCents: number;
  receivedCents: number;
  changeCents: number;
}

async function prepareLineItems(
  tx: DbTransaction,
  items: CreateSaleItemInput[],
): Promise<{
  preparedItems: PreparedLineItem[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}> {
  if (items.length === 0) {
    throw new Error('At least one item is required');
  }

  const preparedItems: PreparedLineItem[] = [];
  let subtotalCents = 0;
  let totalTaxCents = 0;

  for (const item of items) {
    assertInteger(item.qtyMilli, 'item.qtyMilli');
    if (item.qtyMilli <= 0) {
      throw new Error('item.qtyMilli must be greater than zero');
    }
    const product = await tx.queryOne<ProductRow>(
      'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
      [item.productId],
    );
    if (!product) {
      throw new Error(`Product not found: ${item.productId}`);
    }
    const isLoyaltyReward = Boolean(item.isLoyaltyReward);
    const unitPriceCents = isLoyaltyReward ? 0 : product.price_cents;
    const lineTotalCents = isLoyaltyReward
      ? 0
      : calculateLineTotalCents(item.qtyMilli, product.price_cents);
    const isTaxable = !isLoyaltyReward && product.is_taxable === 1 && (product.tax_rate_bps ?? 0) > 0;
    const taxRateBps = isTaxable ? (product.tax_rate_bps ?? 0) : 0;
    const taxCents = calculateLineTaxCents(lineTotalCents, isTaxable, taxRateBps);

    subtotalCents += lineTotalCents;
    totalTaxCents += taxCents;
    preparedItems.push({
      product,
      qtyMilli: item.qtyMilli,
      unitPriceCents,
      lineTotalCents,
      taxRateBps,
      taxCents,
      isLoyaltyReward,
    });
  }

  return {
    preparedItems,
    subtotalCents,
    taxCents: totalTaxCents,
    totalCents: subtotalCents + totalTaxCents,
  };
}

async function prepareSalePayments(
  tx: DbTransaction,
  payments: CreateSalePaymentInput[],
  totalCents: number,
): Promise<PreparedPayment[]> {
  if (payments.length === 0) {
    throw new Error('Sale must contain at least one payment');
  }

  const settings = await readStoreSettings(tx);
  let paymentsTotalCents = 0;
  const preparedPayments: PreparedPayment[] = [];

  for (const p of payments) {
    const method = p.method.trim();
    if (!method) {
      throw new Error('payment.method is required');
    }
    assertInteger(p.amountCents, 'payment.amountCents');
    if (p.amountCents <= 0) {
      throw new Error('payment.amountCents must be greater than zero');
    }
    let receivedCents: number;
    let changeCents: number;

    if (isCashDrawerMethod(method, settings)) {
      receivedCents = p.receivedCents ?? p.amountCents;
      assertInteger(receivedCents, 'payment.receivedCents');
      if (receivedCents < p.amountCents) {
        throw new Error('Cash received cannot be less than payment amount');
      }
      changeCents = receivedCents - p.amountCents;
    } else {
      receivedCents = p.amountCents;
      changeCents = 0;
    }

    paymentsTotalCents += p.amountCents;
    preparedPayments.push({
      method,
      amountCents: p.amountCents,
      receivedCents,
      changeCents,
    });
  }

  if (paymentsTotalCents !== totalCents) {
    throw new Error(
      `Payments sum (${paymentsTotalCents}) does not match sale total (${totalCents})`,
    );
  }

  return preparedPayments;
}

async function executeCreateSaleInTx(
  tx: DbTransaction,
  input: CreateSaleInput,
): Promise<CreateSaleResult> {
  if (input.items.length === 0) {
    throw new Error('Sale must contain at least one item');
  }

  const reviewStatus: SaleReviewStatus = input.reviewStatus ?? 'pending_review';
  assertSaleReviewStatus(reviewStatus);

  const session = await tx.queryOne<CashSessionRow>(
    'SELECT * FROM cash_sessions WHERE id = ? AND deleted_at IS NULL',
    [input.cashSessionId],
  );
  if (!session) {
    throw new Error(`Cash session not found: ${input.cashSessionId}`);
  }
  if (session.status !== 'open') {
    throw new Error('Cash session must be open to create a sale');
  }

  const { preparedItems, subtotalCents, taxCents, totalCents } = await prepareLineItems(
    tx,
    input.items,
  );
  const rewardItems = preparedItems.filter((item) => item.isLoyaltyReward);
  const isStandaloneRewardRedemption =
    totalCents === 0 && preparedItems.length > 0 && rewardItems.length === preparedItems.length;

  const customerId = normalizeOptionalText(input.customerId);
  if (rewardItems.length > 0 && !customerId) {
    throw new Error('Customer is required to redeem loyalty rewards');
  }

  let preparedPayments: PreparedPayment[];
  if (isStandaloneRewardRedemption) {
    if (input.payments.length > 0) {
      throw new Error('Standalone loyalty reward redemption cannot include payments');
    }
    preparedPayments = [];
  } else {
    if (input.payments.length === 0) {
      throw new Error('Sale must contain at least one payment');
    }
    preparedPayments = await prepareSalePayments(tx, input.payments, totalCents);
  }

  const now = new Date().toISOString();
  let customer: CustomerRow | null = null;
  let loyaltyConfig: LoyaltyConfig | null = null;
  let loyaltyEarnedCents = 0;
  let unlockedRewards = 0;
  let rewardsRedeemed = 0;
  let remainingProgressCents = 0;
  let finalRewardsAvailable = 0;

  if (customerId) {
    const rawCustomer = await tx.queryOne<CustomerRow>(
      'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
      [customerId],
    );
    if (!rawCustomer) {
      throw new Error(`Customer not found: ${customerId}`);
    }
    const settings = await readStoreSettings(tx);
    loyaltyConfig = settings.loyaltyConfig;
    customer = await applyExpirationIfNeeded(tx, rawCustomer, loyaltyConfig, now);

    const paidTotalCents = totalCents;
    rewardsRedeemed = rewardItems.length;

    if (
      loyaltyConfig.enabled &&
      loyaltyConfig.spendThresholdCents > 0 &&
      paidTotalCents > 0
    ) {
      const threshold = loyaltyConfig.spendThresholdCents;
      const newTotalProgress = customer.loyalty_progress_cents + paidTotalCents;
      unlockedRewards = Math.floor(newTotalProgress / threshold);
      remainingProgressCents = newTotalProgress % threshold;
      loyaltyEarnedCents = paidTotalCents;
    } else {
      unlockedRewards = 0;
      remainingProgressCents = customer.loyalty_progress_cents;
      loyaltyEarnedCents = 0;
    }

    const availableAfterEarn = customer.loyalty_rewards_available + unlockedRewards;
    if (rewardsRedeemed > availableAfterEarn) {
      throw new Error(
        `Insufficient loyalty rewards available (requested ${rewardsRedeemed}, available ${availableAfterEarn})`,
      );
    }
    finalRewardsAvailable = availableAfterEarn - rewardsRedeemed;
  }

  const saleId = generateUuidV7();
  const negativeStockWarnings: NegativeStockWarning[] = [];

  const customerName = normalizeOptionalText(input.customerName) ?? (customer?.name ?? null);
  const customerEmail = normalizeOptionalText(input.customerEmail) ?? (customer?.email ?? null);
  const customerPhone = normalizeOptionalText(input.customerPhone) ?? (customer?.phone ?? null);

  await tx.execute(
    `INSERT INTO sales (
       id, cash_session_id, customer_id, subtotal_cents, tax_cents, total_cents, status, void_reason,
       customer_name, customer_email, customer_phone, notes,
       review_status, sent_at, sent_via,
       loyalty_earned_cents, loyalty_rewards_unlocked, loyalty_rewards_redeemed,
       created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'completed', NULL, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, NULL)`,
    [
      saleId,
      input.cashSessionId,
      customer?.id ?? null,
      subtotalCents,
      taxCents,
      totalCents,
      customerName,
      customerEmail,
      customerPhone,
      normalizeOptionalText(input.notes),
      reviewStatus,
      loyaltyEarnedCents,
      unlockedRewards,
      rewardsRedeemed,
      now,
      now,
    ],
  );

  // Track cumulative stock changes per product in case the same product appears multiple times
  const stockByProductId = new Map<string, number>();

  for (const prep of preparedItems) {
    const itemId = generateUuidV7();
    await tx.execute(
      `INSERT INTO sale_items (
         id, sale_id, product_id, product_name, unit, qty_milli,
         unit_price_cents, unit_cost_cents, line_total_cents, tax_rate_bps, tax_cents,
         is_loyalty_reward, created_at, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        itemId,
        saleId,
        prep.product.id,
        prep.product.name,
        prep.product.unit,
        prep.qtyMilli,
        prep.unitPriceCents,
        prep.product.cost_cents,
        prep.lineTotalCents,
        prep.taxRateBps,
        prep.taxCents,
        prep.isLoyaltyReward ? 1 : 0,
        now,
        now,
      ],
    );

    const currentStock = stockByProductId.has(prep.product.id)
      ? stockByProductId.get(prep.product.id)!
      : prep.product.stock_milli;
    const resultingStockMilli = currentStock - prep.qtyMilli;
    stockByProductId.set(prep.product.id, resultingStockMilli);

    await tx.execute(
      'UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?',
      [resultingStockMilli, now, prep.product.id],
    );

    await tx.execute(
      `INSERT INTO stock_ledger (
         id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
         created_at, updated_at, deleted_at
       ) VALUES (?, ?, 'saida_venda', ?, ?, ?, ?, ?, ?, NULL)`,
      [
        generateUuidV7(),
        prep.product.id,
        -prep.qtyMilli,
        prep.product.cost_cents,
        prep.isLoyaltyReward ? 'Resgate fidelidade' : 'Venda',
        saleId,
        now,
        now,
      ],
    );

    if (resultingStockMilli < 0) {
      const existingWarning = negativeStockWarnings.find(
        (w) => w.productId === prep.product.id,
      );
      if (existingWarning) {
        existingWarning.resultingStockMilli = resultingStockMilli;
      } else {
        negativeStockWarnings.push({
          productId: prep.product.id,
          productName: prep.product.name,
          resultingStockMilli,
        });
      }
    }
  }

  for (const p of preparedPayments) {
    await tx.execute(
      `INSERT INTO sale_payments (
         id, sale_id, method, amount_cents, received_cents, change_cents,
         created_at, updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        generateUuidV7(),
        saleId,
        p.method,
        p.amountCents,
        p.receivedCents,
        p.changeCents,
        now,
        now,
      ],
    );
  }

  if (customer && loyaltyConfig) {
    if (loyaltyConfig.enabled && totalCents > 0) {
      await tx.execute(
        `INSERT INTO loyalty_ledger (
           id, customer_id, type, spend_delta_cents, rewards_delta,
           sale_id, product_id, reason, created_at, updated_at, deleted_at
         ) VALUES (?, ?, 'earn', ?, 0, ?, NULL, 'Purchase earned loyalty progress', ?, ?, NULL)`,
        [generateUuidV7(), customer.id, totalCents, saleId, now, now],
      );
    }

    if (unlockedRewards > 0) {
      await tx.execute(
        `INSERT INTO loyalty_ledger (
           id, customer_id, type, spend_delta_cents, rewards_delta,
           sale_id, product_id, reason, created_at, updated_at, deleted_at
         ) VALUES (?, ?, 'reward_unlocked', ?, ?, ?, NULL, ?, ?, ?, NULL)`,
        [
          generateUuidV7(),
          customer.id,
          -(unlockedRewards * loyaltyConfig.spendThresholdCents),
          unlockedRewards,
          saleId,
          `Unlocked ${unlockedRewards} loyalty reward(s)`,
          now,
          now,
        ],
      );
    }

    for (const rewardItem of rewardItems) {
      await tx.execute(
        `INSERT INTO loyalty_ledger (
           id, customer_id, type, spend_delta_cents, rewards_delta,
           sale_id, product_id, reason, created_at, updated_at, deleted_at
         ) VALUES (?, ?, 'redeem', 0, -1, ?, ?, 'Redeemed loyalty reward', ?, ?, NULL)`,
        [generateUuidV7(), customer.id, saleId, rewardItem.product.id, now, now],
      );
    }

    const nextLastPurchaseAt = totalCents > 0 ? now : customer.last_purchase_at;
    await tx.execute(
      `UPDATE customers
       SET loyalty_progress_cents = ?, loyalty_rewards_available = ?,
           last_purchase_at = ?, updated_at = ?
       WHERE id = ?`,
      [remainingProgressCents, finalRewardsAvailable, nextLastPurchaseAt, now, customer.id],
    );
  }

  const saleRow = await tx.queryOne<SaleRow>('SELECT * FROM sales WHERE id = ?', [saleId]);
  const sale = await loadSaleWithDetails(tx, saleRow!);
  return { sale, negativeStockWarnings };
}

export interface MercadinService {
  // Products
  createProduct(input: CreateProductInput): Promise<Product>;
  updateProduct(id: string, input: UpdateProductInput): Promise<Product>;
  softDeleteProduct(id: string): Promise<void>;
  getProductById(id: string): Promise<Product | null>;
  getProductBySku(sku: string): Promise<Product | null>;
  getProductByEan(ean: string): Promise<Product | null>;
  listProducts(options?: ListProductsOptions): Promise<Product[]>;
  bulkImportProducts(input: BulkImportProductsInput): Promise<BulkImportProductsResult>;

  // Stock
  recordStockEntry(input: RecordStockEntryInput): Promise<{
    product: Product;
    entry: StockLedgerEntry;
  }>;
  recordStockAdjustment(input: RecordStockAdjustmentInput): Promise<{
    product: Product;
    entry: StockLedgerEntry;
  }>;
  listStockLedger(options?: ListStockLedgerOptions): Promise<StockLedgerEntry[]>;

  // Cash Sessions
  openCashSession(input: OpenCashSessionInput): Promise<CashSession>;
  getOpenCashSession(): Promise<CashSession | null>;
  recordCashMovement(input: RecordCashMovementInput): Promise<CashMovement>;
  listCashMovements(cashSessionId: string): Promise<CashMovement[]>;
  getCashSessionExpectedCents(cashSessionId: string): Promise<number>;
  closeCashSession(input: CloseCashSessionInput): Promise<CashSession>;
  listCashSessions(limit?: number): Promise<CashSession[]>;

  // Sales
  createSale(input: CreateSaleInput): Promise<CreateSaleResult>;
  updateSale(saleId: string, input: UpdateSaleInput): Promise<CreateSaleResult>;
  markSaleReviewStatus(
    saleId: string,
    reviewStatus: SaleReviewStatus,
    sentVia?: DispatchChannel,
  ): Promise<SaleWithDetails>;
  voidSale(saleId: string, reason: string): Promise<SaleWithDetails>;
  listSales(options?: ListSalesOptions): Promise<SaleWithDetails[]>;
  getSaleById(saleId: string): Promise<SaleWithDetails | null>;

  // Saved Purchases
  createSavedPurchase(input: CreateSavedPurchaseInput): Promise<SavedPurchaseWithItems>;
  updateSavedPurchase(
    id: string,
    input: UpdateSavedPurchaseInput,
  ): Promise<SavedPurchaseWithItems>;
  getSavedPurchase(id: string): Promise<SavedPurchaseWithItems | null>;
  listSavedPurchases(options?: ListSavedPurchasesOptions): Promise<SavedPurchaseWithItems[]>;
  markSavedPurchaseSent(id: string, sentVia: DispatchChannel): Promise<SavedPurchaseWithItems>;
  discardSavedPurchase(id: string): Promise<SavedPurchaseWithItems>;
  finalizeSavedPurchase(
    id: string,
    input: FinalizeSavedPurchaseInput,
  ): Promise<CreateSaleResult>;

  // Analytics
  getDailySummary(dateIso?: string): Promise<DailySummary>;

  // Customers & Loyalty
  createCustomer(input: CreateCustomerInput): Promise<Customer>;
  updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer>;
  softDeleteCustomer(id: string): Promise<void>;
  getCustomerById(id: string): Promise<Customer | null>;
  getCustomerByPhone(phone: string): Promise<Customer | null>;
  listCustomers(options?: ListCustomersOptions): Promise<CustomerSummary[]>;
  getCustomerProfile(customerId: string): Promise<CustomerProfile | null>;
  adjustCustomerLoyalty(input: AdjustCustomerLoyaltyInput): Promise<{
    customer: Customer;
    entry: LoyaltyLedgerEntry;
  }>;
  listLoyaltyLedger(options?: ListLoyaltyLedgerOptions): Promise<LoyaltyLedgerEntry[]>;
  redeemCustomerReward(input: RedeemCustomerRewardInput): Promise<CreateSaleResult>;

  // Store Settings
  getStoreSettings(): Promise<StoreSettings>;
  updateStoreSettings(patch: Partial<StoreSettings>): Promise<StoreSettings>;
}

export function createMercadinService(db: DbAdapter): MercadinService {
  return {
    // -------------------------------------------------------------------------
    // Products
    // -------------------------------------------------------------------------
    async createProduct(input: CreateProductInput): Promise<Product> {
      const name = input.name.trim();
      if (!name) {
        throw new Error('Product name is required');
      }
      assertInteger(input.priceCents, 'priceCents');
      if (input.priceCents < 0) {
        throw new Error('priceCents cannot be negative');
      }
      const costCents = input.costCents ?? 0;
      assertInteger(costCents, 'costCents');
      if (costCents < 0) {
        throw new Error('costCents cannot be negative');
      }
      const stockMilli = input.stockMilli ?? 0;
      assertInteger(stockMilli, 'stockMilli');
      const minStockMilli = input.minStockMilli ?? 0;
      assertInteger(minStockMilli, 'minStockMilli');

      const id = generateUuidV7();
      const now = new Date().toISOString();
      const sku = normalizeSku(input.sku);
      const ean = normalizeEan(input.ean);
      const isFavorite = input.isFavorite ? 1 : 0;
      const imageUrl = normalizeImageUrl(input.imageUrl);
      const isTaxable = input.isTaxable ? 1 : 0;
      const taxRateBps = input.taxRateBps !== undefined ? input.taxRateBps : 0;
      assertTaxRateBps(taxRateBps);
      const normalizedTaxRateBps = isTaxable === 1 ? taxRateBps : 0;

      await db.execute(
        `INSERT INTO products (
           id, name, price_cents, cost_cents, stock_milli, unit, sku, ean,
           min_stock_milli, is_favorite, image_url, is_taxable, tax_rate_bps,
           created_at, updated_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          id,
          name,
          input.priceCents,
          costCents,
          stockMilli,
          input.unit,
          sku,
          ean,
          minStockMilli,
          isFavorite,
          imageUrl,
          isTaxable,
          normalizedTaxRateBps,
          now,
          now,
        ],
      );

      const row = await db.queryOne<ProductRow>('SELECT * FROM products WHERE id = ?', [id]);
      if (!row) {
        throw new Error('Failed to load created product');
      }
      return mapProduct(row);
    },

    async updateProduct(id: string, input: UpdateProductInput): Promise<Product> {
      const existing = await db.queryOne<ProductRow>(
        'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      if (!existing) {
        throw new Error(`Product not found: ${id}`);
      }

      const name = input.name !== undefined ? input.name.trim() : existing.name;
      if (!name) {
        throw new Error('Product name is required');
      }
      const priceCents = input.priceCents !== undefined ? input.priceCents : existing.price_cents;
      assertInteger(priceCents, 'priceCents');
      if (priceCents < 0) {
        throw new Error('priceCents cannot be negative');
      }
      const costCents = input.costCents !== undefined ? input.costCents : existing.cost_cents;
      assertInteger(costCents, 'costCents');
      if (costCents < 0) {
        throw new Error('costCents cannot be negative');
      }
      const unit = input.unit !== undefined ? input.unit : existing.unit;
      const sku = input.sku !== undefined ? normalizeSku(input.sku) : (existing.sku ?? null);
      const ean = input.ean !== undefined ? normalizeEan(input.ean) : existing.ean;
      const minStockMilli =
        input.minStockMilli !== undefined ? input.minStockMilli : existing.min_stock_milli;
      assertInteger(minStockMilli, 'minStockMilli');
      const isFavorite =
        input.isFavorite !== undefined ? (input.isFavorite ? 1 : 0) : existing.is_favorite;
      const imageUrl =
        input.imageUrl !== undefined
          ? normalizeImageUrl(input.imageUrl)
          : existing.image_url ?? null;
      const isTaxable =
        input.isTaxable !== undefined ? (input.isTaxable ? 1 : 0) : (existing.is_taxable ?? 0);
      const taxRateBps =
        input.taxRateBps !== undefined ? input.taxRateBps : (existing.tax_rate_bps ?? 0);
      assertTaxRateBps(taxRateBps);
      const normalizedTaxRateBps = isTaxable === 1 ? taxRateBps : 0;
      const now = new Date().toISOString();

      await db.execute(
        `UPDATE products
         SET name = ?, price_cents = ?, cost_cents = ?, unit = ?, sku = ?, ean = ?,
             min_stock_milli = ?, is_favorite = ?, image_url = ?, is_taxable = ?,
             tax_rate_bps = ?, updated_at = ?
         WHERE id = ?`,
        [
          name,
          priceCents,
          costCents,
          unit,
          sku,
          ean,
          minStockMilli,
          isFavorite,
          imageUrl,
          isTaxable,
          normalizedTaxRateBps,
          now,
          id,
        ],
      );

      const updated = await db.queryOne<ProductRow>('SELECT * FROM products WHERE id = ?', [id]);
      if (!updated) {
        throw new Error('Failed to load updated product');
      }
      return mapProduct(updated);
    },

    async softDeleteProduct(id: string): Promise<void> {
      const now = new Date().toISOString();
      const result = await db.execute(
        'UPDATE products SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
        [now, now, id],
      );
      if (result.changes === 0) {
        throw new Error(`Product not found: ${id}`);
      }
    },

    async getProductById(id: string): Promise<Product | null> {
      const row = await db.queryOne<ProductRow>(
        'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      return row ? mapProduct(row) : null;
    },

    async getProductBySku(sku: string): Promise<Product | null> {
      const normalized = normalizeSku(sku);
      if (!normalized) return null;
      const row = await db.queryOne<ProductRow>(
        'SELECT * FROM products WHERE LOWER(sku) = LOWER(?) AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1',
        [normalized],
      );
      return row ? mapProduct(row) : null;
    },

    async getProductByEan(ean: string): Promise<Product | null> {
      const normalized = normalizeEan(ean);
      if (!normalized) return null;
      const row = await db.queryOne<ProductRow>(
        'SELECT * FROM products WHERE ean = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1',
        [normalized],
      );
      return row ? mapProduct(row) : null;
    },

    async listProducts(options?: ListProductsOptions): Promise<Product[]> {
      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (!options?.includeDeleted) {
        conditions.push('deleted_at IS NULL');
      }
      if (options?.favoritesOnly) {
        conditions.push('is_favorite = 1');
      }
      if (options?.search && options.search.trim().length > 0) {
        const pattern = `%${options.search.trim()}%`;
        conditions.push('(name LIKE ? OR ean LIKE ? OR sku LIKE ?)');
        params.push(pattern, pattern, pattern);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = await db.query<ProductRow>(
        `SELECT * FROM products ${whereClause} ORDER BY is_favorite DESC, name ASC`,
        params,
      );
      return rows.map(mapProduct);
    },

    async bulkImportProducts(input: BulkImportProductsInput): Promise<BulkImportProductsResult> {
      const result: BulkImportProductsResult = {
        created: 0,
        updated: 0,
        skipped: 0,
        errors: [],
      };
      const ledgerReason =
        typeof input.reason === 'string' && input.reason.trim().length > 0
          ? input.reason.trim()
          : 'Importação CSV';

      return db.transaction(async (tx) => {
        const existingRows = await tx.query<ProductRow>(
          'SELECT * FROM products WHERE deleted_at IS NULL ORDER BY updated_at ASC',
        );

        const bySku = new Map<string, ProductRow>();
        const byEan = new Map<string, ProductRow>();
        const byName = new Map<string, ProductRow>();

        const indexProduct = (row: ProductRow): void => {
          const skuKey = normalizeSku(row.sku)?.toLowerCase();
          if (skuKey) bySku.set(skuKey, row);
          const eanKey = normalizeEan(row.ean);
          if (eanKey) byEan.set(eanKey, row);
          const nameKey = row.name.trim().toLowerCase();
          if (nameKey) byName.set(nameKey, row);
        };

        const unindexProduct = (row: ProductRow): void => {
          const skuKey = normalizeSku(row.sku)?.toLowerCase();
          if (skuKey && bySku.get(skuKey)?.id === row.id) bySku.delete(skuKey);
          const eanKey = normalizeEan(row.ean);
          if (eanKey && byEan.get(eanKey)?.id === row.id) byEan.delete(eanKey);
          const nameKey = row.name.trim().toLowerCase();
          if (nameKey && byName.get(nameKey)?.id === row.id) byName.delete(nameKey);
        };

        for (const existing of existingRows) {
          indexProduct(existing);
        }

        const now = new Date().toISOString();

        for (let rowIndex = 0; rowIndex < input.rows.length; rowIndex++) {
          const row = input.rows[rowIndex];

          const name = typeof row.name === 'string' ? row.name.trim() : '';
          if (!name) {
            result.errors.push({ rowIndex, message: 'Product name is required' });
            continue;
          }

          if (!Number.isInteger(row.priceCents)) {
            result.errors.push({ rowIndex, message: 'priceCents must be an integer' });
            continue;
          }
          if (row.priceCents < 0) {
            result.errors.push({ rowIndex, message: 'priceCents cannot be negative' });
            continue;
          }

          if (row.costCents !== undefined) {
            if (!Number.isInteger(row.costCents)) {
              result.errors.push({ rowIndex, message: 'costCents must be an integer' });
              continue;
            }
            if (row.costCents < 0) {
              result.errors.push({ rowIndex, message: 'costCents cannot be negative' });
              continue;
            }
          }

          if (row.stockMilli !== undefined && !Number.isInteger(row.stockMilli)) {
            result.errors.push({ rowIndex, message: 'stockMilli must be an integer' });
            continue;
          }

          if (row.minStockMilli !== undefined && !Number.isInteger(row.minStockMilli)) {
            result.errors.push({ rowIndex, message: 'minStockMilli must be an integer' });
            continue;
          }

          if (row.unit !== undefined && row.unit !== 'un' && row.unit !== 'kg') {
            result.errors.push({ rowIndex, message: "unit must be 'un' or 'kg'" });
            continue;
          }

          const sku = normalizeSku(row.sku);
          const ean = normalizeEan(row.ean);
          const imageUrl = normalizeImageUrl(row.imageUrl);

          // Match order: sku (case-insensitive) -> ean -> exact name (case-insensitive)
          const matched =
            (sku ? bySku.get(sku.toLowerCase()) : undefined) ??
            (ean ? byEan.get(ean) : undefined) ??
            byName.get(name.toLowerCase());

          if (matched) {
            if (input.conflictPolicy === 'skip') {
              result.skipped += 1;
              continue;
            }

            const nextCostCents = row.costCents !== undefined ? row.costCents : matched.cost_cents;
            const nextUnit = row.unit !== undefined ? row.unit : matched.unit;
            const nextSku = sku ?? matched.sku ?? null;
            const nextEan = ean ?? matched.ean;
            const nextMinStockMilli =
              row.minStockMilli !== undefined ? row.minStockMilli : matched.min_stock_milli;
            const nextIsFavorite =
              row.isFavorite !== undefined ? (row.isFavorite ? 1 : 0) : matched.is_favorite;
            const nextImageUrl = imageUrl ?? matched.image_url ?? null;
            const nextStockMilli =
              row.stockMilli !== undefined ? row.stockMilli : matched.stock_milli;
            const stockDeltaMilli = nextStockMilli - matched.stock_milli;

            await tx.execute(
              `UPDATE products
               SET name = ?, price_cents = ?, cost_cents = ?, stock_milli = ?, unit = ?,
                   sku = ?, ean = ?, min_stock_milli = ?, is_favorite = ?, image_url = ?,
                   updated_at = ?
               WHERE id = ?`,
              [
                name,
                row.priceCents,
                nextCostCents,
                nextStockMilli,
                nextUnit,
                nextSku,
                nextEan,
                nextMinStockMilli,
                nextIsFavorite,
                nextImageUrl,
                now,
                matched.id,
              ],
            );

            if (row.stockMilli !== undefined && stockDeltaMilli !== 0) {
              await tx.execute(
                `INSERT INTO stock_ledger (
                   id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
                   created_at, updated_at, deleted_at
                 ) VALUES (?, ?, 'ajuste_manual', ?, ?, ?, NULL, ?, ?, NULL)`,
                [
                  generateUuidV7(),
                  matched.id,
                  stockDeltaMilli,
                  nextCostCents,
                  ledgerReason,
                  now,
                  now,
                ],
              );
            }

            unindexProduct(matched);
            const updatedRow: ProductRow = {
              ...matched,
              name,
              price_cents: row.priceCents,
              cost_cents: nextCostCents,
              stock_milli: nextStockMilli,
              unit: nextUnit,
              sku: nextSku,
              ean: nextEan,
              min_stock_milli: nextMinStockMilli,
              is_favorite: nextIsFavorite,
              image_url: nextImageUrl,
              updated_at: now,
            };
            indexProduct(updatedRow);
            result.updated += 1;
            continue;
          }

          if (input.conflictPolicy === 'update') {
            result.skipped += 1;
            continue;
          }

          const id = generateUuidV7();
          const costCents = row.costCents ?? 0;
          const stockMilli = row.stockMilli ?? 0;
          const unit = row.unit ?? 'un';
          const minStockMilli = row.minStockMilli ?? 0;
          const isFavorite = row.isFavorite ? 1 : 0;

          await tx.execute(
            `INSERT INTO products (
               id, name, price_cents, cost_cents, stock_milli, unit, sku, ean,
               min_stock_milli, is_favorite, image_url, created_at, updated_at, deleted_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
            [
              id,
              name,
              row.priceCents,
              costCents,
              stockMilli,
              unit,
              sku,
              ean,
              minStockMilli,
              isFavorite,
              imageUrl,
              now,
              now,
            ],
          );

          if (stockMilli > 0) {
            await tx.execute(
              `INSERT INTO stock_ledger (
                 id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, 'entrada_compra', ?, ?, ?, NULL, ?, ?, NULL)`,
              [generateUuidV7(), id, stockMilli, costCents, ledgerReason, now, now],
            );
          }

          const createdRow: ProductRow = {
            id,
            name,
            price_cents: row.priceCents,
            cost_cents: costCents,
            stock_milli: stockMilli,
            unit,
            sku,
            ean,
            min_stock_milli: minStockMilli,
            is_favorite: isFavorite,
            image_url: imageUrl,
            is_taxable: 0,
            tax_rate_bps: 0,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          };
          indexProduct(createdRow);
          result.created += 1;
        }

        return result;
      });
    },

    // -------------------------------------------------------------------------
    // Stock
    // -------------------------------------------------------------------------
    async recordStockEntry(input: RecordStockEntryInput) {
      let qtyMilli: number;
      if (input.packageCount !== undefined && input.unitsPerPackage !== undefined) {
        if (input.packageCount <= 0 || input.unitsPerPackage <= 0) {
          throw new Error('packageCount and unitsPerPackage must be greater than zero');
        }
        qtyMilli = convertPackageToMilli(input.packageCount, input.unitsPerPackage);
      } else if (input.qtyMilli !== undefined) {
        qtyMilli = input.qtyMilli;
      } else {
        throw new Error('Either qtyMilli or packageCount + unitsPerPackage must be provided');
      }

      assertInteger(qtyMilli, 'qtyMilli');
      if (qtyMilli <= 0) {
        throw new Error('qtyMilli must be greater than zero');
      }
      assertInteger(input.unitCostCents, 'unitCostCents');
      if (input.unitCostCents < 0) {
        throw new Error('unitCostCents cannot be negative');
      }

      return db.transaction(async (tx) => {
        const productRow = await tx.queryOne<ProductRow>(
          'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
          [input.productId],
        );
        if (!productRow) {
          throw new Error(`Product not found: ${input.productId}`);
        }

        const newCostCents = calculateWeightedAverageCostCents(
          productRow.stock_milli,
          productRow.cost_cents,
          qtyMilli,
          input.unitCostCents,
        );
        const newStockMilli = productRow.stock_milli + qtyMilli;
        const now = new Date().toISOString();
        const entryId = generateUuidV7();

        await tx.execute(
          `UPDATE products
           SET stock_milli = ?, cost_cents = ?, updated_at = ?
           WHERE id = ?`,
          [newStockMilli, newCostCents, now, input.productId],
        );

        await tx.execute(
          `INSERT INTO stock_ledger (
             id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
             created_at, updated_at, deleted_at
           ) VALUES (?, ?, 'entrada_compra', ?, ?, ?, ?, ?, ?, NULL)`,
          [
            entryId,
            input.productId,
            qtyMilli,
            input.unitCostCents,
            input.reason ?? null,
            input.referenceId ?? null,
            now,
            now,
          ],
        );

        const updatedProduct = await tx.queryOne<ProductRow>(
          'SELECT * FROM products WHERE id = ?',
          [input.productId],
        );
        const entryRow = await tx.queryOne<StockLedgerRow>(
          'SELECT * FROM stock_ledger WHERE id = ?',
          [entryId],
        );
        return {
          product: mapProduct(updatedProduct!),
          entry: mapStockLedger(entryRow!),
        };
      });
    },

    async recordStockAdjustment(input: RecordStockAdjustmentInput) {
      assertInteger(input.qtyDeltaMilli, 'qtyDeltaMilli');
      if (input.qtyDeltaMilli === 0) {
        throw new Error('qtyDeltaMilli cannot be zero');
      }
      const reason = input.reason.trim();
      if (!reason) {
        throw new Error('Adjustment reason is required');
      }

      return db.transaction(async (tx) => {
        const productRow = await tx.queryOne<ProductRow>(
          'SELECT * FROM products WHERE id = ? AND deleted_at IS NULL',
          [input.productId],
        );
        if (!productRow) {
          throw new Error(`Product not found: ${input.productId}`);
        }

        const newStockMilli = productRow.stock_milli + input.qtyDeltaMilli;
        const now = new Date().toISOString();
        const entryId = generateUuidV7();

        await tx.execute(
          'UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?',
          [newStockMilli, now, input.productId],
        );

        await tx.execute(
          `INSERT INTO stock_ledger (
             id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
             created_at, updated_at, deleted_at
           ) VALUES (?, ?, 'ajuste_manual', ?, ?, ?, ?, ?, ?, NULL)`,
          [
            entryId,
            input.productId,
            input.qtyDeltaMilli,
            productRow.cost_cents,
            reason,
            input.referenceId ?? null,
            now,
            now,
          ],
        );

        const updatedProduct = await tx.queryOne<ProductRow>(
          'SELECT * FROM products WHERE id = ?',
          [input.productId],
        );
        const entryRow = await tx.queryOne<StockLedgerRow>(
          'SELECT * FROM stock_ledger WHERE id = ?',
          [entryId],
        );
        return {
          product: mapProduct(updatedProduct!),
          entry: mapStockLedger(entryRow!),
        };
      });
    },

    async listStockLedger(options?: ListStockLedgerOptions): Promise<StockLedgerEntry[]> {
      const conditions: string[] = ['deleted_at IS NULL'];
      const params: Array<string | number> = [];

      if (options?.productId) {
        conditions.push('product_id = ?');
        params.push(options.productId);
      }
      if (options?.type) {
        conditions.push('type = ?');
        params.push(options.type);
      }

      const limitClause = options?.limit ? `LIMIT ${Math.max(1, Math.floor(options.limit))}` : '';
      const rows = await db.query<StockLedgerRow>(
        `SELECT * FROM stock_ledger
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         ${limitClause}`,
        params,
      );
      return rows.map(mapStockLedger);
    },

    // -------------------------------------------------------------------------
    // Cash Sessions
    // -------------------------------------------------------------------------
    async openCashSession(input: OpenCashSessionInput): Promise<CashSession> {
      assertInteger(input.openingFloatCents, 'openingFloatCents');
      if (input.openingFloatCents < 0) {
        throw new Error('openingFloatCents cannot be negative');
      }

      return db.transaction(async (tx) => {
        const existingOpen = await tx.queryOne<CashSessionRow>(
          "SELECT * FROM cash_sessions WHERE status = 'open' AND deleted_at IS NULL LIMIT 1",
        );
        if (existingOpen) {
          throw new Error('A cash session is already open');
        }

        const id = generateUuidV7();
        const now = new Date().toISOString();

        await tx.execute(
          `INSERT INTO cash_sessions (
             id, opening_float_cents, expected_cash_cents, counted_cash_cents,
             difference_cents, status, notes, opened_at, closed_at,
             created_at, updated_at, deleted_at
           ) VALUES (?, ?, NULL, NULL, NULL, 'open', ?, ?, NULL, ?, ?, NULL)`,
          [id, input.openingFloatCents, input.notes ?? null, now, now, now],
        );

        const row = await tx.queryOne<CashSessionRow>('SELECT * FROM cash_sessions WHERE id = ?', [
          id,
        ]);
        return mapCashSession(row!);
      });
    },

    async getOpenCashSession(): Promise<CashSession | null> {
      const row = await db.queryOne<CashSessionRow>(
        "SELECT * FROM cash_sessions WHERE status = 'open' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1",
      );
      return row ? mapCashSession(row) : null;
    },

    async recordCashMovement(input: RecordCashMovementInput): Promise<CashMovement> {
      assertInteger(input.amountCents, 'amountCents');
      if (input.amountCents <= 0) {
        throw new Error('amountCents must be greater than zero');
      }
      const reason = input.reason.trim();
      if (!reason) {
        throw new Error('Cash movement reason is required');
      }

      return db.transaction(async (tx) => {
        const session = await tx.queryOne<CashSessionRow>(
          'SELECT * FROM cash_sessions WHERE id = ? AND deleted_at IS NULL',
          [input.cashSessionId],
        );
        if (!session) {
          throw new Error(`Cash session not found: ${input.cashSessionId}`);
        }
        if (session.status !== 'open') {
          throw new Error('Cannot record cash movement on a closed session');
        }

        const id = generateUuidV7();
        const now = new Date().toISOString();

        await tx.execute(
          `INSERT INTO cash_movements (
             id, cash_session_id, type, amount_cents, reason, created_at, updated_at, deleted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
          [id, input.cashSessionId, input.type, input.amountCents, reason, now, now],
        );

        const row = await tx.queryOne<CashMovementRow>('SELECT * FROM cash_movements WHERE id = ?', [
          id,
        ]);
        return mapCashMovement(row!);
      });
    },

    async listCashMovements(cashSessionId: string): Promise<CashMovement[]> {
      const rows = await db.query<CashMovementRow>(
        'SELECT * FROM cash_movements WHERE cash_session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC',
        [cashSessionId],
      );
      return rows.map(mapCashMovement);
    },

    async getCashSessionExpectedCents(cashSessionId: string): Promise<number> {
      return computeExpectedCashCents(db, cashSessionId);
    },

    async closeCashSession(input: CloseCashSessionInput): Promise<CashSession> {
      assertInteger(input.countedCashCents, 'countedCashCents');
      if (input.countedCashCents < 0) {
        throw new Error('countedCashCents cannot be negative');
      }

      return db.transaction(async (tx) => {
        const session = await tx.queryOne<CashSessionRow>(
          'SELECT * FROM cash_sessions WHERE id = ? AND deleted_at IS NULL',
          [input.cashSessionId],
        );
        if (!session) {
          throw new Error(`Cash session not found: ${input.cashSessionId}`);
        }
        if (session.status !== 'open') {
          throw new Error('Cash session is already closed');
        }

        const expectedCashCents = await computeExpectedCashCents(tx, input.cashSessionId);
        const differenceCents = input.countedCashCents - expectedCashCents;
        const now = new Date().toISOString();
        const notes = input.notes !== undefined ? input.notes : session.notes;

        await tx.execute(
          `UPDATE cash_sessions
           SET expected_cash_cents = ?, counted_cash_cents = ?, difference_cents = ?,
               status = 'closed', notes = ?, closed_at = ?, updated_at = ?
           WHERE id = ?`,
          [expectedCashCents, input.countedCashCents, differenceCents, notes, now, now, input.cashSessionId],
        );

        const updated = await tx.queryOne<CashSessionRow>(
          'SELECT * FROM cash_sessions WHERE id = ?',
          [input.cashSessionId],
        );
        return mapCashSession(updated!);
      });
    },

    async listCashSessions(limit?: number): Promise<CashSession[]> {
      const limitClause = limit ? `LIMIT ${Math.max(1, Math.floor(limit))}` : '';
      const rows = await db.query<CashSessionRow>(
        `SELECT * FROM cash_sessions WHERE deleted_at IS NULL ORDER BY opened_at DESC, id DESC ${limitClause}`,
      );
      return rows.map(mapCashSession);
    },

    // -------------------------------------------------------------------------
    // Sales
    // -------------------------------------------------------------------------
    async createSale(input: CreateSaleInput): Promise<CreateSaleResult> {
      return db.transaction((tx) => executeCreateSaleInTx(tx, input));
    },

    async updateSale(saleId: string, input: UpdateSaleInput): Promise<CreateSaleResult> {
      return db.transaction(async (tx) => {
        const saleRow = await tx.queryOne<SaleRow>(
          'SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL',
          [saleId],
        );
        if (!saleRow) {
          throw new Error(`Sale not found: ${saleId}`);
        }
        if (saleRow.status !== 'completed') {
          throw new Error('Only completed sales can be updated');
        }

        const nextReviewStatus: SaleReviewStatus =
          input.reviewStatus !== undefined
            ? input.reviewStatus
            : (saleRow.review_status ?? 'pending_review');
        assertSaleReviewStatus(nextReviewStatus);

        const nextCustomerName =
          input.customerName !== undefined
            ? normalizeOptionalText(input.customerName)
            : (saleRow.customer_name ?? null);
        const nextCustomerEmail =
          input.customerEmail !== undefined
            ? normalizeOptionalText(input.customerEmail)
            : (saleRow.customer_email ?? null);
        const nextCustomerPhone =
          input.customerPhone !== undefined
            ? normalizeOptionalText(input.customerPhone)
            : (saleRow.customer_phone ?? null);
        const nextNotes =
          input.notes !== undefined
            ? normalizeOptionalText(input.notes)
            : (saleRow.notes ?? null);

        let preparedItems: PreparedLineItem[] | null = null;
        let nextSubtotalCents = saleRow.subtotal_cents ?? saleRow.total_cents;
        let nextTaxCents = saleRow.tax_cents ?? 0;
        let nextTotalCents = saleRow.total_cents;

        if (input.items !== undefined) {
          const existingRewardItem = await tx.queryOne<{ id: string }>(
            'SELECT id FROM sale_items WHERE sale_id = ? AND is_loyalty_reward = 1 AND deleted_at IS NULL LIMIT 1',
            [saleId],
          );
          if (
            (saleRow.loyalty_earned_cents ?? 0) > 0 ||
            (saleRow.loyalty_rewards_unlocked ?? 0) > 0 ||
            (saleRow.loyalty_rewards_redeemed ?? 0) > 0 ||
            existingRewardItem !== null
          ) {
            throw new Error(
              'Cannot edit items on a sale with loyalty activity; void and recreate the sale instead',
            );
          }
          const prepared = await prepareLineItems(tx, input.items);
          preparedItems = prepared.preparedItems;
          nextSubtotalCents = prepared.subtotalCents;
          nextTaxCents = prepared.taxCents;
          nextTotalCents = prepared.totalCents;
        }

        let preparedPayments: PreparedPayment[] | null = null;
        if (input.payments !== undefined) {
          preparedPayments = await prepareSalePayments(tx, input.payments, nextTotalCents);
        } else if (input.items !== undefined) {
          const existingPaymentsRow = await tx.queryOne<{ total: number | null }>(
            'SELECT SUM(amount_cents) AS total FROM sale_payments WHERE sale_id = ? AND deleted_at IS NULL',
            [saleId],
          );
          const existingPaymentsTotal = existingPaymentsRow?.total ?? 0;
          if (existingPaymentsTotal !== nextTotalCents) {
            throw new Error(
              `Existing payments sum (${existingPaymentsTotal}) does not match updated sale total (${nextTotalCents})`,
            );
          }
        }

        const now = new Date().toISOString();
        const negativeStockWarnings: NegativeStockWarning[] = [];

        if (preparedItems !== null) {
          const previousItems = await tx.query<SaleItemRow>(
            'SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL',
            [saleId],
          );

          // Restore previous stock via immutable 'estorno' ledger entries
          for (const prev of previousItems) {
            await tx.execute(
              'UPDATE products SET stock_milli = stock_milli + ?, updated_at = ? WHERE id = ?',
              [prev.qty_milli, now, prev.product_id],
            );

            await tx.execute(
              `INSERT INTO stock_ledger (
                 id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, 'estorno', ?, ?, 'Estorno: edição de venda', ?, ?, ?, NULL)`,
              [
                generateUuidV7(),
                prev.product_id,
                prev.qty_milli,
                prev.unit_cost_cents,
                saleId,
                now,
                now,
              ],
            );
          }

          await tx.execute(
            'UPDATE sale_items SET deleted_at = ?, updated_at = ? WHERE sale_id = ? AND deleted_at IS NULL',
            [now, now, saleId],
          );

          // Re-read post-estorno stock per unique product to compute exact resulting stock
          const stockByProductId = new Map<string, number>();

          for (const prep of preparedItems) {
            let currentStock: number;
            if (stockByProductId.has(prep.product.id)) {
              currentStock = stockByProductId.get(prep.product.id)!;
            } else {
              const freshProduct = await tx.queryOne<{ stock_milli: number }>(
                'SELECT stock_milli FROM products WHERE id = ?',
                [prep.product.id],
              );
              currentStock = freshProduct ? freshProduct.stock_milli : prep.product.stock_milli;
            }

            const resultingStockMilli = currentStock - prep.qtyMilli;
            stockByProductId.set(prep.product.id, resultingStockMilli);

            await tx.execute(
              `INSERT INTO sale_items (
                 id, sale_id, product_id, product_name, unit, qty_milli,
                 unit_price_cents, unit_cost_cents, line_total_cents, tax_rate_bps, tax_cents,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
              [
                generateUuidV7(),
                saleId,
                prep.product.id,
                prep.product.name,
                prep.product.unit,
                prep.qtyMilli,
                prep.product.price_cents,
                prep.product.cost_cents,
                prep.lineTotalCents,
                prep.taxRateBps,
                prep.taxCents,
                now,
                now,
              ],
            );

            await tx.execute(
              'UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?',
              [resultingStockMilli, now, prep.product.id],
            );

            await tx.execute(
              `INSERT INTO stock_ledger (
                 id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, 'saida_venda', ?, ?, 'Venda (editada)', ?, ?, ?, NULL)`,
              [
                generateUuidV7(),
                prep.product.id,
                -prep.qtyMilli,
                prep.product.cost_cents,
                saleId,
                now,
                now,
              ],
            );

            if (resultingStockMilli < 0) {
              const existingWarning = negativeStockWarnings.find(
                (w) => w.productId === prep.product.id,
              );
              if (existingWarning) {
                existingWarning.resultingStockMilli = resultingStockMilli;
              } else {
                negativeStockWarnings.push({
                  productId: prep.product.id,
                  productName: prep.product.name,
                  resultingStockMilli,
                });
              }
            }
          }
        }

        if (preparedPayments !== null) {
          await tx.execute(
            'UPDATE sale_payments SET deleted_at = ?, updated_at = ? WHERE sale_id = ? AND deleted_at IS NULL',
            [now, now, saleId],
          );

          for (const p of preparedPayments) {
            await tx.execute(
              `INSERT INTO sale_payments (
                 id, sale_id, method, amount_cents, received_cents, change_cents,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
              [
                generateUuidV7(),
                saleId,
                p.method,
                p.amountCents,
                p.receivedCents,
                p.changeCents,
                now,
                now,
              ],
            );
          }
        }

        await tx.execute(
          `UPDATE sales
           SET subtotal_cents = ?, tax_cents = ?, total_cents = ?,
               customer_name = ?, customer_email = ?, customer_phone = ?,
               notes = ?, review_status = ?, updated_at = ?
           WHERE id = ?`,
          [
            nextSubtotalCents,
            nextTaxCents,
            nextTotalCents,
            nextCustomerName,
            nextCustomerEmail,
            nextCustomerPhone,
            nextNotes,
            nextReviewStatus,
            now,
            saleId,
          ],
        );

        const updatedRow = await tx.queryOne<SaleRow>('SELECT * FROM sales WHERE id = ?', [saleId]);
        const sale = await loadSaleWithDetails(tx, updatedRow!);
        return { sale, negativeStockWarnings };
      });
    },

    async markSaleReviewStatus(
      saleId: string,
      reviewStatus: SaleReviewStatus,
      sentVia?: DispatchChannel,
    ): Promise<SaleWithDetails> {
      assertSaleReviewStatus(reviewStatus);
      if (sentVia !== undefined) {
        assertDispatchChannel(sentVia);
      }

      return db.transaction(async (tx) => {
        const saleRow = await tx.queryOne<SaleRow>(
          'SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL',
          [saleId],
        );
        if (!saleRow) {
          throw new Error(`Sale not found: ${saleId}`);
        }

        const now = new Date().toISOString();
        if (reviewStatus === 'sent') {
          await tx.execute(
            `UPDATE sales
             SET review_status = ?, sent_at = ?, sent_via = ?, updated_at = ?
             WHERE id = ?`,
            [reviewStatus, now, sentVia ?? null, now, saleId],
          );
        } else {
          await tx.execute(
            `UPDATE sales
             SET review_status = ?, updated_at = ?
             WHERE id = ?`,
            [reviewStatus, now, saleId],
          );
        }

        const updatedRow = await tx.queryOne<SaleRow>('SELECT * FROM sales WHERE id = ?', [saleId]);
        return loadSaleWithDetails(tx, updatedRow!);
      });
    },

    async voidSale(saleId: string, reason: string): Promise<SaleWithDetails> {
      const trimmedReason = reason.trim();
      if (!trimmedReason) {
        throw new Error('Void reason is required');
      }

      return db.transaction(async (tx) => {
        const saleRow = await tx.queryOne<SaleRow>(
          'SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL',
          [saleId],
        );
        if (!saleRow) {
          throw new Error(`Sale not found: ${saleId}`);
        }
        if (saleRow.status === 'voided') {
          throw new Error('Sale is already voided');
        }

        const now = new Date().toISOString();
        await tx.execute(
          `UPDATE sales
           SET status = 'voided', void_reason = ?, updated_at = ?
           WHERE id = ?`,
          [trimmedReason, now, saleId],
        );

        const itemRows = await tx.query<SaleItemRow>(
          'SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL',
          [saleId],
        );

        for (const item of itemRows) {
          await tx.execute(
            'UPDATE products SET stock_milli = stock_milli + ?, updated_at = ? WHERE id = ?',
            [item.qty_milli, now, item.product_id],
          );

          await tx.execute(
            `INSERT INTO stock_ledger (
               id, product_id, type, qty_milli, unit_cost_cents, reason, reference_id,
               created_at, updated_at, deleted_at
             ) VALUES (?, ?, 'estorno', ?, ?, ?, ?, ?, ?, NULL)`,
            [
              generateUuidV7(),
              item.product_id,
              item.qty_milli,
              item.unit_cost_cents,
              `Estorno: ${trimmedReason}`,
              saleId,
              now,
              now,
            ],
          );
        }

        const earnedCents = saleRow.loyalty_earned_cents ?? 0;
        const unlockedCount = saleRow.loyalty_rewards_unlocked ?? 0;
        const redeemedCount = saleRow.loyalty_rewards_redeemed ?? 0;
        if (
          saleRow.customer_id &&
          (earnedCents > 0 || unlockedCount > 0 || redeemedCount > 0)
        ) {
          const customer = await tx.queryOne<CustomerRow>(
            'SELECT * FROM customers WHERE id = ?',
            [saleRow.customer_id],
          );
          if (customer) {
            const unlockLedgerRow = await tx.queryOne<{ total_spend_delta: number | null }>(
              `SELECT SUM(spend_delta_cents) AS total_spend_delta
               FROM loyalty_ledger
               WHERE sale_id = ? AND type = 'reward_unlocked' AND deleted_at IS NULL`,
              [saleId],
            );
            const unlockedSpendDelta = unlockLedgerRow?.total_spend_delta ?? 0;
            const unlockedSpendPerReward =
              unlockedCount > 0 ? Math.abs(unlockedSpendDelta) / unlockedCount : 0;

            const availableBeforeUnlockReversal =
              customer.loyalty_rewards_available + redeemedCount;
            const actualUnlockedReversed = Math.min(unlockedCount, availableBeforeUnlockReversal);
            const spendReversalFromUnlock = Math.round(
              actualUnlockedReversed * unlockedSpendPerReward,
            );

            const nextProgressCents = Math.max(
              0,
              customer.loyalty_progress_cents - earnedCents + spendReversalFromUnlock,
            );
            const nextRewardsAvailable = Math.max(
              0,
              availableBeforeUnlockReversal - unlockedCount,
            );

            if (earnedCents > 0) {
              await tx.execute(
                `INSERT INTO loyalty_ledger (
                   id, customer_id, type, spend_delta_cents, rewards_delta,
                   sale_id, product_id, reason, created_at, updated_at, deleted_at
                 ) VALUES (?, ?, 'reversal', ?, 0, ?, NULL, ?, ?, ?, NULL)`,
                [
                  generateUuidV7(),
                  customer.id,
                  -earnedCents,
                  saleId,
                  `Reversal (void): ${trimmedReason}`,
                  now,
                  now,
                ],
              );
            }

            if (unlockedCount > 0) {
              await tx.execute(
                `INSERT INTO loyalty_ledger (
                   id, customer_id, type, spend_delta_cents, rewards_delta,
                   sale_id, product_id, reason, created_at, updated_at, deleted_at
                 ) VALUES (?, ?, 'reversal', ?, ?, ?, NULL, ?, ?, ?, NULL)`,
                [
                  generateUuidV7(),
                  customer.id,
                  spendReversalFromUnlock,
                  -unlockedCount,
                  saleId,
                  `Reversal unlocked reward(s) (void): ${trimmedReason}`,
                  now,
                  now,
                ],
              );
            }

            if (redeemedCount > 0) {
              const redeemedItems = itemRows.filter((item) => item.is_loyalty_reward === 1);
              if (redeemedItems.length === redeemedCount) {
                for (const rItem of redeemedItems) {
                  await tx.execute(
                    `INSERT INTO loyalty_ledger (
                       id, customer_id, type, spend_delta_cents, rewards_delta,
                       sale_id, product_id, reason, created_at, updated_at, deleted_at
                     ) VALUES (?, ?, 'reversal', 0, 1, ?, ?, ?, ?, ?, NULL)`,
                    [
                      generateUuidV7(),
                      customer.id,
                      saleId,
                      rItem.product_id,
                      `Reversal redeemed reward (void): ${trimmedReason}`,
                      now,
                      now,
                    ],
                  );
                }
              } else {
                await tx.execute(
                  `INSERT INTO loyalty_ledger (
                     id, customer_id, type, spend_delta_cents, rewards_delta,
                     sale_id, product_id, reason, created_at, updated_at, deleted_at
                   ) VALUES (?, ?, 'reversal', 0, ?, ?, NULL, ?, ?, ?, NULL)`,
                  [
                    generateUuidV7(),
                    customer.id,
                    redeemedCount,
                    saleId,
                    `Reversal redeemed reward(s) (void): ${trimmedReason}`,
                    now,
                    now,
                  ],
                );
              }
            }

            await tx.execute(
              `UPDATE customers
               SET loyalty_progress_cents = ?, loyalty_rewards_available = ?, updated_at = ?
               WHERE id = ?`,
              [nextProgressCents, nextRewardsAvailable, now, customer.id],
            );
          }
        }

        const updatedRow = await tx.queryOne<SaleRow>('SELECT * FROM sales WHERE id = ?', [saleId]);
        return loadSaleWithDetails(tx, updatedRow!);
      });
    },

    async listSales(options?: ListSalesOptions): Promise<SaleWithDetails[]> {
      const conditions: string[] = ['deleted_at IS NULL'];
      const params: Array<string | number> = [];

      if (options?.cashSessionId) {
        conditions.push('cash_session_id = ?');
        params.push(options.cashSessionId);
      }
      if (options?.status) {
        conditions.push('status = ?');
        params.push(options.status);
      }
      if (options?.reviewStatus) {
        assertSaleReviewStatus(options.reviewStatus);
        conditions.push('review_status = ?');
        params.push(options.reviewStatus);
      }

      const limitClause = options?.limit ? `LIMIT ${Math.max(1, Math.floor(options.limit))}` : '';
      const rows = await db.query<SaleRow>(
        `SELECT * FROM sales
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         ${limitClause}`,
        params,
      );

      const results: SaleWithDetails[] = [];
      for (const row of rows) {
        results.push(await loadSaleWithDetails(db, row));
      }
      return results;
    },

    async getSaleById(saleId: string): Promise<SaleWithDetails | null> {
      const row = await db.queryOne<SaleRow>(
        'SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL',
        [saleId],
      );
      if (!row) return null;
      return loadSaleWithDetails(db, row);
    },

    // -------------------------------------------------------------------------
    // Saved Purchases
    // -------------------------------------------------------------------------
    async createSavedPurchase(input: CreateSavedPurchaseInput): Promise<SavedPurchaseWithItems> {
      return db.transaction(async (tx) => {
        const { preparedItems, subtotalCents, taxCents, totalCents } = await prepareLineItems(
          tx,
          input.items,
        );
        const now = new Date().toISOString();
        const id = generateUuidV7();

        await tx.execute(
          `INSERT INTO saved_purchases (
             id, label, customer_name, customer_email, customer_phone, notes,
             subtotal_cents, tax_cents, total_cents, status, converted_sale_id, sent_at, sent_via,
             created_at, updated_at, deleted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, NULL, NULL, ?, ?, NULL)`,
          [
            id,
            normalizeOptionalText(input.label),
            normalizeOptionalText(input.customerName),
            normalizeOptionalText(input.customerEmail),
            normalizeOptionalText(input.customerPhone),
            normalizeOptionalText(input.notes),
            subtotalCents,
            taxCents,
            totalCents,
            now,
            now,
          ],
        );

        for (const prep of preparedItems) {
          await tx.execute(
            `INSERT INTO saved_purchase_items (
               id, saved_purchase_id, product_id, product_name, unit, qty_milli,
               unit_price_cents, line_total_cents, tax_rate_bps, tax_cents,
               created_at, updated_at, deleted_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
            [
              generateUuidV7(),
              id,
              prep.product.id,
              prep.product.name,
              prep.product.unit,
              prep.qtyMilli,
              prep.product.price_cents,
              prep.lineTotalCents,
              prep.taxRateBps,
              prep.taxCents,
              now,
              now,
            ],
          );
        }

        const row = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ?',
          [id],
        );
        return loadSavedPurchaseWithItems(tx, row!);
      });
    },

    async updateSavedPurchase(
      id: string,
      input: UpdateSavedPurchaseInput,
    ): Promise<SavedPurchaseWithItems> {
      return db.transaction(async (tx) => {
        const existing = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!existing) {
          throw new Error(`Saved purchase not found: ${id}`);
        }
        if (existing.status !== 'draft') {
          throw new Error('Only draft saved purchases can be updated');
        }

        const now = new Date().toISOString();
        let nextSubtotalCents = existing.subtotal_cents ?? existing.total_cents;
        let nextTaxCents = existing.tax_cents ?? 0;
        let nextTotalCents = existing.total_cents;

        if (input.items !== undefined) {
          const { preparedItems, subtotalCents, taxCents, totalCents } = await prepareLineItems(
            tx,
            input.items,
          );
          nextSubtotalCents = subtotalCents;
          nextTaxCents = taxCents;
          nextTotalCents = totalCents;

          await tx.execute(
            'UPDATE saved_purchase_items SET deleted_at = ?, updated_at = ? WHERE saved_purchase_id = ? AND deleted_at IS NULL',
            [now, now, id],
          );

          for (const prep of preparedItems) {
            await tx.execute(
              `INSERT INTO saved_purchase_items (
                 id, saved_purchase_id, product_id, product_name, unit, qty_milli,
                 unit_price_cents, line_total_cents, tax_rate_bps, tax_cents,
                 created_at, updated_at, deleted_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
              [
                generateUuidV7(),
                id,
                prep.product.id,
                prep.product.name,
                prep.product.unit,
                prep.qtyMilli,
                prep.product.price_cents,
                prep.lineTotalCents,
                prep.taxRateBps,
                prep.taxCents,
                now,
                now,
              ],
            );
          }
        }

        const nextLabel =
          input.label !== undefined ? normalizeOptionalText(input.label) : (existing.label ?? null);
        const nextCustomerName =
          input.customerName !== undefined
            ? normalizeOptionalText(input.customerName)
            : (existing.customer_name ?? null);
        const nextCustomerEmail =
          input.customerEmail !== undefined
            ? normalizeOptionalText(input.customerEmail)
            : (existing.customer_email ?? null);
        const nextCustomerPhone =
          input.customerPhone !== undefined
            ? normalizeOptionalText(input.customerPhone)
            : (existing.customer_phone ?? null);
        const nextNotes =
          input.notes !== undefined ? normalizeOptionalText(input.notes) : (existing.notes ?? null);

        await tx.execute(
          `UPDATE saved_purchases
           SET label = ?, customer_name = ?, customer_email = ?, customer_phone = ?,
               notes = ?, subtotal_cents = ?, tax_cents = ?, total_cents = ?, updated_at = ?
           WHERE id = ?`,
          [
            nextLabel,
            nextCustomerName,
            nextCustomerEmail,
            nextCustomerPhone,
            nextNotes,
            nextSubtotalCents,
            nextTaxCents,
            nextTotalCents,
            now,
            id,
          ],
        );

        const updated = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ?',
          [id],
        );
        return loadSavedPurchaseWithItems(tx, updated!);
      });
    },

    async getSavedPurchase(id: string): Promise<SavedPurchaseWithItems | null> {
      const row = await db.queryOne<SavedPurchaseRow>(
        'SELECT * FROM saved_purchases WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      if (!row) return null;
      return loadSavedPurchaseWithItems(db, row);
    },

    async listSavedPurchases(
      options?: ListSavedPurchasesOptions,
    ): Promise<SavedPurchaseWithItems[]> {
      const conditions: string[] = ['deleted_at IS NULL'];
      const params: Array<string | number> = [];

      if (options?.status) {
        assertSavedPurchaseStatus(options.status);
        conditions.push('status = ?');
        params.push(options.status);
      }

      const limitClause = options?.limit ? `LIMIT ${Math.max(1, Math.floor(options.limit))}` : '';
      const rows = await db.query<SavedPurchaseRow>(
        `SELECT * FROM saved_purchases
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         ${limitClause}`,
        params,
      );

      const results: SavedPurchaseWithItems[] = [];
      for (const row of rows) {
        results.push(await loadSavedPurchaseWithItems(db, row));
      }
      return results;
    },

    async markSavedPurchaseSent(
      id: string,
      sentVia: DispatchChannel,
    ): Promise<SavedPurchaseWithItems> {
      assertDispatchChannel(sentVia);

      return db.transaction(async (tx) => {
        const existing = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!existing) {
          throw new Error(`Saved purchase not found: ${id}`);
        }

        const now = new Date().toISOString();
        await tx.execute(
          'UPDATE saved_purchases SET sent_at = ?, sent_via = ?, updated_at = ? WHERE id = ?',
          [now, sentVia, now, id],
        );

        const updated = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ?',
          [id],
        );
        return loadSavedPurchaseWithItems(tx, updated!);
      });
    },

    async discardSavedPurchase(id: string): Promise<SavedPurchaseWithItems> {
      return db.transaction(async (tx) => {
        const existing = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!existing) {
          throw new Error(`Saved purchase not found: ${id}`);
        }
        if (existing.status !== 'draft') {
          throw new Error('Only draft saved purchases can be discarded');
        }

        const now = new Date().toISOString();
        await tx.execute(
          "UPDATE saved_purchases SET status = 'discarded', updated_at = ? WHERE id = ?",
          [now, id],
        );

        const updated = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ?',
          [id],
        );
        return loadSavedPurchaseWithItems(tx, updated!);
      });
    },

    async finalizeSavedPurchase(
      id: string,
      input: FinalizeSavedPurchaseInput,
    ): Promise<CreateSaleResult> {
      return db.transaction(async (tx) => {
        const draft = await tx.queryOne<SavedPurchaseRow>(
          'SELECT * FROM saved_purchases WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!draft) {
          throw new Error(`Saved purchase not found: ${id}`);
        }
        if (draft.status !== 'draft') {
          throw new Error('Only draft saved purchases can be finalized');
        }

        const draftItems = await tx.query<SavedPurchaseItemRow>(
          'SELECT * FROM saved_purchase_items WHERE saved_purchase_id = ? AND deleted_at IS NULL ORDER BY id ASC',
          [id],
        );
        if (draftItems.length === 0) {
          throw new Error('Saved purchase has no items to finalize');
        }

        const customerName =
          input.customerName !== undefined
            ? normalizeOptionalText(input.customerName)
            : (draft.customer_name ?? null);
        const customerEmail =
          input.customerEmail !== undefined
            ? normalizeOptionalText(input.customerEmail)
            : (draft.customer_email ?? null);
        const customerPhone =
          input.customerPhone !== undefined
            ? normalizeOptionalText(input.customerPhone)
            : (draft.customer_phone ?? null);
        const notes =
          input.notes !== undefined ? normalizeOptionalText(input.notes) : (draft.notes ?? null);

        const result = await executeCreateSaleInTx(tx, {
          cashSessionId: input.cashSessionId,
          items: draftItems.map((item) => ({
            productId: item.product_id,
            qtyMilli: item.qty_milli,
          })),
          payments: input.payments,
          customerName,
          customerEmail,
          customerPhone,
          notes,
          reviewStatus: input.reviewStatus,
        });

        const now = new Date().toISOString();
        await tx.execute(
          `UPDATE saved_purchases
           SET status = 'converted', converted_sale_id = ?, updated_at = ?
           WHERE id = ?`,
          [result.sale.id, now, id],
        );

        return result;
      });
    },

    // -------------------------------------------------------------------------
    // Daily Summary
    // -------------------------------------------------------------------------
    async getDailySummary(dateIso?: string): Promise<DailySummary> {
      const date = (dateIso ?? new Date().toISOString()).slice(0, 10);

      const salesCounts = await db.queryOne<{
        completed_count: number | null;
        voided_count: number | null;
        revenue_cents: number | null;
      }>(
        `SELECT
           SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
           SUM(CASE WHEN status = 'voided' THEN 1 ELSE 0 END) AS voided_count,
           SUM(CASE WHEN status = 'completed' THEN total_cents ELSE 0 END) AS revenue_cents
         FROM sales
         WHERE substr(created_at, 1, 10) = ? AND deleted_at IS NULL`,
        [date],
      );

      const completedItems = await db.query<{ qty_milli: number; unit_cost_cents: number }>(
        `SELECT si.qty_milli, si.unit_cost_cents
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE substr(s.created_at, 1, 10) = ?
           AND s.status = 'completed'
           AND s.deleted_at IS NULL
           AND si.deleted_at IS NULL`,
        [date],
      );

      let estimatedCostCents = 0;
      for (const item of completedItems) {
        estimatedCostCents += calculateLineTotalCents(item.qty_milli, item.unit_cost_cents);
      }

      const revenueCents = salesCounts?.revenue_cents ?? 0;
      const estimatedProfitCents = revenueCents - estimatedCostCents;

      const paymentRows = await db.query<{
        method: PaymentMethod;
        total_cents: number;
        cnt: number;
      }>(
        `SELECT sp.method, SUM(sp.amount_cents) AS total_cents, COUNT(*) AS cnt
         FROM sale_payments sp
         INNER JOIN sales s ON s.id = sp.sale_id
         WHERE substr(s.created_at, 1, 10) = ?
           AND s.status = 'completed'
           AND s.deleted_at IS NULL
           AND sp.deleted_at IS NULL
         GROUP BY sp.method`,
        [date],
      );

      const settings = await readStoreSettings(db);
      const methodMap = new Map<PaymentMethod, PaymentMethodSummary>();
      for (const m of settings.paymentMethods) {
        methodMap.set(m.id, { method: m.id, totalCents: 0, count: 0 });
      }
      for (const row of paymentRows) {
        methodMap.set(row.method, {
          method: row.method,
          totalCents: row.total_cents,
          count: row.cnt,
        });
      }

      const movementsRow = await db.queryOne<{
        sangria_total: number | null;
        reforco_total: number | null;
      }>(
        `SELECT
           SUM(CASE WHEN type = 'sangria' THEN amount_cents ELSE 0 END) AS sangria_total,
           SUM(CASE WHEN type = 'reforco' THEN amount_cents ELSE 0 END) AS reforco_total
         FROM cash_movements
         WHERE substr(created_at, 1, 10) = ? AND deleted_at IS NULL`,
        [date],
      );

      const sangriaTotalCents = movementsRow?.sangria_total ?? 0;
      const reforcoTotalCents = movementsRow?.reforco_total ?? 0;

      const productRows = await db.query<ProductRow>(
        'SELECT * FROM products WHERE deleted_at IS NULL ORDER BY stock_milli ASC, name ASC',
      );
      const products = productRows.map(mapProduct);
      const negativeStockProducts = products.filter((p) => p.stockMilli < 0);
      const lowStockProducts = products.filter(
        (p) =>
          p.stockMilli === 0 ||
          (p.stockMilli > 0 && p.minStockMilli > 0 && p.stockMilli <= p.minStockMilli),
      );

      return {
        date,
        completedSalesCount: salesCounts?.completed_count ?? 0,
        voidedSalesCount: salesCounts?.voided_count ?? 0,
        revenueCents,
        estimatedCostCents,
        estimatedProfitCents,
        paymentsByMethod: Array.from(methodMap.values()),
        cashMovements: {
          sangriaTotalCents,
          reforcoTotalCents,
          netCents: reforcoTotalCents - sangriaTotalCents,
        },
        lowStockProducts,
        negativeStockProducts,
      };
    },

    // -------------------------------------------------------------------------
    // Customers & Loyalty
    // -------------------------------------------------------------------------
    async createCustomer(input: CreateCustomerInput): Promise<Customer> {
      const name = normalizeOptionalText(input.name);
      const email = normalizeOptionalText(input.email);
      const birthday = normalizeAndValidateBirthday(input.birthday);
      const notes = normalizeOptionalText(input.notes);
      const whatsappOptIn = Boolean(input.whatsappOptIn);

      return db.transaction(async (tx) => {
        const settings = await readStoreSettings(tx);
        const defaultCc = inferDefaultPhoneCountryCode(
          settings.currencyCode,
          settings.loyaltyConfig.defaultPhoneCountryCode,
        );
        const { phone, phoneNormalized } = normalizeAndValidatePhone(input.phone, defaultCc);

        const existing = await tx.queryOne<{ id: string }>(
          'SELECT id FROM customers WHERE phone_normalized = ? AND deleted_at IS NULL LIMIT 1',
          [phoneNormalized],
        );
        if (existing) {
          throw new Error(`Customer with phone ${phone} already exists`);
        }

        const id = generateUuidV7();
        const now = new Date().toISOString();
        const whatsappOptInAt = whatsappOptIn ? now : null;

        await tx.execute(
          `INSERT INTO customers (
             id, phone, phone_normalized, name, email, birthday, notes,
             whatsapp_opt_in, whatsapp_opt_in_at,
             loyalty_progress_cents, loyalty_rewards_available,
             last_purchase_at, created_at, updated_at, deleted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?, NULL)`,
          [
            id,
            phone,
            phoneNormalized,
            name,
            email,
            birthday,
            notes,
            whatsappOptIn ? 1 : 0,
            whatsappOptInAt,
            now,
            now,
          ],
        );

        const row = await tx.queryOne<CustomerRow>('SELECT * FROM customers WHERE id = ?', [id]);
        return mapCustomer(row!);
      });
    },

    async updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer> {
      return db.transaction(async (tx) => {
        const existing = await tx.queryOne<CustomerRow>(
          'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!existing) {
          throw new Error(`Customer not found: ${id}`);
        }

        let phone = existing.phone;
        let phoneNormalized = existing.phone_normalized;
        if (input.phone !== undefined) {
          const settings = await readStoreSettings(tx);
          const defaultCc = inferDefaultPhoneCountryCode(
            settings.currencyCode,
            settings.loyaltyConfig.defaultPhoneCountryCode,
          );
          const parsed = normalizeAndValidatePhone(input.phone, defaultCc);
          phone = parsed.phone;
          phoneNormalized = parsed.phoneNormalized;
          if (phoneNormalized !== existing.phone_normalized) {
            const conflict = await tx.queryOne<{ id: string }>(
              'SELECT id FROM customers WHERE phone_normalized = ? AND id != ? AND deleted_at IS NULL LIMIT 1',
              [phoneNormalized, id],
            );
            if (conflict) {
              throw new Error(`Customer with phone ${phone} already exists`);
            }
          }
        }

        const name =
          input.name !== undefined ? normalizeOptionalText(input.name) : (existing.name ?? null);
        const email =
          input.email !== undefined ? normalizeOptionalText(input.email) : (existing.email ?? null);
        const birthday =
          input.birthday !== undefined
            ? normalizeAndValidateBirthday(input.birthday)
            : (existing.birthday ?? null);
        const notes =
          input.notes !== undefined ? normalizeOptionalText(input.notes) : (existing.notes ?? null);

        const now = new Date().toISOString();
        let whatsappOptIn = existing.whatsapp_opt_in;
        let whatsappOptInAt = existing.whatsapp_opt_in_at ?? null;
        if (input.whatsappOptIn !== undefined) {
          const nextOptIn = input.whatsappOptIn ? 1 : 0;
          if (nextOptIn === 1 && existing.whatsapp_opt_in === 0) {
            whatsappOptInAt = now;
          } else if (nextOptIn === 0) {
            whatsappOptInAt = null;
          }
          whatsappOptIn = nextOptIn;
        }

        await tx.execute(
          `UPDATE customers
           SET phone = ?, phone_normalized = ?, name = ?, email = ?, birthday = ?,
               notes = ?, whatsapp_opt_in = ?, whatsapp_opt_in_at = ?, updated_at = ?
           WHERE id = ?`,
          [
            phone,
            phoneNormalized,
            name,
            email,
            birthday,
            notes,
            whatsappOptIn,
            whatsappOptInAt,
            now,
            id,
          ],
        );

        const updated = await tx.queryOne<CustomerRow>('SELECT * FROM customers WHERE id = ?', [id]);
        return mapCustomer(updated!);
      });
    },

    async softDeleteCustomer(id: string): Promise<void> {
      const now = new Date().toISOString();
      const result = await db.execute(
        'UPDATE customers SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
        [now, now, id],
      );
      if (result.changes === 0) {
        throw new Error(`Customer not found: ${id}`);
      }
    },

    async getCustomerById(id: string): Promise<Customer | null> {
      const row = await db.queryOne<CustomerRow>(
        'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      if (!row) return null;

      const settings = await readStoreSettings(db);
      const now = new Date().toISOString();
      if (!shouldExpireLoyalty(row, settings.loyaltyConfig, now)) {
        return mapCustomer(row);
      }

      return db.transaction(async (tx) => {
        const fresh = await tx.queryOne<CustomerRow>(
          'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
          [id],
        );
        if (!fresh) return null;
        const freshSettings = await readStoreSettings(tx);
        const updated = await applyExpirationIfNeeded(tx, fresh, freshSettings.loyaltyConfig, now);
        return mapCustomer(updated);
      });
    },

    async getCustomerByPhone(phone: string): Promise<Customer | null> {
      const rawDigits = normalizePhone(phone);
      if (!rawDigits) return null;

      const settings = await readStoreSettings(db);
      const defaultCc = inferDefaultPhoneCountryCode(
        settings.currencyCode,
        settings.loyaltyConfig.defaultPhoneCountryCode,
      );
      const e164 = normalizePhoneE164(phone, defaultCc);

      const row = await db.queryOne<CustomerRow>(
        'SELECT * FROM customers WHERE phone_normalized IN (?, ?) AND deleted_at IS NULL LIMIT 1',
        [e164, rawDigits],
      );
      if (!row) return null;

      const now = new Date().toISOString();
      if (!shouldExpireLoyalty(row, settings.loyaltyConfig, now)) {
        return mapCustomer(row);
      }

      return db.transaction(async (tx) => {
        const fresh = await tx.queryOne<CustomerRow>(
          'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
          [row.id],
        );
        if (!fresh) return null;
        const freshSettings = await readStoreSettings(tx);
        const updated = await applyExpirationIfNeeded(tx, fresh, freshSettings.loyaltyConfig, now);
        return mapCustomer(updated);
      });
    },

    async listCustomers(options?: ListCustomersOptions): Promise<CustomerSummary[]> {
      if (options?.birthdayMonth !== undefined) {
        assertInteger(options.birthdayMonth, 'birthdayMonth');
        if (options.birthdayMonth < 1 || options.birthdayMonth > 12) {
          throw new Error('birthdayMonth must be between 1 and 12');
        }
      }

      const conditions: string[] = ['deleted_at IS NULL'];
      const params: Array<string | number> = [];

      if (options?.whatsappOptInOnly) {
        conditions.push('whatsapp_opt_in = 1');
      }

      if (options?.search && options.search.trim().length > 0) {
        const trimmed = options.search.trim();
        const pattern = `%${trimmed}%`;
        const digits = normalizePhone(trimmed);
        if (digits.length > 0) {
          conditions.push('(name LIKE ? OR phone LIKE ? OR phone_normalized LIKE ?)');
          params.push(pattern, pattern, `%${digits}%`);
        } else {
          conditions.push('(name LIKE ? OR phone LIKE ?)');
          params.push(pattern, pattern);
        }
      }

      const rows = await db.query<CustomerRow>(
        `SELECT * FROM customers
         WHERE ${conditions.join(' AND ')}
         ORDER BY COALESCE(NULLIF(name, ''), phone) ASC, phone ASC`,
        params,
      );

      const settings = await readStoreSettings(db);
      const now = new Date().toISOString();
      const hydratedRows: CustomerRow[] = [];

      for (const row of rows) {
        if (shouldExpireLoyalty(row, settings.loyaltyConfig, now)) {
          const refreshed = await db.transaction(async (tx) => {
            const fresh = await tx.queryOne<CustomerRow>(
              'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
              [row.id],
            );
            if (!fresh) return null;
            const freshSettings = await readStoreSettings(tx);
            return applyExpirationIfNeeded(tx, fresh, freshSettings.loyaltyConfig, now);
          });
          if (refreshed) hydratedRows.push(refreshed);
        } else {
          hydratedRows.push(row);
        }
      }

      const filteredRows = hydratedRows.filter((row) => {
        if (options?.hasAvailableRewards === true && row.loyalty_rewards_available <= 0) {
          return false;
        }
        if (options?.hasAvailableRewards === false && row.loyalty_rewards_available > 0) {
          return false;
        }
        if (options?.birthdayMonth !== undefined) {
          if (extractBirthdayMonth(row.birthday) !== options.birthdayMonth) {
            return false;
          }
        }
        return true;
      });

      if (filteredRows.length === 0) {
        return [];
      }

      const statsRows = await db.query<{
        customer_id: string;
        total_spent_cents: number | null;
        purchase_count: number;
      }>(
        `SELECT
           customer_id,
           SUM(total_cents) AS total_spent_cents,
           COUNT(*) AS purchase_count
         FROM sales
         WHERE customer_id IS NOT NULL
           AND status = 'completed'
           AND deleted_at IS NULL
         GROUP BY customer_id`,
      );
      const statsMap = new Map<string, { totalSpentCents: number; purchaseCount: number }>();
      for (const s of statsRows) {
        statsMap.set(s.customer_id, {
          totalSpentCents: s.total_spent_cents ?? 0,
          purchaseCount: s.purchase_count ?? 0,
        });
      }

      return filteredRows.map((row) => {
        const stats = statsMap.get(row.id) ?? { totalSpentCents: 0, purchaseCount: 0 };
        const avgTicketCents =
          stats.purchaseCount > 0 ? Math.round(stats.totalSpentCents / stats.purchaseCount) : 0;
        return {
          ...mapCustomer(row),
          totalSpentCents: stats.totalSpentCents,
          purchaseCount: stats.purchaseCount,
          avgTicketCents,
        };
      });
    },

    async getCustomerProfile(customerId: string): Promise<CustomerProfile | null> {
      const existing = await db.queryOne<CustomerRow>(
        'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
        [customerId],
      );
      if (!existing) return null;

      const settings = await readStoreSettings(db);
      const now = new Date().toISOString();
      let customerRow = existing;
      if (shouldExpireLoyalty(existing, settings.loyaltyConfig, now)) {
        const refreshed = await db.transaction(async (tx) => {
          const fresh = await tx.queryOne<CustomerRow>(
            'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
            [customerId],
          );
          if (!fresh) return null;
          const freshSettings = await readStoreSettings(tx);
          return applyExpirationIfNeeded(tx, fresh, freshSettings.loyaltyConfig, now);
        });
        if (!refreshed) return null;
        customerRow = refreshed;
      }

      const saleRows = await db.query<SaleRow>(
        `SELECT * FROM sales
         WHERE customer_id = ? AND status = 'completed' AND deleted_at IS NULL
         ORDER BY created_at DESC, id DESC`,
        [customerId],
      );

      let totalSpentCents = 0;
      const recentSales: SaleWithDetails[] = [];
      for (const sRow of saleRows) {
        totalSpentCents += sRow.total_cents;
        recentSales.push(await loadSaleWithDetails(db, sRow));
      }
      const purchaseCount = saleRows.length;
      const avgTicketCents = purchaseCount > 0 ? Math.round(totalSpentCents / purchaseCount) : 0;

      const topProductRows = await db.query<{
        product_id: string;
        product_name: string;
        unit: 'un' | 'kg';
        total_qty_milli: number;
        total_spent_cents: number;
        purchase_count: number;
      }>(
        `SELECT
           si.product_id,
           MAX(si.product_name) AS product_name,
           MAX(si.unit) AS unit,
           SUM(si.qty_milli) AS total_qty_milli,
           SUM(si.line_total_cents) AS total_spent_cents,
           COUNT(DISTINCT si.sale_id) AS purchase_count
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.customer_id = ?
           AND s.status = 'completed'
           AND s.deleted_at IS NULL
           AND si.deleted_at IS NULL
         GROUP BY si.product_id
         ORDER BY total_spent_cents DESC, total_qty_milli DESC
         LIMIT 10`,
        [customerId],
      );

      const topProducts: CustomerTopProduct[] = topProductRows.map((row) => ({
        productId: row.product_id,
        productName: row.product_name,
        unit: row.unit,
        totalQtyMilli: row.total_qty_milli,
        totalSpentCents: row.total_spent_cents,
        purchaseCount: row.purchase_count,
      }));

      const ledgerRows = await db.query<LoyaltyLedgerRow>(
        `SELECT * FROM loyalty_ledger
         WHERE customer_id = ? AND deleted_at IS NULL
         ORDER BY created_at DESC, id DESC`,
        [customerId],
      );

      return {
        customer: mapCustomer(customerRow),
        totalSpentCents,
        purchaseCount,
        avgTicketCents,
        topProducts,
        recentSales,
        loyaltyLedger: ledgerRows.map(mapLoyaltyLedger),
      };
    },

    async adjustCustomerLoyalty(input: AdjustCustomerLoyaltyInput) {
      const spendDeltaCents = input.spendDeltaCents ?? 0;
      const rewardsDelta = input.rewardsDelta ?? 0;
      assertInteger(spendDeltaCents, 'spendDeltaCents');
      assertInteger(rewardsDelta, 'rewardsDelta');
      if (spendDeltaCents === 0 && rewardsDelta === 0) {
        throw new Error('At least one of spendDeltaCents or rewardsDelta must be non-zero');
      }
      const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
      if (!reason) {
        throw new Error('Adjustment reason is required');
      }

      return db.transaction(async (tx) => {
        const rawCustomer = await tx.queryOne<CustomerRow>(
          'SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL',
          [input.customerId],
        );
        if (!rawCustomer) {
          throw new Error(`Customer not found: ${input.customerId}`);
        }

        const now = new Date().toISOString();
        const settings = await readStoreSettings(tx);
        const customer = await applyExpirationIfNeeded(tx, rawCustomer, settings.loyaltyConfig, now);

        const nextProgressCents = customer.loyalty_progress_cents + spendDeltaCents;
        const nextRewardsAvailable = customer.loyalty_rewards_available + rewardsDelta;
        if (nextProgressCents < 0) {
          throw new Error('Resulting loyalty progress cannot be negative');
        }
        if (nextRewardsAvailable < 0) {
          throw new Error('Resulting loyalty rewards cannot be negative');
        }

        const entryId = generateUuidV7();
        await tx.execute(
          `INSERT INTO loyalty_ledger (
             id, customer_id, type, spend_delta_cents, rewards_delta,
             sale_id, product_id, reason, created_at, updated_at, deleted_at
           ) VALUES (?, ?, 'manual_adjust', ?, ?, NULL, NULL, ?, ?, ?, NULL)`,
          [entryId, customer.id, spendDeltaCents, rewardsDelta, reason, now, now],
        );

        await tx.execute(
          `UPDATE customers
           SET loyalty_progress_cents = ?, loyalty_rewards_available = ?, updated_at = ?
           WHERE id = ?`,
          [nextProgressCents, nextRewardsAvailable, now, customer.id],
        );

        const updatedCustomer = await tx.queryOne<CustomerRow>(
          'SELECT * FROM customers WHERE id = ?',
          [customer.id],
        );
        const entryRow = await tx.queryOne<LoyaltyLedgerRow>(
          'SELECT * FROM loyalty_ledger WHERE id = ?',
          [entryId],
        );
        return {
          customer: mapCustomer(updatedCustomer!),
          entry: mapLoyaltyLedger(entryRow!),
        };
      });
    },

    async listLoyaltyLedger(options?: ListLoyaltyLedgerOptions): Promise<LoyaltyLedgerEntry[]> {
      const conditions: string[] = ['deleted_at IS NULL'];
      const params: Array<string | number> = [];

      if (options?.customerId) {
        conditions.push('customer_id = ?');
        params.push(options.customerId);
      }

      const limitClause = options?.limit ? `LIMIT ${Math.max(1, Math.floor(options.limit))}` : '';
      const rows = await db.query<LoyaltyLedgerRow>(
        `SELECT * FROM loyalty_ledger
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         ${limitClause}`,
        params,
      );
      return rows.map(mapLoyaltyLedger);
    },

    async redeemCustomerReward(input: RedeemCustomerRewardInput): Promise<CreateSaleResult> {
      return db.transaction(async (tx) => {
        const settings = await readStoreSettings(tx);
        const rewardCfg = settings.loyaltyConfig.rewardProducts.find(
          (rp) => rp.productId === input.productId,
        );
        if (!rewardCfg) {
          throw new Error(`Product is not configured as a loyalty reward: ${input.productId}`);
        }
        const qtyMilli = input.qtyMilli ?? rewardCfg.qtyMilli;
        assertInteger(qtyMilli, 'qtyMilli');
        if (qtyMilli <= 0) {
          throw new Error('qtyMilli must be greater than zero');
        }

        return executeCreateSaleInTx(tx, {
          cashSessionId: input.cashSessionId,
          customerId: input.customerId,
          items: [{ productId: input.productId, qtyMilli, isLoyaltyReward: true }],
          payments: [],
          notes: input.notes ?? null,
        });
      });
    },

    // -------------------------------------------------------------------------
    // Store Settings
    // -------------------------------------------------------------------------
    async getStoreSettings(): Promise<StoreSettings> {
      return readStoreSettings(db);
    },

    async updateStoreSettings(patch: Partial<StoreSettings>): Promise<StoreSettings> {
      return db.transaction(async (tx) => {
        const current = await readStoreSettings(tx);
        const merged = normalizeStoreSettings({
          ...current,
          ...patch,
          paymentMethods: patch.paymentMethods ?? current.paymentMethods,
          dispatchConfig:
            patch.dispatchConfig !== undefined
              ? { ...current.dispatchConfig, ...patch.dispatchConfig }
              : current.dispatchConfig,
          loyaltyConfig:
            patch.loyaltyConfig !== undefined
              ? {
                  ...current.loyaltyConfig,
                  ...patch.loyaltyConfig,
                  rewardProducts:
                    patch.loyaltyConfig.rewardProducts ?? current.loyaltyConfig.rewardProducts,
                }
              : current.loyaltyConfig,
        });
        const now = new Date().toISOString();
        await tx.execute(
          `INSERT INTO store_settings (key, value_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
          [STORE_CONFIG_KEY, JSON.stringify(merged), now],
        );
        return merged;
      });
    },
  };
}
