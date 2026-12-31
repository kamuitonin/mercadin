import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatQtyMilli,
  inferDefaultPhoneCountryCode,
  normalizePhone,
  type CashSession,
  type Customer,
  type CustomerProfile,
  type CustomerSummary,
  type LoyaltyLedgerType,
  type MercadinService,
  type Product,
} from '@mercadin/core';
import {
  Cake,
  Gift,
  History,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PhoneCountryInput } from '../components/PhoneCountryInput';
import { useAuth } from '../lib/auth';
import { buildLoyaltySmsUrl, buildLoyaltyWhatsAppUrl } from '../lib/loyaltyDispatch';
import { formatDateTimeBR, parseBRLToCents } from '../lib/money';
import {
  composePhoneWithCountryCode,
  splitPhoneWithCountryCode,
} from '../lib/phoneCountries';
import { useStoreSettings } from '../lib/settings';

type CustomerFilter = 'all' | 'rewards' | 'birthday' | 'optin';

interface CustomersScreenProps {
  service: MercadinService;
  products: Product[];
  openSession: CashSession | null;
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

interface CustomerFormState {
  phoneCountryCode: string;
  phoneLocal: string;
  name: string;
  email: string;
  birthday: string;
  notes: string;
  whatsappOptIn: boolean;
}

const EMPTY_FORM: CustomerFormState = {
  phoneCountryCode: '',
  phoneLocal: '',
  name: '',
  email: '',
  birthday: '',
  notes: '',
  whatsappOptIn: false,
};

function matchesBirthdayMonth(birthday: string | null, month: number): boolean {
  if (!birthday) return false;
  const trimmed = birthday.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) return Number(isoMatch[2]) === month;
  const shortMatch = /^(\d{2})-(\d{2})$/.exec(trimmed);
  if (shortMatch) return Number(shortMatch[1]) === month;
  return false;
}

function getLedgerTypeBadgeClass(type: LoyaltyLedgerType): string {
  switch (type) {
    case 'earn':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'reward_unlocked':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    case 'redeem':
      return 'border-violet-200 bg-violet-50 text-violet-700';
    case 'reversal':
      return 'border-red-200 bg-red-50 text-red-700';
    case 'expiration':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'manual_adjust':
    default:
      return 'border-stone-200 bg-stone-100 text-stone-700';
  }
}

