<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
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
} from 'lucide-vue-next';
import PhoneCountryInput from '../components/PhoneCountryInput.vue';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { buildLoyaltySmsUrl, buildLoyaltyWhatsAppUrl } from '../lib/loyaltyDispatch';
import { formatDateTimeBR, parseBRLToCents } from '../lib/money';
import {
  composePhoneWithCountryCode,
  splitPhoneWithCountryCode,
} from '../lib/phoneCountries';

type CustomerFilter = 'all' | 'rewards' | 'birthday' | 'optin';

const props = defineProps<{
  service: MercadinService;
  products: Product[];
  openSession: CashSession | null;
}>();

const emit = defineEmits<{
  'data-changed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { settings, formatMoney, currencySymbol, language, t } = useStoreSettings();
const { can } = useAuth();
const canManage = computed(() => can('customers.manage'));
const canAdjust = computed(() => can('loyalty.adjust'));
const canRedeem = computed(() => can('pos.sell'));

const customers = ref<CustomerSummary[]>([]);
const loadingList = ref(true);
const search = ref('');
const filter = ref<CustomerFilter>('all');
const selectedId = ref<string | null>(null);
const profile = ref<CustomerProfile | null>(null);
const loadingProfile = ref(false);

// Create / Edit Modal
const modalOpen = ref(false);
const editingCustomer = ref<Customer | null>(null);
const form = reactive({
  phoneCountryCode: '',
  phoneLocal: '',
  name: '',
  email: '',
  birthday: '',
  notes: '',
  whatsappOptIn: false,
});
const savingCustomer = ref(false);

// Quick Redeem State
const selectedRewardKey = ref('');
const redeeming = ref(false);

// Manual Adjust State
const adjustSpendInput = ref('');
const adjustRewardsInput = ref('');
const adjustReason = ref('');
const adjusting = ref(false);

const currentMonth = new Date().getMonth() + 1;
const loyaltyConfig = computed(() => settings.value.loyaltyConfig);
const threshold = computed(() => Math.max(1, loyaltyConfig.value.spendThresholdCents));

const defaultCountryCode = computed(() =>
  inferDefaultPhoneCountryCode(
    settings.value.currencyCode,
    settings.value.loyaltyConfig.defaultPhoneCountryCode,
  ),
);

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
      return 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]';
    case 'reward_unlocked':
      return 'border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)]';
    case 'redeem':
      return 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-fg)]';
    case 'reversal':
      return 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]';
    case 'expiration':
      return 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]';
    case 'manual_adjust':
    default:
      return 'border-border-hairline bg-surface-subtle text-ink-secondary';
  }
}

function getLedgerLabel(type: LoyaltyLedgerType): string {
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
}

const productMap = computed(() => {
  const map = new Map<string, Product>();
  for (const product of props.products) {
    map.set(product.id, product);
  }
  return map;
});

const resolvedRewardOptions = computed(() =>
  (loyaltyConfig.value.rewardProducts ?? [])
    .map((cfg) => {
      const product = productMap.value.get(cfg.productId);
      if (!product) return null;
      return {
        productId: cfg.productId,
        qtyMilli: cfg.qtyMilli,
        product,
      };
    })
    .filter(
      (x): x is { productId: string; qtyMilli: number; product: Product } => x !== null,
    ),
);

watch(
  resolvedRewardOptions,
  (opts) => {
    if (opts.length === 0) {
      selectedRewardKey.value = '';
      return;
    }
    if (!opts.some((o) => o.productId === selectedRewardKey.value)) {
      selectedRewardKey.value = opts[0].productId;
    }
  },
  { immediate: true },
);

async function loadCustomers() {
  loadingList.value = true;
  try {
    const list = await props.service.listCustomers({
      search: search.value.trim() || undefined,
      hasAvailableRewards: filter.value === 'rewards' ? true : undefined,
      birthdayMonth: filter.value === 'birthday' ? currentMonth : undefined,
      whatsappOptInOnly: filter.value === 'optin' ? true : undefined,
    });
    customers.value = list;
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    loadingList.value = false;
  }
}

watch([() => props.service, search, filter], () => {
  void loadCustomers();
}, { immediate: true });

