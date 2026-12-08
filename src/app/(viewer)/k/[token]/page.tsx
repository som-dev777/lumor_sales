import type { Metadata } from "next";
import { Suspense } from "react";
import { ViewerLoading } from "@/components/viewer/ViewerMessage";
import { ViewerPage } from "@/components/viewer/ViewerPage";

// F32 phase 2: the public deck viewer (no sign-in, never indexed).
export const metadata: Metadata = {
  title: { absolute: "Lumor" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page({ params, searchParams }: PageProps<"/k/[token]">) {
  return (
    <Suspense fallback={<ViewerLoading />}>
      <ViewerPage params={params} searchParams={searchParams} route="k" />
    </Suspense>
  );
}
