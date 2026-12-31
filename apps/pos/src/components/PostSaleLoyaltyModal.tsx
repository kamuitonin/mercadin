import { useEffect, useMemo, useRef, useState } from 'react';
import type { Customer, SaleWithDetails } from '@mercadin/core';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Gift,
  MessageCircle,
  MessageSquare,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildLoyaltySmsUrl,
  buildLoyaltyWhatsAppUrl,
  formatLoyaltyWhatsAppMessage,
  sendLoyaltyWebhook,
} from '../lib/loyaltyDispatch';
import { useStoreSettings } from '../lib/settings';

export interface PostSaleLoyaltyModalProps {
  customer: Customer;
  sale: SaleWithDetails;
  onClose: () => void;
}

export function PostSaleLoyaltyModal({
  customer,
  sale,
  onClose,
}: PostSaleLoyaltyModalProps) {
  const { settings, formatMoney, language, t } = useStoreSettings();
  const loyaltyConfig = settings.loyaltyConfig;
  const threshold = loyaltyConfig.spendThresholdCents;

  const earnedCents = sale.loyaltyEarnedCents;
  const unlockedNow = sale.loyaltyRewardsUnlocked;
  const redeemedNow = sale.loyaltyRewardsRedeemed;

  const progressCents = customer.loyaltyProgressCents;
  const progressPct =
    threshold > 0 ? Math.min(100, Math.round((progressCents / threshold) * 100)) : 0;
  const remainingToNext = threshold > 0 ? Math.max(0, threshold - progressCents) : 0;

  const [webhookStatus, setWebhookStatus] = useState<'idle' | 'sent' | 'failed'>('idle');
  const [webhookError, setWebhookError] = useState<string>('');
  const webhookFiredRef = useRef(false);

  const whatsappUrl = useMemo(() => {
    if (!customer.whatsappOptIn) return null;
    return buildLoyaltyWhatsAppUrl({
      customer,
      loyaltyConfig,
      currencyCode: settings.currencyCode,
      storeName: settings.storeName,
      formatMoney,
      language,
      unlockedNow,
      redeemedNow,
    });
  }, [
    customer,
    formatMoney,
    language,
    loyaltyConfig,
    redeemedNow,
    settings.currencyCode,
    settings.storeName,
    unlockedNow,
  ]);

  const smsUrl = useMemo(() => {
    if (!customer.whatsappOptIn) return null;
    return buildLoyaltySmsUrl({
      customer,
      loyaltyConfig,
      currencyCode: settings.currencyCode,
      storeName: settings.storeName,
      formatMoney,
      language,
      unlockedNow,
      redeemedNow,
    });
  }, [
    customer,
    formatMoney,
    language,
    loyaltyConfig,
    redeemedNow,
    settings.currencyCode,
    settings.storeName,
    unlockedNow,
  ]);

  // Automatic webhook dispatch strictly guarded by whatsappOptIn and configured URL
  useEffect(() => {
    if (webhookFiredRef.current) return;
    if (!customer.whatsappOptIn) return;
    if (!settings.dispatchConfig?.webhookUrl?.trim()) return;

    webhookFiredRef.current = true;
    const summaryText = formatLoyaltyWhatsAppMessage({
      storeName: settings.storeName,
      customer,
      loyaltyConfig,
      formatMoney,
      language,
      unlockedNow,
      redeemedNow,
    });

    void sendLoyaltyWebhook({
      dispatchConfig: settings.dispatchConfig,
      customer,
      loyaltyConfig,
      storeName: settings.storeName,
      currencyCode: settings.currencyCode,
      summaryText,
      eventDetail: {
        saleId: sale.id,
        earnedCents,
        unlockedNow,
        redeemedNow,
      },
    }).then((res) => {
      if (res.skipped) return;
      if (res.ok) {
        setWebhookStatus('sent');
      } else {
        setWebhookError(res.error ?? 'Unknown error');
        setWebhookStatus('failed');
      }
    });
  }, [
    customer,
    earnedCents,
    formatMoney,
    language,
    loyaltyConfig,
    redeemedNow,
    sale.id,
    settings.currencyCode,
    settings.dispatchConfig,
    settings.storeName,
    unlockedNow,
  ]);

  // Dismiss with Escape or Enter (when not focusing a link/button)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Enter') {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'A' || tag === 'BUTTON') return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('loyalty.postSale.title')}
      data-testid="post-sale-loyalty-modal"
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-lg border border-[#E5E3DC] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E3DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
              <Award className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#181816]">
                {t('loyalty.postSale.title')}
              </h2>
              <p className="truncate text-xs text-stone-500">
                <span className="font-semibold text-stone-700">
                  {customer.name || customer.phone}
                </span>
                {' · '}
                {t('loyalty.postSale.subtitle')}
              </p>
            </div>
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

        {/* Body */}
        <div className="space-y-4 bg-[#F6F5F1]/60 p-5">
          {/* Stat chips */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                {t('loyalty.postSale.earned')}
              </p>
              <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#181816]">
                {formatMoney(earnedCents)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                {t('loyalty.postSale.unlocked')}
              </p>
              <p
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  unlockedNow > 0 ? 'text-emerald-700' : 'text-[#181816]'
                }`}
              >
                {unlockedNow > 0 ? `+${unlockedNow}` : '0'}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-2.5 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                {t('loyalty.postSale.redeemed')}
              </p>
              <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#181816]">
                {redeemedNow}
              </p>
            </div>
          </div>

          {/* Progress bar */}
          <div className="rounded-lg border border-[#E5E3DC] bg-white p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-stone-600">
                {t('loyalty.postSale.progress')}
              </span>
              <span className="font-mono font-bold tabular-nums text-[#181816]">
                {formatMoney(progressCents)} / {formatMoney(threshold)}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-200">
              <div
                className="h-full rounded-full bg-brand-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
              {threshold > 0 && (
                <span>
                  {t('loyalty.postSale.nextRewardIn')}:{' '}
                  <strong className="font-mono tabular-nums text-[#181816]">
                    {formatMoney(remainingToNext)}
                  </strong>
                </span>
              )}
              <span className="inline-flex items-center gap-1 font-semibold text-[#181816]">
                {customer.loyaltyRewardsAvailable > 0 ? (
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Gift className="h-3.5 w-3.5 text-stone-400" />
                )}
                {t('loyalty.postSale.availableRewards')}:{' '}
                <span className="font-mono">{customer.loyaltyRewardsAvailable}</span>
              </span>
            </div>
          </div>

          {/* WhatsApp / Opt-in section */}
          {customer.whatsappOptIn && whatsappUrl ? (
            <div className="space-y-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition"
                data-testid="post-sale-whatsapp-btn"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{t('loyalty.postSale.sendWhatsApp')}</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-80" />
              </a>

              {smsUrl && (
                <a
                  href={smsUrl}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-2.5 text-sm font-semibold text-[#181816] hover:bg-stone-50 transition"
                  data-testid="post-sale-sms-btn"
                >
                  <MessageSquare className="h-4 w-4 text-stone-600" />
                  <span>{t('loyalty.postSale.sendSms')}</span>
                </a>
              )}

              {webhookStatus === 'sent' && (
                <p
                  className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-700"
                  data-testid="post-sale-webhook-sent"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('loyalty.postSale.webhookSent')}
                </p>
              )}
              {webhookStatus === 'failed' && (
                <p
                  className="text-center text-xs font-medium text-amber-700"
                  data-testid="post-sale-webhook-failed"
                >
                  {t('loyalty.postSale.webhookFailed', { error: webhookError })}
                </p>
              )}
            </div>
          ) : (
            <div
              className="rounded-lg border border-stone-200 bg-white px-3.5 py-2.5 text-xs text-stone-600"
              data-testid="post-sale-no-optin"
            >
              {t('loyalty.postSale.noOptInNote')}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[#E5E3DC] bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg bg-[#161614] px-4 py-2.5 text-sm font-bold text-white hover:bg-stone-800 transition"
            data-testid="post-sale-done-btn"
          >
            {t('loyalty.postSale.done')}
          </button>
        </div>
      </div>
    </div>
  );
}
