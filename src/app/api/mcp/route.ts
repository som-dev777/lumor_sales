// The MCP endpoint (F31, D-067). See src/server/mcp/http.ts.
import { getAuth } from "@/lib/auth";
import { getDb } from "@/lib/db/client";
import { mcpHttpHandler } from "@/server/mcp/http";

let handler: ((request: Request) => Promise<Response>) | null = null;

/** Built on first use (not at import), so building the app needs no database. */
function handle(request: Request): Promise<Response> {
  handler ??= mcpHttpHandler(getAuth(), getDb());
  return handler(request);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
