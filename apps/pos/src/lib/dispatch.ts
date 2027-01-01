import { formatQtyMilli, type ProductUnit, type SaleWithDetails } from '@mercadin/core';
import { buildSafeWebhookHeaders, validateExternalHttpUrl } from './urlValidation';

export interface DispatchItemSummary {
  productName: string;
  unit: 'un' | 'kg';
  qtyMilli: number;
  lineTotalCents: number;
  taxRateBps?: number;
  taxCents?: number;
}

export interface DispatchEntry {
  kind: 'sale' | 'draft';
  id: string;
  label?: string | null;
  createdAt: string;
  status: string;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  subtotalCents?: number;
  taxCents?: number;
  totalCents: number;
  items: DispatchItemSummary[];
  payments?: Array<{ method: string; amountCents: number; changeCents?: number }>;
}

export interface FormatSummaryOptions {
  storeName: string;
  formatMoney: (cents: number) => string;
  formatPaymentLabel?: (method: string) => string;
  locale?: string;
  language?: 'pt' | 'en';
}

export interface WebhookDispatchConfig {
  webhookUrl: string | null;
  webhookAuthHeader: string | null;
  defaultEmail?: string | null;
  defaultPhone?: string | null;
  autoSendOnValidate?: boolean;
}

export type SaleDispatchInput = SaleWithDetails & {
  label?: string | null;
  reviewStatus?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  subtotalCents?: number;
  taxCents?: number;
};

export interface DraftDispatchItemInput {
  productName: string;
  unit: ProductUnit;
  qtyMilli: number;
  lineTotalCents: number;
  taxRateBps?: number;
  taxCents?: number;
}

export interface DraftDispatchInput {
  id: string;
  label?: string | null;
  createdAt: string;
  status?: string;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  subtotalCents?: number;
  taxCents?: number;
  totalCents?: number;
  items: DraftDispatchItemInput[];
}

export type DispatchChannelKind = 'webhook' | 'email' | 'sms' | 'whatsapp';

export interface SendViaWebhookParams {
  config: WebhookDispatchConfig;
  /** Optional live config reader to abort if webhook settings changed or were revoked before send. */
  getCurrentConfig?: () => WebhookDispatchConfig | null | undefined;
  channel: DispatchChannelKind;
  recipient?: string | null;
  subject?: string;
  summaryText: string;
  entries: DispatchEntry[];
  storeName: string;
}

export interface SendViaWebhookResult {
  ok: boolean;
  status?: number;
  error?: string;
}

const WEBHOOK_TIMEOUT_MS = 15_000;

function shortId(id: string): string {
  const clean = id.trim();
  if (clean.length <= 8) return clean.toUpperCase();
  return clean.slice(0, 8).toUpperCase();
}

function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatStatusLabel(status: string, language: 'pt' | 'en'): string {
  const normalized = status.trim().toLowerCase();
  if (language === 'en') {
    switch (normalized) {
      case 'completed':
        return 'Completed';
      case 'voided':
        return 'Voided';
      case 'pending':
      case 'pending_review':
        return 'Pending review';
      case 'validated':
        return 'Validated';
      case 'sent':
        return 'Sent';
      case 'draft':
        return 'Saved (pending)';
      default:
        return status;
    }
  }
  switch (normalized) {
    case 'completed':
      return 'Concluída';
    case 'voided':
      return 'Estornada';
    case 'pending':
    case 'pending_review':
      return 'Pendente de revisão';
    case 'validated':
      return 'Validada';
    case 'sent':
      return 'Enviada';
    case 'draft':
      return 'Salva (pendente)';
    default:
      return status;
  }
}

function trimOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function saleToDispatchEntry(sale: SaleDispatchInput): DispatchEntry {
  return {
    kind: 'sale',
    id: sale.id,
    label: trimOrNull(sale.label),
    createdAt: sale.createdAt,
    status: sale.status === 'voided' ? 'voided' : (trimOrNull(sale.reviewStatus) ?? sale.status),
    customerName: trimOrNull(sale.customerName),
    customerEmail: trimOrNull(sale.customerEmail),
    customerPhone: trimOrNull(sale.customerPhone),
    notes: trimOrNull(sale.notes),
    subtotalCents: sale.subtotalCents ?? sale.totalCents,
    taxCents: sale.taxCents ?? 0,
    totalCents: sale.totalCents,
    items: sale.items.map((item) => ({
      productName: item.productName,
      unit: item.unit,
      qtyMilli: item.qtyMilli,
      lineTotalCents: item.lineTotalCents,
      taxRateBps: item.taxRateBps ?? 0,
      taxCents: item.taxCents ?? 0,
    })),
    payments: sale.payments.map((payment) => ({
      method: payment.method,
      amountCents: payment.amountCents,
      changeCents: payment.changeCents,
    })),
  };
}

