// The demo player's rules (F32 phase 2, PRD §6.4–6.5): steps, Autoplay, switching mode on the
// same step, chapters, preloading, callout placement, the 44 px tap target and the end screen.
import { describe, expect, it } from "vitest";
import {
  checkEndAnswers,
  emptyAnswers,
  estimateMinutes,
  OTHER_TOOL,
  otherToolChoices,
  placeCallout,
  playerDataOf,
  playerReducer,
  screensToLoad,
  startState,
  tapTarget,
  type PlayerState,
} from "./content-player";

const steps = [
  { chapter: "c1", screen: "s01" },
  { chapter: "c1", screen: "s01" },
  { chapter: "c2", screen: "s02" },
  { chapter: "c2", screen: "s03" },
  { chapter: "c2", screen: "s03" },
];
const run = (s: PlayerState, ...actions: Parameters<typeof playerReducer>[2][]) =>
  actions.reduce((acc, a) => playerReducer(steps, acc, a), s);

describe("moving through the steps", () => {
  it("Guided: Next and Back; past the last step the end screen shows", () => {
    let s = startState("guided");
    expect(s).toEqual({ index: 0, mode: "guided", playing: false, done: false });
    s = run(s, { type: "next" }, { type: "next" }, { type: "back" });
    expect(s.index).toBe(1);
    s = run(s, { type: "back" }, { type: "back" });
    expect(s.index).toBe(0);
    s = run(s, { type: "goto", index: 4 }, { type: "next" });
    expect(s.done).toBe(true);
    expect(run(s, { type: "back" })).toMatchObject({ index: 3, done: false });
  });

  it("Autoplay: the timer moves on and keeps playing; Next or Back by the viewer pauses", () => {
    let s = startState("autoplay");
    expect(s.playing).toBe(true);
    s = run(s, { type: "tick" }, { type: "tick" });
    expect(s).toMatchObject({ index: 2, playing: true });
    s = run(s, { type: "next" });
    expect(s).toMatchObject({ index: 3, playing: false });
    expect(run(s, { type: "tick" }).index).toBe(3);
    s = run(s, { type: "play" }, { type: "tick" }, { type: "tick" });
    expect(s).toMatchObject({ done: true, playing: false });
  });

  it("switching mode keeps the same step (no restart), both ways", () => {
    let s = run(startState("guided"), { type: "next" });
    s = run(s, { type: "mode", mode: "autoplay" });
    expect(s).toMatchObject({ index: 1, mode: "autoplay", playing: true });
    s = run(s, { type: "tick" }, { type: "mode", mode: "guided" });
    expect(s).toMatchObject({ index: 2, mode: "guided", playing: false });
    expect(run(s, { type: "tick" }).index).toBe(2);
    expect(run(s, { type: "play" }).playing).toBe(false);
  });

  it("a chapter jumps to its first step; Restart goes back to step 1 in the same mode", () => {
    let s = run(startState("autoplay"), { type: "chapter", chapter: "c2" });
    expect(s.index).toBe(2);
    expect(run(s, { type: "chapter", chapter: "nope" }).index).toBe(2);
    s = run(s, { type: "pause" }, { type: "restart" });
    expect(s).toEqual({ index: 0, mode: "autoplay", playing: true, done: false });
  });

  it("keeps this step's screen and the next 2 steps' screens loaded", () => {
    expect(screensToLoad(steps, 0)).toEqual(["s01", "s02"]);
    expect(screensToLoad(steps, 1)).toEqual(["s01", "s02", "s03"]);
    expect(screensToLoad(steps, 4)).toEqual(["s03"]);
  });
});

describe("the manifest for the player", () => {
  it("screen URLs, default autoplay time and placement; a step with no hotspot is centred", () => {
    const d = playerDataOf(
      {
        chapters: [{ id: "c1", title: "One" }],
        screens: [{ id: "s01", src: "./screens/s01.html" }],
        steps: [
          {
            id: "a",
            chapter: "c1",
            screen: "s01",
            hotspot: { x: 1, y: 2, w: 3, h: 4 },
            callout: { title: "T", body: "B" },
            advance: "hotspot",
          },
          {
            id: "b",
            chapter: "c1",
            screen: "s01",
            hotspot: null,
            callout: { title: "T", body: "B", placement: "top" },
            advance: "next",
            autoplay_ms: 2000,
          },
        ],
      },
      (p) => `/f/${p}`,
    );
    expect(d.canvas).toEqual({ width: 1440, height: 810 });
    expect(d.screens).toEqual({ s01: "/f/screens/s01.html" });
    expect(d.steps[0]).toMatchObject({ autoplayMs: 4500, callout: { placement: "bottom" } });
    expect(d.steps[1]).toMatchObject({ autoplayMs: 2000, callout: { placement: "center" } });
  });

  it("{N} minutes: the manifest's, else the asset's, else 1 per 4 steps (at least 1)", () => {
    expect(estimateMinutes(4, 9, 20)).toBe(4);
    expect(estimateMinutes(null, 9, 20)).toBe(9);
    expect(estimateMinutes(undefined, null, 18)).toBe(5);
    expect(estimateMinutes(null, null, 1)).toBe(1);
  });
});

