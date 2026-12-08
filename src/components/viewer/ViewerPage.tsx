// The server part of /d/{token} and /k/{token} (F32 phase 2): reads the link, sends a deck to /k
// and a demo to /d, and hands the page what it may show. Signed-in visits count as internal.
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/lib/db/client";
import { getViewer } from "@/lib/session";
import { viewerData } from "@/server/content/viewer";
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
    redirect(`/${wanted}/${encodeURIComponent(token)}${sp.record === "1" ? "?record=1" : ""}`);
  }
  const internal = data.internal || Boolean(await getViewer());
  return <ViewerApp data={{ ...data, internal }} record={internal && sp.record === "1"} />;
}
