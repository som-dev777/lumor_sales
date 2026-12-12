// Words and small helpers for the Content Library screens (F32).
import { DEFAULT_FORM, FORM_FIELD_LABELS, formConfigOf, type FormConfig } from "@/lib/content-form";
import {
  FORM_FIELDS,
  type ContentMode,
  type ContentStatus,
  type ContentType,
  type FormFieldState,
  type UpdateRequestStatus,
  type YtPlaylistStatus,
  type YtVideoStatus,
} from "@/lib/db/enums";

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
export function describeForm(c: Partial<FormConfig> | null | undefined) {
  const full = formConfigOf(c) ?? DEFAULT_FORM;
  return FORM_FIELDS.map(
    (f) => `${FORM_FIELD_LABELS[f]}: ${FORM_STATE_LABEL[full[f]].toLowerCase()}`,
  ).join(" · ");
}

/** A link's last day (India time) from its expiry moment (the midnight after that day). */
export const lastDayOf = (expiresAt: Date) => new Date(expiresAt.getTime() - 1);

/** The answer to "What would you like to do next?" (PRD §6.5 Q5). */
export const NEXT_STEP_TEXT: Record<"call" | "trial" | "exploring", string> = {
  call: "Book a call",
  trial: "Run my first study free",
  exploring: "Just exploring for now",
};

// ---- Phase 5 (D-076): YouTube and update requests ----
type Tone = "neutral" | "primary" | "success" | "danger" | "warning";

export const VIDEO_STATUS_LABEL: Record<YtVideoStatus, string> = {
  planned: "Planned",
  scripted: "Scripted",
  recorded: "Recorded",
  uploaded: "Uploaded",
  published: "Published",
};
export const VIDEO_STATUS_TONE: Record<YtVideoStatus, Tone> = {
  planned: "neutral",
  scripted: "warning",
  recorded: "warning",
  uploaded: "primary",
  published: "success",
};
export const PLAYLIST_STATUS_LABEL: Record<YtPlaylistStatus, string> = {
  planned: "Planned",
  live: "Live",
};
export const REQUEST_STATUS_LABEL: Record<UpdateRequestStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};
export const REQUEST_STATUS_TONE: Record<UpdateRequestStatus, Tone> = {
  open: "warning",
  in_progress: "primary",
  done: "success",
  dismissed: "neutral",
};

/** The signed-in address of a stored request screenshot (content/requests/… → files route). */
export const requestFileUrl = (path: string) =>
  `/api/content/files/${path.replace(/^content\//, "")}`;
