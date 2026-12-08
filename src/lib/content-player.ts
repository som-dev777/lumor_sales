// The demo player's rules (F32 phase 2, PRD §6.4–6.5), as plain functions so they can be tested
// without a browser: moving between steps, switching mode, placing the callout, the 44 px tap
// target, and the end screen's required questions.
import { COPY } from "./content-copy";

export type Mode = "guided" | "autoplay";
export type Rect = { x: number; y: number; w: number; h: number };
export type Placement = "top" | "bottom" | "left" | "right" | "center";

export type PlayerStep = {
  id: string;
  chapter: string;
  screen: string;
  screenState: string | null;
  hotspot: Rect | null;
  callout: { title: string; body: string; placement: Placement };
  advance: "hotspot" | "next";
  autoplayMs: number;
};

export type PlayerData = {
  canvas: { width: number; height: number };
  chapters: { id: string; title: string }[];
  /** Screen id → the URL of its HTML file. */
  screens: Record<string, string>;
  steps: PlayerStep[];
};

export const DEFAULT_AUTOPLAY_MS = 4500;

/** The address of one of a viewer link's files (served by /d/{token}/f/…). */
export const viewerFileUrl = (token: string, path: string) =>
  `/d/${token}/f/${path
    .split("/")
    .map((p) => encodeURIComponent(p))
    .join("/")}`;
export const MIN_TAP_PX = 44;

type RawManifest = {
  canvas?: { width: number; height: number };
  chapters: { id: string; title: string }[];
  screens: { id: string; src: string }[];
  steps: {
    id: string;
    chapter: string;
    screen: string;
    screen_state?: string | null;
    hotspot?: Rect | null;
    callout: { title: string; body: string; placement?: string };
    advance: "hotspot" | "next";
    autoplay_ms?: number;
  }[];
};

const PLACEMENTS: Placement[] = ["top", "bottom", "left", "right", "center"];

