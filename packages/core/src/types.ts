export type ProductUnit = 'un' | 'kg';

export type StockMovementType =
  | 'entrada_compra'
  | 'saida_venda'
  | 'ajuste_manual'
  | 'estorno';

export type CashSessionStatus = 'open' | 'closed';

export type CashMovementType = 'sangria' | 'reforco';

export type SaleStatus = 'completed' | 'voided';

export type SaleReviewStatus = 'pending_review' | 'validated' | 'sent';

export type SavedPurchaseStatus = 'draft' | 'converted' | 'discarded';

export type DispatchChannel = 'clipboard' | 'email' | 'sms' | 'whatsapp' | 'share' | 'webhook';

export interface DispatchConfig {
  webhookUrl: string | null;
  webhookAuthHeader: string | null;
  defaultEmail: string | null;
  defaultPhone: string | null;
  autoSendOnValidate: boolean;
}

export const DEFAULT_DISPATCH_CONFIG: DispatchConfig = {
  webhookUrl: null,
  webhookAuthHeader: null,
  defaultEmail: null,
  defaultPhone: null,
  autoSendOnValidate: false,
};

export interface LoyaltyRewardProductConfig {
  productId: string;
  qtyMilli: number;
}

export interface LoyaltyConfig {
  enabled: boolean;
  spendThresholdCents: number;
  expirationDays: number | null;
  defaultPhoneCountryCode: string | null;
  messageTemplate?: string | null;
  rewardProducts: LoyaltyRewardProductConfig[];
}

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = {
  enabled: false,
  spendThresholdCents: 10000,
  expirationDays: null,
  defaultPhoneCountryCode: null,
  messageTemplate: null,
  rewardProducts: [],
};

export type LoyaltyLedgerType =
  | 'earn'
  | 'reward_unlocked'
  | 'redeem'
  | 'reversal'
  | 'expiration'
  | 'manual_adjust';

export type PaymentMethod = string;

export type PaymentMethodIcon = 'banknote' | 'qrcode' | 'card' | 'ticket' | 'wallet';

export interface PaymentMethodConfig {
  id: string;
  label: string;
  enabled: boolean;
  isCashDrawer: boolean;
  icon: PaymentMethodIcon;
}

export type AppLanguage = 'pt' | 'en';

export interface StoreSettings {
  storeName: string;
  storeSubtitle: string;
  logoDataUrl: string | null;
  themeColor: string;
  currencyCode: string;
  currencyLocale: string;
  currencySymbol: string | null;
  language: AppLanguage;
  paymentMethods: PaymentMethodConfig[];
  dispatchConfig: DispatchConfig;
  loyaltyConfig: LoyaltyConfig;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Mercadin',
  storeSubtitle: 'Local-First PoC',
  logoDataUrl: null,
  themeColor: 'emerald',
  currencyCode: 'BRL',
  currencyLocale: 'pt-BR',
  currencySymbol: null,
  language: 'pt',
  paymentMethods: [
    { id: 'cash', label: 'Dinheiro', enabled: true, isCashDrawer: true, icon: 'banknote' },
    { id: 'pix', label: 'Pix', enabled: true, isCashDrawer: false, icon: 'qrcode' },
    { id: 'card', label: 'Cartão', enabled: true, isCashDrawer: false, icon: 'card' },
  ],
  dispatchConfig: { ...DEFAULT_DISPATCH_CONFIG },
  loyaltyConfig: { ...DEFAULT_LOYALTY_CONFIG, rewardProducts: [] },
};

