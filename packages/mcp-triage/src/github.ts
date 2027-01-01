import type { GitHubIssueSummary } from './triage.js';

export const DEFAULT_GITHUB_REPO = 'kamuitonin/mercadin';
export const DEFAULT_GITHUB_TIMEOUT_MS = 15_000;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MAX_LABEL_LENGTH = 200;

export interface GitHubClientOptions {
  repo?: string;
  token?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface RawGitHubIssue {
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  html_url: string;
  labels: Array<{ name?: string } | string>;
  user?: { login?: string } | null;
  created_at: string;
  pull_request?: unknown;
}

function normalizeRepo(repo?: string): string {
  const value = (repo ?? process.env.GITHUB_REPO ?? DEFAULT_GITHUB_REPO).trim();
  if (!GITHUB_REPO_PATTERN.test(value)) {
    throw new Error(`Invalid GITHUB_REPO format: "${value}". Expected "owner/repo".`);
  }
  return value;
}

function buildHeaders(token?: string | null): Record<string, string> {
  const resolved = (token ?? process.env.GITHUB_TOKEN ?? '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'mercadin-mcp-triage',
  };
  if (resolved) {
    headers.Authorization = `Bearer ${resolved}`;
  }
  return headers;
}

function toSummary(raw: RawGitHubIssue): GitHubIssueSummary {
  return {
    number: raw.number,
    title: raw.title,
    body: raw.body ?? '',
    state: raw.state,
    url: raw.html_url,
    labels: raw.labels
      .map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
      .filter((name) => name.length > 0),
    author: raw.user?.login ?? 'unknown',
    createdAt: raw.created_at,
  };
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const effectiveTimeout =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_GITHUB_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  try {
    return await fetchFn(url, {
      ...init,
      signal: init.signal ?? controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function listIssuesByLabel(
  options: GitHubClientOptions & { label?: string; state?: 'open' | 'closed' | 'all' } = {},
): Promise<GitHubIssueSummary[]> {
  const repo = normalizeRepo(options.repo);
  const label = (options.label ?? 'triage:pending').trim();
  if (label.length > MAX_LABEL_LENGTH) {
    throw new Error(`label exceeds maximum allowed length of ${MAX_LABEL_LENGTH} characters.`);
  }
  const state = options.state ?? 'open';
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  const url = new URL(`https://api.github.com/repos/${repo}/issues`);
  url.searchParams.set('state', state);
  if (label) {
    url.searchParams.set('labels', label);
  }
  url.searchParams.set('per_page', '30');

  const res = await fetchWithTimeout(
    fetchFn,
    url.toString(),
    {
      method: 'GET',
      headers: buildHeaders(options.token),
    },
    options.timeoutMs ?? DEFAULT_GITHUB_TIMEOUT_MS,
  );

  if (!res.ok) {
    throw new Error(`GitHub API returned HTTP ${res.status} while listing issues.`);
  }

  const data = (await res.json()) as RawGitHubIssue[];
  return data.filter((item) => !item.pull_request).map(toSummary);
}

export async function getIssue(
  issueNumber: number,
  options: GitHubClientOptions = {},
): Promise<GitHubIssueSummary> {
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error('issueNumber must be a positive integer.');
  }
  const repo = normalizeRepo(options.repo);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  const res = await fetchWithTimeout(
    fetchFn,
    `https://api.github.com/repos/${repo}/issues/${issueNumber}`,
    {
      method: 'GET',
      headers: buildHeaders(options.token),
    },
    options.timeoutMs ?? DEFAULT_GITHUB_TIMEOUT_MS,
  );

  if (!res.ok) {
    throw new Error(`GitHub API returned HTTP ${res.status} for issue #${issueNumber}.`);
  }

  const data = (await res.json()) as RawGitHubIssue;
  return toSummary(data);
}
