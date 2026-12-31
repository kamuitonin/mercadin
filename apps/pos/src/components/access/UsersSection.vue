<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AuthUser, UserBiometric, UserRole } from '@mercadin/auth';
import { enrollBiometric } from '@mercadin/auth/webauthn';
import {
  Edit3,
  Fingerprint,
  Hash,
  KeyRound,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-vue-next';
import { useAuth } from '../../composables/useAuth';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../../lib/authI18n';
import { formatTimestamp, getRoleBadgeClass } from './helpers';
import SecuritySettingsSection from './SecuritySettingsSection.vue';

const props = defineProps<{
  allUsers: AuthUser[];
  usersLoading: boolean;
}>();

const emit = defineEmits<{
  'reload-users': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { authService, currentUser, biometryAvailable, can, refreshAuth } = useAuth();
const { language, settings } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const canManageUsers = computed(() => can('admin.users'));
const isOwner = computed(() => currentUser.value?.role === 'owner');

const showInactive = ref<boolean>(false);
const userSearch = ref<string>('');

const filteredUsers = computed(() => {
  const q = userSearch.value.trim().toLowerCase();
  return props.allUsers.filter((u) => {
    if (!showInactive.value && !u.isActive) return false;
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });
});

// Create / Edit User modal
const userModalOpen = ref<boolean>(false);
const editingUser = ref<AuthUser | null>(null);
const formUsername = ref<string>('');
const formDisplayName = ref<string>('');
const formRole = ref<UserRole>('staff');
const formPassword = ref<string>('');
const formPin = ref<string>('');
const formClearPin = ref<boolean>(false);
const formSubmitting = ref<boolean>(false);
const formError = ref<string | null>(null);

// Biometry modal
const bioTargetUser = ref<AuthUser | null>(null);
const bioList = ref<UserBiometric[]>([]);
const bioLoading = ref<boolean>(false);
const bioLabel = ref<string>('');
const bioBusy = ref<boolean>(false);
const bioError = ref<string | null>(null);

function openCreateUser() {
  editingUser.value = null;
  formUsername.value = '';
  formDisplayName.value = '';
  formRole.value = 'staff';
  formPassword.value = '';
  formPin.value = '';
  formClearPin.value = false;
  formError.value = null;
  userModalOpen.value = true;
}

function openEditUser(user: AuthUser) {
  editingUser.value = user;
  formUsername.value = user.username;
  formDisplayName.value = user.displayName;
  formRole.value = user.role;
  formPassword.value = '';
  formPin.value = '';
  formClearPin.value = false;
  formError.value = null;
  userModalOpen.value = true;
}

function handleFormPinInput(e: Event) {
  const input = e.target as HTMLInputElement;
  formPin.value = input.value.replace(/\D/g, '').slice(0, 6);
}

async function handleSaveUser() {
  if (!authService.value || !currentUser.value) return;
  formError.value = null;

  const trimmedPin = formPin.value.trim();
  if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
    formError.value = t('error.pinInvalidFormat');
    return;
  }

  formSubmitting.value = true;
  try {
    if (editingUser.value) {
      await authService.value.updateUser(currentUser.value, editingUser.value.id, {
        displayName: formDisplayName.value.trim(),
        role: formRole.value,
        ...(formPassword.value ? { password: formPassword.value } : {}),
        ...(formClearPin.value ? { pin: null } : trimmedPin ? { pin: trimmedPin } : {}),
      });
      emit('notify', t('users.savedToast'), 'success');
    } else {
      await authService.value.createUser(currentUser.value, {
        username: formUsername.value.trim(),
        displayName: formDisplayName.value.trim(),
        role: formRole.value,
        password: formPassword.value,
        ...(trimmedPin ? { pin: trimmedPin } : {}),
      });
      emit('notify', t('users.createdToast'), 'success');
    }
    userModalOpen.value = false;
    emit('reload-users');
    await refreshAuth();
  } catch (err) {
    formError.value = formatAuthError(language.value, err);
  } finally {
    formSubmitting.value = false;
  }
}

async function handleToggleUserActive(user: AuthUser) {
  if (!authService.value || !currentUser.value) return;
  try {
    await authService.value.updateUser(currentUser.value, user.id, {
      isActive: !user.isActive,
    });
    emit('notify', t('users.statusUpdatedToast'), 'success');
    emit('reload-users');
    await refreshAuth();
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  }
}

async function openBiometryModal(user: AuthUser) {
  if (!authService.value) return;
  bioTargetUser.value = user;
  bioLabel.value = '';
  bioError.value = null;
  bioLoading.value = true;
  try {
    bioList.value = await authService.value.listBiometrics(user.id);
  } catch (err) {
    bioError.value = formatAuthError(language.value, err);
    bioList.value = [];
  } finally {
    bioLoading.value = false;
  }
}

async function handleEnrollBiometry() {
  if (!authService.value || !currentUser.value || !bioTargetUser.value) return;
  const label = bioLabel.value.trim() || `${settings.value.storeName} Device`;
  bioBusy.value = true;
  bioError.value = null;
  try {
    const { credentialId } = await enrollBiometric(
      {
        id: bioTargetUser.value.id,
        username: bioTargetUser.value.username,
        displayName: bioTargetUser.value.displayName,
      },
      settings.value.storeName,
    );
    await authService.value.registerBiometric(
      currentUser.value,
      bioTargetUser.value.id,
      credentialId,
      label,
    );
    bioList.value = await authService.value.listBiometrics(bioTargetUser.value.id);
    bioLabel.value = '';
    emit('notify', t('bio.enrolledToast'), 'success');
    emit('reload-users');
    await refreshAuth();
  } catch (err) {
    bioError.value = formatAuthError(language.value, err);
  } finally {
    bioBusy.value = false;
  }
}

async function handleRemoveBiometry(biometricId: string) {
  if (!authService.value || !currentUser.value || !bioTargetUser.value) return;
  bioBusy.value = true;
  bioError.value = null;
  try {
    await authService.value.removeBiometric(currentUser.value, biometricId);
    bioList.value = await authService.value.listBiometrics(bioTargetUser.value.id);
    emit('notify', t('bio.removedToast'), 'success');
    emit('reload-users');
    await refreshAuth();
  } catch (err) {
    bioError.value = formatAuthError(language.value, err);
  } finally {
    bioBusy.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Admin Users Table -->
    <section
      v-if="canManageUsers"
      class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden"
    >
      <!-- Toolbar -->
      <div class="px-5 py-4 border-b border-border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="relative">
            <Search class="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              v-model="userSearch"
              type="text"
              :placeholder="t('users.searchPlaceholder')"
              class="h-9 pl-9 pr-3 w-56 rounded-md border border-border-strong bg-surface-card text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
          </div>
          <label class="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
            <input
              v-model="showInactive"
              type="checkbox"
              class="h-3.5 w-3.5 rounded border-border-strong text-brand-600 focus:ring-brand-500"
            />
            {{ t('users.showInactive') }}
          </label>
          <span class="text-xs font-numeric text-ink-muted">
            {{ t('users.count', { count: filteredUsers.length }) }}
          </span>
        </div>

        <button
          type="button"
          class="h-9 px-4 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-semibold hover:bg-[var(--brand-accent-hover)] inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
          @click="openCreateUser"
        >
          <Plus class="w-3.5 h-3.5" />
          {{ t('users.newUser') }}
        </button>
      </div>

      <!-- Users table -->
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-border-hairline bg-surface-subtle text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <th class="py-2.5 px-5">{{ t('users.col.user') }}</th>
              <th class="py-2.5 px-4">{{ t('users.col.role') }}</th>
              <th class="py-2.5 px-4">{{ t('users.col.methods') }}</th>
              <th class="py-2.5 px-4">{{ t('users.col.status') }}</th>
              <th class="py-2.5 px-4">{{ t('users.col.lastLogin') }}</th>
              <th class="py-2.5 px-5 text-right">{{ t('users.col.actions') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-hairline text-sm">
            <tr v-if="usersLoading && filteredUsers.length === 0">
              <td colspan="6" class="py-8 text-center text-xs text-ink-muted">
                {{ t('common.loading') }}
              </td>
            </tr>
            <tr v-else-if="filteredUsers.length === 0">
              <td colspan="6" class="py-8 text-center text-xs text-ink-muted">
                {{ t('users.empty') }}
              </td>
            </tr>
            <template v-else>
              <tr
                v-for="user in filteredUsers"
                :key="user.id"
                class="hover:bg-surface-subtle/50 transition-colors"
                :class="!user.isActive ? 'opacity-60' : ''"
              >
                <td class="py-3 px-5">
                  <div class="flex items-center gap-2">
                    <span class="font-semibold text-ink-primary">
                      {{ user.displayName }}
                    </span>
                    <span
                      v-if="currentUser?.id === user.id"
                      class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border border-[var(--brand-accent-border)]"
                    >
                      {{ t('users.youBadge') }}
                    </span>
                  </div>
                  <p class="text-xs font-mono text-ink-secondary">
                    @{{ user.username }}
                  </p>
                </td>
                <td class="py-3 px-4">
                  <span
                    class="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border"
                    :class="getRoleBadgeClass(user.role)"
                  >
                    {{ t(`role.${user.role}`) }}
                  </span>
                </td>
                <td class="py-3 px-4">
                  <div class="flex items-center gap-1.5 text-[11px] font-medium">
                    <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border-hairline bg-surface-subtle text-ink-secondary">
                      <KeyRound class="w-3 h-3" />
                      {{ t('method.password') }}
                    </span>
                    <span
                      v-if="user.hasPin"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border-hairline bg-surface-subtle text-ink-secondary"
                    >
                      <Hash class="w-3 h-3" />
                      PIN
                    </span>
                    <span
                      v-if="user.biometricCount > 0"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] font-numeric"
                    >
                      <Fingerprint class="w-3 h-3" />
                      {{ user.biometricCount }}
                    </span>
                  </div>
                </td>
                <td class="py-3 px-4">
                  <span
                    class="inline-flex items-center gap-1.5 text-xs font-medium"
                    :class="user.isActive ? 'text-[var(--status-success-fg)]' : 'text-ink-muted'"
                  >
                    <span
                      class="w-1.5 h-1.5 rounded-full"
                      :class="user.isActive ? 'bg-[var(--status-success-fg)]' : 'bg-ink-muted'"
                    />
                    {{ user.isActive ? t('common.active') : t('common.inactive') }}
                  </span>
                </td>
                <td class="py-3 px-4 text-xs font-numeric text-ink-secondary">
                  {{
                    user.lastLoginAt
                      ? formatTimestamp(user.lastLoginAt, language)
                      : t('common.never')
                  }}
                </td>
                <td class="py-3 px-5">
                  <div class="flex items-center justify-end gap-1.5">
                    <button
                      v-if="user.role !== 'owner' || isOwner || currentUser?.id === user.id"
                      type="button"
                      class="h-8 px-2.5 rounded-md border border-border-hairline bg-surface-card text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary inline-flex items-center gap-1 transition-colors"
                      :title="t('bio.manage')"
                      @click="void openBiometryModal(user)"
                    >
                      <Fingerprint class="w-3.5 h-3.5" />
                      <span class="hidden xl:inline">{{ t('bio.manage') }}</span>
                    </button>
                    <template v-if="user.role !== 'owner' || isOwner">
                      <button
                        type="button"
                        class="h-8 px-2.5 rounded-md border border-border-hairline bg-surface-card text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary inline-flex items-center gap-1 transition-colors"
                        :title="t('common.edit')"
                        @click="openEditUser(user)"
                      >
                        <Edit3 class="w-3.5 h-3.5" />
                        <span class="hidden xl:inline">{{ t('common.edit') }}</span>
                      </button>
                      <button
                        type="button"
                        class="h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors"
                        :class="
                          user.isActive
                            ? 'border-border-hairline bg-surface-card text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] hover:border-[var(--status-danger-border)]'
                            : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:opacity-90'
                        "
                        :title="user.isActive ? t('users.deactivate') : t('users.activate')"
                        @click="void handleToggleUserActive(user)"
                      >
                        <UserX v-if="user.isActive" class="w-3.5 h-3.5" />
                        <UserCheck v-else class="w-3.5 h-3.5" />
                      </button>
                    </template>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Non-admin self account panel -->
    <section
      v-else
      class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden"
    >
      <div class="px-6 py-4 border-b border-border-hairline flex items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-bold text-ink-primary">
            {{ t('users.selfProfileTitle') }}
          </h2>
          <p class="text-xs text-ink-secondary mt-0.5">
            {{ t('users.selfProfileNotice') }}
          </p>
        </div>
        <button
          v-if="currentUser"
          type="button"
          class="h-9 px-3 rounded-lg border border-border-strong bg-surface-card text-xs font-semibold text-ink-primary hover:bg-surface-subtle inline-flex items-center gap-1.5 transition-colors"
          @click="void openBiometryModal(currentUser)"
        >
          <Fingerprint class="w-3.5 h-3.5" />
          {{ t('bio.manage') }}
        </button>
      </div>
      <div v-if="currentUser" class="px-6 py-5 flex flex-wrap items-center gap-6 text-sm">
        <div>
          <p class="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
            {{ t('users.col.user') }}
          </p>
          <p class="font-semibold text-ink-primary mt-0.5">
            {{ currentUser.displayName }}
            <span class="font-mono font-normal text-ink-secondary text-xs">
              @{{ currentUser.username }}
            </span>
          </p>
        </div>
        <div>
          <p class="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
            {{ t('users.col.role') }}
          </p>
          <span
            class="inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border"
            :class="getRoleBadgeClass(currentUser.role)"
          >
            {{ t(`role.${currentUser.role}`) }}
          </span>
        </div>
        <div>
          <p class="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
            {{ t('users.col.methods') }}
          </p>
          <p class="text-xs text-ink-secondary mt-1 font-numeric">
            {{ t('method.password') }}{{ currentUser.hasPin ? ' · PIN' : ''
            }}{{ currentUser.biometricCount > 0 ? ` · ${currentUser.biometricCount} bio` : '' }}
          </p>
        </div>
      </div>
    </section>

    <!-- Owner-only Security Controls -->
    <SecuritySettingsSection
      v-if="isOwner"
      @notify="(msg, tone) => emit('notify', msg, tone)"
    />

    <!-- MODAL: Create / Edit User -->
    <div
      v-if="userModalOpen"
      class="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div class="w-full max-w-md rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
        <div class="px-5 py-4 border-b border-border-hairline flex items-center justify-between">
          <h2 class="text-base font-bold text-ink-primary tracking-tight">
            {{ editingUser ? t('users.editUser') : t('users.createUser') }}
          </h2>
          <button
            type="button"
            :disabled="formSubmitting"
            :aria-label="t('common.close')"
            class="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-subtle"
            @click="userModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <form class="p-5 space-y-4" @submit.prevent="void handleSaveUser()">
          <div>
            <label
              for="user-form-username"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('setup.username') }}
            </label>
            <input
              id="user-form-username"
              v-model="formUsername"
              type="text"
              required
              :disabled="Boolean(editingUser) || formSubmitting"
              :placeholder="t('login.usernamePlaceholder')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card font-mono text-sm text-ink-primary disabled:bg-surface-subtle disabled:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
            <p v-if="editingUser" class="text-[11px] text-ink-muted mt-1">
              {{ t('users.usernameLocked') }}
            </p>
          </div>

          <div>
            <label
              for="user-form-display-name"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('setup.displayName') }}
            </label>
            <input
              id="user-form-display-name"
              v-model="formDisplayName"
              type="text"
              required
              :disabled="formSubmitting"
              :placeholder="t('setup.displayNamePlaceholder')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
          </div>

          <div>
            <label
              for="user-form-role"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ t('users.col.role') }}
            </label>
            <select
              id="user-form-role"
              v-model="formRole"
              :disabled="formSubmitting"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            >
              <option value="staff">
                {{ t('role.staff') }} — {{ t('role.staff.desc') }}
              </option>
              <option value="manager">
                {{ t('role.manager') }} — {{ t('role.manager.desc') }}
              </option>
              <option v-if="isOwner" value="owner">
                {{ t('role.owner') }} — {{ t('role.owner.desc') }}
              </option>
            </select>
          </div>

          <div>
            <label
              for="user-form-password"
              class="block text-xs font-medium text-ink-secondary mb-1"
            >
              {{ editingUser ? t('users.newPasswordOptional') : t('setup.password') }}
            </label>
            <input
              id="user-form-password"
              v-model="formPassword"
              type="password"
              :required="!editingUser"
              :disabled="formSubmitting"
              :placeholder="t('setup.passwordHint')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
          </div>

          <div>
            <div class="flex items-center justify-between mb-1">
              <label
                for="user-form-pin"
                class="block text-xs font-medium text-ink-secondary"
              >
                {{ editingUser ? t('users.newPinOptional') : t('setup.pinOptional') }}
              </label>
              <button
                v-if="editingUser?.hasPin"
                type="button"
                class="text-[11px] font-medium text-[var(--status-danger-fg)] hover:underline"
                @click="
                  formClearPin = !formClearPin;
                  formPin = '';
                "
              >
                {{ formClearPin ? t('users.pinUndoClear') : t('users.clearPin') }}
              </button>
            </div>
            <p
              v-if="formClearPin"
              class="text-xs text-[var(--status-danger-fg)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
            >
              {{ t('users.pinWillClear') }}
            </p>
            <input
              v-else
              id="user-form-pin"
              :value="formPin"
              type="password"
              inputmode="numeric"
              maxlength="6"
              :disabled="formSubmitting"
              :placeholder="t('setup.pinHint')"
              class="w-full h-10 px-3 rounded-md border border-border-strong bg-surface-card font-numeric text-sm text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
              @input="handleFormPinInput"
            />
          </div>

          <p
            v-if="formError"
            class="text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
          >
            {{ formError }}
          </p>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border-hairline">
            <button
              type="button"
              :disabled="formSubmitting"
              class="h-10 px-4 rounded-lg border border-border-strong bg-surface-card text-sm font-medium text-ink-secondary hover:bg-surface-subtle"
              @click="userModalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="formSubmitting"
              class="h-10 px-4 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40"
            >
              {{ formSubmitting ? t('common.saving') : t('common.save') }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- MODAL: Biometry Enrollment / Management -->
    <div
      v-if="bioTargetUser"
      class="fixed inset-0 z-50 bg-charcoal/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div class="w-full max-w-md rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
        <div class="px-5 py-4 border-b border-border-hairline flex items-start justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-ink-primary tracking-tight">
              {{ t('bio.title', { name: bioTargetUser.displayName }) }}
            </h2>
            <p class="text-xs text-ink-secondary mt-0.5">{{ t('bio.subtitle') }}</p>
          </div>
          <button
            type="button"
            :disabled="bioBusy"
            :aria-label="t('common.close')"
            class="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-subtle"
            @click="bioTargetUser = null"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="p-5 space-y-4">
          <div
            v-if="!biometryAvailable"
            class="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2.5 text-xs text-[var(--status-warning-fg)]"
          >
            {{ t('bio.unavailable') }}
          </div>

          <!-- Enroll form -->
          <form
            class="flex items-center gap-2 pb-4 border-b border-border-hairline"
            @submit.prevent="void handleEnrollBiometry()"
          >
            <input
              v-model="bioLabel"
              type="text"
              :disabled="!biometryAvailable || bioBusy"
              :placeholder="t('bio.labelPlaceholder')"
              class="flex-1 h-9 px-3 rounded-md border border-border-strong bg-surface-card text-xs text-ink-primary disabled:bg-surface-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
            <button
              type="submit"
              :disabled="!biometryAvailable || bioBusy"
              class="h-9 px-3.5 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-xs font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Fingerprint class="w-3.5 h-3.5" />
              {{ bioBusy ? t('bio.enrolling') : t('bio.enrollButton') }}
            </button>
          </form>

          <p
            v-if="bioError"
            class="text-xs text-[var(--status-danger-fg)] font-medium bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2"
          >
            {{ bioError }}
          </p>

          <!-- Enrolled credentials list -->
          <div class="divide-y divide-border-hairline max-h-60 overflow-y-auto">
            <p v-if="bioLoading" class="py-6 text-center text-xs text-ink-muted">
              {{ t('common.loading') }}
            </p>
            <p v-else-if="bioList.length === 0" class="py-6 text-center text-xs text-ink-muted">
              {{ t('bio.empty') }}
            </p>
            <template v-else>
              <div
                v-for="cred in bioList"
                :key="cred.id"
                class="py-3 flex items-center justify-between gap-3"
              >
                <div class="min-w-0">
                  <p class="text-sm font-medium text-ink-primary truncate">
                    {{ cred.label }}
                  </p>
                  <p class="text-[11px] font-numeric text-ink-muted">
                    {{
                      t('bio.createdAt', {
                        date: formatTimestamp(cred.createdAt, language),
                      })
                    }}
                  </p>
                  <p v-if="cred.lastUsedAt" class="text-[11px] font-numeric text-ink-secondary">
                    {{
                      t('bio.lastUsedAt', {
                        date: formatTimestamp(cred.lastUsedAt, language),
                      })
                    }}
                  </p>
                </div>
                <button
                  type="button"
                  :disabled="bioBusy"
                  :aria-label="t('common.remove')"
                  class="h-8 px-2.5 rounded-md border border-border-hairline bg-surface-card text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] hover:border-[var(--status-danger-border)] inline-flex items-center gap-1 text-xs font-medium shrink-0 transition-colors"
                  @click="void handleRemoveBiometry(cred.id)"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </template>
          </div>
        </div>

        <div class="px-5 py-3 bg-surface-subtle border-t border-border-hairline flex justify-end">
          <button
            type="button"
            :disabled="bioBusy"
            class="h-9 px-4 rounded-lg border border-border-strong bg-surface-card text-xs font-medium text-ink-secondary hover:bg-surface-subtle"
            @click="bioTargetUser = null"
          >
            {{ t('common.close') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
