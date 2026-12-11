import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/lib/db/client";
import { viewerMetadata } from "@/lib/viewer-meta";
import { viewerMeta } from "@/server/content/viewer";
import { ViewerLoading } from "@/components/viewer/ViewerMessage";
import { ViewerPage } from "@/components/viewer/ViewerPage";

// F32 phase 2: the public tutorial / demo player (no sign-in, never indexed).
// Its own title, description and preview card, never the app's (D-073). The page itself is
// read for every visit, so reading the link here is allowed.
export async function generateMetadata({ params }: PageProps<"/d/[token]">): Promise<Metadata> {
  // Per visit: the link may expire or be switched off.
  await connection();
  const token = decodeURIComponent((await params).token);
  return viewerMetadata(await viewerMeta(getDb(), token), token);
}

export default function Page({ params, searchParams }: PageProps<"/d/[token]">) {
  return (
    <Suspense fallback={<ViewerLoading />}>
      <ViewerPage params={params} searchParams={searchParams} route="d" />
    </Suspense>
  );
}
