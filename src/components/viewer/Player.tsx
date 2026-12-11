"use client";

// The tutorial / demo player (F32 phase 2, PRD §6.1 and §6.4). The package's screens are
// desktop pages shown in sandboxed iframes at the canvas size and scaled into a 16:9 frame. The
// hotspot, callout and Autoplay cursor sit on top. Sizes the browser measures are passed to the
// stylesheet as CSS variables on the frame (D-070).
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { COPY } from "@/lib/content-copy";
import {
  placeCallout,
  playerReducer,
  scaleRect,
  screensToLoad,
  startState,
  tapTarget,
  type Mode,
  type PlayerData,
} from "@/lib/content-player";
import { enterFullscreen, toggleFullscreen, useFullscreen, useMedia } from "./browser";
import { useTrack } from "./tracker";
import styles from "./viewer.module.scss";

type Props = {
  data: PlayerData;
  title: string;
  initialMode: Mode;
  /** Recording mode: only the frame, Autoplay, stops on the last step. */
  record: boolean;
  /** Show "Internal preview, not tracked" in the top bar. */
  internal: boolean;
  onDone: () => void;
};

const COMPACT_BELOW_PX = 560;
const IDLE_MS = 3000;
const LOAD_TIMEOUT_MS = 10_000;
const CURSOR_ARRIVES_MS = 1000;

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

function setVars(el: HTMLElement | null, vars: Record<string, string>) {
  if (!el) return;
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
}

const px = (n: number) => `${Math.round(n * 10) / 10}px`;

