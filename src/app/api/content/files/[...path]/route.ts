// GET /api/content/files/{ID}/v{n}/… → a Content Library file (F32, D-069), for signed-in users
// only: thumbnails, deck PDF/PPTX and package files. HTML is served sandboxed (its own origin,
// no access to Sales Hub). ?download=1 saves the file instead of opening it. Also company logos
// and update requests' screenshots.
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { company } from "@/lib/db/schema";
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
  // logo/{companyId}: a company's client logo (F32 phase 2).
  const logo = /^logo\/([0-9a-f-]{36})$/i.exec(path);
  if (logo) {
    const [co] = await getDb()
      .select({ key: company.logoPath })
      .from(company)
      .where(eq(company.id, logo[1]));
    const bytes = co?.key ? await (await fileStore()).get(co.key) : null;
    if (!co?.key || !bytes) return new Response("Not found", { status: 404 });
    const type = contentTypeOf(co.key);
    const headers: Record<string, string> = {
      "Content-Type": type,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    };
    if (type === "image/svg+xml")
      headers["Content-Security-Policy"] = "sandbox; default-src 'none'";
    return new Response(new Uint8Array(bytes), { headers });
  }
  // requests/{id}/{file}: an update request's screenshot (F32 phase 5, D-076). Images only.
  const shot = /^requests\/[0-9a-f-]{36}\/[A-Za-z0-9-]+\.(png|jpg|webp)$/i.exec(path);
  if (shot) {
    const bytes = await (await fileStore()).get(`content/${path}`);
    if (!bytes) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": contentTypeOf(path),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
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