export function draftToDispatchEntry(draft: DraftDispatchInput): DispatchEntry {
  const computedTotalCents =
    typeof draft.totalCents === 'number'
      ? draft.totalCents
      : draft.items.reduce((sum, item) => sum + item.lineTotalCents, 0);

  return {
    kind: 'draft',
    id: draft.id,
    label: trimOrNull(draft.label),
    createdAt: draft.createdAt,
    status: trimOrNull(draft.status) ?? 'draft',
    customerName: trimOrNull(draft.customerName),
    customerEmail: trimOrNull(draft.customerEmail),
    customerPhone: trimOrNull(draft.customerPhone),
    notes: trimOrNull(draft.notes),
    subtotalCents:
      typeof draft.subtotalCents === 'number'
        ? draft.subtotalCents
        : computedTotalCents - (draft.taxCents ?? 0),
    taxCents: draft.taxCents ?? 0,
    totalCents: computedTotalCents,
    items: draft.items.map((item) => ({
      productName: item.productName,
      unit: item.unit,
      qtyMilli: item.qtyMilli,
      lineTotalCents: item.lineTotalCents,
      taxRateBps: item.taxRateBps ?? 0,
      taxCents: item.taxCents ?? 0,
    })),
  };
}

function getSummaryLabels(language: 'pt' | 'en') {
  if (language === 'en') {
    return {
      sale: 'Sale',
      draft: 'Saved Purchase',
      date: 'Date',
      status: 'Status',
      customer: 'Customer',
      email: 'Email',
      phone: 'Phone',
      notes: 'Notes',
      items: 'Items',
      subtotal: 'Subtotal',
      taxes: 'Taxes',
      total: 'Total',
      payments: 'Payments',
      change: 'change',
      batchTitle: 'Consolidated Summary',
      entriesCount: 'Records',
      generatedAt: 'Generated',
      aggregatedTitle: 'Aggregated Item Totals (by Product)',
      grandTotal: 'Grand Total',
      aiFooter:
        'Note: Quantities and totals above are exact consolidated sums ready for inventory deduction.',
      emptyBatch: 'No records selected.',
    };
  }
  return {
    sale: 'Venda',
    draft: 'Compra Salva',
    date: 'Data',
    status: 'Status',
    customer: 'Cliente',
    email: 'E-mail',
    phone: 'Telefone',
    notes: 'Obs.',
    items: 'Itens',
    subtotal: 'Subtotal',
    taxes: 'Impostos',
    total: 'Total',
    payments: 'Pagamentos',
    change: 'troco',
    batchTitle: 'Resumo Consolidado',
    entriesCount: 'Registros',
    generatedAt: 'Gerado em',
    aggregatedTitle: 'Totais Agrupados por Produto',
    grandTotal: 'Total Geral',
    aiFooter:
      'Obs.: As quantidades e valores acima são somas exatas prontas para baixa de estoque.',
    emptyBatch: 'Nenhum registro selecionado.',
  };
}