async function loadProfile(customerId: string | null) {
  if (!customerId) {
    profile.value = null;
    return;
  }
  loadingProfile.value = true;
  try {
    const loaded = await props.service.getCustomerProfile(customerId);
    profile.value = loaded;
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
    profile.value = null;
  } finally {
    loadingProfile.value = false;
  }
}

watch([selectedId, () => props.service], ([id]) => {
  void loadProfile(id);
});

function openCreateModal() {
  editingCustomer.value = null;
  form.phoneCountryCode = defaultCountryCode.value;
  form.phoneLocal = '';
  form.name = '';
  form.email = '';
  form.birthday = '';
  form.notes = '';
  form.whatsappOptIn = false;
  modalOpen.value = true;
}

function openEditModal(customer: Customer) {
  editingCustomer.value = customer;
  const parsed = splitPhoneWithCountryCode(customer.phone, defaultCountryCode.value);
  form.phoneCountryCode = parsed.countryCode;
  form.phoneLocal = parsed.localNumber;
  form.name = customer.name ?? '';
  form.email = customer.email ?? '';
  form.birthday = customer.birthday ?? '';
  form.notes = customer.notes ?? '';
  form.whatsappOptIn = customer.whatsappOptIn;
  modalOpen.value = true;
}

async function handleSaveCustomer() {
  if (!canManage.value) return;
  if (normalizePhone(form.phoneLocal).length < 6) {
    emit('notify', t('loyalty.checkout.errorPhoneShort'), 'error');
    return;
  }

  const fullPhone = composePhoneWithCountryCode(form.phoneCountryCode, form.phoneLocal);
  savingCustomer.value = true;
  try {
    const payload = {
      phone: fullPhone,
      name: form.name.trim() || null,
      email: form.email.trim() || null,
      birthday: form.birthday.trim() || null,
      notes: form.notes.trim() || null,
      whatsappOptIn: form.whatsappOptIn,
    };
    if (editingCustomer.value) {
      const updated = await props.service.updateCustomer(
        editingCustomer.value.id,
        payload,
      );
      emit('notify', t('customers.updatedToast'), 'success');
      modalOpen.value = false;
      await loadCustomers();
      await loadProfile(updated.id);
    } else {
      const created = await props.service.createCustomer(payload);
      emit('notify', t('customers.createdToast'), 'success');
      modalOpen.value = false;
      selectedId.value = created.id;
      await loadCustomers();
      await loadProfile(created.id);
    }
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    savingCustomer.value = false;
  }
}

async function handleDeleteCustomer(customer: Customer) {
  if (!canManage.value) return;
  const label = customer.name?.trim() || customer.phone;
  if (!window.confirm(t('customers.deleteConfirm', { name: label }))) return;
  try {
    await props.service.softDeleteCustomer(customer.id);
    emit('notify', t('customers.deletedToast'), 'success');
    if (selectedId.value === customer.id) {
      selectedId.value = null;
      profile.value = null;
    }
    await loadCustomers();
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  }
}

async function handleRedeemStandalone() {
  if (!profile.value || !props.openSession || !canRedeem.value) return;
  const chosen = resolvedRewardOptions.value.find(
    (o) => o.productId === selectedRewardKey.value,
  );
  if (!chosen) return;
  redeeming.value = true;
  try {
    await props.service.redeemCustomerReward({
      customerId: profile.value.customer.id,
      cashSessionId: props.openSession.id,
      productId: chosen.productId,
      qtyMilli: chosen.qtyMilli,
    });
    emit('notify', t('customers.redeemSuccess'), 'success');
    emit('data-changed');
    await Promise.all([loadCustomers(), loadProfile(profile.value.customer.id)]);
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    redeeming.value = false;
  }
}

async function handleAdjustLoyalty() {
  if (!profile.value || !canAdjust.value) return;

  const reason = adjustReason.value.trim();
  if (!reason) {
    emit('notify', t('customers.adjustErrorReason'), 'error');
    return;
  }

  const spendDeltaCents = adjustSpendInput.value.trim()
    ? (parseBRLToCents(adjustSpendInput.value, true) ?? 0)
    : 0;
  const rewardsDelta = adjustRewardsInput.value.trim()
    ? parseInt(adjustRewardsInput.value, 10) || 0
    : 0;

  if (spendDeltaCents === 0 && rewardsDelta === 0) {
    emit('notify', t('customers.adjustErrorZero'), 'error');
    return;
  }

  adjusting.value = true;
  try {
    await props.service.adjustCustomerLoyalty({
      customerId: profile.value.customer.id,
      spendDeltaCents,
      rewardsDelta,
      reason,
    });
    adjustSpendInput.value = '';
    adjustRewardsInput.value = '';
    adjustReason.value = '';
    emit('notify', t('customers.adjustSuccess'), 'success');
    await Promise.all([loadCustomers(), loadProfile(profile.value.customer.id)]);
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    adjusting.value = false;
  }
}

