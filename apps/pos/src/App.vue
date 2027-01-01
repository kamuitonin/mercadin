<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import {
  createGuardedMercadinService,
  type AuthActor,
  type GuardedMercadinService,
} from '@mercadin/auth';
import type { MercadinService } from '@mercadin/core';
import { Store } from 'lucide-vue-next';
import {
  deleteSimulationProfile,
  getAppContext,
  switchAppProfile,
  type AppContext,
} from './lib/db';
import type { SimulationResult } from './lib/simulation';
import { provideAuth } from './composables/useAuth';
import AppShell from './components/AppShell.vue';

const ctx = shallowRef<AppContext | null>(null);
const bootError = ref<string | null>(null);
const simResult = ref<SimulationResult | null>(null);
const showSimulation = ref(false);

const auth = provideAuth(() => ctx.value?.authService ?? null);

const getCurrentActor = (): AuthActor | null => {
  const user = auth.currentUser.value;
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    isActive: user.isActive,
    sessionVersion: user.sessionVersion,
  };
};

const service = computed<MercadinService | GuardedMercadinService | null>(() => {
  const currentCtx = ctx.value;
  if (!currentCtx) return null;
  if (!currentCtx.authService) {
    return currentCtx.rawService;
  }
  return createGuardedMercadinService(
    currentCtx.rawService,
    currentCtx.authService,
    getCurrentActor,
  );
});

onMounted(() => {
  getAppContext('production')
    .then((context) => {
      ctx.value = context;
    })
    .catch((err) => {
      bootError.value =
        err instanceof Error ? err.message : 'Failed to start SQLite.';
    });
});

async function handleEnterSimulation(): Promise<AppContext> {
  const simCtx = await switchAppProfile('simulation');
  ctx.value = simCtx;
  return simCtx;
}

async function handleSwitchToProduction(): Promise<void> {
  const prodCtx = await switchAppProfile('production');
  ctx.value = prodCtx;
}

async function handleDeleteSimulation(): Promise<void> {
  const prodCtx = await deleteSimulationProfile();
  ctx.value = prodCtx;
}

function reloadPage() {
  window.location.reload();
}
</script>

<template>
  <div
    v-if="bootError"
    class="flex h-full items-center justify-center bg-surface-canvas p-6"
  >
    <div
      class="max-w-md rounded-lg border border-[var(--status-danger-border)] bg-surface-card p-6 text-center space-y-3"
    >
      <h1 class="text-lg font-semibold text-[var(--status-danger-fg)]">
        Failed to start Mercadin
      </h1>
      <p class="text-sm text-ink-secondary">{{ bootError }}</p>
      <button
        type="button"
        class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
        @click="reloadPage"
      >
        Retry
      </button>
    </div>
  </div>

  <div
    v-else-if="!ctx || !service"
    class="flex h-full flex-col items-center justify-center bg-surface-canvas gap-3"
  >
    <div
      class="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-sidebar text-white"
    >
      <Store class="h-5 w-5 animate-pulse" />
    </div>
    <p class="text-sm font-medium text-ink-muted">
      Starting local SQLite database...
    </p>
  </div>

  <AppShell
    v-else
    :ctx="ctx"
    :service="service"
    :sim-result="simResult"
    :show-simulation="showSimulation"
    :on-enter-simulation="handleEnterSimulation"
    :on-switch-to-production="handleSwitchToProduction"
    :on-delete-simulation="handleDeleteSimulation"
    :on-set-sim-result="(res) => (simResult = res)"
    :on-set-show-simulation="(show) => (showSimulation = show)"
  />
</template>
