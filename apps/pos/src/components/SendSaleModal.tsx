import { useEffect, useMemo, useState } from 'react';
import type { DispatchChannel } from '@mercadin/core';
import {
  Check,
  Copy,
  Info,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Send,
  Share2,
  Webhook,
  X,
} from 'lucide-react';
import {
  buildMailtoUrl,
  buildSmsUrl,
  buildWhatsAppUrl,
  canNativeShare,
  copySummaryToClipboard,
  formatBatchSummaryText,
  formatPurchaseSummaryText,
  sendViaWebhook,
  shareSummaryNative,
  type DispatchEntry,
} from '../lib/dispatch';
import { useStoreSettings } from '../lib/settings';

interface SendSaleModalProps {
  entries: DispatchEntry[];
  onDispatched: (channel: DispatchChannel) => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
  onClose: () => void;
}

export function SendSaleModal({
  entries,
  onDispatched,
  onNotify,
  onClose,
}: SendSaleModalProps) {
  const { settings, formatMoney, getPaymentMethodMeta, language, t } = useStoreSettings();
  const locale = language === 'en' ? 'en-US' : 'pt-BR';
  const isBatch = entries.length > 1;
  const singleEntry = entries.length === 1 ? entries[0] : null;

  const initialEmail =
    singleEntry?.customerEmail?.trim() || settings.dispatchConfig?.defaultEmail?.trim() || '';
  const initialPhone =
    singleEntry?.customerPhone?.trim() || settings.dispatchConfig?.defaultPhone?.trim() || '';

  const initialSummary = useMemo(() => {
    const opts = {
      storeName: settings.storeName,
      formatMoney,
      formatPaymentLabel: (method: string) => getPaymentMethodMeta(method).label,
      locale,
      language,
    };
    if (entries.length === 1) {
      return formatPurchaseSummaryText(entries[0], opts);
    }
    return formatBatchSummaryText(entries, opts);
  }, [entries, settings.storeName, formatMoney, getPaymentMethodMeta, locale, language]);

  const [recipientEmail, setRecipientEmail] = useState(initialEmail);
  const [recipientPhone, setRecipientPhone] = useState(initialPhone);
  const [summaryText, setSummaryText] = useState(initialSummary);
  const [copied, setCopied] = useState(false);
  const [sendingWebhook, setSendingWebhook] = useState(false);
  const [webhookStatus, setWebhookStatus] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const hasWebhook = Boolean(settings.dispatchConfig?.webhookUrl?.trim());
  const nativeShareAvailable = useMemo(() => canNativeShare(), []);

  const emailSubject = isBatch
    ? `${settings.storeName} — ${entries.length} ${language === 'en' ? 'purchases summary' : 'resumo de compras'}`
    : `${settings.storeName} — ${singleEntry?.label || `#${singleEntry?.id.slice(0, 8).toUpperCase() ?? ''}`}`;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sendingWebhook) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, sendingWebhook]);

  const handleCopy = async () => {
    const ok = await copySummaryToClipboard(summaryText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      onNotify(t('sendModal.copiedSuccess'), 'success');
      try {
        await onDispatched('clipboard');
      } catch {
        // Keep clipboard success visible even if status update fails
      }
    } else {
      onNotify('Failed to copy text', 'error');
    }
  };

  const openExternal = async (channel: 'email' | 'sms' | 'whatsapp', url: string) => {
    window.open(url, channel === 'whatsapp' ? '_blank' : '_self', 'noopener,noreferrer');
    onNotify(t('sendModal.openedExternal', { channel }), 'success');
    try {
      await onDispatched(channel);
    } catch {
      // Non-fatal
    }
  };

  const handleEmail = () => {
    const url = buildMailtoUrl({
      to: recipientEmail,
      subject: emailSubject,
      body: summaryText,
    });
    void openExternal('email', url);
  };

  const handleSms = () => {
    const url = buildSmsUrl({
      phone: recipientPhone,
      body: summaryText,
    });
    void openExternal('sms', url);
  };

  const handleWhatsApp = () => {
    const url = buildWhatsAppUrl({
      phone: recipientPhone,
      body: summaryText,
    });
    void openExternal('whatsapp', url);
  };

  const handleNativeShare = async () => {
    const ok = await shareSummaryNative({
      title: emailSubject,
      text: summaryText,
    });
    if (ok) {
      try {
        await onDispatched('share');
      } catch {
        // Non-fatal
      }
    }
  };

  const handleWebhookSend = async () => {
    if (!hasWebhook) return;
    setSendingWebhook(true);
    setWebhookStatus(null);
    const result = await sendViaWebhook({
      config: {
        webhookUrl: settings.dispatchConfig.webhookUrl,
        webhookAuthHeader: settings.dispatchConfig.webhookAuthHeader,
        defaultEmail: settings.dispatchConfig.defaultEmail,
        defaultPhone: settings.dispatchConfig.defaultPhone,
        autoSendOnValidate: settings.dispatchConfig.autoSendOnValidate,
      },
      channel: 'webhook',
      recipient: recipientEmail.trim() || recipientPhone.trim() || null,
      subject: emailSubject,
      summaryText,
      entries,
      storeName: settings.storeName,
    });
    setSendingWebhook(false);

    if (result.ok) {
      setWebhookStatus({
        tone: 'success',
        message: t('sendModal.webhookSuccess'),
      });
      onNotify(t('sendModal.webhookSuccess'), 'success');
      try {
        await onDispatched('webhook');
      } catch {
        // Non-fatal
      }
    } else {
      const message = t('sendModal.webhookError', {
        error: result.error ?? 'Unknown error',
      });
      setWebhookStatus({ tone: 'error', message });
      onNotify(message, 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={
        isBatch
          ? t('sendModal.titleBatch', { count: entries.length })
          : t('sendModal.titleSingle')
      }
      data-testid="send-sale-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-[#E5E3DC] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E3DC] bg-[#F6F5F1] text-[#181816]">
              <Send className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#181816]">
                {isBatch
                  ? t('sendModal.titleBatch', { count: entries.length })
                  : t('sendModal.titleSingle')}
              </h2>
              {singleEntry && (
                <p className="font-mono text-xs text-stone-500 tabular-nums">
                  {singleEntry.label ? `${singleEntry.label} · ` : ''}
                  {formatMoney(singleEntry.totalCents)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={sendingWebhook}
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#F6F5F1]/40 p-5">
          {/* Recipients */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                {t('sendModal.recipientEmail')}
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder={t('savedModal.customerEmailPlaceholder')}
                className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                {t('sendModal.recipientPhone')}
              </label>
              <input
                type="tel"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder={t('savedModal.customerPhonePlaceholder')}
                className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              />
            </div>
          </div>

          {/* Editable Text Preview */}
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              {t('sendModal.previewLabel')}
            </label>
            <textarea
              rows={9}
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              className="w-full rounded-lg border border-[#E5E3DC] bg-white px-3 py-2.5 font-mono text-xs leading-relaxed text-[#181816] focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
              data-testid="send-modal-preview"
            />
          </div>

          {/* Local-first Action Buttons */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#161614] px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800"
              data-testid="send-copy-btn"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {t('sendModal.copyText')}
            </button>

            <button
              type="button"
              onClick={handleEmail}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:border-stone-400"
            >
              <Mail className="h-3.5 w-3.5 text-stone-500" />
              {t('sendModal.sendEmail')}
            </button>

            <button
              type="button"
              onClick={handleSms}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:border-stone-400"
            >
              <MessageSquare className="h-3.5 w-3.5 text-stone-500" />
              {t('sendModal.sendSms')}
            </button>

            <button
              type="button"
              onClick={handleWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5 text-emerald-700" />
              {t('sendModal.sendWhatsApp')}
            </button>

            {nativeShareAvailable && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E3DC] bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:border-stone-400"
              >
                <Share2 className="h-3.5 w-3.5 text-stone-500" />
                {t('sendModal.shareNative')}
              </button>
            )}
          </div>

          {/* Automatic Webhook Dispatch */}
          {hasWebhook ? (
            <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50/60 p-3.5">
              <button
                type="button"
                disabled={sendingWebhook}
                onClick={() => void handleWebhookSend()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                data-testid="send-webhook-btn"
              >
                {sendingWebhook ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Webhook className="h-4 w-4" />
                )}
                {sendingWebhook ? t('sendModal.sendingWebhook') : t('sendModal.sendWebhook')}
              </button>
              {webhookStatus && (
                <p
                  className={`text-xs font-medium ${
                    webhookStatus.tone === 'success' ? 'text-emerald-800' : 'text-red-700'
                  }`}
                >
                  {webhookStatus.message}
                </p>
              )}
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-xs text-stone-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
              <span>{t('sendModal.webhookHintNotConfigured')}</span>
            </div>
          )}

          <p className="text-[11px] text-stone-500">{t('sendModal.markSentNote')}</p>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#E5E3DC] bg-white px-5 py-3 shrink-0">
          <button
            type="button"
            disabled={sendingWebhook}
            onClick={onClose}
            className="rounded-lg border border-[#E5E3DC] bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-[#F6F5F1]"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
