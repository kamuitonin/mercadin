<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AuditLogEntry, AuditLogFilter, AuthUser } from '@mercadin/auth';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-vue-next';
import { useAuth } from '../../composables/useAuth';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { formatAuthError, getAuthText } from '../../lib/authI18n';
import {
  AUDIT_ACTION_OPTIONS,
  AUDIT_PAGE_SIZE,
  downloadCsvFile,
  formatTimestamp,
  getRoleBadgeClass,
  summarizeMetadata,
} from './helpers';

defineProps<{
  allUsers: AuthUser[];
}>();

const emit = defineEmits<{
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { authService, authEnabled, can } = useAuth();
const { language } = useStoreSettings();

const t = (key: string, vars?: Record<string, string | number>) =>
  getAuthText(language.value, key, vars);

const canViewAudit = computed(() => can('audit.view'));
const canExportAudit = computed(() => can('audit.export'));
const canManageUsers = computed(() => can('admin.users'));

const auditItems = ref<AuditLogEntry[]>([]);
const auditTotal = ref<number>(0);
const auditLoading = ref<boolean>(false);
const auditPage = ref<number>(0);
const auditSearch = ref<string>('');
const auditActorId = ref<string>('');
const auditAction = ref<string>('');
const auditFromDate = ref<string>('');
const auditToDate = ref<string>('');
const expandedAuditId = ref<string | null>(null);
const exportingCsv = ref<boolean>(false);

const totalPages = computed(() => Math.max(1, Math.ceil(auditTotal.value / AUDIT_PAGE_SIZE)));
const rangeStart = computed(() =>
  auditTotal.value === 0 ? 0 : auditPage.value * AUDIT_PAGE_SIZE + 1,
);
const rangeEnd = computed(() =>
  Math.min(auditTotal.value, (auditPage.value + 1) * AUDIT_PAGE_SIZE),
);

function buildAuditFilter(includePagination: boolean): AuditLogFilter {
  const filter: AuditLogFilter = {};
  if (auditSearch.value.trim()) filter.search = auditSearch.value.trim();
  if (auditActorId.value) filter.actorUserId = auditActorId.value;
  if (auditAction.value) filter.action = auditAction.value;
  if (auditFromDate.value) {
    filter.fromIso = new Date(`${auditFromDate.value}T00:00:00`).toISOString();
  }
  if (auditToDate.value) {
    filter.toIso = new Date(`${auditToDate.value}T23:59:59.999`).toISOString();
  }
  if (includePagination) {
    filter.limit = AUDIT_PAGE_SIZE;
    filter.offset = auditPage.value * AUDIT_PAGE_SIZE;
  }
  return filter;
}

async function loadAuditLogs() {
  if (!authService.value || !authEnabled.value || !canViewAudit.value) return;
  auditLoading.value = true;
  try {
    const res = await authService.value.listAuditLogs(buildAuditFilter(true));
    auditItems.value = res.items;
    auditTotal.value = res.total;
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  } finally {
    auditLoading.value = false;
  }
}

watch(
  [
    authService,
    authEnabled,
    canViewAudit,
    auditSearch,
    auditActorId,
    auditAction,
    auditFromDate,
    auditToDate,
    auditPage,
  ],
  () => {
    void loadAuditLogs();
  },
  { immediate: true },
);

function handleClearAuditFilters() {
  auditSearch.value = '';
  auditActorId.value = '';
  auditAction.value = '';
  auditFromDate.value = '';
  auditToDate.value = '';
  auditPage.value = 0;
}

async function handleExportAuditCsv() {
  if (!authService.value || !canExportAudit.value) return;
  exportingCsv.value = true;
  try {
    const csv = await authService.value.exportAuditLogsCsv(buildAuditFilter(false));
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`mercadin-audit-${stamp}.csv`, csv);
    emit('notify', t('audit.exportedToast'), 'success');
  } catch (err) {
    emit('notify', formatAuthError(language.value, err), 'error');
  } finally {
    exportingCsv.value = false;
  }
}
</script>

