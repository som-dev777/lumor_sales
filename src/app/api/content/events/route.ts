// POST /api/content/events (F32 phase 3, PRD §7, D-072): what a viewer does on a share link, in
// small batches (fetch every 15 s, sendBeacon when the page is hidden). Public: the link is the
// key. Checked for size, robots, rate and an active link; signed-in visits are marked internal.
import { getDb } from "@/lib/db/client";
import { getViewer } from "@/lib/session";
import { MAX_BATCH_BYTES, recordBatch } from "@/server/content/tracking";

function addressOf(request: Request): string {
  const h = request.headers;
  return (
    h.get("x-nf-client-connection-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h.get("x-real-ip") ??
    "unknown"
  );
}

export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BATCH_BYTES) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BATCH_BYTES) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  const signedIn = Boolean(await getViewer().catch(() => null));
  const result = await recordBatch(getDb(), body, {
    userAgent: request.headers.get("user-agent"),
    address: addressOf(request),
    signedIn,
    referrer: request.headers.get("referer"),
  });
  return new Response(null, {
    status: result.status,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