export interface Product {
  id: string;
  name: string;
  priceCents: number;
  costCents: number;
  stockMilli: number;
  unit: ProductUnit;
  sku: string | null;
  ean: string | null;
  minStockMilli: number;
  isFavorite: boolean;
  imageUrl: string | null;
  isTaxable: boolean;
  taxRateBps: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface StockLedgerEntry {
  id: string;
  productId: string;
  type: StockMovementType;
  qtyMilli: number;
  unitCostCents: number;
  reason: string | null;
  referenceId: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CashSession {
  id: string;
  openingFloatCents: number;
  expectedCashCents: number | null;
  countedCashCents: number | null;
  differenceCents: number | null;
  status: CashSessionStatus;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CashMovement {
  id: string;
  cashSessionId: string;
  type: CashMovementType;
  amountCents: number;
  reason: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Sale {
  id: string;
  cashSessionId: string;
  customerId: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  status: SaleStatus;
  voidReason: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  notes: string | null;
  reviewStatus: SaleReviewStatus;
  sentAt: string | null;
  sentVia: DispatchChannel | null;
  loyaltyEarnedCents: number;
  loyaltyRewardsUnlocked: number;
  loyaltyRewardsRedeemed: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SaleItem {
  id: string;
  saleId: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  qtyMilli: number;
  unitPriceCents: number;
  unitCostCents: number;
  lineTotalCents: number;
  taxRateBps: number;
  taxCents: number;
  isLoyaltyReward: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SalePayment {
  id: string;
  saleId: string;
  method: PaymentMethod;
  amountCents: number;
  receivedCents: number;
  changeCents: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SaleWithDetails extends Sale {
  items: SaleItem[];
  payments: SalePayment[];
}

export interface CreateProductInput {
  name: string;
  priceCents: number;
  costCents?: number;
  stockMilli?: number;
  unit: ProductUnit;
  sku?: string | null;
  ean?: string | null;
  minStockMilli?: number;
  isFavorite?: boolean;
  imageUrl?: string | null;
  isTaxable?: boolean;
  taxRateBps?: number;
}

export interface UpdateProductInput {
  name?: string;
  priceCents?: number;
  costCents?: number;
  unit?: ProductUnit;
  sku?: string | null;
  ean?: string | null;
  minStockMilli?: number;
  isFavorite?: boolean;
  imageUrl?: string | null;
  isTaxable?: boolean;
  taxRateBps?: number;
}

export type BulkImportConflictPolicy = 'skip' | 'update' | 'upsert';

export interface BulkImportProductRow {
  name: string;
  sku?: string | null;
  ean?: string | null;
  priceCents: number;
  costCents?: number;
  stockMilli?: number;
  unit?: ProductUnit;
  minStockMilli?: number;
  isFavorite?: boolean;
  imageUrl?: string | null;
}

export interface BulkImportProductsInput {
  rows: BulkImportProductRow[];
  conflictPolicy: BulkImportConflictPolicy;
  reason?: string;
}

export interface BulkImportProductsResult {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ rowIndex: number; message: string }>;
}

export interface ListProductsOptions {
  search?: string;
  favoritesOnly?: boolean;
  includeDeleted?: boolean;
}

export interface RecordStockEntryInput {
  productId: string;
  qtyMilli?: number;
  packageCount?: number;
  unitsPerPackage?: number;
  unitCostCents: number;
  reason?: string | null;
  referenceId?: string | null;
}

export interface RecordStockAdjustmentInput {
  productId: string;
  qtyDeltaMilli: number;
  reason: string;
  referenceId?: string | null;
}

export interface ListStockLedgerOptions {
  productId?: string;
  type?: StockMovementType;
  limit?: number;
}

export interface OpenCashSessionInput {
  openingFloatCents: number;
  notes?: string | null;
}

export interface RecordCashMovementInput {
  cashSessionId: string;
  type: CashMovementType;
  amountCents: number;
  reason: string;
}

export interface CloseCashSessionInput {
  cashSessionId: string;
  countedCashCents: number;
  notes?: string | null;
}

export interface CreateSaleItemInput {
  productId: string;
  qtyMilli: number;
  isLoyaltyReward?: boolean;
}

export interface CreateSalePaymentInput {
  method: PaymentMethod;
  amountCents: number;
  receivedCents?: number;
}

export interface CreateSaleInput {
  cashSessionId: string;
  customerId?: string | null;
  items: CreateSaleItemInput[];
  payments: CreateSalePaymentInput[];
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  reviewStatus?: SaleReviewStatus;
}

export interface UpdateSaleInput {
  items?: CreateSaleItemInput[];
  payments?: CreateSalePaymentInput[];
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  reviewStatus?: SaleReviewStatus;
}

export interface NegativeStockWarning {
  productId: string;
  productName: string;
  resultingStockMilli: number;
}

export interface CreateSaleResult {
  sale: SaleWithDetails;
  negativeStockWarnings: NegativeStockWarning[];
}

export interface ListSalesOptions {
  cashSessionId?: string;
  status?: SaleStatus;
  reviewStatus?: SaleReviewStatus;
  limit?: number;
}

export interface SavedPurchase {
  id: string;
  label: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  notes: string | null;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  status: SavedPurchaseStatus;
  convertedSaleId: string | null;
  sentAt: string | null;
  sentVia: DispatchChannel | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SavedPurchaseItem {
  id: string;
  savedPurchaseId: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  qtyMilli: number;
  unitPriceCents: number;
  lineTotalCents: number;
  taxRateBps: number;
  taxCents: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SavedPurchaseWithItems extends SavedPurchase {
  items: SavedPurchaseItem[];
}

export interface CreateSavedPurchaseInput {
  label?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  items: CreateSaleItemInput[];
}

export interface UpdateSavedPurchaseInput {
  label?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  items?: CreateSaleItemInput[];
}

export interface FinalizeSavedPurchaseInput {
  cashSessionId: string;
  payments: CreateSalePaymentInput[];
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  reviewStatus?: SaleReviewStatus;
}

export interface ListSavedPurchasesOptions {
  status?: SavedPurchaseStatus;
  limit?: number;
}

export interface PaymentMethodSummary {
  method: PaymentMethod;
  totalCents: number;
  count: number;
}

export interface DailySummary {
  date: string;
  completedSalesCount: number;
  voidedSalesCount: number;
  revenueCents: number;
  estimatedCostCents: number;
  estimatedProfitCents: number;
  paymentsByMethod: PaymentMethodSummary[];
  cashMovements: {
    sangriaTotalCents: number;
    reforcoTotalCents: number;
    netCents: number;
  };
  lowStockProducts: Product[];
  negativeStockProducts: Product[];
}

export interface Customer {
  id: string;
  phone: string;
  phoneNormalized: string;
  name: string | null;
  email: string | null;
  birthday: string | null;
  notes: string | null;
  whatsappOptIn: boolean;
  whatsappOptInAt: string | null;
  loyaltyProgressCents: number;
  loyaltyRewardsAvailable: number;
  lastPurchaseAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface LoyaltyLedgerEntry {
  id: string;
  customerId: string;
  type: LoyaltyLedgerType;
  spendDeltaCents: number;
  rewardsDelta: number;
  saleId: string | null;
  productId: string | null;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateCustomerInput {
  phone: string;
  name?: string | null;
  email?: string | null;
  birthday?: string | null;
  notes?: string | null;
  whatsappOptIn?: boolean;
}

export interface UpdateCustomerInput {
  phone?: string;
  name?: string | null;
  email?: string | null;
  birthday?: string | null;
  notes?: string | null;
  whatsappOptIn?: boolean;
}

export interface ListCustomersOptions {
  search?: string;
  hasAvailableRewards?: boolean;
  birthdayMonth?: number;
  whatsappOptInOnly?: boolean;
}

export interface CustomerSummary extends Customer {
  totalSpentCents: number;
  purchaseCount: number;
  avgTicketCents: number;
}

export interface CustomerTopProduct {
  productId: string;
  productName: string;
  unit: ProductUnit;
  totalQtyMilli: number;
  totalSpentCents: number;
  purchaseCount: number;
}

export interface CustomerProfile {
  customer: Customer;
  totalSpentCents: number;
  purchaseCount: number;
  avgTicketCents: number;
  topProducts: CustomerTopProduct[];
  recentSales: SaleWithDetails[];
  loyaltyLedger: LoyaltyLedgerEntry[];
}

export interface AdjustCustomerLoyaltyInput {
  customerId: string;
  spendDeltaCents?: number;
  rewardsDelta?: number;
  reason: string;
}

export interface ListLoyaltyLedgerOptions {
  customerId?: string;
  limit?: number;
}

export interface RedeemCustomerRewardInput {
  customerId: string;
  cashSessionId: string;
  productId: string;
  qtyMilli?: number;
  notes?: string | null;
}
