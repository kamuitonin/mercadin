import readline from 'node:readline';
import { getIssue, listIssuesByLabel, type GitHubClientOptions } from './github.js';
import {
  buildDelegationBrief,
  checkApprovalGate,
  evaluateIssue,
} from './triage.js';

export const MCP_SERVER_NAME = '@mercadin/mcp-triage';
export const MCP_SERVER_VERSION = '0.1.0';
export const MCP_PROTOCOL_VERSION = '2024-11-05';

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

export async function handleJsonRpcMessage(
  msg: JsonRpcRequest,
  clientDefaults: GitHubClientOptions = {},
): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;

  if (msg.method === 'notifications/initialized') {
    return null;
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

  if (msg.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (msg.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }

  if (msg.method === 'tools/call') {
    const params = msg.params ?? {};
    const toolName = String(params.name ?? '');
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
export function startStdioServer(): void {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        })}\n`,
      );
      return;
    }
    void handleJsonRpcMessage(parsed).then((response) => {
      if (response) {
        process.stdout.write(`${JSON.stringify(response)}\n`);
      }
    });
  });
}
