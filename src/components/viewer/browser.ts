"use client";

// Browser facts the viewer follows (F32 phase 2): fullscreen and media queries, read with
// useSyncExternalStore so the server render (no browser) and the first client render agree.
import { useSyncExternalStore } from "react";

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = () => document as FsDocument;
export const fullscreenElement = () =>
  doc().fullscreenElement ?? doc().webkitFullscreenElement ?? null;

function onFullscreenChange(cb: () => void) {
  document.addEventListener("fullscreenchange", cb);
  document.addEventListener("webkitfullscreenchange", cb);
  return () => {
    document.removeEventListener("fullscreenchange", cb);
    document.removeEventListener("webkitfullscreenchange", cb);
  };
}

const never = () => () => undefined;

/** Whether something is fullscreen now, and whether this browser can do it at all (not iPhone). */
export function useFullscreen() {
  const active = useSyncExternalStore(
    onFullscreenChange,
    () => Boolean(fullscreenElement()),
    () => false,
  );
  const supported = useSyncExternalStore(
    never,
    () => Boolean(doc().fullscreenEnabled || doc().webkitFullscreenEnabled),
    () => false,
  );
  return { active, supported };
}

/** Makes `el` fullscreen; false when the browser won't. */
export async function enterFullscreen(el: HTMLElement | null): Promise<boolean> {
  const target = el as FsElement | null;
  const request = target?.requestFullscreen ?? target?.webkitRequestFullscreen;
  if (!target || !request) return false;
  try {
    await request.call(target);
    return true;
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  const d = doc();
  try {
    await (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d);
  } catch {
    // Already out of fullscreen.
  }
}

export async function toggleFullscreen(el: HTMLElement | null): Promise<void> {
  if (fullscreenElement()) await exitFullscreen();
  else await enterFullscreen(el);
}

/** A CSS media query, followed as it changes (false on the server). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
