// Better Auth's OAuth endpoints for the MCP connector (F31, D-067), behind an allowlist.
import { getAuth } from "@/lib/auth";
import { oauthGate } from "@/server/mcp/oauth-gate";

async function handle(request: Request): Promise<Response> {
  const refused = await oauthGate(request);
  if (refused) return refused;
  return getAuth().handler(request);
}

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
