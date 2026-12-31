import type { Permission, UserRole } from '@mercadin/auth';

export const AUTO_LOCK_OPTIONS = [0, 5, 10, 15, 30, 60] as const;

export const AUDIT_PAGE_SIZE = 50;

export const AUDIT_ACTION_OPTIONS: readonly string[] = [
  'auth.enabled',
  'auth.disabled',
  'auth.settings_updated',
  'auth.login',
  'auth.login_pin',
  'auth.login_biometric',
  'auth.login_failed',
  'auth.owner_recovered',
  'user.created',
  'user.updated',
  'user.biometric_added',
  'user.biometric_removed',
  'permissions.updated',
  'sale.created',
  'sale.voided',
  'cash.opened',
  'cash.movement_recorded',
  'cash.closed',
  'product.created',
  'product.updated',
  'product.deleted',
  'product.bulk_imported',
  'stock.entry_recorded',
  'stock.adjusted',
  'settings.updated',
];

export function getRoleBadgeClass(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'bg-ink-primary text-[var(--surface-card)] border-transparent';
    case 'manager':
      return 'bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border-[var(--brand-accent-border)]';
    case 'staff':
    default:
      return 'bg-surface-subtle text-ink-secondary border-border-hairline';
  }
}

export function getRoleBadgeDarkClass(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'bg-white/15 text-white border-white/20';
    case 'manager':
      return 'bg-brand-500/20 text-brand-200 border-brand-400/30';
    case 'staff':
    default:
      return 'bg-white/[0.06] text-stone-300 border-white/10';
  }
}

export function formatTimestamp(iso: string | null, language: 'pt' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(language === 'en' ? 'en-US' : 'pt-BR', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function summarizeMetadata(metadataJson: string | null): string {
  if (!metadataJson) return '';
  try {
    const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return metadataJson;
    return Object.entries(parsed)
      .slice(0, 4)
      .map(([k, v]) => {
        if (Array.isArray(v)) return `${k}: ${v.join(', ')}`;
        if (typeof v === 'object' && v !== null) return `${k}: {...}`;
        return `${k}: ${String(v)}`;
      })
      .join(' · ');
  } catch {
    return metadataJson;
  }
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function arraysEqualAsSets(a: Permission[], b: Permission[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}
