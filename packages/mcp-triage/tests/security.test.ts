import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { getIssue, listIssuesByLabel } from '../src/github.js';
import { handleJsonRpcMessage, startStdioServer } from '../src/server.js';

describe('MCP server authentication and validation', () => {
  it('enforces shared secret when authToken is configured', async () => {
    const missing = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      {},
      'top-secret-token',
    );
    expect(missing?.error?.code).toBe(-32001);

    const wrong = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: { _meta: { authToken: 'wrong-token' } },
      },
      {},
      'top-secret-token',
    );
    expect(wrong?.error?.code).toBe(-32001);

    const ping = await handleJsonRpcMessage(
      { jsonrpc: '2.0', id: 3, method: 'ping' },
      {},
      'top-secret-token',
    );
    expect(ping?.result).toEqual({});

    const valid = await handleJsonRpcMessage(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/list',
        params: { _meta: { authToken: 'top-secret-token' } },
      },
      {},
      'top-secret-token',
    );
    expect(valid?.error).toBeUndefined();
    expect(valid?.result).toHaveProperty('tools');
  });

  it('rejects malformed JSON-RPC requests and arguments', async () => {
    const bad = await handleJsonRpcMessage({} as never);
    expect(bad?.error?.code).toBe(-32600);

    const badArgs = await handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'list_pending_issues', arguments: 'not-an-object' },
    });
    expect(badArgs?.error?.code).toBe(-32602);
  });
});

describe('stdio transport message size limit', () => {
  it('rejects oversized chunked messages without newlines and recovers for subsequent messages', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: string[] = [];
    output.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

    startStdioServer({ input, output, maxMessageBytes: 64 });

    // Send oversized message split across multiple chunks before newline
    input.write('{"jsonrpc":"2.0","id":1,"method":"ping","pad":"' + 'a'.repeat(40));
    input.write('b'.repeat(40));
    input.write('"}\n');

    // Follow up with a valid ping
    input.write('{"jsonrpc":"2.0","id":2,"method":"ping"}\n');
    input.end();

    await new Promise((resolve) => setTimeout(resolve, 25));

    const messages = chunks
      .join('')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { id: number | null; error?: { code: number }; result?: unknown });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.error?.code).toBe(-32600);
    expect(messages[1]?.id).toBe(2);
    expect(messages[1]?.result).toEqual({});
  });
});

describe('GitHub client timeout and bounds', () => {
  it('passes AbortSignal to fetchImpl and aborts on timeout', async () => {
    const slowFetch = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );

    await expect(
      getIssue(17, { fetchImpl: slowFetch, timeoutMs: 25 }),
    ).rejects.toThrow();

    expect(slowFetch).toHaveBeenCalledTimes(1);
    expect(slowFetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects excessively long labels in listIssuesByLabel', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(
      listIssuesByLabel({ label: 'a'.repeat(201), fetchImpl: fetchMock }),
    ).rejects.toThrow(/label exceeds maximum/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
