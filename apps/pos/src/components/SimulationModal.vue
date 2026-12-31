<script setup lang="ts">
import { ref } from 'vue';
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
} from 'lucide-vue-next';
import type { SimulationResult } from '../lib/simulation';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  result: SimulationResult | null;
  isInSimulation: boolean;
  onRunSimulation: () => Promise<void>;
  onDeleteSimulation: () => Promise<void>;
}>();

const emit = defineEmits<{
  'jump-to': [target: 'summary' | 'cash' | 'stock-ledger' | 'ai', draft?: StockEntryDraft];
  close: [];
}>();

const { formatMoney, t } = useStoreSettings();
const running = ref(false);
const error = ref<string | null>(null);

const handleRun = async () => {
  running.value = true;
  error.value = null;
  try {
    await props.onRunSimulation();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Simulation failed';
  } finally {
    running.value = false;
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="t('sim.modalTitle')"
    data-testid="simulation-modal"
  >
    <div class="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl">
      <div class="flex items-center justify-between border-b border-border-hairline bg-surface-card px-5 py-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-10 w-10 items-center justify-center rounded-lg bg-[#161614] text-white">
            <Play class="h-5 w-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-ink-primary">{{ t('sim.modalTitle') }}</h2>
            <p class="text-xs text-ink-muted">{{ t('sim.modalSubtitle') }}</p>
          </div>
        </div>
        <button
          type="button"
          :disabled="running"
          class="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="flex-1 space-y-4 overflow-y-auto p-5">
        <template v-if="!result">
          <p class="text-sm text-ink-secondary">{{ t('sim.intro') }}</p>
          <ul class="list-disc space-y-2 rounded-lg border border-border-hairline bg-surface-canvas p-4 pl-8 text-sm text-ink-secondary">
            <li>{{ t('sim.step1') }}</li>
            <li>{{ t('sim.step2') }}</li>
            <li>{{ t('sim.step3') }}</li>
            <li>{{ t('sim.step4', { amount: formatMoney(4000) }) }}</li>
            <li>{{ t('sim.step5') }}</li>
          </ul>

          <div
            v-if="error"
            class="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-fg)]"
          >
            {{ error }}
          </div>

          <button
            type="button"
            :disabled="running"
            class="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-3.5 text-base font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
            data-testid="run-simulation-btn"
            @click="handleRun"
          >
            <Play class="h-5 w-5" />
            {{ running ? t('sim.running') : t('sim.runBtn') }}
          </button>
        </template>

        <div v-else class="space-y-4" data-testid="simulation-summary">
          <div class="flex items-center gap-2.5 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-semibold text-[var(--status-success-fg)]">
            <CheckCircle2 class="h-5 w-5 shrink-0" />
            <span>
              {{
                t('sim.doneTitle', {
                  sales: result.salesCreated,
                  voided: result.voidedSales,
                })
              }}
            </span>
          </div>

          <div>
            <h3 class="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">
              {{ t('sim.executedTitle') }}
            </h3>
            <ul class="list-disc space-y-1.5 pl-5 text-xs text-ink-secondary">
              <li v-for="(h, i) in result.highlights" :key="i">{{ h }}</li>
            </ul>
          </div>

          <div>
            <h3 class="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">
              {{ t('sim.tourTitle') }}
            </h3>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 text-left text-sm font-bold text-ink-primary hover:border-[var(--brand-accent-border)] hover:bg-surface-canvas"
                data-testid="sim-jump-summary"
                @click="emit('jump-to', 'summary')"
              >
                <BarChart3 class="h-4 w-4 shrink-0 text-[var(--brand-accent-text)]" />
                {{ t('sim.jumpSummary') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 text-left text-sm font-bold text-ink-primary hover:border-[var(--brand-accent-border)] hover:bg-surface-canvas"
                data-testid="sim-jump-cash"
                @click="emit('jump-to', 'cash')"
              >
                <Wallet class="h-4 w-4 shrink-0 text-[var(--brand-accent-text)]" />
                {{ t('sim.jumpCash') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 text-left text-sm font-bold text-ink-primary hover:border-[var(--brand-accent-border)] hover:bg-surface-canvas"
                data-testid="sim-jump-ledger"
                @click="emit('jump-to', 'stock-ledger')"
              >
                <BookOpen class="h-4 w-4 shrink-0 text-[var(--brand-accent-text)]" />
                {{ t('sim.jumpLedger') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 text-left text-sm font-bold text-ink-primary hover:border-[var(--brand-accent-border)] hover:bg-surface-canvas"
                data-testid="sim-jump-ai"
                @click="emit('jump-to', 'ai', result.simulatedAiDraft)"
              >
                <Sparkles class="h-4 w-4 shrink-0 text-[var(--brand-accent-text)]" />
                {{ t('sim.jumpAi') }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap justify-between gap-2 border-t border-border-hairline pt-3">
            <button
              type="button"
              :disabled="running"
              class="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface-card px-3.5 py-2 text-xs font-bold text-ink-secondary hover:bg-surface-canvas"
              @click="handleRun"
            >
              <Play class="h-3.5 w-3.5" />
              {{ t('sim.runBtn') }}
            </button>

            <button
              v-if="isInSimulation"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-danger-border)] bg-surface-card px-3.5 py-2 text-xs font-bold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
              data-testid="sim-modal-delete-btn"
              @click="props.onDeleteSimulation()"
            >
              <Trash2 class="h-3.5 w-3.5" />
              {{ t('sim.deleteBtn') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
