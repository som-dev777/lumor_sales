// The server part of /d/{token} and /k/{token} (F32 phase 2): reads the link, sends a deck to /k
// and a demo to /d, and hands the page what it may show. Signed-in visits count as internal.
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/lib/db/client";
import { getViewer } from "@/lib/session";
import { readLinkPreview, viewerData } from "@/server/content/viewer";
import { ViewerApp } from "./ViewerApp";
import { ViewerMessage } from "./ViewerMessage";

export async function ViewerPage({
  params,
  searchParams,
  route,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  route: "d" | "k";
}) {
  // Read for every visit (the link's expiry is checked against the clock).
  await connection();
  const { token: raw } = await params;
  const token = decodeURIComponent(raw);
  const sp = await searchParams;
  const data = await viewerData(getDb(), token);
  if ("error" in data) return <ViewerMessage kind={data.error} />;
  const wanted = data.type === "deck" ? "k" : "d";
  if (wanted !== route) {
    const q = new URLSearchParams();
    if (typeof sp.pv === "string") q.set("pv", sp.pv);
    if (sp.record === "1") q.set("record", "1");
    redirect(`/${wanted}/${encodeURIComponent(token)}${q.size ? `?${q}` : ""}`);
  }
  // Internal (shown, never counted, D-072): a preview link, a link's own Preview (?pv=), or
  // anyone signed in to Sales Hub. The event endpoint checks the same again on its own.
  const pv = typeof sp.pv === "string" && readLinkPreview(token, sp.pv) ? sp.pv : null;
  const internal = data.internal || Boolean(pv) || Boolean(await getViewer());
  return (
    <ViewerApp data={{ ...data, internal, preview: pv }} record={internal && sp.record === "1"} />
  );
}
