"use client";

// Reports what a viewer does on a share link (F32 phase 3, PRD §7.1–7.2, D-072). Events are
// queued and sent to /api/content/events every 15 seconds while the tab is visible (with a
// heartbeat for active time), right away for the ones that matter, and with sendBeacon when the
// page is hidden or closed. Previews ("p.…" links) send nothing. The server decides whether a
// visit is internal; the page never claims it.
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import type { ContentEventType } from "@/lib/db/enums";

const ENDPOINT = "/api/content/events";
const VIEWER_KEY = "lumor-viewer";
const BEAT_MS = 15_000;
const OPEN_AFTER_MS = 2_000;
const URGENT: ContentEventType[] = ["open", "form_submit", "end_submit", "complete", "download"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Track = (type: ContentEventType, data?: Record<string, unknown>) => void;

const TrackContext = createContext<Track>(() => {});

/** Sends an event from anywhere inside the viewer (a no-op outside a tracked link). */
export const useTrack = () => useContext(TrackContext);

/** This browser's viewer id: local storage first, then the cookie; made once. */
function viewerId(): string {
  let id: string | null = null;
  try {
    id = localStorage.getItem(VIEWER_KEY);
  } catch {
    // Private mode or storage switched off: the cookie still works.
  }
  if (!id || !UUID.test(id)) {
    id = document.cookie.match(/(?:^|; )lv=([^;]+)/)?.[1] ?? null;
  }
  if (!id || !UUID.test(id)) id = crypto.randomUUID();
  try {
    localStorage.setItem(VIEWER_KEY, id);
  } catch {
    // See above.
  }
  document.cookie = `lv=${id}; path=/; max-age=${60 * 60 * 24 * 730}; SameSite=Lax${
    location.protocol === "https:" ? "; Secure" : ""
  }`;
  return id;
}

export function TrackerProvider({
  token,
  preview,
  enabled,
  children,
}: {
  token: string;
  preview: string | null;
  enabled: boolean;
  children: ReactNode;
}) {
  const queue = useRef<{ type: ContentEventType; data?: Record<string, unknown> }[]>([]);
  const opened = useRef(false);
  const flushRef = useRef<(beacon: boolean) => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    const viewer = viewerId();
    const flush = (beacon: boolean) => {
      // Nothing leaves the page before the open: a bounce under 2 seconds leaves no trace.
      if (!opened.current) return;
      while (queue.current.length) {
        const events = queue.current.splice(0, 50);
        const body = JSON.stringify({ token, viewer, pv: preview, events });
        if (beacon && navigator.sendBeacon) {
          navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
        } else {
          void fetch(ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
            credentials: "same-origin",
          }).catch(() => {});
        }
      }
    };
    flushRef.current = flush;

    // An open: the page was on screen (tab visible) for 2 seconds.
    let visibleMs = 0;
    let last = Date.now();
    const watch = window.setInterval(() => {
      const now = Date.now();
      if (document.visibilityState === "visible") visibleMs += now - last;
      last = now;
      if (!opened.current && visibleMs >= OPEN_AFTER_MS) {
        opened.current = true;
        queue.current.unshift({ type: "open" });
        flush(false);
      }
    }, 250);
    const beat = window.setInterval(() => {
      if (!opened.current || document.visibilityState !== "visible") return;
      queue.current.push({ type: "heartbeat" });
      flush(false);
    }, BEAT_MS);
    const hidden = () => {
      if (document.visibilityState === "hidden") flush(true);
    };
    const leave = () => flush(true);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearInterval(watch);
      window.clearInterval(beat);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      flush(true);
    };
  }, [enabled, token, preview]);

  const track = useMemo<Track>(
    () =>
      enabled
        ? (type, data) => {
            queue.current.push({ type, ...(data ? { data } : {}) });
            if (URGENT.includes(type)) flushRef.current(false);
          }
        : () => {},
    [enabled],
  );

  return <TrackContext.Provider value={track}>{children}</TrackContext.Provider>;
}