/** A checked manifest → what the player needs; `fileUrl` turns a package path into a URL. */
export function playerDataOf(manifest: RawManifest, fileUrl: (path: string) => string): PlayerData {
  return {
    canvas: manifest.canvas ?? { width: 1440, height: 810 },
    chapters: manifest.chapters,
    screens: Object.fromEntries(
      manifest.screens.map((s) => [s.id, fileUrl(s.src.replace(/^\.\//, ""))]),
    ),
    steps: manifest.steps.map((s) => {
      const p = s.callout.placement as Placement | undefined;
      return {
        id: s.id,
        chapter: s.chapter,
        screen: s.screen,
        screenState: s.screen_state ?? null,
        hotspot: s.hotspot ?? null,
        callout: {
          title: s.callout.title,
          body: s.callout.body,
          placement: !s.hotspot ? "center" : p && PLACEMENTS.includes(p) ? p : "bottom",
        },
        advance: s.advance,
        autoplayMs: s.autoplay_ms ?? DEFAULT_AUTOPLAY_MS,
      };
    }),
  };
}

/** {N} on the welcome screen: the manifest's minutes, the asset's, else 1 per 4 steps. */
export function estimateMinutes(
  manifestMinutes: number | null | undefined,
  assetMinutes: number | null | undefined,
  stepCount: number,
): number {
  const n = manifestMinutes ?? assetMinutes ?? Math.ceil(stepCount / 4);
  return Math.max(1, Math.round(n));
}

// ---- Moving through the steps ----

export type PlayerState = {
  index: number;
  mode: Mode;
  /** Autoplay is running (only meaningful in Autoplay). */
  playing: boolean;
  /** Past the last step: the end screen shows. */
  done: boolean;
};

export type PlayerAction =
  | { type: "next" }
  | { type: "back" }
  | { type: "tick" }
  | { type: "goto"; index: number }
  | { type: "chapter"; chapter: string }
  | { type: "mode"; mode: Mode }
  | { type: "play" }
  | { type: "pause" }
  | { type: "restart" };

export function startState(mode: Mode): PlayerState {
  return { index: 0, mode, playing: mode === "autoplay", done: false };
}

/**
 * One change to the player. Next/Back by the viewer pause Autoplay on that step; the Autoplay
 * timer ("tick") keeps it running; switching mode keeps the same step (PRD §6.4).
 */
export function playerReducer(
  steps: Pick<PlayerStep, "chapter">[],
  state: PlayerState,
  action: PlayerAction,
): PlayerState {
  const last = steps.length - 1;
  switch (action.type) {
    case "next":
      if (state.index >= last) return { ...state, done: true, playing: false };
      return { ...state, index: state.index + 1, playing: false };
    case "tick":
      if (state.mode !== "autoplay" || !state.playing || state.done) return state;
      if (state.index >= last) return { ...state, done: true, playing: false };
      return { ...state, index: state.index + 1 };
    case "back":
      return { ...state, index: Math.max(0, state.index - 1), playing: false, done: false };
    case "goto":
      return { ...state, index: Math.min(Math.max(0, action.index), last), done: false };
    case "chapter": {
      const i = steps.findIndex((s) => s.chapter === action.chapter);
      return i < 0 ? state : { ...state, index: i, done: false };
    }
    case "mode":
      return { ...state, mode: action.mode, playing: action.mode === "autoplay" };
    case "play":
      return state.mode === "autoplay" ? { ...state, playing: true } : state;
    case "pause":
      return { ...state, playing: false };
    case "restart":
      return startState(state.mode);
  }
}

/** The screens to keep loaded: this step's and the next 2 steps' (PRD §6.4). */
export function screensToLoad(steps: Pick<PlayerStep, "screen">[], index: number): string[] {
  const ids: string[] = [];
  for (const s of steps.slice(index, index + 3)) if (!ids.includes(s.screen)) ids.push(s.screen);
  return ids;
}

// ---- Geometry (frame pixels) ----

/** The hotspot, in frame pixels, grown to at least 44×44 around its centre on touch screens. */
export function tapTarget(r: Rect, touch: boolean): Rect {
  if (!touch) return r;
  const w = Math.max(r.w, MIN_TAP_PX);
  const h = Math.max(r.h, MIN_TAP_PX);
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h };
}

export const scaleRect = (r: Rect, s: number): Rect => ({
  x: r.x * s,
  y: r.y * s,
  w: r.w * s,
  h: r.h * s,
});

const GAP = 12;
const EDGE = 8;

/**
 * Where the callout card goes: on the preferred side of the hotspot, or the opposite side when
 * it wouldn't fit inside the frame, then the other two sides, then centred. Kept inside the frame.
 */
export function placeCallout(
  hot: Rect | null,
  box: { w: number; h: number },
  frame: { w: number; h: number },
  preferred: Placement,
): { placement: Placement; x: number; y: number } {
  const center = {
    placement: "center" as const,
    x: Math.max(EDGE, (frame.w - box.w) / 2),
    y: Math.max(EDGE, (frame.h - box.h) / 2),
  };
  if (!hot || preferred === "center") return center;
  const opposite: Record<Placement, Placement> = {
    top: "bottom",
    bottom: "top",
    left: "right",
    right: "left",
    center: "center",
  };
  const order: Placement[] = [preferred, opposite[preferred]];
  for (const p of ["bottom", "top", "right", "left"] as Placement[]) {
    if (!order.includes(p)) order.push(p);
  }
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), frame.w - box.w - EDGE);
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), frame.h - box.h - EDGE);
  for (const p of order) {
    if (p === "bottom" && hot.y + hot.h + GAP + box.h <= frame.h - EDGE) {
      return { placement: p, x: clampX(hot.x + hot.w / 2 - box.w / 2), y: hot.y + hot.h + GAP };
    }
    if (p === "top" && hot.y - GAP - box.h >= EDGE) {
      return { placement: p, x: clampX(hot.x + hot.w / 2 - box.w / 2), y: hot.y - GAP - box.h };
    }
    if (p === "right" && hot.x + hot.w + GAP + box.w <= frame.w - EDGE) {
      return { placement: p, x: hot.x + hot.w + GAP, y: clampY(hot.y + hot.h / 2 - box.h / 2) };
    }
    if (p === "left" && hot.x - GAP - box.w >= EDGE) {
      return { placement: p, x: hot.x - GAP - box.w, y: clampY(hot.y + hot.h / 2 - box.h / 2) };
    }
  }
  return center;
}

// ---- End screen (PRD §6.5) ----

export type NextChoice = "call" | "trial" | "exploring";
export const OTHER_TOOL = "Other";

export type EndAnswers = {
  rating: number | null;
  tool: string | null;
  toolOther: string;
  features: string[];
  otherTools: string[];
  otherText: string;
  next: NextChoice | null;
};

export const emptyAnswers = (): EndAnswers => ({
  rating: null,
  tool: null,
  toolOther: "",
  features: [],
  otherTools: [],
  otherText: "",
  next: null,
});

export type EndProblems = Partial<Record<"q1" | "q2" | "q2Other" | "q3", string>>;

/** Questions 1–3 are required, and "Which tool?" when question 2 is Other. */
export function checkEndAnswers(a: EndAnswers): EndProblems {
  const p: EndProblems = {};
  if (!a.rating || a.rating < 1 || a.rating > 5) p.q1 = COPY.end.needed.q1;
  if (!a.tool) p.q2 = COPY.end.needed.q2;
  else if (a.tool === OTHER_TOOL && !a.toolOther.trim()) p.q2Other = COPY.end.needed.q2Other;
  if (a.features.length === 0) p.q3 = COPY.end.needed.q3;
  return p;
}

/** Question 4's choices: the survey tools minus the one picked in question 2, then the others. */
export function otherToolChoices(
  tools: string[],
  others: string[],
  picked: string | null,
): string[] {
  const out: string[] = [];
  for (const t of [...tools, ...others]) {
    if (t !== picked && t !== OTHER_TOOL && !out.includes(t)) out.push(t);
  }
  return out;
}
