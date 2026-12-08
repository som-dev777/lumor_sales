// Builds the Content Library test files (F32, PRD §5): `npm run content:fixture`.
//   fixtures/content/DEMO-000/thumbnail.png         a 1600×900 placeholder thumbnail
//   public/content-fixtures/DEMO-000_v1.zip         the valid test package (3 screens, 5 steps)
//   public/content-fixtures/DEMO-000_broken.zip     a package with mistakes, to see the errors
//   public/content-fixtures/sample-deck.pdf         a 2-page PDF for a test deck
// Admins download them from Settings → Content → Test files. Safe to run again.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { zipSync } from "fflate";

const SRC = "fixtures/content/DEMO-000";
const OUT = "public/content-fixtures";

/** A plain PNG: a blue band on a light background, with a white "play" block. */
export function placeholderPng(width = 1600, height = 900): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const band = y > height * 0.3 && y < height * 0.7;
      const block = Math.abs(x - width / 2) < 80 && Math.abs(y - height / 2) < 80;
      const [r, g, b] = block ? [255, 255, 255] : band ? [61, 93, 253] : [246, 247, 251];
      row.writeUInt8(r, 1 + x * 3);
      row.writeUInt8(g, 2 + x * 3);
      row.writeUInt8(b, 3 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(2, 9); // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A small, valid PDF with `pages` pages of text. */
export function samplePdf(pages = 2, title = "Lumor sample deck"): Buffer {
  const objects: string[] = [];
  const kids = [...Array(pages).keys()].map((i) => `${4 + i * 2} 0 R`).join(" ");
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 36 Tf 72 300 Td (${title}: page ${i + 1} of ${pages}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** Every file under a folder, as zip entries (path inside the zip → bytes). */
function filesOf(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name !== ".DS_Store")
        out[relative(dir, full).split("\\").join("/")] = readFileSync(full);
    }
  };
  walk(dir);
  return out;
}

/** The valid package's files, for scripts and tests. */
export function demo000Files(): Record<string, Uint8Array> {
  const files = filesOf(SRC);
  files["thumbnail.png"] ??= placeholderPng();
  return files;
}

/** A broken copy of DEMO-000: wrong asset_id, a missing screen, a bad chapter and hotspot. */
export function demo000BrokenFiles(): Record<string, Uint8Array> {
  const files = demo000Files();
  const m = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
  m.asset_id = "DEMO-999";
  m.screens.push({ id: "s04", src: "screens/s04.html" });
  m.steps[1].chapter = "c9";
  m.steps[3].hotspot = { x: 1300, y: 700, w: 400, h: 200 };
  files["manifest.json"] = new TextEncoder().encode(JSON.stringify(m, null, 2));
  return files;
}

function main() {
  writeFileSync(join(SRC, "thumbnail.png"), placeholderPng());
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "DEMO-000_v1.zip"), zipSync(demo000Files(), { level: 9 }));
  writeFileSync(join(OUT, "DEMO-000_broken.zip"), zipSync(demo000BrokenFiles(), { level: 9 }));
  writeFileSync(join(OUT, "sample-deck.pdf"), samplePdf());
  console.log(
    `Test files written to ${OUT}/ (DEMO-000_v1.zip, DEMO-000_broken.zip, sample-deck.pdf).`,
  );
}

if (process.argv[1]?.endsWith("content-fixture.ts")) main();
