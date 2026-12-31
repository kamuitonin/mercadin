import { pathToFileURL } from 'node:url';
import { startStdioServer } from './server.js';

export {
  DEFAULT_GITHUB_REPO,
  getIssue,
  listIssuesByLabel,
  type GitHubClientOptions,
} from './github.js';

export {
  APPROVAL_LABEL,
  buildDelegationBrief,
  checkApprovalGate,
  evaluateIssue,
  type ApprovalGateResult,
  type DelegationBriefResult,
  type GitHubIssueSummary,
  type TriageAssessment,
  type TriageRecommendation,
} from './triage.js';

export {
  handleJsonRpcMessage,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  startStdioServer,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from './server.js';

const entryUrl = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === entryUrl) {
  startStdioServer();
}