<template>
  <section class="rounded-lg border border-border-hairline bg-surface-card overflow-hidden">
    <div v-if="!canViewAudit" class="p-10 text-center">
      <Lock class="w-8 h-8 text-ink-muted mx-auto opacity-50" />
      <p class="text-sm text-ink-secondary mt-3">{{ t('audit.noPermission') }}</p>
    </div>

    <template v-else>
      <div class="px-5 py-4 border-b border-border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-bold text-ink-primary tracking-tight">
            {{ t('audit.heading') }}
          </h2>
          <p class="text-xs text-ink-secondary mt-0.5">{{ t('audit.subtitle') }}</p>
        </div>

        <div class="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            :disabled="auditLoading"
            class="h-9 px-3 rounded-lg border border-border-strong bg-surface-card text-xs font-semibold text-ink-secondary hover:bg-surface-subtle inline-flex items-center gap-1.5 transition-colors"
            @click="void loadAuditLogs()"
          >
            <RefreshCw class="w-3.5 h-3.5" :class="auditLoading ? 'animate-spin' : ''" />
            {{ t('common.refresh') }}
          </button>
          <button
            v-if="canExportAudit"
            type="button"
            :disabled="exportingCsv"
            class="h-9 px-3.5 rounded-lg bg-ink-primary text-[var(--surface-card)] text-xs font-semibold hover:opacity-90 disabled:opacity-40 inline-flex items-center gap-1.5 transition-opacity"
            @click="void handleExportAuditCsv()"
          >
            <Download class="w-3.5 h-3.5" />
            {{ exportingCsv ? t('audit.exporting') : t('audit.exportCsv') }}
          </button>
        </div>
      </div>

      <!-- Filters -->
      <div class="px-5 py-3.5 bg-surface-subtle border-b border-border-hairline grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_0.9fr_0.9fr_auto] gap-2.5 items-end">
        <div>
          <label
            for="audit-filter-search"
            class="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
          >
            {{ t('common.search') }}
          </label>
          <div class="relative">
            <Search class="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="audit-filter-search"
              v-model="auditSearch"
              type="text"
              :placeholder="t('audit.filter.search')"
              class="w-full h-9 pl-8 pr-2.5 rounded-md border border-border-strong bg-surface-card text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
              @input="auditPage = 0"
            />
          </div>
        </div>

        <div v-if="canManageUsers">
          <label
            for="audit-filter-user"
            class="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
          >
            {{ t('audit.filter.user') }}
          </label>
          <select
            id="audit-filter-user"
            v-model="auditActorId"
            class="w-full h-9 px-2.5 rounded-md border border-border-strong bg-surface-card text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="auditPage = 0"
          >
            <option value="">{{ t('common.all') }}</option>
            <option v-for="u in allUsers" :key="u.id" :value="u.id">
              {{ u.displayName }} (@{{ u.username }})
            </option>
          </select>
        </div>

        <div>
          <label
            for="audit-filter-action"
            class="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
          >
            {{ t('audit.filter.action') }}
          </label>
          <select
            id="audit-filter-action"
            v-model="auditAction"
            class="w-full h-9 px-2.5 rounded-md border border-border-strong bg-surface-card text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="auditPage = 0"
          >
            <option value="">{{ t('common.all') }}</option>
            <option v-for="action in AUDIT_ACTION_OPTIONS" :key="action" :value="action">
              {{ t(`action.${action}`) }}
            </option>
          </select>
        </div>

        <div>
          <label
            for="audit-filter-from"
            class="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
          >
            {{ t('audit.filter.from') }}
          </label>
          <input
            id="audit-filter-from"
            v-model="auditFromDate"
            type="date"
            class="w-full h-9 px-2.5 rounded-md border border-border-strong bg-surface-card font-numeric text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="auditPage = 0"
          />
        </div>

        <div>
          <label
            for="audit-filter-to"
            class="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
          >
            {{ t('audit.filter.to') }}
          </label>
          <input
            id="audit-filter-to"
            v-model="auditToDate"
            type="date"
            class="w-full h-9 px-2.5 rounded-md border border-border-strong bg-surface-card font-numeric text-xs text-ink-primary focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            @change="auditPage = 0"
          />
        </div>

        <button
          type="button"
          class="h-9 px-3 rounded-md border border-border-strong bg-surface-card text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors"
          @click="handleClearAuditFilters"
        >
          {{ t('common.clear') }}
        </button>
      </div>

      <!-- Audit Table -->
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-border-hairline bg-surface-subtle/60 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <th class="py-2.5 px-4">{{ t('audit.col.timestamp') }}</th>
              <th class="py-2.5 px-4">{{ t('audit.col.actor') }}</th>
              <th class="py-2.5 px-4">{{ t('audit.col.authorizer') }}</th>
              <th class="py-2.5 px-4">{{ t('audit.col.action') }}</th>
              <th class="py-2.5 px-4">{{ t('audit.col.entity') }}</th>
              <th class="py-2.5 px-4">{{ t('audit.col.details') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-hairline text-xs">
            <tr v-if="auditLoading && auditItems.length === 0">
              <td colspan="6" class="py-10 text-center text-ink-muted">
                {{ t('common.loading') }}
              </td>
            </tr>
            <tr v-else-if="auditItems.length === 0">
              <td colspan="6" class="py-10 text-center text-ink-muted">
                <FileText class="w-6 h-6 text-ink-muted opacity-40 mx-auto mb-2" />
                {{ t('audit.empty') }}
              </td>
            </tr>
            <template v-else>
              <tr
                v-for="entry in auditItems"
                :key="entry.id"
                class="align-top hover:bg-surface-subtle/40 transition-colors"
              >
                <td class="py-3 px-4 font-numeric text-ink-secondary whitespace-nowrap">
                  {{ formatTimestamp(entry.createdAt, language) }}
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <div v-if="entry.actorUsername" class="flex items-center gap-1.5">
                    <span class="font-mono font-medium text-ink-primary">
                      @{{ entry.actorUsername }}
                    </span>
                    <span
                      v-if="entry.actorRole"
                      class="text-[10px] font-semibold px-1.5 py-0.5 rounded border leading-none"
                      :class="getRoleBadgeClass(entry.actorRole)"
                    >
                      {{ t(`role.${entry.actorRole}`) }}
                    </span>
                  </div>
                  <span v-else class="text-ink-muted">{{ t('common.none') }}</span>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <div v-if="entry.authorizerUsername" class="inline-flex items-center gap-1.5">
                    <span class="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)] leading-none">
                      {{ t('audit.overrideBadge') }}
                    </span>
                    <span class="font-mono font-medium text-ink-primary">
                      @{{ entry.authorizerUsername }}
                    </span>
                  </div>
                  <span v-else class="text-ink-muted">{{ t('common.none') }}</span>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <p
                    class="font-semibold"
                    :class="
                      entry.action.includes('failed')
                        ? 'text-[var(--status-danger-fg)]'
                        : 'text-ink-primary'
                    "
                  >
                    {{ t(`action.${entry.action}`) }}
                  </p>
                  <p class="font-mono text-[10px] text-ink-muted mt-0.5">
                    {{ entry.action }}
                  </p>
                </td>
                <td class="py-3 px-4 whitespace-nowrap">
                  <div v-if="entry.entityType">
                    <p class="text-ink-secondary font-medium">
                      {{ entry.entityType }}
                    </p>
                    <p v-if="entry.entityId" class="font-mono text-[10px] text-ink-muted">
                      {{ entry.entityId.slice(0, 12)
                      }}{{ entry.entityId.length > 12 ? '…' : '' }}
                    </p>
                  </div>
                  <span v-else class="text-ink-muted">{{ t('common.none') }}</span>
                </td>
                <td class="py-3 px-4 min-w-[200px] max-w-[340px]">
                  <div v-if="entry.metadataJson">
                    <p class="text-ink-secondary break-words font-mono text-[11px] leading-relaxed">
                      {{
                        expandedAuditId === entry.id
                          ? entry.metadataJson
                          : summarizeMetadata(entry.metadataJson)
                      }}
                    </p>
                    <button
                      type="button"
                      class="mt-1 text-[10px] font-semibold text-[var(--brand-accent-text)] hover:underline"
                      @click="
                        expandedAuditId = expandedAuditId === entry.id ? null : entry.id
                      "
                    >
                      {{
                        expandedAuditId === entry.id
                          ? t('audit.hideRaw')
                          : t('audit.viewRaw')
                      }}
                    </button>
                  </div>
                  <span v-else class="text-ink-muted">{{ t('common.none') }}</span>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <!-- Pagination -->
      <div class="px-5 py-3 border-t border-border-hairline bg-surface-subtle/60 flex items-center justify-between gap-3 text-xs">
        <span class="font-numeric text-ink-secondary">
          {{
            t('audit.showingRange', {
              from: rangeStart,
              to: rangeEnd,
              total: auditTotal,
            })
          }}
        </span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            :disabled="auditPage === 0 || auditLoading"
            class="h-8 px-2.5 rounded-md border border-border-strong bg-surface-card font-medium text-ink-secondary hover:bg-surface-subtle disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
            @click="auditPage = Math.max(0, auditPage - 1)"
          >
            <ChevronLeft class="w-3.5 h-3.5" />
            {{ t('audit.prevPage') }}
          </button>
          <span class="font-numeric text-ink-secondary px-1">
            {{ auditPage + 1 }} / {{ totalPages }}
          </span>
          <button
            type="button"
            :disabled="auditPage + 1 >= totalPages || auditLoading"
            class="h-8 px-2.5 rounded-md border border-border-strong bg-surface-card font-medium text-ink-secondary hover:bg-surface-subtle disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
            @click="auditPage = Math.min(totalPages - 1, auditPage + 1)"
          >
            {{ t('audit.nextPage') }}
            <ChevronRight class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </template>
  </section>
</template>