function formatEntryLines(
  entry: DispatchEntry,
  opts: FormatSummaryOptions,
  includeStoreHeader: boolean,
): string[] {
  const language: 'pt' | 'en' = opts.language === 'en' ? 'en' : 'pt';
  const locale = opts.locale?.trim() || (language === 'en' ? 'en-US' : 'pt-BR');
  const labels = getSummaryLabels(language);
  const lines: string[] = [];

  if (includeStoreHeader) {
    lines.push(opts.storeName.trim() || 'Mercadin');
  }

  const kindLabel = entry.kind === 'draft' ? labels.draft : labels.sale;
  const labelPart = trimOrNull(entry.label) ? ` — ${trimOrNull(entry.label)}` : '';
  lines.push(`${kindLabel}${labelPart} (#${shortId(entry.id)})`);
  lines.push(`${labels.date}: ${formatDateTime(entry.createdAt, locale)}`);
  lines.push(`${labels.status}: ${formatStatusLabel(entry.status, language)}`);

  const customerName = trimOrNull(entry.customerName);
  const customerEmail = trimOrNull(entry.customerEmail);
  const customerPhone = trimOrNull(entry.customerPhone);
  const notes = trimOrNull(entry.notes);

  if (customerName) lines.push(`${labels.customer}: ${customerName}`);
  if (customerEmail) lines.push(`${labels.email}: ${customerEmail}`);
  if (customerPhone) lines.push(`${labels.phone}: ${customerPhone}`);
  if (notes) lines.push(`${labels.notes}: ${notes}`);

  lines.push(`${labels.items}:`);
  for (const item of entry.items) {
    const qty = formatQtyMilli(item.qtyMilli, item.unit);
    lines.push(`- ${qty} x ${item.productName} = ${opts.formatMoney(item.lineTotalCents)}`);
  }

  if ((entry.taxCents ?? 0) > 0) {
    const subtotal = entry.subtotalCents ?? entry.totalCents - (entry.taxCents ?? 0);
    lines.push(`${labels.subtotal}: ${opts.formatMoney(subtotal)}`);
    lines.push(`${labels.taxes}: ${opts.formatMoney(entry.taxCents ?? 0)}`);
  }
  lines.push(`${labels.total}: ${opts.formatMoney(entry.totalCents)}`);

  if (entry.payments && entry.payments.length > 0) {
    lines.push(`${labels.payments}:`);
    for (const payment of entry.payments) {
      const methodLabel = opts.formatPaymentLabel
        ? opts.formatPaymentLabel(payment.method)
        : payment.method;
      const changeSuffix =
        payment.changeCents && payment.changeCents > 0
          ? ` (${labels.change}: ${opts.formatMoney(payment.changeCents)})`
          : '';
      lines.push(`- ${methodLabel}: ${opts.formatMoney(payment.amountCents)}${changeSuffix}`);
    }
  }

  return lines;
}

export function formatPurchaseSummaryText(
  entry: DispatchEntry,
  opts: FormatSummaryOptions,
): string {
  return formatEntryLines(entry, opts, true).join('\n');
}

export function formatBatchSummaryText(
  entries: DispatchEntry[],
  opts: FormatSummaryOptions,
): string {
  const language: 'pt' | 'en' = opts.language === 'en' ? 'en' : 'pt';
  const locale = opts.locale?.trim() || (language === 'en' ? 'en-US' : 'pt-BR');
  const labels = getSummaryLabels(language);
  const storeName = opts.storeName.trim() || 'Mercadin';

  if (entries.length === 0) {
    return `${storeName}\n${labels.emptyBatch}`;
  }

  const lines: string[] = [
    `${storeName} — ${labels.batchTitle}`,
    `${labels.entriesCount}: ${entries.length}`,
    `${labels.generatedAt}: ${formatDateTime(new Date().toISOString(), locale)}`,
    '----------------------------------------',
  ];

  const aggregated = new Map<
    string,
    { productName: string; unit: 'un' | 'kg'; qtyMilli: number; lineTotalCents: number }
  >();
  let grandSubtotalCents = 0;
  let grandTaxCents = 0;
  let grandTotalCents = 0;

  entries.forEach((entry, index) => {
    if (index > 0) {
      lines.push('');
    }
    lines.push(`[${index + 1}/${entries.length}]`);
    lines.push(...formatEntryLines(entry, opts, false));

    const entryTaxCents = entry.taxCents ?? 0;
    const entrySubtotalCents = entry.subtotalCents ?? entry.totalCents - entryTaxCents;
    grandSubtotalCents += entrySubtotalCents;
    grandTaxCents += entryTaxCents;
    grandTotalCents += entry.totalCents;

    for (const item of entry.items) {
      const normalizedName = item.productName.trim().toLowerCase();
      const key = `${normalizedName}\u0000${item.unit}`;
      const existing = aggregated.get(key);
      if (existing) {
        existing.qtyMilli += item.qtyMilli;
        existing.lineTotalCents += item.lineTotalCents;
      } else {
        aggregated.set(key, {
          productName: item.productName.trim(),
          unit: item.unit,
          qtyMilli: item.qtyMilli,
          lineTotalCents: item.lineTotalCents,
        });
      }
    }
  });

  const aggregatedRows = Array.from(aggregated.values()).sort((a, b) =>
    a.productName.localeCompare(b.productName, locale),
  );

  lines.push('----------------------------------------');
  lines.push(`${labels.aggregatedTitle}:`);
  for (const row of aggregatedRows) {
    const qty = formatQtyMilli(row.qtyMilli, row.unit);
    lines.push(`- ${qty} x ${row.productName} = ${opts.formatMoney(row.lineTotalCents)}`);
  }

  lines.push('----------------------------------------');
  if (grandTaxCents > 0) {
    lines.push(`${labels.subtotal}: ${opts.formatMoney(grandSubtotalCents)}`);
    lines.push(`${labels.taxes}: ${opts.formatMoney(grandTaxCents)}`);
  }
  lines.push(`${labels.grandTotal}: ${opts.formatMoney(grandTotalCents)}`);
  lines.push('');
  lines.push(labels.aiFooter);

  return lines.join('\n');
}

