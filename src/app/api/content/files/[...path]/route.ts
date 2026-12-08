// GET /api/content/files/{ID}/v{n}/… → a Content Library file (F32, D-069), for signed-in users
// only: thumbnails, deck PDF/PPTX and package files. HTML is served sandboxed (its own origin,
// no access to Sales Hub). ?download=1 saves the file instead of opening it.
import { getViewer } from "@/lib/session";
import { can } from "@/lib/permissions";
import { fileStore } from "@/lib/storage";
import { contentTypeOf } from "@/server/content/package";

const PATH = /^(TUT|DEMO|DECK)-\d{3,6}\/v\d{1,4}\/[A-Za-z0-9._\-/ ()]+$/;

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const viewer = await getViewer();
  if (!viewer) return new Response("Please log in.", { status: 401 });
  if (!viewer.active || viewer.mustChangePassword || !can(viewer, "content.view")) {
    return new Response("Not allowed", { status: 403 });
  }
  const path = (await params).path.map(decodeURIComponent).join("/");
  if (!PATH.test(path) || path.split("/").some((p) => p === ".." || p === ".")) {
    return new Response("Not found", { status: 404 });
  }
  const data = await (await fileStore()).get(`content/${path}`);
  if (!data) return new Response("Not found", { status: 404 });
  const type = contentTypeOf(path);
  const download = new URL(request.url).searchParams.has("download");
  const name = encodeURIComponent(path.split("/").pop() ?? "file");
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Content-Length": String(data.length),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  };
  // Package screens and SVGs may hold scripts: a sandbox keeps them away from Sales Hub.
  if (type.startsWith("text/html") || type === "image/svg+xml") {
    headers["Content-Security-Policy"] = "sandbox allow-scripts; frame-ancestors 'self'";
  }
  return new Response(new Uint8Array(data), { headers });
}