export function CustomersScreen({
  service,
  products,
  openSession,
  onDataChanged,
  onNotify,
}: CustomersScreenProps) {
  const { settings, formatMoney, currencySymbol, language, t } = useStoreSettings();
  const { can } = useAuth();
  const canManage = can('customers.manage');
  const canAdjust = can('loyalty.adjust');
  const canRedeem = can('pos.sell');

  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CustomerFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Quick Redeem State
  const [selectedRewardKey, setSelectedRewardKey] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  // Manual Adjust State
  const [adjustSpendInput, setAdjustSpendInput] = useState('');
  const [adjustRewardsInput, setAdjustRewardsInput] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const currentMonth = new Date().getMonth() + 1;
  const loyaltyConfig = settings.loyaltyConfig;
  const threshold = Math.max(1, loyaltyConfig.spendThresholdCents);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const resolvedRewardOptions = useMemo(() => {
    return (loyaltyConfig.rewardProducts ?? [])
      .map((cfg) => {
        const product = productMap.get(cfg.productId);
        if (!product) return null;
        return {
          productId: cfg.productId,
          qtyMilli: cfg.qtyMilli,
          product,
        };
      })
      .filter((x): x is { productId: string; qtyMilli: number; product: Product } => x !== null);
  }, [loyaltyConfig.rewardProducts, productMap]);

  useEffect(() => {
    if (resolvedRewardOptions.length === 0) {
      setSelectedRewardKey('');
      return;
    }
    if (!resolvedRewardOptions.some((o) => o.productId === selectedRewardKey)) {
      setSelectedRewardKey(resolvedRewardOptions[0].productId);
    }
  }, [resolvedRewardOptions, selectedRewardKey]);

  const loadCustomers = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await service.listCustomers({
        search: search.trim() || undefined,
        hasAvailableRewards: filter === 'rewards' ? true : undefined,
        birthdayMonth: filter === 'birthday' ? currentMonth : undefined,
        whatsappOptInOnly: filter === 'optin' ? true : undefined,
      });
      setCustomers(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [service, search, filter, currentMonth, onNotify]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const loadProfile = useCallback(
    async (customerId: string | null) => {
      if (!customerId) {
        setProfile(null);
        return;
      }
      setLoadingProfile(true);
      try {
        const loaded = await service.getCustomerProfile(customerId);
        setProfile(loaded);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Error', 'error');
        setProfile(null);
      } finally {
        setLoadingProfile(false);
      }
    },
    [service, onNotify],
  );

  useEffect(() => {
    void loadProfile(selectedId);
  }, [selectedId, loadProfile]);

  const defaultCountryCode = inferDefaultPhoneCountryCode(
    settings.currencyCode,
    settings.loyaltyConfig.defaultPhoneCountryCode,
  );

  const openCreateModal = () => {
    setEditingCustomer(null);
    setForm({ ...EMPTY_FORM, phoneCountryCode: defaultCountryCode });
    setModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    const parsed = splitPhoneWithCountryCode(customer.phone, defaultCountryCode);
    setForm({
      phoneCountryCode: parsed.countryCode,
      phoneLocal: parsed.localNumber,
      name: customer.name ?? '',
      email: customer.email ?? '',
      birthday: customer.birthday ?? '',
      notes: customer.notes ?? '',
      whatsappOptIn: customer.whatsappOptIn,
    });
    setModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (normalizePhone(form.phoneLocal).length < 6) {
      onNotify(t('loyalty.checkout.errorPhoneShort'), 'error');
      return;
    }

    const fullPhone = composePhoneWithCountryCode(form.phoneCountryCode, form.phoneLocal);
    setSavingCustomer(true);
    try {
      const payload = {
        phone: fullPhone,
        name: form.name.trim() || null,
        email: form.email.trim() || null,
        birthday: form.birthday.trim() || null,
        notes: form.notes.trim() || null,
        whatsappOptIn: form.whatsappOptIn,
      };
      if (editingCustomer) {
        const updated = await service.updateCustomer(editingCustomer.id, payload);
        onNotify(t('customers.updatedToast'), 'success');
        setModalOpen(false);
        await loadCustomers();
        await loadProfile(updated.id);
      } else {
        const created = await service.createCustomer(payload);
        onNotify(t('customers.createdToast'), 'success');
        setModalOpen(false);
        setSelectedId(created.id);
        await loadCustomers();
        await loadProfile(created.id);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleDeleteCustomer = async (customer: Customer) => {
    if (!canManage) return;
    const label = customer.name?.trim() || customer.phone;
    if (!window.confirm(t('customers.deleteConfirm', { name: label }))) return;
    try {
      await service.softDeleteCustomer(customer.id);
      onNotify(t('customers.deletedToast'), 'success');
      if (selectedId === customer.id) {
        setSelectedId(null);
        setProfile(null);
      }
      await loadCustomers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleRedeemStandalone = async () => {
    if (!profile || !openSession || !canRedeem) return;
    const chosen = resolvedRewardOptions.find((o) => o.productId === selectedRewardKey);
    if (!chosen) return;
    setRedeeming(true);
    try {
      await service.redeemCustomerReward({
        customerId: profile.customer.id,
        cashSessionId: openSession.id,
        productId: chosen.productId,
        qtyMilli: chosen.qtyMilli,
      });
      onNotify(t('customers.redeemSuccess'), 'success');
      await Promise.all([onDataChanged(), loadCustomers(), loadProfile(profile.customer.id)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setRedeeming(false);
    }
  };

  const handleAdjustLoyalty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canAdjust) return;

    const reason = adjustReason.trim();
    if (!reason) {
      onNotify(t('customers.adjustErrorReason'), 'error');
      return;
    }

    const spendDeltaCents = adjustSpendInput.trim()
      ? (parseBRLToCents(adjustSpendInput, true) ?? 0)
      : 0;
    const rewardsDelta = adjustRewardsInput.trim() ? parseInt(adjustRewardsInput, 10) || 0 : 0;

    if (spendDeltaCents === 0 && rewardsDelta === 0) {
      onNotify(t('customers.adjustErrorZero'), 'error');
      return;
    }

    setAdjusting(true);
    try {
      await service.adjustCustomerLoyalty({
        customerId: profile.customer.id,
        spendDeltaCents,
        rewardsDelta,
        reason,
      });
      setAdjustSpendInput('');
      setAdjustRewardsInput('');
      setAdjustReason('');
      onNotify(t('customers.adjustSuccess'), 'success');
      await Promise.all([loadCustomers(), loadProfile(profile.customer.id)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setAdjusting(false);
    }
  };

  const getLedgerLabel = (type: LoyaltyLedgerType): string => {
    switch (type) {
      case 'earn':
        return t('customers.ledgerEarn');
      case 'reward_unlocked':
        return t('customers.ledgerUnlock');
      case 'redeem':
        return t('customers.ledgerRedeem');
      case 'reversal':
        return t('customers.ledgerReversal');
      case 'expiration':
        return t('customers.ledgerExpiration');
      case 'manual_adjust':
      default:
        return t('customers.ledgerAdjust');
    }
  };

  const selectedCustomer = profile?.customer ?? null;
  const progressPct = selectedCustomer
    ? Math.min(100, Math.round((selectedCustomer.loyaltyProgressCents / threshold) * 100))
    : 0;
  const remainingCents = selectedCustomer
    ? Math.max(0, threshold - selectedCustomer.loyaltyProgressCents)
    : threshold;

  const whatsappUrl = selectedCustomer?.whatsappOptIn
    ? buildLoyaltyWhatsAppUrl({
        customer: selectedCustomer,
        loyaltyConfig,
        currencyCode: settings.currencyCode,
        storeName: settings.storeName,
        formatMoney,
        language,
      })
    : null;

  const smsUrl = selectedCustomer?.whatsappOptIn
    ? buildLoyaltySmsUrl({
        customer: selectedCustomer,
        loyaltyConfig,
        currencyCode: settings.currencyCode,
        storeName: settings.storeName,
        formatMoney,
        language,
      })
    : null;

  const filterChips: Array<{ id: CustomerFilter; label: string }> = [
    { id: 'all', label: t('customers.filterAll') },
    { id: 'rewards', label: t('customers.filterRewards') },
    { id: 'birthday', label: t('customers.filterBirthday') },
    { id: 'optin', label: t('customers.filterOptIn') },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-12" data-testid="customers-screen">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#181816]">
            {t('customers.title')}
          </h1>
          <p className="mt-1 text-sm text-stone-500">{t('customers.subtitle')}</p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition"
            data-testid="customers-new-btn"
          >
            <UserPlus className="h-4 w-4" />
            {t('customers.newBtn')}
          </button>
        )}
      </div>

      {!loyaltyConfig.enabled && (
        <div className="rounded-lg border border-amber-200 bg-[#FBF6E8] px-4 py-2.5 text-xs font-medium text-amber-900">
          {t('customers.loyaltyDisabledBanner')}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('customers.searchPlaceholder')}
            className="w-full rounded-lg border border-[#E5E3DC] bg-white pl-9 pr-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
            data-testid="customers-search-input"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#161614] bg-[#161614] text-white'
                    : 'border-[#E5E3DC] bg-white text-stone-600 hover:border-stone-400'
                }`}
                data-testid={`customers-filter-${chip.id}`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Customer List */}
        <div className="lg:col-span-4 rounded-lg border border-[#E5E3DC] bg-white overflow-hidden">
          {loadingList ? (
            <div className="p-6 text-center text-sm text-stone-500">...</div>
          ) : customers.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Users className="mx-auto h-7 w-7 text-stone-300" />
              <p className="text-sm text-stone-500">{t('customers.emptyList')}</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E3DC] max-h-[680px] overflow-y-auto">
              {customers.map((c) => {
                const active = selectedId === c.id;
                const isBirthday = matchesBirthdayMonth(c.birthday, currentMonth);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left px-4 py-3 transition ${
                      active ? 'bg-brand-50/70 border-l-[3px] border-l-brand-600' : 'hover:bg-stone-50'
                    }`}
                    data-testid={`customer-row-${c.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[#181816]">
                          {c.name?.trim() || t('customers.unnamed')}
                        </span>
                        <span className="block truncate font-mono text-xs text-stone-500">
                          {c.phone}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#181816] tabular-nums shrink-0">
                        {formatMoney(c.totalSpentCents)}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {c.loyaltyRewardsAvailable > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                          <Gift className="h-3 w-3" />
                          {c.loyaltyRewardsAvailable}
                        </span>
                      )}
                      {c.whatsappOptIn && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <MessageCircle className="h-3 w-3" />
                          WA
                        </span>
                      )}
                      {isBirthday && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <Cake className="h-3 w-3" />
                          {c.birthday}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Profile Detail Panel */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedId ? (
            <div className="rounded-lg border border-dashed border-[#E5E3DC] bg-white p-12 text-center space-y-2">
              <Users className="mx-auto h-8 w-8 text-stone-300" />
              <p className="text-sm text-stone-500">{t('customers.selectHint')}</p>
            </div>
          ) : loadingProfile || !profile ? (
            <div className="rounded-lg border border-[#E5E3DC] bg-white p-12 text-center text-sm text-stone-500">
              ...
            </div>
          ) : (
            <>
              {/* Customer Header Card */}
              <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-[#181816]">
                        {profile.customer.name?.trim() || t('customers.unnamed')}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          profile.customer.whatsappOptIn
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-[#E5E3DC] bg-stone-100 text-stone-600'
                        }`}
                      >
                        <MessageCircle className="h-3 w-3" />
                        {profile.customer.whatsappOptIn
                          ? t('customers.optInYes')
                          : t('customers.optInNo')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="h-3.5 w-3.5 text-stone-400" />
                        {profile.customer.phone}
                      </span>
                      {profile.customer.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5 text-stone-400" />
                          {profile.customer.email}
                        </span>
                      )}
                      {profile.customer.birthday && (
                        <span className="inline-flex items-center gap-1">
                          <Cake className="h-3.5 w-3.5 text-stone-400" />
                          {t('customers.birthdayBadge', { date: profile.customer.birthday })}
                        </span>
                      )}
                    </div>

                    {profile.customer.notes && (
                      <p className="pt-1 text-xs text-stone-500">{profile.customer.notes}</p>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(profile.customer)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400 transition"
                        data-testid="customer-edit-btn"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t('customers.editBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomer(profile.customer)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition"
                        data-testid="customer-delete-btn"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('customers.deleteBtn')}
                      </button>
                    </div>
                  )}
                </div>

                {/* KPI Grid */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiTotalSpent')}
                    </span>
                    <span className="mt-1 block font-mono text-lg font-bold text-[#181816] tabular-nums">
                      {formatMoney(profile.totalSpentCents)}
                    </span>
                  </div>
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiPurchases')}
                    </span>
                    <span className="mt-1 block font-mono text-lg font-bold text-[#181816] tabular-nums">
                      {profile.purchaseCount}
                    </span>
                  </div>
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiAvgTicket')}
                    </span>
                    <span className="mt-1 block font-mono text-lg font-bold text-[#181816] tabular-nums">
                      {formatMoney(profile.avgTicketCents)}
                    </span>
                  </div>
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiLastVisit')}
                    </span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-[#181816]">
                      {profile.customer.lastPurchaseAt
                        ? formatDateTimeBR(profile.customer.lastPurchaseAt, settings.currencyLocale)
                        : t('customers.kpiNever')}
                    </span>
                  </div>
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiRewards')}
                    </span>
                    <span className="mt-1 inline-flex items-center gap-1.5 font-mono text-lg font-bold text-brand-700 tabular-nums">
                      <Gift className="h-4 w-4" />
                      {profile.customer.loyaltyRewardsAvailable}
                    </span>
                  </div>
                  <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                      {t('customers.kpiProgress')}
                    </span>
                    <span className="mt-1 block font-mono text-xs font-semibold text-[#181816] tabular-nums">
                      {formatMoney(profile.customer.loyaltyProgressCents)} / {formatMoney(threshold)}
                    </span>
                    <div className="mt-1.5 h-2 w-full rounded-full bg-stone-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand-600 transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <span className="mt-1 block text-[10px] text-stone-500">
                      {t('customers.remainingLabel', { amount: formatMoney(remainingCents) })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#181816]">
                  {t('customers.quickActions')}
                </h3>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Standalone Reward Redemption */}
                  <div className="rounded-md border border-[#E5E3DC] p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181816]">
                      <Gift className="h-3.5 w-3.5 text-brand-600" />
                      {t('customers.redeemTitle')}
                    </div>

                    {!openSession ? (
                      <p className="text-xs text-amber-800">{t('customers.redeemNeedCash')}</p>
                    ) : profile.customer.loyaltyRewardsAvailable <= 0 ? (
                      <p className="text-xs text-stone-500">{t('customers.redeemNoRewards')}</p>
                    ) : resolvedRewardOptions.length === 0 ? (
                      <p className="text-xs text-stone-500">{t('customers.redeemNoProducts')}</p>
                    ) : (
                      <div className="space-y-2">
                        <select
                          value={selectedRewardKey}
                          onChange={(e) => setSelectedRewardKey(e.target.value)}
                          className="w-full rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs focus:border-brand-600 focus:outline-none"
                          data-testid="customer-redeem-select"
                        >
                          {resolvedRewardOptions.map((opt) => (
                            <option key={opt.productId} value={opt.productId}>
                              {opt.product.name} ({formatQtyMilli(opt.qtyMilli, opt.product.unit)})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={redeeming || !canRedeem}
                          onClick={() => void handleRedeemStandalone()}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition"
                          data-testid="customer-redeem-btn"
                        >
                          <Gift className="h-3.5 w-3.5" />
                          {redeeming ? t('customers.redeeming') : t('customers.redeemBtn')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Send Balance via WhatsApp */}
                  <div className="rounded-md border border-[#E5E3DC] p-3.5 flex flex-col justify-between gap-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181816]">
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                      {t('customers.whatsappBtn')}
                    </div>

                    {whatsappUrl ? (
                      <div className="space-y-2">
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition"
                          data-testid="customer-whatsapp-btn"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t('customers.whatsappBtn')}
                        </a>
                        {smsUrl && (
                          <a
                            href={smsUrl}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-xs font-semibold text-[#181816] hover:bg-stone-50 transition"
                            data-testid="customer-sms-btn"
                          >
                            <MessageSquare className="h-3.5 w-3.5 text-stone-600" />
                            {t('customers.smsBtn')}
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled
                          title={t('customers.whatsappDisabledHint')}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E5E3DC] bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-400 cursor-not-allowed"
                          data-testid="customer-whatsapp-btn"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t('customers.whatsappBtn')}
                        </button>
                        <button
                          type="button"
                          disabled
                          title={t('customers.whatsappDisabledHint')}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E5E3DC] bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-400 cursor-not-allowed"
                          data-testid="customer-sms-btn"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          {t('customers.smsBtn')}
                        </button>
                        <p className="text-[11px] text-stone-500">
                          {t('customers.whatsappDisabledHint')}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Manual Loyalty Adjustment (gated by loyalty.adjust) */}
                {canAdjust && (
                  <form
                    onSubmit={(e) => void handleAdjustLoyalty(e)}
                    className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/50 p-3.5 space-y-3"
                    data-testid="customer-adjust-form"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181816]">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-stone-500" />
                      {t('customers.adjustTitle')}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                          {t('customers.adjustSpendLabel', { symbol: currencySymbol })}
                        </label>
                        <input
                          type="text"
                          value={adjustSpendInput}
                          onChange={(e) => setAdjustSpendInput(e.target.value)}
                          placeholder="0,00"
                          className="w-full rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums focus:border-brand-600 focus:outline-none"
                          data-testid="customer-adjust-spend-input"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                          {t('customers.adjustRewardsLabel')}
                        </label>
                        <input
                          type="number"
                          step={1}
                          value={adjustRewardsInput}
                          onChange={(e) => setAdjustRewardsInput(e.target.value)}
                          placeholder="0"
                          className="w-full rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums focus:border-brand-600 focus:outline-none"
                          data-testid="customer-adjust-rewards-input"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                          {t('customers.adjustReasonLabel')}
                        </label>
                        <input
                          type="text"
                          value={adjustReason}
                          onChange={(e) => setAdjustReason(e.target.value)}
                          placeholder={t('customers.adjustReasonPlaceholder')}
                          className="w-full rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1.5 text-xs focus:border-brand-600 focus:outline-none"
                          data-testid="customer-adjust-reason-input"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={adjusting}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#161614] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 transition"
                        data-testid="customer-adjust-submit-btn"
                      >
                        {adjusting ? t('customers.adjusting') : t('customers.adjustBtn')}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Top Products */}
              <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-stone-500" />
                  <h3 className="text-sm font-semibold text-[#181816]">
                    {t('customers.topProductsTitle')}
                  </h3>
                </div>
                {profile.topProducts.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('customers.noTopProducts')}</p>
                ) : (
                  <div className="divide-y divide-[#E5E3DC]">
                    {profile.topProducts.map((tp) => (
                      <div
                        key={tp.productId}
                        className="flex items-center justify-between gap-3 py-2 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-[#181816]">
                            {tp.productName}
                          </span>
                          <span className="block text-[11px] font-mono text-stone-500">
                            {formatQtyMilli(tp.totalQtyMilli, tp.unit)} · {tp.purchaseCount}x
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold text-[#181816] tabular-nums shrink-0">
                          {formatMoney(tp.totalSpentCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Sales */}
              <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-stone-500" />
                  <h3 className="text-sm font-semibold text-[#181816]">
                    {t('customers.recentSalesTitle')}
                  </h3>
                </div>
                {profile.recentSales.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('customers.noSales')}</p>
                ) : (
                  <div className="divide-y divide-[#E5E3DC]">
                    {profile.recentSales.map((sale) => (
                      <div
                        key={sale.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs text-stone-600">
                              {formatDateTimeBR(sale.createdAt, settings.currencyLocale)}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                sale.status === 'voided'
                                  ? 'border-red-200 bg-red-50 text-red-700'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {sale.status === 'voided'
                                ? t('customers.saleVoided')
                                : t('customers.saleCompleted')}
                            </span>
                            {sale.loyaltyRewardsRedeemed > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                                <Gift className="h-2.5 w-2.5" />
                                {t('customers.saleRewardBadge')} x{sale.loyaltyRewardsRedeemed}
                              </span>
                            )}
                          </div>
                          <span className="mt-0.5 block truncate text-xs text-stone-500">
                            {sale.items
                              .map(
                                (item) =>
                                  `${formatQtyMilli(item.qtyMilli, item.unit)} ${item.productName}`,
                              )
                              .join(', ')}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-semibold text-[#181816] tabular-nums shrink-0">
                          {formatMoney(sale.totalCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Loyalty Ledger */}
              <div className="rounded-lg border border-[#E5E3DC] bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Gift className="h-4 w-4 text-stone-500" />
                  <h3 className="text-sm font-semibold text-[#181816]">
                    {t('customers.ledgerTitle')}
                  </h3>
                </div>
                {profile.loyaltyLedger.length === 0 ? (
                  <p className="text-xs text-stone-500">{t('customers.noLedger')}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E3DC] text-[10px] font-semibold uppercase tracking-[0.06em] text-stone-500">
                          <th className="py-2 pr-3">{t('common.date')}</th>
                          <th className="py-2 pr-3">{t('common.type')}</th>
                          <th className="py-2 pr-3 text-right">{t('common.value')}</th>
                          <th className="py-2 pr-3 text-right">{t('customers.ledgerColRewards')}</th>
                          <th className="py-2">{t('common.reason')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E3DC]">
                        {profile.loyaltyLedger.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2 pr-3 font-mono text-stone-600 whitespace-nowrap">
                              {formatDateTimeBR(entry.createdAt, settings.currencyLocale)}
                            </td>
                            <td className="py-2 pr-3 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getLedgerTypeBadgeClass(entry.type)}`}
                              >
                                {getLedgerLabel(entry.type)}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {entry.spendDeltaCents !== 0
                                ? `${entry.spendDeltaCents > 0 ? '+' : ''}${formatMoney(entry.spendDeltaCents)}`
                                : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {entry.rewardsDelta !== 0
                                ? `${entry.rewardsDelta > 0 ? '+' : ''}${entry.rewardsDelta}`
                                : '—'}
                            </td>
                            <td className="py-2 text-stone-500">{entry.reason ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E3DC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E5E3DC] px-5 py-4">
              <h2 className="text-base font-bold text-[#181816]">
                {editingCustomer
                  ? t('customers.modalEditTitle')
                  : t('customers.modalCreateTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label={t('common.close')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveCustomer(e)} className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('customers.fieldPhone')}
                </label>
                <PhoneCountryInput
                  countryCode={form.phoneCountryCode}
                  onCountryCodeChange={(code) =>
                    setForm((f) => ({ ...f, phoneCountryCode: code }))
                  }
                  localNumber={form.phoneLocal}
                  onLocalNumberChange={(val) =>
                    setForm((f) => ({ ...f, phoneLocal: val }))
                  }
                  defaultCountryCode={defaultCountryCode}
                  language={language}
                  required
                  selectTestId="customer-form-phone-country-select"
                  inputTestId="customer-form-phone"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('customers.fieldName')}
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                  data-testid="customer-form-name"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                    {t('customers.fieldEmail')}
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    data-testid="customer-form-email"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                    {t('customers.fieldBirthday')}
                  </label>
                  <input
                    type="date"
                    value={form.birthday}
                    onChange={(e) => setForm((f) => ({ ...f, birthday: e.target.value }))}
                    className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono focus:border-brand-600 focus:outline-none"
                    data-testid="customer-form-birthday"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('customers.fieldNotes')}
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder={t('customers.fieldNotesPlaceholder')}
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                  data-testid="customer-form-notes"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.whatsappOptIn}
                  onChange={(e) => setForm((f) => ({ ...f, whatsappOptIn: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600"
                  data-testid="customer-form-optin"
                />
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[#181816]">
                    {t('customers.fieldOptIn')}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-stone-500">
                    {t('customers.fieldOptInHint')}
                  </span>
                  {editingCustomer?.whatsappOptInAt && (
                    <span className="mt-1 block text-[10px] font-mono text-emerald-700">
                      {t('customers.optInSince', {
                        date: formatDateTimeBR(
                          editingCustomer.whatsappOptInAt,
                          settings.currencyLocale,
                        ),
                      })}
                    </span>
                  )}
                </div>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#E5E3DC] bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:border-stone-400"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  data-testid="customer-form-save"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingCustomer ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
