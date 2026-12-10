/**
 * Where the person approves what their AI app proposed over MCP (#62 etapp 6): the app opens Workflow AI with the proposals that wait
 * (features/ai/mcp-approvals.tsx). Its own small module so the page does not load the tool catalogue.
 */
export const MCP_APPROVAL_PARAM = "godkann";
export const MCP_APPROVAL_VALUE = "mcp";
export const MCP_APPROVAL_PATH = `/?${MCP_APPROVAL_PARAM}=${MCP_APPROVAL_VALUE}`;
