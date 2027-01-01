import { timingSafeEqual } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { getIssue, listIssuesByLabel, type GitHubClientOptions } from './github.js';
import {
  buildDelegationBrief,
  checkApprovalGate,
  evaluateIssue,
} from './triage.js';

export const MCP_SERVER_NAME = '@mercadin/mcp-triage';
export const MCP_SERVER_VERSION = '0.1.0';
export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MAX_MESSAGE_BYTES = 1024 * 1024; // 1 MiB

export interface StdioServerOptions extends GitHubClientOptions {
  /** Optional shared secret. When set (or via MCP_TRIAGE_AUTH_TOKEN env), requests must provide matching params._meta.authToken or params.authToken. */
  authToken?: string;
  input?: Readable;
  output?: Writable;
  maxMessageBytes?: number;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

const TOOLS = [
  {
    name: 'list_pending_issues',
    description:
      'List open GitHub issues awaiting triage (default label: "triage:pending"). Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'GitHub label filter (default: triage:pending)' },
        repo: { type: 'string', description: 'Optional owner/repo override' },
      },
    },
  },
  {
    name: 'evaluate_issue',
    description:
      'Evaluate a GitHub issue with the deterministic Mercadin triage rubric and return a structured markdown report.',
    inputSchema: {
      type: 'object',
      required: ['issueNumber'],
      properties: {
        issueNumber: { type: 'integer', description: 'GitHub issue number' },
        repo: { type: 'string', description: 'Optional owner/repo override' },
      },
    },
  },
  {
    name: 'check_approval_gate',
    description:
      'Verify whether an issue is explicitly approved for agent delegation (label "approved-for-agents" or explicit maintainer confirmation).',
    inputSchema: {
      type: 'object',
      required: ['issueNumber'],
      properties: {
        issueNumber: { type: 'integer', description: 'GitHub issue number' },
        maintainerConfirmed: {
          type: 'boolean',
          description: 'True only after explicit confirmation by the maintainer in Antigravity',
        },
        repo: { type: 'string', description: 'Optional owner/repo override' },
      },
    },
  },
  {
    name: 'build_delegation_brief',
    description:
      'Build a safe, scoped delegation brief for an approved issue. Blocked unless the approval gate passes.',
    inputSchema: {
      type: 'object',
      required: ['issueNumber'],
      properties: {
        issueNumber: { type: 'integer', description: 'GitHub issue number' },
        maintainerConfirmed: {
          type: 'boolean',
          description: 'True only after explicit confirmation by the maintainer in Antigravity',
        },
        repo: { type: 'string', description: 'Optional owner/repo override' },
      },
    },
  },
];