export async function copySummaryToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function buildMailtoUrl(params: {
  to?: string | null;
  subject: string;
  body: string;
}): string {
  const recipient = params.to?.trim() ?? '';
  const query = `subject=${encodeURIComponent(params.subject)}&body=${encodeURIComponent(params.body)}`;
  return `mailto:${encodeURIComponent(recipient).replace(/%40/g, '@')}?${query}`;
}

export function buildSmsUrl(params: { phone?: string | null; body: string }): string {
  const rawPhone = params.phone?.trim() ?? '';
  const sanitized = rawPhone.replace(/[^\d+]/g, '');
  const encodedBody = encodeURIComponent(params.body);
  return sanitized ? `sms:${sanitized}?body=${encodedBody}` : `sms:?body=${encodedBody}`;
}

export function buildWhatsAppUrl(params: { phone?: string | null; body: string }): string {
  const digits = (params.phone ?? '').replace(/\D/g, '');
  const encodedBody = encodeURIComponent(params.body);
  return digits
    ? `https://wa.me/${digits}?text=${encodedBody}`
    : `https://wa.me/?text=${encodedBody}`;
}

export function canNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function shareSummaryNative(params: {
  title: string;
  text: string;
}): Promise<boolean> {
  if (!canNativeShare()) return false;
  try {
    await navigator.share({
      title: params.title,
      text: params.text,
    });
    return true;
  } catch {
    return false;
  }
}

function validateWebhookUrl(rawUrl: string | null | undefined): string | null {
  const res = validateExternalHttpUrl(rawUrl, { allowLocalhost: false });
  return res.ok ? (res.url ?? null) : null;
}

export async function sendViaWebhook(
  params: SendViaWebhookParams,
): Promise<SendViaWebhookResult> {
  // Re-check live config if provided to prevent using revoked/rotated webhook settings
  const effectiveConfig = params.getCurrentConfig ? params.getCurrentConfig() : params.config;
  if (!effectiveConfig) {
    return {
      ok: false,
      error: 'Webhook configuration was revoked before dispatch.',
    };
  }
  if (
    params.getCurrentConfig &&
    ((effectiveConfig.webhookUrl?.trim() ?? null) !== (params.config.webhookUrl?.trim() ?? null) ||
      (effectiveConfig.webhookAuthHeader?.trim() ?? null) !==
        (params.config.webhookAuthHeader?.trim() ?? null))
  ) {
    return {
      ok: false,
      error: 'Webhook configuration changed before dispatch. Please retry.',
    };
  }

  const url = validateWebhookUrl(effectiveConfig.webhookUrl);
  if (!url) {
    return {
      ok: false,
      error: 'Webhook URL is missing, invalid, or points to a blocked internal/private address.',
    };
  }

  const { headers, error: headerError } = buildSafeWebhookHeaders(
    effectiveConfig.webhookAuthHeader,
  );
  if (headerError) {
    return {
      ok: false,
      error: headerError,
    };
  }
  const totalCents = params.entries.reduce((sum, entry) => sum + entry.totalCents, 0);

  const payload = {
    event: 'mercadin.dispatch',
    channel: params.channel,
    storeName: params.storeName,
    sentAt: new Date().toISOString(),
    recipient: trimOrNull(params.recipient),
    subject: trimOrNull(params.subject),
    summaryText: params.summaryText,
    entryCount: params.entries.length,
    totalCents,
    entries: params.entries,
  };

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const bodyText = (await response.text()).trim();
        if (bodyText) {
          detail = `HTTP ${response.status}: ${bodyText.slice(0, 200)}`;
        }
      } catch {
        // Ignore body read error
      }
      return {
        ok: false,
        status: response.status,
        error: detail,
      };
    }

    return {
      ok: true,
      status: response.status,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        error: 'Webhook request timed out after 15s',
      };
    }
    const message = err instanceof Error ? err.message : 'Network error calling webhook';
    return {
      ok: false,
      error: message,
    };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
