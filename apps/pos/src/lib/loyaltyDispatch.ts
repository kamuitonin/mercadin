import type { Customer, DispatchConfig, LoyaltyConfig } from '@mercadin/core';

const WEBHOOK_TIMEOUT_MS = 15_000;

const CURRENCY_COUNTRY_CODES: Record<string, string> = {
  BRL: '55',
  CAD: '1',
  USD: '1',
  EUR: '351',
  GBP: '44',
  ARS: '54',
  PYG: '595',
};

export interface LoyaltyWhatsAppMessageParams {
  storeName: string;
  customer: Customer;
  loyaltyConfig: LoyaltyConfig;
  formatMoney: (cents: number) => string;
  language: 'pt' | 'en';
  unlockedNow?: number;
  redeemedNow?: number;
}

export interface BuildLoyaltyWhatsAppUrlParams extends LoyaltyWhatsAppMessageParams {
  currencyCode: string;
}

export interface SendLoyaltyWebhookEventDetail {
  saleId?: string;
  earnedCents?: number;
  unlockedNow?: number;
  redeemedNow?: number;
  reason?: string;
}

export interface SendLoyaltyWebhookParams {
  dispatchConfig: DispatchConfig;
  customer: Customer;
  loyaltyConfig: LoyaltyConfig;
  storeName: string;
  currencyCode: string;
  summaryText: string;
  eventDetail?: SendLoyaltyWebhookEventDetail;
}

export interface SendLoyaltyWebhookResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  error?: string;
}

export function inferCountryCode(currencyCode: string, override?: string | null): string {
  const cleanedOverride = (override ?? '').replace(/\D/g, '');
  if (cleanedOverride.length > 0) {
    return cleanedOverride;
  }
  const normalizedCurrency = (currencyCode ?? '').trim().toUpperCase();
  return CURRENCY_COUNTRY_CODES[normalizedCurrency] ?? '';
}

