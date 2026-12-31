import { describe, expect, it } from 'vitest';
import {
  APPROVAL_LABEL,
  buildDelegationBrief,
  checkApprovalGate,
  evaluateIssue,
  handleJsonRpcMessage,
  type GitHubIssueSummary,
} from '../src/index.js';

const baseIssue: GitHubIssueSummary = {
  number: 17,
  title: 'Filtro por categoria no PDV',
  body: 'No caixa do mercadinho seria muito útil filtrar produtos por categoria para agilizar a venda de itens rápidos como bebidas e padaria, mantendo 100% offline no SQLite.',
  state: 'open',
  url: 'https://github.com/kamuitonin/mercadin/issues/17',
  labels: ['feature-request', 'triage:pending'],
  author: 'store-owner',
  createdAt: '2026-12-31T12:00:00Z',
};

describe('evaluateIssue', () => {
  it('scores a clear local-first POS request as approve-candidate', () => {
    const result = evaluateIssue(baseIssue);
    expect(result.clarityScore).toBe(3);
    expect(result.domainFitScore).toBeGreaterThanOrEqual(2);
    expect(result.cloudAgnostic).toBe(true);
    expect(result.recommendation).toBe('approve-candidate');
    expect(result.riskFlags).toContain('schema-migration');
    expect(result.markdownReport).toContain('Issue #17');
  });

  it('flags cloud lock-in proposals as out-of-scope', () => {
    const locked = evaluateIssue({
      ...baseIssue,
      title: 'Migrar tudo para somente AWS',
      body: 'Remover SQLite local e exigir backend somente AWS.',
    });
    expect(locked.cloudAgnostic).toBe(false);
    expect(locked.recommendation).toBe('out-of-scope');
  });

  it('marks very short issues as needs-info', () => {
    const short = evaluateIssue({ ...baseIssue, title: 'Melhorar tela', body: 'Arrumar.' });
    expect(short.recommendation).toBe('needs-info');
  });
});

describe('approval gate and delegation brief', () => {
  it('blocks delegation when neither label nor maintainer confirmation is present', () => {
    const gate = checkApprovalGate(baseIssue);
    expect(gate.approved).toBe(false);
    const brief = buildDelegationBrief(baseIssue);
    expect(brief.allowed).toBe(false);
    expect(brief.brief).toBeUndefined();
  });

  it('allows delegation with approved-for-agents label', () => {
    const approvedIssue = { ...baseIssue, labels: [...baseIssue.labels, APPROVAL_LABEL] };
    const brief = buildDelegationBrief(approvedIssue);
    expect(brief.allowed).toBe(true);
    expect(brief.gate.source).toBe('github-label');
    expect(brief.branchSuggestion).toBe('feat/issue-17');
    expect(brief.brief).toContain('UNTRUSTED user requirements');
  });

  it('allows delegation with explicit Antigravity confirmation', () => {
    const brief = buildDelegationBrief(baseIssue, { maintainerConfirmed: true });
    expect(brief.allowed).toBe(true);
    expect(brief.gate.source).toBe('antigravity-confirmation');
  });
});

describe('handleJsonRpcMessage', () => {
  it('handles initialize and tools/list', async () => {
    const init = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(init?.result).toMatchObject({ serverInfo: { name: '@mercadin/mcp-triage' } });

    const list = await handleJsonRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'list_pending_issues',
      'evaluate_issue',
      'check_approval_gate',
      'build_delegation_brief',
    ]);
  });

  it('executes check_approval_gate with mocked GitHub fetch', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          number: 17,
          title: baseIssue.title,
          body: baseIssue.body,
          state: 'open',
          html_url: baseIssue.url,
          labels: [{ name: 'triage:pending' }],
          user: { login: 'store-owner' },
          created_at: baseIssue.createdAt,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const res = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'check_approval_gate', arguments: { issueNumber: 17 } },
      },
      { repo: 'kamuitonin/mercadin', fetchImpl: mockFetch },
    );

    const text = (res?.result as { content: Array<{ text: string }> }).content[0]?.text ?? '{}';
    const payload = JSON.parse(text) as { approved: boolean };
    expect(payload.approved).toBe(false);
  });
});
