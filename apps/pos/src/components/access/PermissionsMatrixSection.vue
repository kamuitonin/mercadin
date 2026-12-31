<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  OWNER_LOCKED_PERMISSIONS,
  type Permission,
  type PermissionCategory,
  type RolePermissionsMap,
} from '@mercadin/auth';
import { Check, Lock, RotateCcw, Save } from 'lucide-vue-next';
import { useAuth } from '../../composables/useAuth';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../../lib/authI18n';
import { arraysEqualAsSets } from './helpers';

const emit = defineEmits<{
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { authService, currentUser, rolePermissions, can, refreshAuth } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const canEditPermissions = computed(() => can('admin.permissions'));

const permDraft = ref<RolePermissionsMap>({
  owner: [...rolePermissions.value.owner],
  manager: [...rolePermissions.value.manager],
  staff: [...rolePermissions.value.staff],
});
const savingPerms = ref<boolean>(false);

watch(
  rolePermissions,
  (next) => {
    permDraft.value = {
      owner: [...next.owner],
      manager: [...next.manager],
      staff: [...next.staff],
    };
  },
  { deep: true },
);

const permissionsByCategory = computed(() => {
  const groups = new Map<PermissionCategory, (typeof ALL_PERMISSIONS)[number][]>();
  for (const meta of ALL_PERMISSIONS) {
    const list = groups.get(meta.category) ?? [];
    list.push(meta);
    groups.set(meta.category, list);
  }
  return Array.from(groups.entries());
});

const managerDirty = computed(
  () => !arraysEqualAsSets(permDraft.value.manager, rolePermissions.value.manager),
);
const staffDirty = computed(
  () => !arraysEqualAsSets(permDraft.value.staff, rolePermissions.value.staff),
);
const permsDirty = computed(() => managerDirty.value || staffDirty.value);

function isOwnerLocked(meta: { key: Permission; ownerLocked?: boolean }): boolean {
  return meta.ownerLocked === true || OWNER_LOCKED_PERMISSIONS.includes(meta.key);
}

function togglePermission(role: 'manager' | 'staff', permission: Permission) {
  if (!canEditPermissions.value) return;
  const current = permDraft.value[role];
  const has = current.includes(permission);
  const next = has ? current.filter((p) => p !== permission) : [...current, permission];
  permDraft.value = { ...permDraft.value, [role]: next };
}

function handleResetPermissionsDraft() {
  permDraft.value = {
    owner: [...DEFAULT_ROLE_PERMISSIONS.owner],
    manager: [...DEFAULT_ROLE_PERMISSIONS.manager],
    staff: [...DEFAULT_ROLE_PERMISSIONS.staff],
  };
}

async function handleSavePermissions() {
  if (!authService.value || !currentUser.value || !canEditPermissions.value) return;
  savingPerms.value = true;
  try {
    if (managerDirty.value) {
      await authService.value.updateRolePermissions(
        currentUser.value,
        'manager',
        permDraft.value.manager,
      );
    }
    if (staffDirty.value) {
      await authService.value.updateRolePermissions(
        currentUser.value,
        'staff',
        permDraft.value.staff,
      );
    }
    await refreshAuth();
    emit('notify', t('permissions.savedToast'), 'success');
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  } finally {
    savingPerms.value = false;
  }
}
</script>

<template>
  <section class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
    <div class="px-5 py-4 border-b border-border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h2 class="text-base font-bold text-ink-primary tracking-tight">
          {{ t('permissions.heading') }}
        </h2>
        <p class="text-xs text-ink-secondary mt-0.5">
          {{
            canEditPermissions
              ? t('permissions.subtitle')
              : t('permissions.readOnlyNotice')
          }}
        </p>
      </div>

      <div v-if="canEditPermissions" class="flex items-center gap-2 self-start sm:self-auto">
        <span
          v-if="permsDirty"
          class="text-[11px] font-semibold text-[var(--status-warning-fg)] bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] rounded-md px-2 py-1"
        >
          {{ t('permissions.unsavedChanges') }}
        </span>
        <button
          type="button"
          :disabled="savingPerms"
          class="h-9 px-3 rounded-lg border border-border-strong bg-surface-card text-xs font-semibold text-ink-secondary hover:bg-surface-subtle disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
          @click="handleResetPermissionsDraft"
        >
          <RotateCcw class="w-3.5 h-3.5" />
          {{ t('permissions.resetDefaults') }}
        </button>
        <button
          type="button"
          :disabled="savingPerms || !permsDirty"
          class="h-9 px-4 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors"
          @click="void handleSavePermissions()"
        >
          <Save class="w-3.5 h-3.5" />
          {{ savingPerms ? t('common.saving') : t('permissions.saveChanges') }}
        </button>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="border-b border-border-hairline bg-surface-subtle text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <th class="py-2.5 px-5">{{ t('permissions.col.permission') }}</th>
            <th class="py-2.5 px-4 text-center w-32">{{ t('role.owner') }}</th>
            <th class="py-2.5 px-4 text-center w-32">{{ t('role.manager') }}</th>
            <th class="py-2.5 px-4 text-center w-32">{{ t('role.staff') }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="[category, perms] in permissionsByCategory" :key="category">
            <tr class="border-y border-border-hairline bg-surface-subtle">
              <td
                colspan="4"
                class="py-2 px-5 text-[11px] font-bold uppercase tracking-wider text-ink-secondary"
              >
                {{ t(`cat.${category}`) }}
              </td>
            </tr>
            <tr
              v-for="meta in perms"
              :key="meta.key"
              class="border-b border-border-hairline hover:bg-surface-subtle/50 transition-colors"
            >
              <td class="py-3 px-5">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-medium text-ink-primary">
                    {{ t(`perm.${meta.key}`) }}
                  </span>
                  <span
                    v-if="isOwnerLocked(meta)"
                    class="inline-flex items-center gap-1 text-[10px] font-semibold text-ink-muted bg-surface-subtle border border-border-hairline rounded px-1.5 py-0.5 leading-none"
                  >
                    <Lock class="w-2.5 h-2.5" />
                    {{ t('permissions.lockedBadge') }}
                  </span>
                </div>
                <p class="font-mono text-[11px] text-ink-muted mt-0.5">{{ meta.key }}</p>
              </td>

              <!-- Owner column — always granted -->
              <td class="py-3 px-4 text-center">
                <span
                  class="inline-flex items-center justify-center w-6 h-6 rounded-md border"
                  :class="
                    isOwnerLocked(meta)
                      ? 'bg-ink-primary text-[var(--surface-card)] border-transparent'
                      : 'bg-surface-subtle text-ink-secondary border-border-hairline'
                  "
                  :title="isOwnerLocked(meta) ? t('permissions.lockedBadge') : undefined"
                >
                  <Lock v-if="isOwnerLocked(meta)" class="w-3 h-3" />
                  <Check v-else class="w-3.5 h-3.5" />
                </span>
              </td>

              <!-- Manager column -->
              <td class="py-3 px-4 text-center">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="permDraft.manager.includes(meta.key)"
                  :disabled="!canEditPermissions"
                  class="w-9 h-5 rounded-full relative transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  :class="
                    permDraft.manager.includes(meta.key)
                      ? 'bg-[var(--brand-accent)]'
                      : 'bg-border-strong'
                  "
                  @click="togglePermission('manager', meta.key)"
                >
                  <span
                    class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform"
                    :class="
                      permDraft.manager.includes(meta.key) ? 'left-[18px]' : 'left-0.5'
                    "
                  />
                </button>
              </td>

              <!-- Staff column -->
              <td class="py-3 px-4 text-center">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="permDraft.staff.includes(meta.key)"
                  :disabled="!canEditPermissions"
                  class="w-9 h-5 rounded-full relative transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  :class="
                    permDraft.staff.includes(meta.key)
                      ? 'bg-[var(--brand-accent)]'
                      : 'bg-border-strong'
                  "
                  @click="togglePermission('staff', meta.key)"
                >
                  <span
                    class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform"
                    :class="permDraft.staff.includes(meta.key) ? 'left-[18px]' : 'left-0.5'"
                  />
                </button>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>