export function Player({ data, title, initialMode, record, internal, onDone }: Props) {
  const { steps, chapters, canvas } = data;
  const [state, dispatch] = useReducer(
    (s: ReturnType<typeof startState>, a: Parameters<typeof playerReducer>[2]) =>
      playerReducer(steps, s, a),
    record ? "autoplay" : initialMode,
    startState,
  );
  const finished = state.done && record;
  const index = state.done ? steps.length - 1 : state.index;
  const step = steps[index];

  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const [size, setSize] = useState({ w: 0, h: 0 });
  // The player's own width: decides where the callout goes (not the frame's, which shrinks when
  // the callout sits under it).
  const [playerWidth, setPlayerWidth] = useState(0);
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const [timedOut, setTimedOut] = useState<string | null>(null);
  const [reloads, setReloads] = useState<Record<string, number>>({});
  const [clicking, setClicking] = useState(false);
  const [askSideways, setAskSideways] = useState(false);
  const [idle, setIdle] = useState(false);
  const { active: fullscreen, supported: fsSupported } = useFullscreen();
  const touch = useMedia("(pointer: coarse)");
  const landscape = useMedia("(orientation: landscape)");
  const overlay = !record && (fullscreen || (touch && landscape));
  const sideways = askSideways && !landscape;
  const hideBars = overlay && idle;
  const failed = timedOut === step.screen && !loaded.has(step.screen);
  const compact = !record && playerWidth > 0 && playerWidth < COMPACT_BELOW_PX;
  const scale = size.w ? size.w / canvas.width : 0;

  // The end screen, once past the last step.
  useEffect(() => {
    if (state.done && !record) onDone();
  }, [state.done, record, onDone]);

  // What the viewer does, for a share link's counts (phase 3; a no-op for previews).
  const track = useTrack();
  const seen = useRef({ mode: state.mode, playing: state.playing, fullscreen });
  useEffect(() => {
    if (state.done) track("complete");
    else track("step_view", { index: state.index, id: steps[state.index]?.id });
  }, [state.index, state.done, steps, track]);
  useEffect(() => {
    const before = seen.current;
    if (state.mode !== before.mode) {
      track("mode_switch", { from: before.mode, to: state.mode, index: state.index });
    } else if (state.playing !== before.playing && !state.done) {
      track(state.playing ? "resume" : "pause", { index: state.index });
    }
    if (fullscreen !== before.fullscreen) track("fullscreen", { on: fullscreen });
    seen.current = { mode: state.mode, playing: state.playing, fullscreen };
  }, [state.mode, state.playing, state.done, state.index, fullscreen, track]);

  // The frame's size → the screens' scale.
  useLayoutEffect(() => {
    const el = frameRef.current;
    const root = rootRef.current;
    if (!el || !root) return;
    const measure = () => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      setPlayerWidth(root.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!scale) return;
    setVars(frameRef.current, {
      "--s": String(scale),
      "--cw": `${canvas.width}px`,
      "--ch": `${canvas.height}px`,
    });
  }, [scale, canvas.width, canvas.height]);

  // The hotspot, the callout and the cursor for this step.
  useLayoutEffect(() => {
    if (!scale) return;
    const hot = step.hotspot ? scaleRect(step.hotspot, scale) : null;
    const vars: Record<string, string> = {};
    if (hot) {
      const tap = tapTarget(hot, touch);
      Object.assign(vars, {
        "--hx": px(tap.x),
        "--hy": px(tap.y),
        "--hw": px(tap.w),
        "--hh": px(tap.h),
        "--cx": px(hot.x + hot.w / 2),
        "--cy": px(hot.y + hot.h / 2),
      });
    } else {
      Object.assign(vars, { "--cx": px(size.w / 2), "--cy": px(size.h / 2) });
    }
    const box = calloutRef.current;
    if (box && !compact) {
      const at = placeCallout(
        hot,
        { w: box.offsetWidth, h: box.offsetHeight },
        size,
        step.callout.placement,
      );
      Object.assign(vars, { "--ox": px(at.x), "--oy": px(at.y) });
    }
    setVars(frameRef.current, vars);
  }, [step, scale, size, touch, compact]);

  // Tell the screen which state to show (PRD §5 screen_state).
  const sendState = useCallback(
    (screenId: string) => {
      if (screenId !== step.screen) return;
      frames.current
        .get(screenId)
        ?.contentWindow?.postMessage({ type: "lumor-demo:state", value: step.screenState }, "*");
    },
    [step],
  );
  useEffect(() => {
    if (loaded.has(step.screen)) sendState(step.screen);
  }, [step, loaded, sendState]);

  // A screen that doesn't load in 10 s → Try again (never a blank page).
  useEffect(() => {
    if (loaded.has(step.screen)) return;
    const t = setTimeout(() => setTimedOut(step.screen), LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [step.screen, loaded, reloads]);

  // Autoplay: the cursor glides over, "clicks", then the next step after autoplay_ms.
  useEffect(() => {
    if (state.mode !== "autoplay" || !state.playing || state.done) return;
    const timers = [
      setTimeout(() => setClicking(true), CURSOR_ARRIVES_MS),
      setTimeout(() => setClicking(false), CURSOR_ARRIVES_MS + 450),
      setTimeout(() => dispatch({ type: "tick" }), step.autoplayMs),
    ];
    return () => timers.forEach(clearTimeout);
  }, [state.index, state.mode, state.playing, state.done, step.autoplayMs]);

  const rotate = useCallback(async () => {
    track("rotate");
    let turned = false;
    if (await enterFullscreen(rootRef.current)) {
      try {
        await (screen.orientation as LockableOrientation).lock?.("landscape");
        turned = true;
      } catch {
        // iPhone and most desktops can't lock the orientation.
      }
    }
    if (!turned) setAskSideways(true);
  }, [track]);

  // In overlay mode the bars hide after 3 s without a touch, click or mouse move.
  useEffect(() => {
    if (!overlay) return;
    const root = rootRef.current;
    let t = setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), IDLE_MS);
    };
    root?.addEventListener("pointermove", wake);
    root?.addEventListener("pointerdown", wake);
    root?.addEventListener("keydown", wake);
    return () => {
      clearTimeout(t);
      root?.removeEventListener("pointermove", wake);
      root?.removeEventListener("pointerdown", wake);
      root?.removeEventListener("keydown", wake);
    };
  }, [overlay]);

  // Keys: → or Space next, ← back, P play/pause, F fullscreen (Esc is the browser's).
  useEffect(() => {
    if (record) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight" || (e.key === " " && tag !== "BUTTON")) {
        e.preventDefault();
        dispatch({ type: "next" });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        dispatch({ type: "back" });
      } else if (e.key === "p" || e.key === "P") {
        dispatch({ type: state.playing ? "pause" : "play" });
      } else if (e.key === "f" || e.key === "F") {
        void toggleFullscreen(rootRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record, state.playing]);

  const mounted = [
    ...new Set([steps[Math.max(0, index - 1)].screen, ...screensToLoad(steps, index)]),
  ];
  const chapterTitle = chapters.find((c) => c.id === step.chapter)?.title ?? "";
  const autoplay = state.mode === "autoplay";
  const clickable = Boolean(step.hotspot) && (autoplay || step.advance === "hotspot");
  const isLast = index === steps.length - 1;

  const callout = finished ? null : (
    <div
      ref={calloutRef}
      className={compact ? styles.calloutBelow : styles.callout}
      aria-live="polite"
      data-testid="callout"
    >
      <span className={styles.calloutTitle}>{step.callout.title}</span>
      {step.callout.body && <span className={styles.calloutBody}>{step.callout.body}</span>}
      {!record && (
        <span className={styles.calloutFoot}>
          <span>{chapterTitle}</span>
          <button
            type="button"
            className={styles.smallNext}
            onClick={() => dispatch({ type: "next" })}
          >
            {isLast ? COPY.player.finish : COPY.player.next}
          </button>
        </span>
      )}
    </div>
  );

  const rootClass = [
    styles.player,
    overlay ? styles.overlay : "",
    hideBars ? styles.idle : "",
    record ? styles.record : "",
  ].join(" ");

  return (
    <div
      ref={rootRef}
      className={rootClass}
      data-step={index + 1}
      data-mode={state.mode}
      data-testid="player"
    >
      {!record && !overlay && (
        <header className={styles.topBar}>
          <span className={styles.playerTitle}>{title}</span>
          {internal && <span className={styles.pillInline}>{COPY.internalPill}</span>}
          {chapters.length > 1 && (
            <select
              className={styles.chapters}
              aria-label={COPY.player.chapters}
              value={step.chapter}
              onChange={(e) => {
                track("chapter_jump", { chapter: e.target.value });
                dispatch({ type: "chapter", chapter: e.target.value });
              }}
            >
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
          <span className={styles.progressBox}>
            <span>{COPY.player.step(index + 1, steps.length)}</span>
            <progress
              className={styles.progress}
              value={index + 1}
              max={steps.length}
              aria-label={COPY.player.step(index + 1, steps.length)}
            />
          </span>
        </header>
      )}

      <div className={styles.stage}>
        <div ref={frameRef} className={styles.frame} data-testid="frame">
          {mounted.map((id) => (
            <iframe
              key={`${id}-${reloads[id] ?? 0}`}
              ref={(el) => {
                if (el) frames.current.set(id, el);
                else frames.current.delete(id);
              }}
              src={data.screens[id]}
              title={id === step.screen ? `${title}: ${step.callout.title}` : id}
              sandbox="allow-scripts"
              tabIndex={-1}
              aria-hidden={id !== step.screen}
              className={`${styles.screen} ${id === step.screen ? "" : styles.screenOff}`}
              data-screen={id}
              onLoad={() => {
                setLoaded((s) => new Set(s).add(id));
                sendState(id);
              }}
            />
          ))}
          {failed && (
            <div className={styles.screenFailed} role="alert">
              <span>{COPY.player.screenFailed}</span>
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  setTimedOut(null);
                  setReloads((r) => ({ ...r, [step.screen]: (r[step.screen] ?? 0) + 1 }));
                }}
              >
                {COPY.player.retry}
              </button>
            </div>
          )}
          {step.hotspot && !finished && (
            <button
              key={step.id}
              type="button"
              className={[
                styles.hotspot,
                clickable ? "" : styles.hotspotStill,
                autoplay ? styles.hotspotHidden : "",
              ].join(" ")}
              aria-label={`${step.callout.title}: ${isLast ? COPY.player.finish : COPY.player.next}`}
              tabIndex={clickable ? 0 : -1}
              aria-hidden={!clickable}
              data-testid="hotspot"
              onClick={() => clickable && dispatch({ type: "next" })}
            />
          )}
          {autoplay && step.hotspot && !finished && (
            <span className={`${styles.cursor} ${clicking ? styles.clicking : ""}`} aria-hidden>
              <MousePointer2 />
            </span>
          )}
          {!compact && callout}
        </div>
        {sideways && (
          <div className={styles.sideways} role="dialog" aria-label={COPY.player.turnSideways}>
            <Smartphone />
            <p>{COPY.player.turnSideways}</p>
            <button type="button" className={styles.primary} onClick={() => setAskSideways(false)}>
              <X /> {COPY.player.dismiss}
            </button>
          </div>
        )}
      </div>

      {compact && callout}

      {!record && (
        <nav className={styles.controls} aria-label="Player controls">
          {overlay && (
            <span className={styles.overlayStep}>{COPY.player.step(index + 1, steps.length)}</span>
          )}
          <button
            type="button"
            className={styles.control}
            onClick={() => dispatch({ type: "back" })}
            disabled={index === 0}
            aria-label={COPY.player.back}
          >
            <ChevronLeft />
            <span className={styles.controlLabel}>{COPY.player.back}</span>
          </button>
          {autoplay && (
            <button
              type="button"
              className={styles.control}
              onClick={() => dispatch({ type: state.playing ? "pause" : "play" })}
              aria-label={state.playing ? COPY.player.pause : COPY.player.play}
            >
              {state.playing ? <Pause /> : <Play />}
            </button>
          )}
          <button
            type="button"
            className={`${styles.control} ${styles.controlPrimary}`}
            onClick={() => dispatch({ type: "next" })}
            aria-label={isLast ? COPY.player.finish : COPY.player.next}
          >
            <span className={styles.controlLabel}>
              {isLast ? COPY.player.finish : COPY.player.next}
            </span>
            <ChevronRight />
          </button>
          <button
            type="button"
            className={styles.control}
            onClick={() => dispatch({ type: "mode", mode: autoplay ? "guided" : "autoplay" })}
            aria-label={autoplay ? COPY.player.toGuided : COPY.player.toAutoplay}
          >
            <Wand2 />
            <span className={styles.controlLabel}>
              {autoplay ? COPY.player.toGuided : COPY.player.toAutoplay}
            </span>
          </button>
          <button
            type="button"
            className={styles.control}
            onClick={() => {
              track("restart");
              dispatch({ type: "restart" });
            }}
            aria-label={COPY.player.restart}
          >
            <RotateCcw />
          </button>
          {touch && (
            <button
              type="button"
              className={styles.control}
              onClick={() => void rotate()}
              aria-label={COPY.player.rotate}
            >
              <Smartphone />
            </button>
          )}
          {fsSupported && (
            <button
              type="button"
              className={styles.control}
              onClick={() => void toggleFullscreen(rootRef.current)}
              aria-label={fullscreen ? COPY.player.exitFullscreen : COPY.player.fullscreen}
            >
              {fullscreen ? <Minimize /> : <Maximize />}
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
