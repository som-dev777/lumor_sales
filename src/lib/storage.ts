// File storage for the Content Library (F32, D-069). On Netlify: Netlify Blobs (store "content").
// On a computer and in tests: files under data/blobs/ (or CONTENT_STORAGE_DIR). Keys look like
// paths ("content/DEMO-001/v1/package/screens/s01.html"); callers build them, never users.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

export interface FileStore {
  put(key: string, data: Uint8Array): Promise<void>;
  /** null when there's no such file. */
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  /** Every key starting with `prefix`. */
  list(prefix: string): Promise<string[]>;
}

/** Keys are plain relative paths: letters, digits and . _ - / only, no "..". */
export function checkKey(key: string): string {
  if (
    !/^[A-Za-z0-9._\-/ ()]+$/.test(key) ||
    key.startsWith("/") ||
    key.split("/").some((p) => p === ".." || p === "." || p === "")
  ) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return key;
}

/** Files in a folder on this computer. */
export function folderStore(root: string): FileStore {
  const base = resolve(root);
  const pathOf = (key: string) => {
    const full = resolve(base, checkKey(key));
    if (!full.startsWith(base + sep)) throw new Error(`Invalid storage key: ${key}`);
    return full;
  };
  async function walk(dir: string): Promise<string[]> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: string[] = [];
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) out.push(...(await walk(full)));
      else out.push(relative(base, full).split(sep).join("/"));
    }
    return out;
  }
  return {
    async put(key, data) {
      const full = pathOf(key);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, data);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch {
        return null;
      }
    },
    async delete(key) {
      await rm(pathOf(key), { force: true });
    },
    async list(prefix) {
      const keys = await walk(base);
      return keys.filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

/** Netlify Blobs (strong consistency, so a file is readable as soon as it's written). */
async function netlifyStore(): Promise<FileStore> {
  const { getStore } = await import("@netlify/blobs");
  const store = getStore({ name: "content", consistency: "strong" });
  return {
    async put(key, data) {
      // A copy as a plain ArrayBuffer (Blobs takes ArrayBuffer, Blob or string).
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      await store.set(checkKey(key), copy.buffer);
    },
    async get(key) {
      const buf = await store.get(checkKey(key), { type: "arrayBuffer" });
      return buf ? new Uint8Array(buf) : null;
    },
    async delete(key) {
      await store.delete(checkKey(key));
    },
    async list(prefix) {
      const keys: string[] = [];
      for await (const page of store.list({ prefix, paginate: true })) {
        for (const b of page.blobs) keys.push(b.key);
      }
      return keys.sort();
    },
  };
}

let override: FileStore | null = null;
let cached: Promise<FileStore> | null = null;

/** Tests (and scripts) pick the store; null goes back to the default. */
export function setFileStore(store: FileStore | null): void {
  override = store;
  cached = null;
}

/** True when running on Netlify (where Blobs is set up for the site). */
function onNetlify(): boolean {
  const g = globalThis as { netlifyBlobsContext?: unknown };
  return Boolean(
    process.env.NETLIFY_BLOBS_CONTEXT ||
    g.netlifyBlobsContext ||
    process.env.NETLIFY === "true" ||
    process.env.NETLIFY_DEV === "true" ||
    // Netlify Functions run on AWS Lambda with the site's ids set.
    (process.env.AWS_LAMBDA_FUNCTION_NAME && (process.env.SITE_ID || process.env.SITE_NAME)),
  );
}

/** The store to use: CONTENT_STORAGE=fs|netlify forces one; otherwise Netlify when on Netlify. */
export function fileStore(): Promise<FileStore> {
  if (override) return Promise.resolve(override);
  if (!cached) {
    const choice = process.env.CONTENT_STORAGE;
    cached =
      choice === "netlify" || (choice !== "fs" && onNetlify())
        ? netlifyStore()
        : Promise.resolve(folderStore(process.env.CONTENT_STORAGE_DIR || "data/blobs"));
  }
  return cached;
}
