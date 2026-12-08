// Checking uploaded files (F32, PRD §5, §12): demo/tutorial zip packages, deck PDFs and PPTX.
// Nothing here trusts the file: sizes, names and types are checked before anything is stored.
import { unzipSync } from "fflate";

/** Files allowed inside a package (PRD §12: html, assets, png/jpg/svg images, fonts). */
export const PACKAGE_EXTENSIONS = [
  ".html",
  ".htm",
  ".css",
  ".js",
  ".json",
  ".png",
  ".jpg",
  ".jpeg",
  ".svg",
  ".gif",
  ".webp",
  ".woff",
  ".woff2",
] as const;

export const MAX_PACKAGE_FILES = 2000;
export const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;

const startsWith = (bytes: Uint8Array, sig: number[]) => sig.every((b, i) => bytes[i] === b);

export const isZip = (bytes: Uint8Array) => startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
export const isPdf = (bytes: Uint8Array) => startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-

const extOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
};

/** Mac and system leftovers that are skipped, not refused. */
const ignored = (name: string) =>
  name.startsWith("__MACOSX/") ||
  name.split("/").some((p) => p === ".DS_Store" || p === "Thumbs.db") ||
  name.endsWith("/");

export type UnpackedPackage = {
  /** Path inside the package (any single top folder removed) → bytes. */
  files: Map<string, Uint8Array>;
  errors: string[];
};

/**
 * Unpacks a zip package, refusing unsafe or unexpected files. A package whose files are all
 * inside one folder (e.g. DEMO-001_v1/manifest.json) is read from that folder.
 */
export function unpackPackage(bytes: Uint8Array): UnpackedPackage {
  const errors: string[] = [];
  const files = new Map<string, Uint8Array>();
  if (!isZip(bytes)) return { files, errors: ["This isn't a zip file."] };

  let count = 0;
  let unpacked = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        if (ignored(f.name)) return false;
        count++;
        unpacked += f.originalSize;
        if (count > MAX_PACKAGE_FILES || unpacked > MAX_UNPACKED_BYTES) return false;
        const bad =
          f.name.startsWith("/") ||
          f.name.includes("\\") ||
          f.name.split("/").some((p) => p === ".." || p === ".") ||
          !(PACKAGE_EXTENSIONS as readonly string[]).includes(extOf(f.name)) ||
          // Only stored or deflated files can be read.
          (f.compression !== 0 && f.compression !== 8);
        if (bad) {
          errors.push(
            `${f.name}: not allowed in a package (only ${PACKAGE_EXTENSIONS.join(", ")} files, no folders that climb out).`,
          );
          return false;
        }
        return true;
      },
    });
  } catch {
    return { files, errors: ["The zip file is damaged and can't be opened."] };
  }
  if (count > MAX_PACKAGE_FILES) {
    return { files, errors: [`Too many files: at most ${MAX_PACKAGE_FILES} in a package.`] };
  }
  if (unpacked > MAX_UNPACKED_BYTES) {
    return { files, errors: ["The package is too big unpacked: at most 100 MB."] };
  }
  if (errors.length) return { files, errors };

  // One top folder holding everything (and no manifest at the top) → read from inside it.
  const names = Object.keys(entries);
  const tops = new Set(names.map((n) => (n.includes("/") ? n.split("/")[0] : "")));
  const strip =
    !names.includes("manifest.json") && tops.size === 1 && !tops.has("") ? `${[...tops][0]}/` : "";
  for (const name of names) files.set(name.slice(strip.length), entries[name]);
  if (!files.has("manifest.json")) {
    errors.push("manifest.json is missing (it goes at the top of the zip).");
  }
  return { files, errors };
}

/** A PPTX is a zip with ppt/presentation.xml inside. */
export function isPptx(bytes: Uint8Array): boolean {
  if (!isZip(bytes)) return false;
  try {
    let found = false;
    unzipSync(bytes, {
      filter: (f) => {
        if (f.name === "ppt/presentation.xml") found = true;
        return false;
      },
    });
    return found;
  } catch {
    return false;
  }
}

/**
 * The number of pages in a PDF when the file shows it plainly (page objects or the page tree's
 * count); null when it's hidden in compressed streams. The deck viewer reads it exactly later.
 */
export function pdfPageCount(bytes: Uint8Array): number | null {
  const text = new TextDecoder("latin1").decode(bytes);
  const pages = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
  if (pages > 0) return pages;
  const counts = [...text.matchAll(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/g)].map((m) =>
    Number(m[1]),
  );
  return counts.length ? Math.max(...counts) : null;
}

/** The content type to serve a stored file with. */
export function contentTypeOf(path: string): string {
  switch (extOf(path)) {
    case ".html":
    case ".htm":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".svg":
      return "image/svg+xml";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".woff":
      return "font/woff";
    case ".woff2":
      return "font/woff2";
    case ".pdf":
      return "application/pdf";
    case ".pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case ".zip":
      return "application/zip";
    default:
      return "application/octet-stream";
  }
}
