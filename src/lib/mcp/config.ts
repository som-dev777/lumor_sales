// MCP connector settings shared by Better Auth (the authorisation server) and /api/mcp (the
// protected resource). F31, D-067.
import { appUrl } from "@/lib/tokens";

/** The protected resource identifier. Must be identical in mcp() and requireMcpAuth(). */
export function mcpResource(): string {
  return `${appUrl()}/api/mcp`;
}

/** Claude's OAuth return addresses (claude.ai and claude.com connectors). */
const CLAUDE_CALLBACKS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);

/**
 * Only Claude's return addresses, and localhost / 127.0.0.1 on any port (Claude Code, MCP
 * Inspector), may receive a sign-in code. Anything else is refused at registration and at
 * the authorize step.
 */
export function isAllowedRedirectUri(uri: string): boolean {
  if (CLAUDE_CALLBACKS.has(uri)) return true;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}