describe("geometry", () => {
  it("a small hotspot is at least 44×44 on touch screens, around the same centre", () => {
    const small = { x: 100, y: 100, w: 20, h: 10 };
    expect(tapTarget(small, false)).toEqual(small);
    expect(tapTarget(small, true)).toEqual({ x: 88, y: 83, w: 44, h: 44 });
    const big = { x: 0, y: 0, w: 100, h: 60 };
    expect(tapTarget(big, true)).toEqual(big);
  });

  const frame = { w: 800, h: 450 };
  const box = { w: 300, h: 120 };

  it("the callout goes on its side, flips when it wouldn't fit, stays inside the frame", () => {
    expect(placeCallout({ x: 100, y: 50, w: 100, h: 40 }, box, frame, "bottom")).toEqual({
      placement: "bottom",
      x: 8,
      y: 102,
    });
    // No room below → above.
    expect(placeCallout({ x: 400, y: 380, w: 100, h: 40 }, box, frame, "bottom")).toMatchObject({
      placement: "top",
      y: 380 - 12 - 120,
    });
    // No room on the right → left.
    expect(placeCallout({ x: 700, y: 150, w: 60, h: 40 }, box, frame, "right")).toMatchObject({
      placement: "left",
      x: 700 - 12 - 300,
    });
    // No hotspot, or "center" → centred.
    expect(placeCallout(null, box, frame, "bottom")).toEqual({
      placement: "center",
      x: 250,
      y: 165,
    });
  });

  it("every placement keeps the whole card inside the frame", () => {
    for (const p of ["top", "bottom", "left", "right"] as const) {
      for (const hot of [
        { x: 0, y: 0, w: 50, h: 50 },
        { x: 750, y: 400, w: 50, h: 50 },
        { x: 375, y: 200, w: 50, h: 50 },
      ]) {
        const at = placeCallout(hot, box, frame, p);
        expect(at.x).toBeGreaterThanOrEqual(0);
        expect(at.y).toBeGreaterThanOrEqual(0);
        expect(at.x + box.w).toBeLessThanOrEqual(frame.w);
        expect(at.y + box.h).toBeLessThanOrEqual(frame.h);
      }
    }
  });
});

describe("end screen", () => {
  it("questions 1–3 are required; question 4 and 5 aren't", () => {
    expect(Object.keys(checkEndAnswers(emptyAnswers()))).toEqual(["q1", "q2", "q3"]);
    expect(
      checkEndAnswers({ ...emptyAnswers(), rating: 4, tool: "Typeform", features: ["Quotas"] }),
    ).toEqual({});
  });

  it("Other needs “Which tool?”", () => {
    const a = { ...emptyAnswers(), rating: 5, tool: OTHER_TOOL, features: ["Quotas"] };
    expect(checkEndAnswers(a)).toEqual({ q2Other: "Please tell us which tool." });
    expect(checkEndAnswers({ ...a, toolOther: "  " })).toHaveProperty("q2Other");
    expect(checkEndAnswers({ ...a, toolOther: "Alchemer" })).toEqual({});
  });

  it("question 4 = the tools minus question 2's answer, then the other tools", () => {
    const tools = ["SurveyMonkey", "Typeform", "Google Forms", "Qualtrics"];
    const others = ["Excel / Google Sheets", "In-house tools", "Research agency"];
    expect(otherToolChoices(tools, others, "Typeform")).toEqual([
      "SurveyMonkey",
      "Google Forms",
      "Qualtrics",
      ...others,
    ]);
    expect(otherToolChoices(tools, others, OTHER_TOOL)).toEqual([...tools, ...others]);
    expect(otherToolChoices(tools, [...others, "Typeform"], null)).toHaveLength(7);
  });
});