function toolJsonResult(payload: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

function constantTimeTokenMatch(expected: string, candidate: unknown): boolean {
  if (typeof candidate !== 'string') return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const candidateBuf = Buffer.from(candidate, 'utf8');
  if (expectedBuf.length !== candidateBuf.length) {
    // Perform dummy comparison to keep timing uniform.
    timingSafeEqual(expectedBuf, expectedBuf);
    return false;
  }
  return timingSafeEqual(expectedBuf, candidateBuf);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractAuthToken(msg: JsonRpcRequest): unknown {
  if (!isPlainObject(msg.params)) return undefined;
  if (isPlainObject(msg.params._meta) && 'authToken' in msg.params._meta) {
    return msg.params._meta.authToken;
  }
  return msg.params.authToken;
}

export async function handleJsonRpcMessage(
  msg: JsonRpcRequest,
  clientDefaults: GitHubClientOptions = {},
  authToken?: string,
): Promise<JsonRpcResponse | null> {
  if (!isPlainObject(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: isPlainObject(msg) && (typeof msg.id === 'string' || typeof msg.id === 'number') ? msg.id : null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const id = msg.id ?? null;

  if (msg.method === 'notifications/initialized') {
    return null;
  }

  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  const expectedToken = (authToken ?? process.env.MCP_TRIAGE_AUTH_TOKEN ?? '').trim();
  if (expectedToken && !constantTimeTokenMatch(expectedToken, extractAuthToken(msg))) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32001, message: 'Unauthorized' },
    };
  }

  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
      },
    };
  }

  if (msg.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (msg.method === 'tools/call') {
    if (msg.params !== undefined && !isPlainObject(msg.params)) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Invalid params' },
      };
    }
    const params = msg.params ?? {};
    const toolName = String(params.name ?? '');
    if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Invalid arguments' },
      };
    }
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    const repo = typeof args.repo === 'string' ? args.repo : clientDefaults.repo;
    const opts: GitHubClientOptions = { ...clientDefaults, repo };

    try {
      if (toolName === 'list_pending_issues') {
        const label = typeof args.label === 'string' ? args.label : 'triage:pending';
        const issues = await listIssuesByLabel({ ...opts, label });
        return { jsonrpc: '2.0', id, result: toolJsonResult({ count: issues.length, issues }) };
      }

      const issueNumber = Number(args.issueNumber);
      if (toolName === 'evaluate_issue') {
        const issue = await getIssue(issueNumber, opts);
        return { jsonrpc: '2.0', id, result: toolJsonResult(evaluateIssue(issue)) };
      }

      const maintainerConfirmed = args.maintainerConfirmed === true;
      if (toolName === 'check_approval_gate') {
        const issue = await getIssue(issueNumber, opts);
        return {
          jsonrpc: '2.0',
          id,
          result: toolJsonResult(checkApprovalGate(issue, { maintainerConfirmed })),
        };
      }

      if (toolName === 'build_delegation_brief') {
        const issue = await getIssue(issueNumber, opts);
        return {
          jsonrpc: '2.0',
          id,
          result: toolJsonResult(buildDelegationBrief(issue, { maintainerConfirmed })),
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: err instanceof Error ? err.message : 'Unexpected tool error',
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

// shortcut: minimal stdio JSON-RPC 2.0 MCP transport; swap for @modelcontextprotocol/sdk if resources/prompts/SSE are needed later.
export function startStdioServer(options: StdioServerOptions = {}): void {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const maxBytes = options.maxMessageBytes ?? MAX_MESSAGE_BYTES;
  const { authToken, input: _input, output: _output, maxMessageBytes: _max, ...clientDefaults } = options;

  let buffer = Buffer.alloc(0);
  let discardingOversizedLine = false;

  const emit = (payload: JsonRpcResponse): void => {
    output.write(`${JSON.stringify(payload)}\n`);
  };

  const processLine = (lineBuf: Buffer): void => {
    const trimmed = lineBuf.toString('utf8').trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      emit({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      });
      return;
    }
    void handleJsonRpcMessage(parsed, clientDefaults, authToken).then((response) => {
      if (response) {
        emit(response);
      }
    });
  };

  input.on('data', (chunk: Buffer | string) => {
    let data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');

    while (data.length > 0) {
      const nlIndex = data.indexOf(0x0a); // '\n'

      if (discardingOversizedLine) {
        if (nlIndex === -1) {
          return;
        }
        discardingOversizedLine = false;
        data = data.subarray(nlIndex + 1);
        continue;
      }

      if (nlIndex === -1) {
        if (buffer.length + data.length > maxBytes) {
          buffer = Buffer.alloc(0);
          discardingOversizedLine = true;
          emit({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: `Message exceeds maximum allowed size of ${maxBytes} bytes` },
          });
          return;
        }
        buffer = buffer.length === 0 ? Buffer.from(data) : Buffer.concat([buffer, data]);
        return;
      }

      const segment = data.subarray(0, nlIndex);
      data = data.subarray(nlIndex + 1);

      if (buffer.length + segment.length > maxBytes) {
        buffer = Buffer.alloc(0);
        emit({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: `Message exceeds maximum allowed size of ${maxBytes} bytes` },
        });
        continue;
      }

      const fullLine = buffer.length === 0 ? segment : Buffer.concat([buffer, segment]);
      buffer = Buffer.alloc(0);
      processLine(fullLine);
    }
  });

  input.on('end', () => {
    if (!discardingOversizedLine && buffer.length > 0) {
      const remaining = buffer;
      buffer = Buffer.alloc(0);
      processLine(remaining);
    }
  });
}
