import { useEffect, useState } from 'react';
import {
  formatQtyMilli,
  type DailySummary,
  type MercadinService,
} from '@mercadin/core';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { getPaymentIconComponent, useStoreSettings } from '../lib/settings';

interface DailySummaryScreenProps {
  service: MercadinService;
  refreshTick: number;
}

export function DailySummaryScreen({ service, refreshTick }: DailySummaryScreenProps) {
  const { formatMoney, getPaymentMethodMeta, t } = useStoreSettings();
  const { can } = useAuth();
  const canViewSales = can('summary.view_sales');
  const canViewProfit = can('summary.view_profit');
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!canViewSales && !canViewProfit) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    service
      .getDailySummary()
      .then((data) => {
        if (active) setSummary(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [service, refreshTick, canViewSales, canViewProfit]);

  if (!canViewSales && !canViewProfit) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-[#E5E3DC] bg-white p-8 text-center space-y-2">
        <ShieldAlert className="mx-auto h-7 w-7 text-stone-400" />
        <h2 className="text-base font-semibold text-[#181816]">{t('auth.noPermissionTitle')}</h2>
        <p className="text-sm text-stone-500">{t('auth.noPermissionHint')}</p>
      </div>
    );
  }

  if (loading && !summary) {
    return (
      <div className="p-8 text-center text-sm text-stone-500">{t('summary.loading')}</div>
    );
  }

  if (!summary) return null;

  const alertProducts = [...summary.negativeStockProducts, ...summary.lowStockProducts];

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#181816]">
          {t('summary.title')}
        </h1>
        <p className="mt-1 text-sm text-stone-500">
          {t('summary.subtitle', { date: summary.date })}
        </p>
      </div>

      {/* Unified Horizontal KPI Ledger Band (zero floating boxes / zero corner icon tiles) */}
      <section
        className={`rounded-lg border border-[#E5E3DC] bg-white grid grid-cols-2 ${
          canViewSales && canViewProfit
            ? 'lg:grid-cols-4'
            : canViewSales
              ? 'lg:grid-cols-3'
              : 'lg:grid-cols-1'
        } divide-y lg:divide-y-0 lg:divide-x divide-[#E5E3DC]`}
      >
        {canViewSales && (
          <div className="p-5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-stone-500">
              {t('summary.revenue')}
            </div>
            <div
              className="mt-2 font-mono text-2xl font-bold tracking-tight text-brand-700 tabular-nums"
              data-testid="summary-revenue"
            >
              {formatMoney(summary.revenueCents)}
            </div>
          </div>
        )}

        {canViewProfit && (
          <div className={`p-5 ${canViewSales ? 'border-l border-[#E5E3DC] lg:border-l-0' : ''}`}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-stone-500">
              {t('summary.profit')}
            </div>
            <div
              className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#181816] tabular-nums"
              data-testid="summary-profit"
            >
              {formatMoney(summary.estimatedProfitCents)}
            </div>
            <p className="mt-1 text-[11px] text-stone-400">{t('summary.profitHint')}</p>
          </div>
        )}

        {canViewSales && (
          <div className="p-5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-stone-500">
              {t('summary.completed')}
            </div>
            <div
              className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#181816] tabular-nums"
              data-testid="summary-completed-count"
            >
              {summary.completedSalesCount}
            </div>
          </div>
        )}

        {canViewSales && (
          <div className="p-5 border-l border-[#E5E3DC] lg:border-l-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-stone-500">
              {t('summary.voided')}
            </div>
            <div
              className="mt-2 font-mono text-2xl font-bold tracking-tight text-red-600 tabular-nums"
              data-testid="summary-voided-count"
            >
              {summary.voidedSalesCount}
            </div>
          </div>
        )}
      </section>

      {/* Two-Column Hairline Breakdown Tables */}
      {canViewSales && (
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 pb-2.5 border-b border-[#E5E3DC]">
            {t('summary.byPayment')}
          </h2>
          <div className="divide-y divide-[#E5E3DC] bg-white border-x border-b border-[#E5E3DC] rounded-b-lg">
            {summary.paymentsByMethod.map((entry) => {
              const meta = getPaymentMethodMeta(entry.method);
              const Icon = getPaymentIconComponent(meta.icon);
              return (
                <div
                  key={entry.method}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[#181816]">
                    <Icon className="h-4 w-4 text-stone-400" />
                    {meta.label}
                    <span className="font-mono text-[11px] text-stone-400">
                      ({entry.count})
                    </span>
                  </span>
                  <span className="font-mono text-sm font-semibold text-[#181816] tabular-nums">
                    {formatMoney(entry.totalCents)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 pb-2.5 border-b border-[#E5E3DC]">
            {t('summary.cashMovements')}
          </h2>
          <div className="divide-y divide-[#E5E3DC] bg-white border-x border-b border-[#E5E3DC] rounded-b-lg">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm font-medium text-[#181816]">
                {t('summary.totalSangria')}
              </span>
              <span className="font-mono text-sm font-semibold text-red-700 tabular-nums">
                {formatMoney(summary.cashMovements.sangriaTotalCents)}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-sm font-medium text-[#181816]">
                {t('summary.totalReforco')}
              </span>
              <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                {formatMoney(summary.cashMovements.reforcoTotalCents)}
              </span>
            </div>
          </div>
        </section>
      </div>
      )}

      {/* Flat Hairline Stock Alerts List */}
      <section>
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 pb-2.5 border-b border-[#E5E3DC]">
          {t('summary.stockAlerts', { count: alertProducts.length })}
        </h2>
        {alertProducts.length === 0 ? (
          <p className="py-4 text-sm text-stone-500">{t('summary.noAlerts')}</p>
        ) : (
          <div className="divide-y divide-[#E5E3DC] bg-white border-x border-b border-[#E5E3DC] rounded-b-lg">
            {alertProducts.map((p) => {
              const isOut = p.stockMilli <= 0;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        isOut ? 'bg-red-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="truncate text-sm font-medium text-[#181816]">
                      {p.name}
                    </span>
                    <span className="font-mono text-[11px] text-stone-400">
                      {t('summary.minPrefix')} {formatQtyMilli(p.minStockMilli, p.unit)}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                      isOut ? 'text-red-600' : 'text-amber-700'
                    }`}
                  >
                    {formatQtyMilli(p.stockMilli, p.unit)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
