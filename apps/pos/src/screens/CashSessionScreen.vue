<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { GuardedMercadinService } from '@mercadin/auth';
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
} from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { formatDateTimeBR, parseBRLToCents } from '../lib/money';

const props = defineProps<{
  service: MercadinService | GuardedMercadinService;
  openSession: CashSession | null;
}>();

const emit = defineEmits<{
  'data-changed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { formatMoney, currencySymbol, t, language } = useStoreSettings();
const { can } = useAuth();

const canOpenClose = computed(() => can('cash.open_close'));
const canMovements = computed(() => can('cash.movements'));
const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));

const openingInput = ref('100,00');
const expectedCents = ref(0);
const movements = ref<CashMovement[]>([]);
const sessionsHistory = ref<CashSession[]>([]);

const movType = ref<CashMovementType>('sangria');
const movAmountInput = ref('');
const movReason = ref('');

const countedInput = ref('');
const closeNotes = ref('');
const busy = ref(false);

let loadSeq = 0;

const loadDetails = async () => {
  const seq = ++loadSeq;
  const svc = props.service;
  const session = props.openSession;
  const history = await svc.listCashSessions();
  if (seq !== loadSeq) return;
  sessionsHistory.value = history;
  if (session) {
    const [exp, movs] = await Promise.all([
      svc.getCashSessionExpectedCents(session.id),
      svc.listCashMovements(session.id),
    ]);
    if (seq !== loadSeq) return;
    expectedCents.value = exp;
    movements.value = movs;
  } else {
    expectedCents.value = 0;
    movements.value = [];
  }
};

watch(
  [() => props.service, () => props.openSession?.id, () => props.openSession?.updatedAt],
  () => {
    void loadDetails();
  },
  { immediate: true },
);

