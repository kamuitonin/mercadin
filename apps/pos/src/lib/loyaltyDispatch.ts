import {
  inferDefaultPhoneCountryCode,
  normalizePhoneE164,
  type Customer,
  type DispatchConfig,
  type LoyaltyConfig,
} from '@mercadin/core';
import { buildSafeWebhookHeaders, validateExternalHttpUrl } from './urlValidation';

const WEBHOOK_TIMEOUT_MS = 15_000;

export const LOYALTY_MESSAGE_PLACEHOLDERS = [
  '{storeName}',
  '{customerName}',
  '{progress}',
  '{threshold}',
  '{remaining}',
  '{percent}',
  '{progressBar}',
  '{rewards}',
  '{unlockedNow}',
  '{redeemedNow}',
] as const;

export function stripWhatsAppFormatting(text: string): string {
  return text.replace(/\*([^*\n]+)\*/g, '$1');
}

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
  /** Optional live config reader to abort if webhook settings changed or were revoked before send. */
  getCurrentConfig?: () => DispatchConfig | null | undefined;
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
  return inferDefaultPhoneCountryCode(currencyCode, override);
}

export function formatWhatsAppPhone(rawPhone: string, countryCode: string): string {
  return normalizePhoneE164(rawPhone, countryCode);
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

  const customTemplate = loyaltyConfig.messageTemplate?.trim();
  if (customTemplate && customTemplate.length > 0) {
    const replacements: Record<string, string> = {
      '{storeName}': safeStore,
      '{customerName}': customerLabel,
      '{progress}': formatMoney(progress),
      '{threshold}': formatMoney(threshold),
      '{remaining}': formatMoney(remaining),
      '{percent}': `${pct}%`,
      '{progressBar}': bar,
      '{rewards}': String(available),
      '{unlockedNow}': String(unlockedNow),
      '{redeemedNow}': String(redeemedNow),
    };
    return customTemplate.replace(
      /\{(storeName|customerName|progress|threshold|remaining|percent|progressBar|rewards|unlockedNow|redeemedNow)\}/g,
      (token) => replacements[token] ?? token,
    );
  }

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

export function buildLoyaltySmsUrl(params: BuildLoyaltyWhatsAppUrlParams): string {
  const countryCode = inferCountryCode(
    params.currencyCode,
    params.loyaltyConfig.defaultPhoneCountryCode,
  );
  const phone = formatWhatsAppPhone(params.customer.phone, countryCode);
  const text = stripWhatsAppFormatting(formatLoyaltyWhatsAppMessage(params));
  const encoded = encodeURIComponent(text);
  return phone ? `sms:+${phone}?body=${encoded}` : `sms:?body=${encoded}`;
}

function validateWebhookUrl(rawUrl: string | null | undefined): string | null {
  const res = validateExternalHttpUrl(rawUrl, { allowLocalhost: false });
  return res.ok ? (res.url ?? null) : null;
}

export async function sendLoyaltyWebhook(
  params: SendLoyaltyWebhookParams,
): Promise<SendLoyaltyWebhookResult> {
  const effectiveConfig = params.getCurrentConfig
    ? params.getCurrentConfig()
    : params.dispatchConfig;
  if (!effectiveConfig) {
    return { ok: false, skipped: true };
  }
  if (
    params.getCurrentConfig &&
    ((effectiveConfig.webhookUrl?.trim() ?? null) !==
      (params.dispatchConfig.webhookUrl?.trim() ?? null) ||
      (effectiveConfig.webhookAuthHeader?.trim() ?? null) !==
        (params.dispatchConfig.webhookAuthHeader?.trim() ?? null))
  ) {
    return {
      ok: false,
      error: 'Webhook configuration changed before dispatch.',
    };
  }

  if (!params.customer.whatsappOptIn || !effectiveConfig.webhookUrl?.trim()) {
    return { ok: false, skipped: true };
  }

  const url = validateWebhookUrl(effectiveConfig.webhookUrl);
  if (!url) {
    return {
      ok: false,
      error: 'Webhook URL is invalid or points to a blocked internal/private address.',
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
