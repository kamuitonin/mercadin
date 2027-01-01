import { validateReleasesApiUrl } from './urlValidation';

export const UPDATE_OPT_IN_KEY = 'mercadin_update_check_enabled';
export const UPDATE_CACHE_KEY = 'mercadin_update_check_cache';
export const UPDATE_DISMISSED_KEY = 'mercadin_update_dismissed_version';
export const UPDATE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_RELEASES_API_URL =
  'https://api.github.com/repos/kamuitonin/mercadin/releases/latest';
export const DEFAULT_RELEASES_PAGE_URL =
  'https://github.com/kamuitonin/mercadin/releases';

export interface ReleaseInfo {
  tagName: string;
  version: string;
  name: string;
  releaseUrl: string;
  body: string;
  publishedAt: string | null;
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'offline';
  currentVersion: string;
  latest?: ReleaseInfo;
  fromCache?: boolean;
}

interface CachedReleasePayload {
  checkedAtMs: number;
  latest: ReleaseInfo;
}

export function getCurrentAppVersion(): string {
  try {
    return typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
      ? __APP_VERSION__.trim()
      : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

function parseSemverParts(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0]?.split('+')[0] ?? '';
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(cleaned);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(latestTag: string, currentVersion: string): boolean {
  const latest = parseSemverParts(latestTag);
  const current = parseSemverParts(currentVersion);
  if (!latest || !current) return false;
  for (let i = 0; i < 3; i += 1) {
    if (latest[i] > current[i]) return true;
    if (latest[i] < current[i]) return false;
  }
  return false;
}

export function isUpdateCheckEnabled(): boolean {
  try {
    return window.localStorage.getItem(UPDATE_OPT_IN_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setUpdateCheckEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(UPDATE_OPT_IN_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function getDismissedVersion(): string | null {
  try {
    return window.localStorage.getItem(UPDATE_DISMISSED_KEY);
  } catch {
    return null;
  }
}

export function dismissVersion(version: string): void {
  try {
    window.localStorage.setItem(UPDATE_DISMISSED_KEY, version.trim());
  } catch {
    // ignore storage errors
  }
}

function readCache(): CachedReleasePayload | null {
  try {
    const raw = window.localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedReleasePayload>;
    if (typeof parsed.checkedAtMs !== 'number' || !parsed.latest?.version) {
      return null;
    }
    return parsed as CachedReleasePayload;
  } catch {
    return null;
  }
}

function writeCache(payload: CachedReleasePayload): void {
  try {
    window.localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export async function checkForAppUpdate(options: {
  force?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  releasesApiUrl?: string;
} = {}): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentAppVersion();
  const nowMs = options.nowMs ?? Date.now();
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (!options.force) {
    const cached = readCache();
    if (cached && nowMs - cached.checkedAtMs < UPDATE_CACHE_TTL_MS) {
      return {
        status: isNewerVersion(cached.latest.version, currentVersion)
          ? 'update-available'
          : 'up-to-date',
        currentVersion,
        latest: cached.latest,
        fromCache: true,
      };
    }
  }

  const targetApiUrl = options.releasesApiUrl ?? DEFAULT_RELEASES_API_URL;
  const validatedApiUrl = validateReleasesApiUrl(targetApiUrl);
  if (!validatedApiUrl.ok || !validatedApiUrl.url) {
    return { status: 'offline', currentVersion };
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetchFn(validatedApiUrl.url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: 'offline', currentVersion };
    }
    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
    };
    const tagName = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    const version = tagName.replace(/^v/i, '');
    if (!version) {
      return { status: 'offline', currentVersion };
    }
    let releaseUrl = DEFAULT_RELEASES_PAGE_URL;
    if (typeof data.html_url === 'string' && data.html_url.trim()) {
      try {
        const parsedReleaseUrl = new URL(data.html_url.trim());
        if (
          parsedReleaseUrl.protocol === 'https:' &&
          parsedReleaseUrl.hostname.toLowerCase() === 'github.com' &&
          !parsedReleaseUrl.username &&
          !parsedReleaseUrl.password
        ) {
          releaseUrl = parsedReleaseUrl.toString();
        }
      } catch {
        // Fall back to default releases page URL
      }
    }
    const latest: ReleaseInfo = {
      tagName,
      version,
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : tagName,
      releaseUrl,
      body: typeof data.body === 'string' ? data.body.trim().slice(0, 1200) : '',
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
    };
    writeCache({ checkedAtMs: nowMs, latest });
    return {
      status: isNewerVersion(latest.version, currentVersion)
        ? 'update-available'
        : 'up-to-date',
      currentVersion,
      latest,
      fromCache: false,
    };
  } catch {
    return { status: 'offline', currentVersion };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function buildSafeUpdatePrompt(params: {
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  language: 'pt' | 'en';
}): string {
  if (params.language === 'en') {
    return [
      `Help me safely update my local Mercadin store from v${params.currentVersion} to v${params.latestVersion} (${params.releaseUrl}).`,
      '1. Before touching anything, help me back up my local data/SQLite database and check `git status` so nothing is lost.',
      '2. Fetch the latest release tag/branch cleanly without overwriting my local `.env` or data folder.',
      '3. Run `pnpm install` and `pnpm build` (and `pnpm typecheck` / `pnpm test` if needed).',
      '4. Start Mercadin and confirm my products, stock, and sales are still intact.',
    ].join('\n');
  }
  return [
    `Me ajude a atualizar o Mercadin com segurança da versão v${params.currentVersion} para v${params.latestVersion} (${params.releaseUrl}).`,
    '1. Antes de alterar qualquer arquivo, faça backup dos meus dados locais/SQLite e confira o `git status` para nada ser perdido.',
    '2. Baixe a nova versão sem sobrescrever meu arquivo `.env` nem a pasta de dados.',
    '3. Rode `pnpm install` e `pnpm build` (e `pnpm typecheck` / `pnpm test` se fizer sentido).',
    '4. Abra o Mercadin e me ajude a confirmar que meus produtos, estoque e vendas continuam intactos.',
  ].join('\n');
}
