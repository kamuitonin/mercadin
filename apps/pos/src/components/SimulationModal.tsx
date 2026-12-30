import { useState } from 'react';
import type { StockEntryDraft } from '@mercadin/ai';
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Play,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { SimulationResult } from '../lib/simulation';
import { useStoreSettings } from '../lib/settings';

interface SimulationModalProps {
  result: SimulationResult | null;
  onRunSimulation: () => Promise<void>;
  onDeleteSimulation: () => Promise<void>;
  isInSimulation: boolean;
  onJumpTo: (tab: 'summary' | 'cash' | 'stock-ledger' | 'ai', draft?: StockEntryDraft) => void;
  onClose: () => void;
}

export function SimulationModal({
  result,
  onRunSimulation,
  onDeleteSimulation,
  isInSimulation,
  onJumpTo,
  onClose,
}: SimulationModalProps) {
  const { formatMoney, t } = useStoreSettings();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      await onRunSimulation();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('sim.modalTitle')}
      data-testid="simulation-modal"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg bg-white shadow-xl border border-[#E5E3DC]">
        <div className="flex items-center justify-between border-b border-[#E5E3DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#161614] text-white">
              <Play className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#181816]">{t('sim.modalTitle')}</h2>
              <p className="text-xs text-stone-500">{t('sim.modalSubtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!result ? (
            <>
              <p className="text-sm text-stone-700">{t('sim.intro')}</p>
              <ul className="space-y-2 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1] p-4 text-sm text-stone-700 list-disc pl-8">
                <li>{t('sim.step1')}</li>
                <li>{t('sim.step2')}</li>
                <li>{t('sim.step3')}</li>
                <li>{t('sim.step4', { amount: formatMoney(4000) })}</li>
                <li>{t('sim.step5')}</li>
              </ul>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={running}
                onClick={handleRun}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-3.5 text-base font-bold text-white  hover:bg-brand-700 disabled:opacity-50"
                data-testid="run-simulation-btn"
              >
                <Play className="h-5 w-5" />
                {running ? t('sim.running') : t('sim.runBtn')}
              </button>
            </>
          ) : (
            <div className="space-y-4" data-testid="simulation-summary">
              <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm font-semibold text-emerald-800">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span>
                  {t('sim.doneTitle', {
                    sales: result.salesCreated,
                    voided: result.voidedSales,
                  })}
                </span>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                  {t('sim.executedTitle')}
                </h3>
                <ul className="space-y-1.5 text-xs text-stone-700 list-disc pl-5">
                  {result.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2">
                  {t('sim.tourTitle')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => onJumpTo('summary')}
                    className="flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 text-left text-sm font-bold text-stone-800 hover:border-brand-400 hover:bg-[#F6F5F1]"
                    data-testid="sim-jump-summary"
                  >
                    <BarChart3 className="h-4 w-4 text-brand-600 shrink-0" />
                    {t('sim.jumpSummary')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpTo('cash')}
                    className="flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 text-left text-sm font-bold text-stone-800 hover:border-brand-400 hover:bg-[#F6F5F1]"
                    data-testid="sim-jump-cash"
                  >
                    <Wallet className="h-4 w-4 text-brand-600 shrink-0" />
                    {t('sim.jumpCash')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpTo('stock-ledger')}
                    className="flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 text-left text-sm font-bold text-stone-800 hover:border-brand-400 hover:bg-[#F6F5F1]"
                    data-testid="sim-jump-ledger"
                  >
                    <BookOpen className="h-4 w-4 text-brand-600 shrink-0" />
                    {t('sim.jumpLedger')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpTo('ai', result.simulatedAiDraft)}
                    className="flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 text-left text-sm font-bold text-stone-800 hover:border-brand-400 hover:bg-[#F6F5F1]"
                    data-testid="sim-jump-ai"
                  >
                    <Sparkles className="h-4 w-4 text-brand-600 shrink-0" />
                    {t('sim.jumpAi')}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-2 border-t border-stone-100 pt-3">
                <button
                  type="button"
                  disabled={running}
                  onClick={handleRun}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-700 hover:bg-[#F6F5F1]"
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('sim.runBtn')}
                </button>

                {isInSimulation && (
                  <button
                    type="button"
                    onClick={onDeleteSimulation}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                    data-testid="sim-modal-delete-btn"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('sim.deleteBtn')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