const handleOpenSession = async () => {
  const floatCents = parseBRLToCents(openingInput.value);
  if (floatCents === null) return;
  busy.value = true;
  try {
    await props.service.openCashSession({ openingFloatCents: floatCents });
    emit('data-changed');
    emit('notify', t('cash.open'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const handleAddMovement = async () => {
  if (!props.openSession) return;
  const amountCents = parseBRLToCents(movAmountInput.value);
  if (amountCents === null || amountCents <= 0 || !movReason.value.trim()) return;
  busy.value = true;
  try {
    await props.service.recordCashMovement({
      cashSessionId: props.openSession.id,
      type: movType.value,
      amountCents,
      reason: movReason.value.trim(),
    });
    movAmountInput.value = '';
    movReason.value = '';
    emit('data-changed');
    await loadDetails();
    emit(
      'notify',
      movType.value === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort'),
      'success',
    );
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const handleCloseSession = async () => {
  if (!props.openSession) return;
  const countedCents = parseBRLToCents(countedInput.value);
  if (countedCents === null) return;
  busy.value = true;
  try {
    await props.service.closeCashSession({
      cashSessionId: props.openSession.id,
      countedCashCents: countedCents,
      notes: closeNotes.value.trim() || null,
    });
    countedInput.value = '';
    closeNotes.value = '';
    emit('data-changed');
    emit('notify', t('cash.closed'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    busy.value = false;
  }
};

const countedPreview = computed(() => parseBRLToCents(countedInput.value));
const diffPreview = computed(() =>
  countedPreview.value !== null ? countedPreview.value - expectedCents.value : null,
);
const closedSessions = computed(() =>
  sessionsHistory.value.filter((s) => s.status === 'closed'),
);
</script>

<template>
  <div class="mx-auto max-w-5xl space-y-6 pb-8">
    <div
      v-if="!openSession"
      class="rounded-lg border border-border-hairline bg-surface-card p-6 max-w-lg mx-auto"
    >
      <div class="flex items-center gap-3 mb-5">
        <div
          class="flex h-12 w-12 items-center justify-center rounded-lg bg-surface-subtle text-ink-secondary"
        >
          <Lock class="h-6 w-6" />
        </div>
        <div>
          <h2 class="text-xl font-bold text-ink-primary">{{ t('cash.closedTitle') }}</h2>
          <p class="text-sm text-ink-muted">{{ t('cash.closedSubtitle') }}</p>
        </div>
      </div>

      <form class="space-y-4" @submit.prevent="handleOpenSession">
        <div
          v-if="!canOpenClose"
          class="flex items-center gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs font-medium text-[var(--status-warning-fg)]"
        >
          <ShieldAlert class="h-4 w-4 shrink-0" />
          <span>{{ t('auth.readOnlySection') }}</span>
        </div>

        <div>
          <label class="block text-sm font-semibold text-ink-secondary mb-1.5">
            {{ t('cash.openingFloat', { symbol: currencySymbol }) }}
          </label>
          <input
            v-model="openingInput"
            type="text"
            inputmode="decimal"
            :disabled="!canOpenClose"
            class="w-full rounded-md border border-border-strong bg-surface-card px-4 py-3 text-xl font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none disabled:bg-surface-subtle disabled:text-ink-muted"
            data-testid="opening-float-input"
          />
        </div>

        <button
          type="submit"
          :disabled="busy || !canOpenClose"
          class="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-3.5 text-base font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50 transition"
          data-testid="open-cash-session-btn"
        >
          <Unlock class="h-5 w-5" />
          {{ t('cash.openBtn') }}
        </button>
      </form>
    </div>

    <template v-else>
      <!-- Unified Horizontal KPI Ledger Band -->
      <section
        class="rounded-lg border border-border-hairline bg-surface-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border-hairline"
      >
        <div class="p-5">
          <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
            {{ t('cash.openingFloatLabel') }}
          </div>
          <div class="mt-2 text-2xl font-bold text-ink-primary font-numeric">
            {{ formatMoney(openSession.openingFloatCents) }}
          </div>
          <p class="mt-1 text-xs text-ink-muted">
            {{ t('cash.openedAt', { date: formatDateTimeBR(openSession.openedAt, locale) }) }}
          </p>
        </div>

        <div class="p-5 sm:col-span-2">
          <div class="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-muted">
            {{ t('cash.expectedTitle') }}
          </div>
          <div
            class="mt-2 text-3xl font-bold text-[var(--brand-accent-text)] font-numeric"
            data-testid="expected-cash-display"
          >
            {{ formatMoney(expectedCents) }}
          </div>
          <p class="mt-1 text-xs text-ink-muted">{{ t('cash.expectedSubtitle') }}</p>
        </div>
      </section>

      <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <!-- Sangria / Reforço -->
        <section
          class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4"
        >
          <h3 class="text-lg font-bold text-ink-primary">{{ t('cash.movementsTitle') }}</h3>

          <div
            v-if="!canMovements"
            class="flex items-center gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2.5 text-xs font-medium text-[var(--status-warning-fg)]"
          >
            <ShieldAlert class="h-4 w-4 shrink-0" />
            <span>{{ t('auth.readOnlySection') }}</span>
          </div>

          <form v-else class="space-y-3" @submit.prevent="handleAddMovement">
            <div class="grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
              <button
                type="button"
                class="flex items-center justify-center gap-1.5 rounded-[4px] py-2 text-sm font-semibold transition"
                :class="
                  movType === 'sangria'
                    ? 'bg-surface-card text-[var(--status-danger-fg)]'
                    : 'text-ink-secondary hover:text-ink-primary'
                "
                data-testid="movement-type-sangria"
                @click="movType = 'sangria'"
              >
                <ArrowDownCircle class="h-4 w-4" />
                {{ t('cash.sangria') }}
              </button>
              <button
                type="button"
                class="flex items-center justify-center gap-1.5 rounded-[4px] py-2 text-sm font-semibold transition"
                :class="
                  movType === 'reforco'
                    ? 'bg-surface-card text-[var(--status-success-fg)]'
                    : 'text-ink-secondary hover:text-ink-primary'
                "
                data-testid="movement-type-reforco"
                @click="movType = 'reforco'"
              >
                <ArrowUpCircle class="h-4 w-4" />
                {{ t('cash.reforco') }}
              </button>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label class="block text-xs font-semibold text-ink-secondary mb-1">
                  {{ t('common.value') }} ({{ currencySymbol }})
                </label>
                <input
                  v-model="movAmountInput"
                  type="text"
                  inputmode="decimal"
                  placeholder="50,00"
                  class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                  data-testid="movement-amount-input"
                />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-xs font-semibold text-ink-secondary mb-1">
                  {{ t('common.reason') }}
                </label>
                <input
                  v-model="movReason"
                  type="text"
                  :placeholder="t('cash.reasonPlaceholder')"
                  class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                  data-testid="movement-reason-input"
                />
              </div>
            </div>

            <button
              type="submit"
              :disabled="busy"
              class="w-full rounded-lg px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 transition"
              :class="
                movType === 'sangria'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-[var(--brand-on-accent)]'
              "
              data-testid="submit-movement-btn"
            >
              {{
                t('cash.recordMovement', {
                  type: movType === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort'),
                })
              }}
            </button>
          </form>

          <div class="border-t border-border-hairline pt-3">
            <h4 class="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted mb-2">
              {{ t('cash.sessionMovements', { count: movements.length }) }}
            </h4>
            <p v-if="movements.length === 0" class="text-sm text-ink-muted">
              {{ t('cash.noMovements') }}
            </p>
            <ul
              v-else
              class="divide-y divide-border-hairline border-y border-border-hairline max-h-56 overflow-y-auto"
            >
              <li
                v-for="m in movements"
                :key="m.id"
                class="flex items-center justify-between py-2.5 text-sm"
              >
                <div>
                  <span
                    class="font-bold"
                    :class="
                      m.type === 'sangria'
                        ? 'text-[var(--status-danger-fg)]'
                        : 'text-[var(--status-success-fg)]'
                    "
                  >
                    {{ m.type === 'sangria' ? t('cash.sangriaShort') : t('cash.reforcoShort') }}
                  </span>
                  <p class="text-xs text-ink-secondary">{{ m.reason }}</p>
                </div>
                <div class="text-right">
                  <span
                    class="font-bold font-numeric"
                    :class="
                      m.type === 'sangria'
                        ? 'text-[var(--status-danger-fg)]'
                        : 'text-[var(--status-success-fg)]'
                    "
                  >
                    {{ m.type === 'sangria' ? '−' : '+' }} {{ formatMoney(m.amountCents) }}
                  </span>
                  <p class="font-numeric text-[11px] text-ink-muted">
                    {{ formatDateTimeBR(m.createdAt, locale) }}
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <!-- Close Cash Session -->
        <section
          class="rounded-lg border border-border-hairline bg-surface-card p-5 space-y-4"
        >
          <div class="flex items-center gap-2">
            <Lock class="h-5 w-5 text-ink-secondary" />
            <h3 class="text-lg font-bold text-ink-primary">{{ t('cash.closeTitle') }}</h3>
          </div>

          <div
            v-if="!canOpenClose"
            class="flex items-center gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2.5 text-xs font-medium text-[var(--status-warning-fg)]"
          >
            <ShieldAlert class="h-4 w-4 shrink-0" />
            <span>{{ t('auth.readOnlySection') }}</span>
          </div>

          <form v-else class="space-y-4" @submit.prevent="handleCloseSession">
            <div>
              <label class="block text-sm font-semibold text-ink-secondary mb-1">
                {{ t('cash.countedLabel', { symbol: currencySymbol }) }}
              </label>
              <input
                v-model="countedInput"
                type="text"
                inputmode="decimal"
                :placeholder="t('cash.countedPlaceholder')"
                class="w-full rounded-md border border-border-strong bg-surface-card px-4 py-3 text-lg font-bold text-ink-primary font-numeric placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="counted-cash-input"
              />
            </div>

            <div
              v-if="diffPreview !== null"
              class="rounded-md border px-4 py-3 text-sm font-semibold flex items-center justify-between"
              :class="
                diffPreview === 0
                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                  : diffPreview > 0
                    ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-fg)]'
                    : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
              "
              data-testid="cash-diff-preview"
            >
              <span>
                {{
                  diffPreview === 0
                    ? t('cash.diffExact')
                    : diffPreview > 0
                      ? t('cash.diffOver')
                      : t('cash.diffShort')
                }}
              </span>
              <span class="text-base font-extrabold font-numeric">
                {{ diffPreview > 0 ? '+' : '' }}{{ formatMoney(diffPreview) }}
              </span>
            </div>

            <div>
              <label class="block text-sm font-semibold text-ink-secondary mb-1">
                {{ t('cash.notesLabel') }}
              </label>
              <textarea
                v-model="closeNotes"
                rows="2"
                :placeholder="t('cash.notesPlaceholder')"
                class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              :disabled="busy || countedPreview === null"
              class="w-full rounded-lg bg-[#161614] px-4 py-3 text-sm font-bold text-white hover:bg-stone-800 disabled:opacity-50 dark:bg-stone-100 dark:text-[#161614] dark:hover:bg-white transition"
              data-testid="close-cash-session-btn"
            >
              {{ t('cash.closeBtn') }}
            </button>
          </form>
        </section>
      </div>
    </template>

    <!-- Closed sessions history -->
    <section class="rounded-lg border border-border-hairline bg-surface-card p-5">
      <h3 class="text-base font-bold text-ink-primary mb-3">{{ t('cash.historyTitle') }}</h3>
      <p v-if="closedSessions.length === 0" class="text-sm text-ink-muted">
        {{ t('cash.noHistory') }}
      </p>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead>
            <tr
              class="border-b border-border-hairline text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
            >
              <th class="py-2 pr-4">{{ t('cash.colOpened') }}</th>
              <th class="py-2 pr-4">{{ t('cash.colClosed') }}</th>
              <th class="py-2 pr-4 text-right">{{ t('cash.colInitial') }}</th>
              <th class="py-2 pr-4 text-right">{{ t('cash.colExpected') }}</th>
              <th class="py-2 pr-4 text-right">{{ t('cash.colCounted') }}</th>
              <th class="py-2 text-right">{{ t('cash.colDiff') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-hairline">
            <tr v-for="s in closedSessions" :key="s.id">
              <td class="py-2.5 pr-4 whitespace-nowrap font-numeric text-xs text-ink-secondary">
                {{ formatDateTimeBR(s.openedAt, locale) }}
              </td>
              <td class="py-2.5 pr-4 whitespace-nowrap font-numeric text-xs text-ink-secondary">
                {{ s.closedAt ? formatDateTimeBR(s.closedAt, locale) : '—' }}
              </td>
              <td class="py-2.5 pr-4 text-right font-numeric text-ink-secondary">
                {{ formatMoney(s.openingFloatCents) }}
              </td>
              <td class="py-2.5 pr-4 text-right font-numeric text-ink-secondary">
                {{ formatMoney(s.expectedCashCents ?? 0) }}
              </td>
              <td class="py-2.5 pr-4 text-right font-numeric font-semibold text-ink-primary">
                {{ formatMoney(s.countedCashCents ?? 0) }}
              </td>
              <td
                class="py-2.5 text-right font-numeric font-bold"
                :class="
                  (s.differenceCents ?? 0) === 0
                    ? 'text-[var(--status-success-fg)]'
                    : (s.differenceCents ?? 0) > 0
                      ? 'text-[var(--status-info-fg)]'
                      : 'text-[var(--status-danger-fg)]'
                "
              >
                {{ (s.differenceCents ?? 0) > 0 ? '+' : '' }}{{ formatMoney(s.differenceCents ?? 0) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
