// OAuth discovery for the MCP connector (F31): Better Auth answers it (RFC 8414 / RFC 9728).
import { getAuth } from "@/lib/auth";

export function GET(request: Request): Promise<Response> {
  return getAuth().handler(request);
}
