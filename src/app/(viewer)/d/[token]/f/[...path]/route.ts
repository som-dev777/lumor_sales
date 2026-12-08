// GET /d/{token}/f/{path} → one file of a viewer link's version (F32 phase 2, D-070): package
// screens and images, deck.pdf, deck.pptx, thumbnail, logo. Public (the link is the key), but
// only that version's files. HTML and SVG run sandboxed: their own origin, no Sales Hub access.
import { getDb } from "@/lib/db/client";
import { fileStore } from "@/lib/storage";
import { contentTypeOf } from "@/server/content/package";
import { viewerFile } from "@/server/content/viewer";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; path: string[] }> },
) {
  const { token, path: parts } = await params;
  const path = parts.map(decodeURIComponent).join("/");
  const key = await viewerFile(getDb(), decodeURIComponent(token), path);
  if (!key) return new Response("Not found", { status: 404 });
  const data = await (await fileStore()).get(key);
  if (!data) return new Response("Not found", { status: 404 });
  const type = contentTypeOf(key);
  const download = new URL(request.url).searchParams.has("download");
  const name = encodeURIComponent(key.split("/").pop() ?? "file");
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Content-Length": String(data.length),
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
    // A version's files never change; the link can still be switched off (phase 3).
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  };
  if (type.startsWith("text/html") || type === "image/svg+xml") {
    headers["Content-Security-Policy"] = "sandbox allow-scripts; frame-ancestors 'self'";
  }
  return new Response(new Uint8Array(data), { headers });
}
