// Demo package checks (F32, PRD §5): the zip rules and every manifest rule.
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { demo000BrokenFiles, demo000Files, samplePdf } from "../../../scripts/content-fixture";
import { checkManifest } from "./manifest";
import { isPdf, isPptx, pdfPageCount, unpackPackage } from "./package";

const files = () => {
  const f = demo000Files();
  return { files: f, manifest: JSON.parse(new TextDecoder().decode(f["manifest.json"])) };
};
const ctx = (fileNames: string[], version = 1) => ({
  assetCode: "DEMO-000",
  files: new Set(fileNames),
  version,
});
const check = (m: unknown, names = Object.keys(demo000Files())) =>
  checkManifest(JSON.stringify(m), ctx(names));

describe("manifest (PRD §5)", () => {
  it("DEMO-000 is valid: no errors, no warnings", () => {
    const { manifest } = files();
    const r = check(manifest);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.manifest?.steps).toHaveLength(5);
    expect(r.manifest?.chapters).toHaveLength(2);
  });

  it("not JSON, or the wrong shape, names the field", () => {
    expect(checkManifest("{oops", ctx([])).errors).toEqual(["manifest.json isn't valid JSON."]);
    const { manifest } = files();
    delete manifest.steps[0].advance;
    manifest.canvas.width = "wide";
    const r = check(manifest);
    expect(r.errors.join("\n")).toContain("manifest.json steps[0].advance");
    expect(r.errors.join("\n")).toContain("manifest.json canvas.width");
  });

  it("asset_id must be this asset's", () => {
    const { manifest } = files();
    manifest.asset_id = "DEMO-001";
    expect(check(manifest).errors).toEqual([
      "asset_id is DEMO-001, but this upload is for DEMO-000.",
    ]);
  });

  it("every screen file exists and is .html", () => {
    const { manifest } = files();
    manifest.screens.push({ id: "s04", src: "screens/s04.html" });
    manifest.screens.push({ id: "s05", src: "thumbnail.png" });
    expect(check(manifest).errors).toEqual([
      "Screen s04: screens/s04.html isn't in the zip.",
      "Screen s05: thumbnail.png isn't an .html file.",
    ]);
  });

  it("every step's screen and chapter exist", () => {
    const { manifest } = files();
    manifest.steps[0].chapter = "c9";
    manifest.steps[1].screen = "s99";
    expect(check(manifest).errors).toEqual([
      'Step st01 (#1): chapter "c9" doesn\'t exist.',
      'Step st02 (#2): screen "s99" doesn\'t exist.',
    ]);
  });

  it("hotspots sit inside the canvas and have a size", () => {
    const { manifest } = files();
    manifest.steps[0].hotspot = { x: 1300, y: 10, w: 200, h: 40 };
    manifest.steps[1].hotspot = { x: 10, y: 10, w: 0, h: 40 };
    manifest.steps[3].hotspot = { x: -5, y: 10, w: 20, h: 20 };
    const errors = check(manifest).errors;
    expect(errors).toHaveLength(3);
    expect(errors[0]).toContain("outside the 1440×810 canvas");
    expect(errors[1]).toContain("needs a width and height");
  });

  it("advance hotspot needs a hotspot; placement is a known one", () => {
    const { manifest } = files();
    manifest.steps[0].hotspot = null;
    manifest.steps[1].callout.placement = "middle";
    expect(check(manifest).errors).toEqual([
      'Step st01 (#1): advance is "hotspot" but there\'s no hotspot (use advance "next").',
      'Step st02 (#2): placement "middle" isn\'t one of top, bottom, left, right, center.',
    ]);
  });

  it("ids are unique; the canvas is 16:9; lists aren't empty", () => {
    const { manifest } = files();
    manifest.steps[1].id = "st01";
    manifest.chapters.push({ id: "c1", title: "Again" });
    manifest.canvas = { width: 1440, height: 900 };
    const errors = check(manifest).errors;
    expect(errors).toContain('Two or more steps have the id "st01"; ids must be unique.');
    expect(errors).toContain('Two or more chapters have the id "c1"; ids must be unique.');
    expect(errors).toContain("canvas 1440×900 isn't 16:9 (e.g. 1440×810).");
    const empty = check({ asset_id: "DEMO-000", chapters: [], screens: [], steps: [] }).errors;
    expect(empty).toEqual([
      "chapters is empty: add at least one chapter.",
      "screens is empty: add at least one screen.",
      "steps is empty: add at least one step.",
    ]);
  });

  it("long callouts, another version number and no minutes only warn", () => {
    const { manifest } = files();
    manifest.steps[0].callout.title = "x".repeat(61);
    manifest.steps[0].callout.body = "y".repeat(181);
    manifest.version = 3;
    delete manifest.estimated_minutes;
    const r = check(manifest);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      "Step st01 (#1): callout title is over 60 characters.",
      "Step st01 (#1): callout body is over 180 characters.",
      "The manifest says version 3; Sales Hub saves it as version 1.",
      "estimated_minutes is missing; the welcome screen won't say how long it takes.",
    ]);
  });

  it("the broken test package lists all its errors", () => {
    const f = demo000BrokenFiles();
    const r = checkManifest(new TextDecoder().decode(f["manifest.json"]), ctx(Object.keys(f)));
    expect(r.errors).toHaveLength(4);
  });
});

describe("zip, PDF and PPTX checks (PRD §12)", () => {
  it("a package unpacks; a single top folder is read from inside", () => {
    const flat = unpackPackage(zipSync(demo000Files()));
    expect(flat.errors).toEqual([]);
    expect(flat.files.has("screens/s01.html")).toBe(true);
    const nested: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(demo000Files())) nested[`DEMO-000_v1/${k}`] = v;
    nested["__MACOSX/._manifest.json"] = strToU8("x");
    const inFolder = unpackPackage(zipSync(nested));
    expect(inFolder.errors).toEqual([]);
    expect(inFolder.files.has("manifest.json")).toBe(true);
    expect([...inFolder.files.keys()].some((k) => k.includes("MACOSX"))).toBe(false);
  });

  it("refuses non-zips, other file types, climbing paths and a missing manifest", () => {
    expect(unpackPackage(strToU8("hello")).errors).toEqual(["This isn't a zip file."]);
    const bad = unpackPackage(
      zipSync({
        "manifest.json": strToU8("{}"),
        "run.exe": strToU8("x"),
        "a/../../b.html": strToU8("x"),
      }),
    );
    expect(bad.errors).toHaveLength(2);
    expect(bad.errors[0]).toContain("run.exe: not allowed");
    expect(
      unpackPackage(zipSync({ "a.html": strToU8("x"), "b.html": strToU8("y") })).errors,
    ).toEqual(["manifest.json is missing (it goes at the top of the zip)."]);
  });

  it("PDF and PPTX are told apart by their content; PDF pages are counted", () => {
    const pdf = samplePdf(3);
    expect(isPdf(pdf)).toBe(true);
    expect(pdfPageCount(pdf)).toBe(3);
    expect(isPdf(strToU8("not a pdf"))).toBe(false);
    expect(isPptx(zipSync({ "ppt/presentation.xml": strToU8("<p/>") }))).toBe(true);
    expect(isPptx(zipSync({ "word/document.xml": strToU8("<p/>") }))).toBe(false);
    expect(isPptx(pdf)).toBe(false);
  });
});
