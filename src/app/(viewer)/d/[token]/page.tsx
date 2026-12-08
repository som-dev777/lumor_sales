import type { Metadata } from "next";
import { Suspense } from "react";
import { ViewerLoading } from "@/components/viewer/ViewerMessage";
import { ViewerPage } from "@/components/viewer/ViewerPage";

// F32 phase 2: the public tutorial / demo player (no sign-in, never indexed).
export const metadata: Metadata = {
  title: { absolute: "Lumor" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page({ params, searchParams }: PageProps<"/d/[token]">) {
  return (
    <Suspense fallback={<ViewerLoading />}>
      <ViewerPage params={params} searchParams={searchParams} route="d" />
    </Suspense>
  );
}