const selectedCustomer = computed(() => profile.value?.customer ?? null);

const progressPct = computed(() =>
  selectedCustomer.value
    ? Math.min(
        100,
        Math.round((selectedCustomer.value.loyaltyProgressCents / threshold.value) * 100),
      )
    : 0,
);

const remainingCents = computed(() =>
  selectedCustomer.value
    ? Math.max(0, threshold.value - selectedCustomer.value.loyaltyProgressCents)
    : threshold.value,
);

const whatsappUrl = computed(() =>
  selectedCustomer.value?.whatsappOptIn
    ? buildLoyaltyWhatsAppUrl({
        customer: selectedCustomer.value,
        loyaltyConfig: loyaltyConfig.value,
        currencyCode: settings.value.currencyCode,
        storeName: settings.value.storeName,
        formatMoney,
        language: language.value,
      })
    : null,
);

const smsUrl = computed(() =>
  selectedCustomer.value?.whatsappOptIn
    ? buildLoyaltySmsUrl({
        customer: selectedCustomer.value,
        loyaltyConfig: loyaltyConfig.value,
        currencyCode: settings.value.currencyCode,
        storeName: settings.value.storeName,
        formatMoney,
        language: language.value,
      })
    : null,
);

const filterChips = computed<Array<{ id: CustomerFilter; label: string }>>(() => [
  { id: 'all', label: t('customers.filterAll') },
  { id: 'rewards', label: t('customers.filterRewards') },
  { id: 'birthday', label: t('customers.filterBirthday') },
  { id: 'optin', label: t('customers.filterOptIn') },
]);
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-5 pb-12" data-testid="customers-screen">
    <!-- Header -->
    <div class="flex flex-wrap items-end justify-between gap-4 border-b border-border-hairline pb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-ink-primary">
          {{ t('customers.title') }}
        </h1>
        <p class="mt-1 text-sm text-ink-muted">{{ t('customers.subtitle') }}</p>
      </div>

      <button
        v-if="canManage"
        type="button"
        class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-accent-hover)] transition"
        data-testid="customers-new-btn"
        @click="openCreateModal"
      >
        <UserPlus class="h-4 w-4" />
        {{ t('customers.newBtn') }}
      </button>
    </div>

    <div
      v-if="!loyaltyConfig.enabled"
      class="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-2.5 text-xs font-medium text-[var(--status-warning-fg)]"
    >
      {{ t('customers.loyaltyDisabledBanner') }}
    </div>

    <!-- Search & Filters -->
    <div class="flex flex-wrap items-center gap-3">
      <div class="relative flex-1 min-w-[220px] max-w-md">
        <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          v-model="search"
          type="text"
          :placeholder="t('customers.searchPlaceholder')"
          class="w-full rounded-md border border-border-hairline bg-surface-card pl-9 pr-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
          data-testid="customers-search-input"
        />
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="chip in filterChips"
          :key="chip.id"
          type="button"
          class="rounded-md border px-3 py-1.5 text-xs font-semibold transition"
          :class="
            filter === chip.id
              ? 'border-charcoal bg-charcoal text-white'
              : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
          "
          :data-testid="`customers-filter-${chip.id}`"
          @click="filter = chip.id"
        >
          {{ chip.label }}
        </button>
      </div>
    </div>

    <!-- Main Split Layout -->
    <div class="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
      <!-- Customer List -->
      <div class="lg:col-span-4 rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
        <div v-if="loadingList" class="p-6 text-center text-sm text-ink-muted">...</div>
        <div v-else-if="customers.length === 0" class="p-8 text-center space-y-2">
          <Users class="mx-auto h-7 w-7 text-ink-muted opacity-50" />
          <p class="text-sm text-ink-muted">{{ t('customers.emptyList') }}</p>
        </div>
        <div v-else class="divide-y divide-[var(--border-hairline)] max-h-[680px] overflow-y-auto">
          <button
            v-for="c in customers"
            :key="c.id"
            type="button"
            class="w-full text-left px-4 py-3 transition"
            :class="
              selectedId === c.id
                ? 'bg-[var(--brand-accent-soft)] border-l-[3px] border-l-[var(--brand-accent)]'
                : 'hover:bg-surface-subtle'
            "
            :data-testid="`customer-row-${c.id}`"
            @click="selectedId = c.id"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="block truncate text-sm font-semibold text-ink-primary">
                  {{ c.name?.trim() || t('customers.unnamed') }}
                </span>
                <span class="block truncate font-numeric text-xs text-ink-muted">
                  {{ c.phone }}
                </span>
              </div>
              <span class="font-numeric text-xs font-semibold text-ink-primary shrink-0">
                {{ formatMoney(c.totalSpentCents) }}
              </span>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                v-if="c.loyaltyRewardsAvailable > 0"
                class="inline-flex items-center gap-1 rounded border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand-accent-text)]"
              >
                <Gift class="h-3 w-3" />
                {{ c.loyaltyRewardsAvailable }}
              </span>
              <span
                v-if="c.whatsappOptIn"
                class="inline-flex items-center gap-1 rounded border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-success-fg)]"
              >
                <MessageCircle class="h-3 w-3" />
                WA
              </span>
              <span
                v-if="matchesBirthdayMonth(c.birthday, currentMonth)"
                class="inline-flex items-center gap-1 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-warning-fg)]"
              >
                <Cake class="h-3 w-3" />
                {{ c.birthday }}
              </span>
            </div>
          </button>
        </div>
      </div>

      <!-- Profile Detail Panel -->
      <div class="lg:col-span-8 space-y-4">
        <div
          v-if="!selectedId"
          class="rounded-lg border border-dashed border-border-strong bg-surface-card p-12 text-center space-y-2"
        >
          <Users class="mx-auto h-8 w-8 text-ink-muted opacity-50" />
          <p class="text-sm text-ink-muted">{{ t('customers.selectHint') }}</p>
        </div>
        <div
          v-else-if="loadingProfile || !profile"
          class="rounded-lg border border-border-hairline bg-surface-card p-12 text-center text-sm text-ink-muted"
        >
          ...
        </div>
        <template v-else>
          <!-- Customer Header & Unified KPI Band -->
          <div class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
            <div class="flex flex-wrap items-start justify-between gap-4 p-5">
              <div class="space-y-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="text-lg font-bold text-ink-primary">
                    {{ profile.customer.name?.trim() || t('customers.unnamed') }}
                  </h2>
                  <span
                    class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                    :class="
                      profile.customer.whatsappOptIn
                        ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                        : 'border-border-hairline bg-surface-subtle text-ink-secondary'
                    "
                  >
                    <MessageCircle class="h-3 w-3" />
                    {{
                      profile.customer.whatsappOptIn
                        ? t('customers.optInYes')
                        : t('customers.optInNo')
                    }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                  <span class="inline-flex items-center gap-1 font-numeric">
                    <Phone class="h-3.5 w-3.5 text-ink-muted" />
                    {{ profile.customer.phone }}
                  </span>
                  <span v-if="profile.customer.email" class="inline-flex items-center gap-1">
                    <Mail class="h-3.5 w-3.5 text-ink-muted" />
                    {{ profile.customer.email }}
                  </span>
                  <span v-if="profile.customer.birthday" class="inline-flex items-center gap-1">
                    <Cake class="h-3.5 w-3.5 text-ink-muted" />
                    {{ t('customers.birthdayBadge', { date: profile.customer.birthday }) }}
                  </span>
                </div>

                <p v-if="profile.customer.notes" class="pt-1 text-xs text-ink-muted">
                  {{ profile.customer.notes }}
                </p>
              </div>

              <div v-if="canManage" class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary transition"
                  data-testid="customer-edit-btn"
                  @click="openEditModal(profile.customer)"
                >
                  <Pencil class="h-3.5 w-3.5" />
                  {{ t('customers.editBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-danger-border)] bg-surface-card px-3 py-1.5 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] transition"
                  data-testid="customer-delete-btn"
                  @click="void handleDeleteCustomer(profile.customer)"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                  {{ t('customers.deleteBtn') }}
                </button>
              </div>
            </div>

            <!-- Unified horizontal ledger KPI band (no nested card-in-card slop) -->
            <div class="grid grid-cols-2 sm:grid-cols-3 border-t border-border-hairline">
              <div class="border-r border-b border-border-hairline p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiTotalSpent') }}
                </span>
                <span class="mt-1 block font-numeric text-lg font-bold text-ink-primary">
                  {{ formatMoney(profile.totalSpentCents) }}
                </span>
              </div>
              <div class="sm:border-r border-b border-border-hairline p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiPurchases') }}
                </span>
                <span class="mt-1 block font-numeric text-lg font-bold text-ink-primary">
                  {{ profile.purchaseCount }}
                </span>
              </div>
              <div class="border-r sm:border-r-0 border-b border-border-hairline p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiAvgTicket') }}
                </span>
                <span class="mt-1 block font-numeric text-lg font-bold text-ink-primary">
                  {{ formatMoney(profile.avgTicketCents) }}
                </span>
              </div>
              <div class="sm:border-r border-b sm:border-b-0 border-border-hairline p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiLastVisit') }}
                </span>
                <span class="mt-1 block font-numeric text-sm font-semibold text-ink-primary">
                  {{
                    profile.customer.lastPurchaseAt
                      ? formatDateTimeBR(
                          profile.customer.lastPurchaseAt,
                          settings.currencyLocale,
                        )
                      : t('customers.kpiNever')
                  }}
                </span>
              </div>
              <div class="border-r border-border-hairline p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiRewards') }}
                </span>
                <span class="mt-1 inline-flex items-center gap-1.5 font-numeric text-lg font-bold text-[var(--brand-accent-text)]">
                  <Gift class="h-4 w-4" />
                  {{ profile.customer.loyaltyRewardsAvailable }}
                </span>
              </div>
              <div class="p-3.5">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {{ t('customers.kpiProgress') }}
                </span>
                <span class="mt-1 block font-numeric text-xs font-semibold text-ink-primary">
                  {{ formatMoney(profile.customer.loyaltyProgressCents) }} /
                  {{ formatMoney(threshold) }}
                </span>
                <div class="mt-1.5 h-2 w-full rounded bg-surface-subtle overflow-hidden">
                  <div
                    class="h-full rounded bg-[var(--brand-accent)] transition-all"
                    :style="{ width: `${progressPct}%` }"
                  />
                </div>
                <span class="mt-1 block text-[10px] text-ink-muted">
                  {{ t('customers.remainingLabel', { amount: formatMoney(remainingCents) }) }}
                </span>
              </div>
            </div>
          </div>

          <!-- Quick Actions -->
          <div class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4">
            <h3 class="text-sm font-semibold text-ink-primary">
              {{ t('customers.quickActions') }}
            </h3>

            <div class="grid grid-cols-1 gap-5 md:grid-cols-2 md:divide-x md:divide-[var(--border-hairline)]">
              <!-- Standalone Reward Redemption -->
              <div class="space-y-2.5">
                <div class="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                  <Gift class="h-3.5 w-3.5 text-[var(--brand-accent-text)]" />
                  {{ t('customers.redeemTitle') }}
                </div>

                <p v-if="!openSession" class="text-xs text-[var(--status-warning-fg)]">
                  {{ t('customers.redeemNeedCash') }}
                </p>
                <p
                  v-else-if="profile.customer.loyaltyRewardsAvailable <= 0"
                  class="text-xs text-ink-muted"
                >
                  {{ t('customers.redeemNoRewards') }}
                </p>
                <p v-else-if="resolvedRewardOptions.length === 0" class="text-xs text-ink-muted">
                  {{ t('customers.redeemNoProducts') }}
                </p>
                <div v-else class="space-y-2">
                  <select
                    v-model="selectedRewardKey"
                    class="w-full rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                    data-testid="customer-redeem-select"
                  >
                    <option
                      v-for="opt in resolvedRewardOptions"
                      :key="opt.productId"
                      :value="opt.productId"
                    >
                      {{ opt.product.name }} ({{ formatQtyMilli(opt.qtyMilli, opt.product.unit) }})
                    </option>
                  </select>
                  <button
                    type="button"
                    :disabled="redeeming || !canRedeem"
                    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--brand-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50 transition"
                    data-testid="customer-redeem-btn"
                    @click="void handleRedeemStandalone()"
                  >
                    <Gift class="h-3.5 w-3.5" />
                    {{ redeeming ? t('customers.redeeming') : t('customers.redeemBtn') }}
                  </button>
                </div>
              </div>

              <!-- Send Balance via WhatsApp / SMS -->
              <div class="flex flex-col justify-between gap-2.5 md:pl-5">
                <div class="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                  <MessageCircle class="h-3.5 w-3.5 text-[var(--status-success-fg)]" />
                  {{ t('customers.whatsappBtn') }}
                </div>

                <div v-if="whatsappUrl" class="space-y-2">
                  <a
                    :href="whatsappUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition"
                    data-testid="customer-whatsapp-btn"
                  >
                    <MessageCircle class="h-3.5 w-3.5" />
                    {{ t('customers.whatsappBtn') }}
                  </a>
                  <a
                    v-if="smsUrl"
                    :href="smsUrl"
                    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border-hairline bg-surface-subtle px-3 py-2 text-xs font-semibold text-ink-primary hover:border-border-strong transition"
                    data-testid="customer-sms-btn"
                  >
                    <MessageSquare class="h-3.5 w-3.5 text-ink-secondary" />
                    {{ t('customers.smsBtn') }}
                  </a>
                </div>
                <div v-else class="space-y-1.5">
                  <button
                    type="button"
                    disabled
                    :title="t('customers.whatsappDisabledHint')"
                    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border-hairline bg-surface-subtle px-3 py-2 text-xs font-semibold text-ink-muted cursor-not-allowed opacity-70"
                    data-testid="customer-whatsapp-btn"
                  >
                    <MessageCircle class="h-3.5 w-3.5" />
                    {{ t('customers.whatsappBtn') }}
                  </button>
                  <button
                    type="button"
                    disabled
                    :title="t('customers.whatsappDisabledHint')"
                    class="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border-hairline bg-surface-subtle px-3 py-2 text-xs font-semibold text-ink-muted cursor-not-allowed opacity-70"
                    data-testid="customer-sms-btn"
                  >
                    <MessageSquare class="h-3.5 w-3.5" />
                    {{ t('customers.smsBtn') }}
                  </button>
                  <p class="text-[11px] text-ink-muted">
                    {{ t('customers.whatsappDisabledHint') }}
                  </p>
                </div>
              </div>
            </div>

            <!-- Manual Loyalty Adjustment (gated by loyalty.adjust) -->
            <form
              v-if="canAdjust"
              class="border-t border-border-hairline pt-4 space-y-3"
              data-testid="customer-adjust-form"
              @submit.prevent="void handleAdjustLoyalty()"
            >
              <div class="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                <SlidersHorizontal class="h-3.5 w-3.5 text-ink-muted" />
                {{ t('customers.adjustTitle') }}
              </div>
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                    {{ t('customers.adjustSpendLabel', { symbol: currencySymbol }) }}
                  </label>
                  <input
                    v-model="adjustSpendInput"
                    type="text"
                    placeholder="0,00"
                    class="w-full rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                    data-testid="customer-adjust-spend-input"
                  />
                </div>
                <div>
                  <label class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                    {{ t('customers.adjustRewardsLabel') }}
                  </label>
                  <input
                    v-model="adjustRewardsInput"
                    type="number"
                    step="1"
                    placeholder="0"
                    class="w-full rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                    data-testid="customer-adjust-rewards-input"
                  />
                </div>
                <div>
                  <label class="block text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                    {{ t('customers.adjustReasonLabel') }}
                  </label>
                  <input
                    v-model="adjustReason"
                    type="text"
                    :placeholder="t('customers.adjustReasonPlaceholder')"
                    class="w-full rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                    data-testid="customer-adjust-reason-input"
                  />
                </div>
              </div>
              <div class="flex justify-end">
                <button
                  type="submit"
                  :disabled="adjusting"
                  class="inline-flex items-center gap-1.5 rounded-md bg-charcoal px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition"
                  data-testid="customer-adjust-submit-btn"
                >
                  {{ adjusting ? t('customers.adjusting') : t('customers.adjustBtn') }}
                </button>
              </div>
            </form>
          </div>

          <!-- Top Products -->
          <div class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-3">
            <div class="flex items-center gap-2">
              <ShoppingBag class="h-4 w-4 text-ink-muted" />
              <h3 class="text-sm font-semibold text-ink-primary">
                {{ t('customers.topProductsTitle') }}
              </h3>
            </div>
            <p v-if="profile.topProducts.length === 0" class="text-xs text-ink-muted">
              {{ t('customers.noTopProducts') }}
            </p>
            <div v-else class="divide-y divide-[var(--border-hairline)]">
              <div
                v-for="tp in profile.topProducts"
                :key="tp.productId"
                class="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <div class="min-w-0">
                  <span class="block truncate font-medium text-ink-primary">
                    {{ tp.productName }}
                  </span>
                  <span class="block text-[11px] font-numeric text-ink-muted">
                    {{ formatQtyMilli(tp.totalQtyMilli, tp.unit) }} · {{ tp.purchaseCount }}x
                  </span>
                </div>
                <span class="font-numeric text-xs font-semibold text-ink-primary shrink-0">
                  {{ formatMoney(tp.totalSpentCents) }}
                </span>
              </div>
            </div>
          </div>

          <!-- Recent Sales -->
          <div class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-3">
            <div class="flex items-center gap-2">
              <History class="h-4 w-4 text-ink-muted" />
              <h3 class="text-sm font-semibold text-ink-primary">
                {{ t('customers.recentSalesTitle') }}
              </h3>
            </div>
            <p v-if="profile.recentSales.length === 0" class="text-xs text-ink-muted">
              {{ t('customers.noSales') }}
            </p>
            <div v-else class="divide-y divide-[var(--border-hairline)]">
              <div
                v-for="sale in profile.recentSales"
                :key="sale.id"
                class="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
              >
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-numeric text-xs text-ink-secondary">
                      {{ formatDateTimeBR(sale.createdAt, settings.currencyLocale) }}
                    </span>
                    <span
                      class="rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                      :class="
                        sale.status === 'voided'
                          ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
                          : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                      "
                    >
                      {{
                        sale.status === 'voided'
                          ? t('customers.saleVoided')
                          : t('customers.saleCompleted')
                      }}
                    </span>
                    <span
                      v-if="sale.loyaltyRewardsRedeemed > 0"
                      class="inline-flex items-center gap-1 rounded border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-info-fg)]"
                    >
                      <Gift class="h-2.5 w-2.5" />
                      {{ t('customers.saleRewardBadge') }} x{{ sale.loyaltyRewardsRedeemed }}
                    </span>
                  </div>
                  <span class="mt-0.5 block truncate text-xs text-ink-muted">
                    {{
                      sale.items
                        .map(
                          (item) =>
                            `${formatQtyMilli(item.qtyMilli, item.unit)} ${item.productName}`,
                        )
                        .join(', ')
                    }}
                  </span>
                </div>
                <span class="font-numeric text-sm font-semibold text-ink-primary shrink-0">
                  {{ formatMoney(sale.totalCents) }}
                </span>
              </div>
            </div>
          </div>

          <!-- Loyalty Ledger -->
          <div class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-3">
            <div class="flex items-center gap-2">
              <Gift class="h-4 w-4 text-ink-muted" />
              <h3 class="text-sm font-semibold text-ink-primary">
                {{ t('customers.ledgerTitle') }}
              </h3>
            </div>
            <p v-if="profile.loyaltyLedger.length === 0" class="text-xs text-ink-muted">
              {{ t('customers.noLedger') }}
            </p>
            <div v-else class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b border-border-hairline text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    <th class="py-2 pr-3">{{ t('common.date') }}</th>
                    <th class="py-2 pr-3">{{ t('common.type') }}</th>
                    <th class="py-2 pr-3 text-right">{{ t('common.value') }}</th>
                    <th class="py-2 pr-3 text-right">{{ t('customers.ledgerColRewards') }}</th>
                    <th class="py-2">{{ t('common.reason') }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[var(--border-hairline)]">
                  <tr v-for="entry in profile.loyaltyLedger" :key="entry.id">
                    <td class="py-2 pr-3 font-numeric text-ink-secondary whitespace-nowrap">
                      {{ formatDateTimeBR(entry.createdAt, settings.currencyLocale) }}
                    </td>
                    <td class="py-2 pr-3 whitespace-nowrap">
                      <span
                        class="inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                        :class="getLedgerTypeBadgeClass(entry.type)"
                      >
                        {{ getLedgerLabel(entry.type) }}
                      </span>
                    </td>
                    <td class="py-2 pr-3 text-right font-numeric text-ink-primary whitespace-nowrap">
                      {{
                        entry.spendDeltaCents !== 0
                          ? `${entry.spendDeltaCents > 0 ? '+' : ''}${formatMoney(entry.spendDeltaCents)}`
                          : '—'
                      }}
                    </td>
                    <td class="py-2 pr-3 text-right font-numeric text-ink-primary whitespace-nowrap">
                      {{
                        entry.rewardsDelta !== 0
                          ? `${entry.rewardsDelta > 0 ? '+' : ''}${entry.rewardsDelta}`
                          : '—'
                      }}
                    </td>
                    <td class="py-2 text-ink-muted">{{ entry.reason ?? '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </template>
      </div>
    </div>

    <!-- Create / Edit Customer Modal -->
    <div
      v-if="modalOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
    >
      <div class="w-full max-w-md rounded-lg border border-border-hairline bg-surface-card">
        <div class="flex items-center justify-between border-b border-border-hairline px-5 py-4">
          <h2 class="text-base font-bold text-ink-primary">
            {{
              editingCustomer
                ? t('customers.modalEditTitle')
                : t('customers.modalCreateTitle')
            }}
          </h2>
          <button
            type="button"
            class="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
            :aria-label="t('common.close')"
            @click="modalOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <form class="p-5 space-y-3.5" @submit.prevent="void handleSaveCustomer()">
          <div>
            <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
              {{ t('customers.fieldPhone') }}
            </label>
            <PhoneCountryInput
              v-model:country-code="form.phoneCountryCode"
              v-model:local-number="form.phoneLocal"
              :default-country-code="defaultCountryCode"
              :language="language"
              required
              select-test-id="customer-form-phone-country-select"
              input-test-id="customer-form-phone"
            />
          </div>

          <div>
            <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
              {{ t('customers.fieldName') }}
            </label>
            <input
              v-model="form.name"
              type="text"
              class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="customer-form-name"
            />
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                {{ t('customers.fieldEmail') }}
              </label>
              <input
                v-model="form.email"
                type="email"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="customer-form-email"
              />
            </div>
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                {{ t('customers.fieldBirthday') }}
              </label>
              <input
                v-model="form.birthday"
                type="date"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="customer-form-birthday"
              />
            </div>
          </div>

          <div>
            <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
              {{ t('customers.fieldNotes') }}
            </label>
            <textarea
              v-model="form.notes"
              rows="2"
              :placeholder="t('customers.fieldNotesPlaceholder')"
              class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="customer-form-notes"
            />
          </div>

          <label class="flex items-start gap-2.5 rounded-md border border-border-hairline bg-surface-subtle p-3 cursor-pointer">
            <input
              v-model="form.whatsappOptIn"
              type="checkbox"
              class="mt-0.5 h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)]"
              data-testid="customer-form-optin"
            />
            <div class="min-w-0">
              <span class="block text-xs font-semibold text-ink-primary">
                {{ t('customers.fieldOptIn') }}
              </span>
              <span class="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
                {{ t('customers.fieldOptInHint') }}
              </span>
              <span
                v-if="editingCustomer?.whatsappOptInAt"
                class="mt-1 block text-[10px] font-numeric text-[var(--status-success-fg)]"
              >
                {{
                  t('customers.optInSince', {
                    date: formatDateTimeBR(
                      editingCustomer.whatsappOptInAt,
                      settings.currencyLocale,
                    ),
                  })
                }}
              </span>
            </div>
          </label>

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              class="rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-xs font-semibold text-ink-secondary hover:border-border-strong"
              @click="modalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="savingCustomer"
              class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
              data-testid="customer-form-save"
            >
              <Plus class="h-3.5 w-3.5" />
              {{ savingCustomer ? t('common.saving') : t('common.save') }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