export function formatWhatsAppPhone(rawPhone: string, countryCode: string): string {
  const trimmed = (rawPhone ?? '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  // Explicit international format with '+' already includes country code
  if (trimmed.startsWith('+')) {
    return digits;
  }

  const cc = (countryCode ?? '').replace(/\D/g, '');
  if (!cc) return digits;

  if (cc === '55') {
    // Brazil: local numbers have 10 or 11 digits (note: area code 55 exists!)
    if (digits.startsWith('55') && digits.length >= 12) return digits;
    if (digits.length === 10 || digits.length === 11) return `55${digits}`;
    return digits;
  }

  if (cc === '1') {
    // US / Canada: local numbers have 10 digits
    if (digits.startsWith('1') && digits.length === 11) return digits;
    if (digits.length === 10) return `1${digits}`;
    return digits;
  }

  // Other country codes: if already prefixed with enough subscriber digits, keep as-is
  if (digits.startsWith(cc) && digits.length >= cc.length + 8) {
    return digits;
  }

  if (digits.length >= 6 && digits.length <= 10) {
    return `${cc}${digits}`;
  }

  return digits;
}

export function buildLoyaltyProgressBar(
  progressCents: number,
  thresholdCents: number,
  blocks = 10,
): string {
  const safeThreshold = Math.max(1, thresholdCents);
  const safeProgress = Math.max(0, progressCents);
  const totalBlocks = Math.max(4, blocks);

  let filled = 0;
  if (safeProgress >= safeThreshold) {
    filled = totalBlocks;
  } else if (safeProgress > 0) {
    filled = Math.min(
      totalBlocks - 1,
      Math.max(1, Math.round((safeProgress / safeThreshold) * totalBlocks)),
    );
  }

  return `${'█'.repeat(filled)}${'░'.repeat(totalBlocks - filled)}`;
}

export function formatLoyaltyWhatsAppMessage(params: LoyaltyWhatsAppMessageParams): string {
  const {
    storeName,
    customer,
    loyaltyConfig,
    formatMoney,
    language,
    unlockedNow = 0,
    redeemedNow = 0,
  } = params;

  const isEn = language === 'en';
  const safeStore = storeName.trim() || 'Mercadin';
  const customerLabel = customer.name?.trim() || (isEn ? 'Customer' : 'Cliente');
  const threshold = Math.max(1, loyaltyConfig.spendThresholdCents);
  const progress = Math.max(0, customer.loyaltyProgressCents);
  const remaining = Math.max(0, threshold - progress);
  const available = Math.max(0, customer.loyaltyRewardsAvailable);
  const bar = buildLoyaltyProgressBar(progress, threshold, 10);
  const pct = Math.min(100, Math.round((progress / threshold) * 100));

  const lines: string[] = [];

  if (isEn) {
    lines.push(`*${safeStore}* — Loyalty Card`);
    lines.push(`Hi, ${customerLabel}! Here is your updated loyalty balance:`);
    lines.push('');

    if (unlockedNow > 0) {
      lines.push(
        unlockedNow === 1
          ? `🎉 Congratulations! You just unlocked 1 new reward!`
          : `🎉 Congratulations! You just unlocked ${unlockedNow} new rewards!`,
      );
    }
    if (redeemedNow > 0) {
      lines.push(
        redeemedNow === 1
          ? `🎁 You redeemed 1 reward today.`
          : `🎁 You redeemed ${redeemedNow} rewards today.`,
      );
    }
    if (unlockedNow > 0 || redeemedNow > 0) {
      lines.push('');
    }

    lines.push(`Progress: ${bar} (${pct}%)`);
    lines.push(`${formatMoney(progress)} / ${formatMoney(threshold)}`);
    lines.push(`Next reward in: ${formatMoney(remaining)}`);
    lines.push(
      `Available rewards: ${available}${available === 1 ? ' reward' : ' rewards'}`,
    );
    lines.push('');
    lines.push(`Thank you for shopping at ${safeStore}!`);
  } else {
    lines.push(`*${safeStore}* — Cartão Fidelidade`);
    lines.push(`Olá, ${customerLabel}! Veja seu saldo atualizado:`);
    lines.push('');

    if (unlockedNow > 0) {
      lines.push(
        unlockedNow === 1
          ? `🎉 Parabéns! Você acabou de ganhar 1 novo brinde!`
          : `🎉 Parabéns! Você acabou de ganhar ${unlockedNow} novos brindes!`,
      );
    }
    if (redeemedNow > 0) {
      lines.push(
        redeemedNow === 1
          ? `🎁 Você resgatou 1 brinde hoje.`
          : `🎁 Você resgatou ${redeemedNow} brindes hoje.`,
      );
    }
    if (unlockedNow > 0 || redeemedNow > 0) {
      lines.push('');
    }

    lines.push(`Progresso: ${bar} (${pct}%)`);
    lines.push(`${formatMoney(progress)} / ${formatMoney(threshold)}`);
    lines.push(`Falta para o próximo brinde: ${formatMoney(remaining)}`);
    lines.push(
      `Brindes disponíveis: ${available}${available === 1 ? ' brinde' : ' brindes'}`,
    );
    lines.push('');
    lines.push(`Obrigado por comprar na ${safeStore}!`);
  }

  return lines.join('\n');
}

export function buildLoyaltyWhatsAppUrl(params: BuildLoyaltyWhatsAppUrlParams): string {
  const countryCode = inferCountryCode(
    params.currencyCode,
    params.loyaltyConfig.defaultPhoneCountryCode,
  );
  const phone = formatWhatsAppPhone(params.customer.phone, countryCode);
  const text = formatLoyaltyWhatsAppMessage(params);
  const encoded = encodeURIComponent(text);
  return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function validateWebhookUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildWebhookHeaders(authHeader: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmed = authHeader?.trim();
  if (!trimmed) return headers;

  const colonIndex = trimmed.indexOf(':');
  if (colonIndex > 0) {
    const headerName = trimmed.slice(0, colonIndex).trim();
    const headerValue = trimmed.slice(colonIndex + 1).trim();
    if (headerName.length > 0 && headerValue.length > 0) {
      headers[headerName] = headerValue;
      return headers;
    }
  }

  headers.Authorization = trimmed;
  return headers;
}

export async function sendLoyaltyWebhook(
  params: SendLoyaltyWebhookParams,
): Promise<SendLoyaltyWebhookResult> {
  if (!params.customer.whatsappOptIn || !params.dispatchConfig.webhookUrl?.trim()) {
    return { ok: false, skipped: true };
  }

  const url = validateWebhookUrl(params.dispatchConfig.webhookUrl);
  if (!url) {
    return {
      ok: false,
      error: 'Webhook URL must start with http:// or https://',
    };
  }

  const headers = buildWebhookHeaders(params.dispatchConfig.webhookAuthHeader);
  const countryCode = inferCountryCode(
    params.currencyCode,
    params.loyaltyConfig.defaultPhoneCountryCode,
  );
  const formattedPhone = formatWhatsAppPhone(params.customer.phone, countryCode);

  const payload = {
    event: 'mercadin.loyalty_update',
    sentAt: new Date().toISOString(),
    storeName: params.storeName,
    currencyCode: params.currencyCode,
    phone: formattedPhone,
    customer: {
      id: params.customer.id,
      name: params.customer.name,
      phone: params.customer.phone,
      phoneNormalized: params.customer.phoneNormalized,
      email: params.customer.email,
      whatsappOptIn: params.customer.whatsappOptIn,
      whatsappOptInAt: params.customer.whatsappOptInAt,
      loyaltyProgressCents: params.customer.loyaltyProgressCents,
      loyaltyRewardsAvailable: params.customer.loyaltyRewardsAvailable,
    },
    loyalty: {
      spendThresholdCents: params.loyaltyConfig.spendThresholdCents,
      expirationDays: params.loyaltyConfig.expirationDays,
      remainingToNextCents: Math.max(
        0,
        params.loyaltyConfig.spendThresholdCents - params.customer.loyaltyProgressCents,
      ),
    },
    summaryText: params.summaryText,
    eventDetail: params.eventDetail ?? null,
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
