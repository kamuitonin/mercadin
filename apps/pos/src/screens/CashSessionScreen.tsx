import { useState, useEffect } from 'react';
import type {
  CashMovement,
  CashMovementType,
  CashSession,
  MercadinService,
} from '@mercadin/core';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Lock,
  ShieldAlert,
  Unlock,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatDateTimeBR, parseBRLToCents } from '../lib/money';
import { useStoreSettings } from '../lib/settings';

interface CashSessionScreenProps {
  service: MercadinService;
  openSession: CashSession | null;
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function CashSessionScreen({
  service,
  openSession,
  onDataChanged,
  onNotify,
}: CashSessionScreenProps) {
  const { formatMoney, currencySymbol, t, language } = useStoreSettings();
  const { can } = useAuth();
  const canOpenClose = can('cash.open_close');
  const canMovements = can('cash.movements');
  const locale = language === 'en' ? 'en-US' : 'pt-BR';
  const [openingInput, setOpeningInput] = useState('100,00');
  const [expectedCents, setExpectedCents] = useState<number>(0);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [sessionsHistory, setSessionsHistory] = useState<CashSession[]>([]);

  const [movType, setMovType] = useState<CashMovementType>('sangria');
  const [movAmountInput, setMovAmountInput] = useState('');
  const [movReason, setMovReason] = useState('');

  const [countedInput, setCountedInput] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDetails = async () => {
    const history = await service.listCashSessions();
    setSessionsHistory(history);
    if (openSession) {
      const [exp, movs] = await Promise.all([
        service.getCashSessionExpectedCents(openSession.id),
        service.listCashMovements(openSession.id),
      ]);
      setExpectedCents(exp);
      setMovements(movs);
    } else {
      setExpectedCents(0);
      setMovements([]);
    }
  };

  useEffect(() => {
    void loadDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSession?.id, openSession?.updatedAt]);

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const floatCents = parseBRLToCents(openingInput);
    if (floatCents === null) return;
    setBusy(true);
    try {
      await service.openCashSession({ openingFloatCents: floatCents });
      await onDataChanged();
      onNotify(t('cash.open'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession) return;
    const amountCents = parseBRLToCents(movAmountInput);
    if (amountCents === null || amountCents <= 0 || !movReason.trim()) return;
    setBusy(true);
    try {
      await service.recordCashMovement({
        cashSessionId: openSession.id,
        type: movType,
        amountCents,
        reason: movReason.trim(),
      });
      setMovAmountInput('');
      setMovReason('');
      await onDataChanged();
      await loadDetails();
      onNotify(
        movType === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort'),
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession) return;
    const countedCents = parseBRLToCents(countedInput);
    if (countedCents === null) return;
    setBusy(true);
    try {
      await service.closeCashSession({
        cashSessionId: openSession.id,
        countedCashCents: countedCents,
        notes: closeNotes.trim() || null,
      });
      setCountedInput('');
      setCloseNotes('');
      await onDataChanged();
      onNotify(t('cash.closed'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const countedPreview = parseBRLToCents(countedInput);
  const diffPreview = countedPreview !== null ? countedPreview - expectedCents : null;
  const closedSessions = sessionsHistory.filter((s) => s.status === 'closed');

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      {!openSession ? (
        <div className="rounded-lg border border-[#E5E3DC] bg-white p-6  max-w-lg mx-auto">
          <div className="flex items-center gap-3 mb-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#181816]">{t('cash.closedTitle')}</h2>
              <p className="text-sm text-stone-500">{t('cash.closedSubtitle')}</p>
            </div>
          </div>
          <form onSubmit={handleOpenSession} className="space-y-4">
            {!canOpenClose && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-[#FBF6E8] px-3 py-2 text-xs font-medium text-amber-900">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{t('auth.readOnlySection')}</span>
              </div>
            )}
            <div>
              <label className="block text-sm font-semibold text-stone-700 mb-1.5">
                {t('cash.openingFloat', { symbol: currencySymbol })}
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={!canOpenClose}
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-4 py-3 text-xl font-bold text-[#181816] font-mono tabular-nums focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-stone-100 disabled:text-stone-400"
                data-testid="opening-float-input"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !canOpenClose}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-3.5 text-base font-bold text-white  hover:bg-brand-700 disabled:opacity-50"
              data-testid="open-cash-session-btn"
            >
              <Unlock className="h-5 w-5" />
              {t('cash.openBtn')}
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* KPI Summary (60-30-10 crisp white cards) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 ">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-stone-500">
                <span>{t('cash.openingFloatLabel')}</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
                  <Wallet className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-extrabold text-[#181816] font-mono tabular-nums">
                {formatMoney(openSession.openingFloatCents)}
              </div>
              <p className="mt-1 text-xs text-stone-500">
                {t('cash.openedAt', { date: formatDateTimeBR(openSession.openedAt, locale) })}
              </p>
            </div>

            <div className="rounded-lg border border-[#E5E3DC] bg-white p-5  sm:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                {t('cash.expectedTitle')}
              </div>
              <div
                className="mt-2 text-3xl font-extrabold text-brand-700 font-mono tabular-nums"
                data-testid="expected-cash-display"
              >
                {formatMoney(expectedCents)}
              </div>
              <p className="mt-1 text-xs text-stone-500">{t('cash.expectedSubtitle')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Sangria / Reforço */}
            <section className="rounded-lg border border-[#E5E3DC] bg-white p-5  space-y-4">
              <h3 className="text-lg font-bold text-[#181816]">{t('cash.movementsTitle')}</h3>

              {!canMovements ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-[#FBF6E8] px-3 py-2.5 text-xs font-medium text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{t('auth.readOnlySection')}</span>
                </div>
              ) : (
              <form onSubmit={handleAddMovement} className="space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1">
                  <button
                    type="button"
                    onClick={() => setMovType('sangria')}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                      movType === 'sangria'
                        ? 'bg-white text-red-700 '
                        : 'text-stone-600'
                    }`}
                    data-testid="movement-type-sangria"
                  >
                    <ArrowDownCircle className="h-4 w-4" />
                    {t('cash.sangria')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovType('reforco')}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                      movType === 'reforco'
                        ? 'bg-white text-emerald-700 '
                        : 'text-stone-600'
                    }`}
                    data-testid="movement-type-reforco"
                  >
                    <ArrowUpCircle className="h-4 w-4" />
                    {t('cash.reforco')}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      {t('common.value')} ({currencySymbol})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={movAmountInput}
                      onChange={(e) => setMovAmountInput(e.target.value)}
                      placeholder="50,00"
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                      data-testid="movement-amount-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      {t('common.reason')}
                    </label>
                    <input
                      type="text"
                      value={movReason}
                      onChange={(e) => setMovReason(e.target.value)}
                      placeholder={t('cash.reasonPlaceholder')}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none"
                      data-testid="movement-reason-input"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className={`w-full rounded-lg px-4 py-2.5 text-sm font-bold text-white  disabled:opacity-50 ${
                    movType === 'sangria'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-brand-600 hover:bg-brand-700'
                  }`}
                  data-testid="submit-movement-btn"
                >
                  {t('cash.recordMovement', {
                    type: movType === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort'),
                  })}
                </button>
              </form>
              )}

              <div className="border-t border-stone-100 pt-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                  {t('cash.sessionMovements', { count: movements.length })}
                </h4>
                {movements.length === 0 ? (
                  <p className="text-sm text-stone-400">{t('cash.noMovements')}</p>
                ) : (
                  <ul className="space-y-2 max-h-56 overflow-y-auto">
                    {movements.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center justify-between rounded-lg border border-stone-100 bg-[#F6F5F1] px-3 py-2 text-sm"
                      >
                        <div>
                          <span
                            className={`font-bold ${
                              m.type === 'sangria' ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {m.type === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort')}
                          </span>
                          <p className="text-xs text-stone-600">{m.reason}</p>
                        </div>
                        <div className="text-right">
                          <span
                            className={`font-bold font-mono tabular-nums ${
                              m.type === 'sangria' ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {m.type === 'sangria' ? '−' : '+'} {formatMoney(m.amountCents)}
                          </span>
                          <p className="text-[11px] text-stone-400">
                            {formatDateTimeBR(m.createdAt, locale)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Close Cash Session */}
            <section className="rounded-lg border border-[#E5E3DC] bg-white p-5  space-y-4">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-stone-700" />
                <h3 className="text-lg font-bold text-[#181816]">{t('cash.closeTitle')}</h3>
              </div>
              {!canOpenClose ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-[#FBF6E8] px-3 py-2.5 text-xs font-medium text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{t('auth.readOnlySection')}</span>
                </div>
              ) : (
              <form onSubmit={handleCloseSession} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-stone-700 mb-1">
                    {t('cash.countedLabel', { symbol: currencySymbol })}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={countedInput}
                    onChange={(e) => setCountedInput(e.target.value)}
                    placeholder={t('cash.countedPlaceholder')}
                    className="w-full rounded-lg border border-stone-300 px-4 py-3 text-lg font-bold font-mono tabular-nums focus:border-brand-500 focus:outline-none"
                    data-testid="counted-cash-input"
                  />
                </div>

                {diffPreview !== null && (
                  <div
                    className={`rounded-lg border px-4 py-3 text-sm font-semibold flex items-center justify-between ${
                      diffPreview === 0
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                        : diffPreview > 0
                          ? 'border-sky-200 bg-sky-50/70 text-sky-800'
                          : 'border-red-200 bg-red-50/70 text-red-800'
                    }`}
                    data-testid="cash-diff-preview"
                  >
                    <span>
                      {diffPreview === 0
                        ? t('cash.diffExact')
                        : diffPreview > 0
                          ? t('cash.diffOver')
                          : t('cash.diffShort')}
                    </span>
                    <span className="text-base font-extrabold font-mono tabular-nums">
                      {diffPreview > 0 ? '+' : ''}
                      {formatMoney(diffPreview)}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-semibold text-stone-700 mb-1">
                    {t('cash.notesLabel')}
                  </label>
                  <textarea
                    rows={2}
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                    placeholder={t('cash.notesPlaceholder')}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || countedPreview === null}
                  className="w-full rounded-lg bg-[#161614] px-4 py-3 text-sm font-bold text-white  hover:bg-stone-800 disabled:opacity-50"
                  data-testid="close-cash-session-btn"
                >
                  {t('cash.closeBtn')}
                </button>
              </form>
              )}
            </section>
          </div>
        </>
      )}

      {/* Closed sessions history */}
      <section className="rounded-lg border border-[#E5E3DC] bg-white p-5 ">
        <h3 className="text-base font-bold text-[#181816] mb-3">{t('cash.historyTitle')}</h3>
        {closedSessions.length === 0 ? (
          <p className="text-sm text-stone-400">{t('cash.noHistory')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E3DC] text-xs uppercase tracking-wide text-stone-500">
                  <th className="py-2 pr-4">{t('cash.colOpened')}</th>
                  <th className="py-2 pr-4">{t('cash.colClosed')}</th>
                  <th className="py-2 pr-4 text-right">{t('cash.colInitial')}</th>
                  <th className="py-2 pr-4 text-right">{t('cash.colExpected')}</th>
                  <th className="py-2 pr-4 text-right">{t('cash.colCounted')}</th>
                  <th className="py-2 text-right">{t('cash.colDiff')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {closedSessions.map((s) => {
                  const diff = s.differenceCents ?? 0;
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-stone-600">
                        {formatDateTimeBR(s.openedAt, locale)}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-stone-600">
                        {s.closedAt ? formatDateTimeBR(s.closedAt, locale) : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-stone-700">
                        {formatMoney(s.openingFloatCents)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-stone-700">
                        {formatMoney(s.expectedCashCents ?? 0)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-[#181816]">
                        {formatMoney(s.countedCashCents ?? 0)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums font-bold ${
                          diff === 0
                            ? 'text-emerald-600'
                            : diff > 0
                              ? 'text-sky-600'
                              : 'text-red-600'
                        }`}
                      >
                        {diff > 0 ? '+' : ''}
                        {formatMoney(diff)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
