// Words and small helpers for the Content Library screens (F32).
import type { ContentMode, ContentStatus, ContentType, FormFieldState } from "@/lib/db/enums";

export const TYPE_LABEL: Record<ContentType, string> = {
  tutorial: "Tutorial",
  demo: "Demo",
  deck: "Deck",
};

/** The Library's tabs, in order, with the type each shows (YouTube: Phase 5). */
export const LIBRARY_TABS = [
  { key: "tutorials", label: "Tutorials", type: "tutorial" },
  { key: "demos", label: "Demos", type: "demo" },
  { key: "decks", label: "Decks", type: "deck" },
  { key: "youtube", label: "YouTube", type: null },
] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number]["key"];

export const STATUS_LABEL: Record<ContentStatus, string> = {
  draft: "Draft",
  ready: "Ready",
  retired: "Retired",
};

export const STATUS_TONE: Record<ContentStatus, "neutral" | "success" | "warning"> = {
  draft: "warning",
  ready: "success",
  retired: "neutral",
};

export const MODE_LABEL: Record<ContentMode, string> = {
  guided: "Guided",
  autoplay: "Autoplay",
};

export const FORM_STATE_LABEL: Record<FormFieldState, string> = {
  off: "Off",
  optional: "Optional",
  required: "Required",
};

/** "Standard" or "Made for Acme". */
export function scopeLabel(scope: string, companyName: string | null): string {
  return scope === "client" ? `Made for ${companyName ?? "a client"}` : "Standard";
}

/** The app's link to a stored file (content/DEMO-001/v1/… → /api/content/files/DEMO-001/v1/…). */
export function fileUrl(path: string, download = false): string {
  const rel = path
    .replace(/^content\//, "")
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return `/api/content/files/${rel}${download ? "?download=1" : ""}`;
}

/** "Name: required · Email: required · Company: optional". */
export function describeForm(c: {
  name: FormFieldState;
  email: FormFieldState;
  company: FormFieldState;
}) {
  return `Name: ${FORM_STATE_LABEL[c.name].toLowerCase()} · Email: ${FORM_STATE_LABEL[c.email].toLowerCase()} · Company: ${FORM_STATE_LABEL[c.company].toLowerCase()}`;
}
