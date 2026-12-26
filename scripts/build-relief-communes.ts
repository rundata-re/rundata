/**
 * Build public/relief-commune-<fingerprint>-<commune>.webp, one per commune, and their frames in src/web/relief.json
 * (« communes »): each commune's relief cut out of the finer one (scripts/build-relief.py --fin), for its map close up
 * (src/web/map.ts, communeMap(), on /enfants/<commune>). The frame is that of the commune's map (communeFrame(), its
 * outline and its children's places) with RELIEF_COMMUNE_MARGE round it (cadreRelief()), at most RELIEF_COMMUNE_PX
 * wide, at the finer relief's own scale for a small commune: then cut out as it is, never resized, its pixels the tiles'
 * own (the tiles laid side by side are a few pixels taller than the island at that scale, and a resize to the exact
 * height softened every pixel). Made from the tiles in public/: no request to anyone.
 *
 * To run again after the finer relief is rebuilt, or when a commune's places move its map past its cut's margin (the
 * map then takes the island's relief, as before: test/relief-commune.test.ts says which).
 *
 * Usage: npx tsx scripts/build-relief-communes.ts   (needs ImageMagick's `convert`)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import island from "../src/places/island.json" with { type: "json" };
import * as enfants from "../src/vie/enfants.ts";
import relief from "../src/web/relief.json" with { type: "json" };
import { cadreRelief, communeFrame, RELIEF_FIN_N, slugRelief } from "../src/web/map.ts";

const ROOT = join(import.meta.dirname, "..");
const PUBLIC = join(ROOT, "public");
const QUALITY = 82;
const tmp = mkdtempSync(join(tmpdir(), "relief-communes-"));
try {
  // The finer relief whole, its tiles laid side by side: RELIEF_FIN_N columns of RELIEF_FIN_N rows.
  const tile = (c: number, r: number) => join(PUBLIC, `relief-fin-${relief.fin}-${c}-${r}.webp`);
  const rows = Array.from({ length: RELIEF_FIN_N }, (_, r) => {
    const out = join(tmp, `row-${r}.png`);
    execFileSync("convert", [...Array.from({ length: RELIEF_FIN_N }, (_, c) => tile(c, r)), "+append", out]);
    return out;
  });
  const whole = join(tmp, "fin.png");
  execFileSync("convert", [...rows, "-append", whole]);
  const [pw, ph] = execFileSync("identify", ["-format", "%w %h", whole]).toString().split(" ").map(Number);
  const sx = pw / island.w, sy = ph / island.h;

  const cadres: Record<string, number[]> = {};
  const files: Record<string, Buffer> = {};
  for (const p of island.paths) {
    // The places of the commune's map, as /enfants/<commune> draws them (src/web/enfants.ts).
    const spots = enfants.TYPES.flatMap((t) => enfants.inCommune(p.nom).filter((l) => l.type === t.type));
    const frame = communeFrame(p.nom, spots);
    if (!frame) continue;
    const c = cadreRelief(frame.box);
    const [x, y, w, h, outW, outH] = c;
    const [cw, ch] = [Math.round(w * sx), Math.round(h * sy)];
    const crop = `${cw}x${ch}+${Math.round(x * sx)}+${Math.round(y * sy)}`;
    const out = join(tmp, `${slugRelief(p.nom)}.webp`);
    // At the finer relief's own scale, the pixels as they are; cut down to RELIEF_COMMUNE_PX, resized.
    const asIs = Math.abs(outW - cw) <= 1;
    const resize = asIs ? [] : ["-resize", `${outW}x${outH}!`];
    execFileSync("convert", [whole, "-crop", crop, "+repage", ...resize, "-strip", "-quality", String(QUALITY), out]);
    cadres[p.nom] = asIs ? [x, y, w, h, cw, ch] : c;
    files[p.nom] = readFileSync(out);
    console.log(`${p.nom}: ${cadres[p.nom][4]}×${cadres[p.nom][5]}${asIs ? " (tel quel)" : ""}, ${Math.round(files[p.nom].length / 1024)} Ko`);
  }
  const names = Object.keys(files).sort();
  const v = createHash("sha256").update(Buffer.concat(names.map((n) => files[n]))).digest("hex").slice(0, 8);
  for (const old of readdirSync(PUBLIC)) if (/^relief-commune-.*\.webp$/.test(old)) unlinkSync(join(PUBLIC, old));
  for (const n of names) writeFileSync(join(PUBLIC, `relief-commune-${v}-${slugRelief(n)}.webp`), files[n]);
  const total = names.reduce((s, n) => s + files[n].length, 0);
  console.log(`public/relief-commune-${v}-*.webp: ${names.length} fichiers, ${Math.round(total / 1024)} Ko`);
  // The same writing as scripts/build-relief.py (json.dumps): non-ASCII as \u escapes, « , » and « : » spaced.
  const kept = { ...relief, communes: { v, cadres } };
  const ascii = (t: string) => JSON.stringify(t).replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const dump = (o: unknown): string => Array.isArray(o) ? `[${o.map(dump).join(", ")}]`
    : o && typeof o === "object" ? `{${Object.entries(o).map(([k, x]) => `${ascii(k)}: ${dump(x)}`).join(", ")}}`
    : typeof o === "string" ? ascii(o) : String(o);
  writeFileSync(join(ROOT, "src/web/relief.json"), `${dump(kept)}\n`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
