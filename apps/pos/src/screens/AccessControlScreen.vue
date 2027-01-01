<script setup lang="ts">
import { ref, watch } from 'vue';
import type { AuthUser } from '@mercadin/auth';
import { LogOut, ScrollText, Shield, Users } from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../lib/authI18n';
import AuditLogSection from '../components/access/AuditLogSection.vue';
import AuthSetupSection from '../components/access/AuthSetupSection.vue';
import { getRoleBadgeClass } from '../components/access/helpers';
import PermissionsMatrixSection from '../components/access/PermissionsMatrixSection.vue';
import UsersSection from '../components/access/UsersSection.vue';

const emit = defineEmits<{
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

type AccessTab = 'users' | 'permissions' | 'audit';

const { authService, authEnabled, currentUser, can, enableAuth, logout } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const pendingRecoveryCode = ref<string | null>(null);
const enablingAuth = ref<boolean>(false);
const activeTab = ref<AccessTab>('users');

const allUsers = ref<AuthUser[]>([]);
const usersLoading = ref<boolean>(false);

async function handleEnableAuth(input: {
  username: string;
  displayName: string;
  password: string;
  pin?: string;
}): Promise<string> {
  enablingAuth.value = true;
  try {
    const res = await enableAuth(input);
    pendingRecoveryCode.value = res.recoveryCode;
    return res.recoveryCode;
  } finally {
    enablingAuth.value = false;
  }
}

async function loadUsersList() {
  if (!authService.value || !authEnabled.value || !can('admin.users')) {
    allUsers.value = [];
    return;
  }
  usersLoading.value = true;
  try {
    allUsers.value = await authService.value.listUsers({ includeInactive: true });
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  } finally {
    usersLoading.value = false;
  }
}

watch(
  [authEnabled, activeTab],
  ([enabled, tab]) => {
    if (enabled && (tab === 'users' || (tab === 'audit' && can('admin.users')))) {
      void loadUsersList();
    } else if (tab === 'audit' && !can('admin.users')) {
      allUsers.value = [];
    }
  },
  { immediate: true },
);

function handleRecoveryDismissed() {
  pendingRecoveryCode.value = null;
  activeTab.value = 'users';
}

const tabs = [
  { id: 'users', labelKey: 'access.tab.users', icon: Users },
  { id: 'permissions', labelKey: 'access.tab.permissions', icon: Shield },
  { id: 'audit', labelKey: 'access.tab.audit', icon: ScrollText },
] as const;
</script>

<template>
  <!-- View 1 & 2: Recovery code confirmation OR opt-in setup / re-enable -->
  <AuthSetupSection
    v-if="pendingRecoveryCode || enablingAuth || !authEnabled"
    :pending-recovery-code="pendingRecoveryCode"
    :on-enable-auth="handleEnableAuth"
    @recovery-dismissed="handleRecoveryDismissed"
    @notify="(msg, tone) => emit('notify', msg, tone)"
  />

  <!-- View 3: Active Access Control (Users / Permissions / Audit Log) -->
  <div v-else class="min-h-full bg-surface-canvas p-4 sm:p-6 lg:p-8">
    <div class="max-w-6xl mx-auto space-y-6">
      <!-- Page Header -->
      <header class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-border-hairline">
        <div>
          <h1 class="text-2xl font-bold text-ink-primary tracking-tight">
            {{ t('access.title') }}
          </h1>
          <p class="text-sm text-ink-secondary mt-1">{{ t('access.subtitle') }}</p>
        </div>

        <div class="flex items-center gap-2 self-start sm:self-auto">
          <div
            v-if="currentUser"
            class="flex items-center gap-2 px-3 h-9 rounded-md border border-border-hairline bg-surface-card text-xs"
          >
            <span class="font-semibold text-ink-primary">{{ currentUser.displayName }}</span>
            <span
              class="px-1.5 py-0.5 rounded border text-[10px] font-semibold leading-none"
              :class="getRoleBadgeClass(currentUser.role)"
            >
              {{ t(`role.${currentUser.role}`) }}
            </span>
          </div>
          <button
            type="button"
            class="h-9 px-3 rounded-lg border border-border-strong bg-surface-card text-xs font-semibold text-ink-primary hover:bg-surface-subtle inline-flex items-center gap-1.5 transition-colors"
            @click="logout"
          >
            <LogOut class="w-3.5 h-3.5" />
            {{ t('access.lockNow') }}
          </button>
        </div>
      </header>

      <!-- Sub-navigation segmented tabs -->
      <nav class="inline-flex p-1 rounded-md bg-surface-card border border-border-hairline gap-1">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="h-9 px-4 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          :class="
            activeTab === tab.id
              ? 'bg-ink-primary text-[var(--surface-card)]'
              : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle'
          "
          @click="activeTab = tab.id"
        >
          <component :is="tab.icon" class="w-3.5 h-3.5" />
          {{ t(tab.labelKey) }}
        </button>
      </nav>

      <!-- Tab Content -->
      <UsersSection
        v-if="activeTab === 'users'"
        :all-users="allUsers"
        :users-loading="usersLoading"
        @reload-users="void loadUsersList()"
        @notify="(msg, tone) => emit('notify', msg, tone)"
      />

      <PermissionsMatrixSection
        v-else-if="activeTab === 'permissions'"
        @notify="(msg, tone) => emit('notify', msg, tone)"
      />

      <AuditLogSection
        v-else-if="activeTab === 'audit'"
        :all-users="allUsers"
        @notify="(msg, tone) => emit('notify', msg, tone)"
      />
    </div>
  </div>
</template>
