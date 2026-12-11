// What a public viewer page (/d, /k) tells browsers and link previewers (LinkedIn, WhatsApp,
// Slack…), D-073. Never the app's own metadata: prospects see these cards.
import type { Metadata } from "next";
import type { ContentType } from "@/lib/db/enums";
import { viewerFileUrl } from "@/lib/content-player";
import { appUrl } from "@/lib/tokens";

export type ViewerMeta = { title: string; type: ContentType; hasThumbnail: boolean } | null;

export const VIEWER_SITE_NAME = "Lumor";
export const WALKTHROUGH_DESCRIPTION =
  "A short walkthrough of Lumor, the AI-native research platform.";
export const DECK_DESCRIPTION = "A deck from the Lumor team.";
export const INACTIVE_DESCRIPTION = "Lumor, the AI-native research platform.";
/** 1600×900, public (files with an extension skip the sign-in check). */
export const BRAND_IMAGE = "/lumor-share.png";

const IMAGE_SIZE = { width: 1600, height: 900 };

/** The page's metadata. `meta` null = a bad, switched-off or expired link: no asset details. */
export function viewerMetadata(meta: ViewerMeta, token: string): Metadata {
  const title = meta ? `${meta.title} · Lumor` : "Lumor";
  const description = !meta
    ? INACTIVE_DESCRIPTION
    : meta.type === "deck"
      ? DECK_DESCRIPTION
      : WALKTHROUGH_DESCRIPTION;
  const image = meta?.hasThumbnail ? viewerFileUrl(token, "thumbnail") : BRAND_IMAGE;
  const images = [{ url: image, ...IMAGE_SIZE, alt: title }];
  return {
    // Link previewers need full addresses for the image.
    metadataBase: new URL(appUrl()),
    title: { absolute: title },
    description,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    openGraph: {
      type: "website",
      siteName: VIEWER_SITE_NAME,
      title,
      description,
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
