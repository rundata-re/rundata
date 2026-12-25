import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeAec } from "../src/aec.js";
import { gribWindow, readGrib2 } from "../src/grib2.js";

// Streams packed by libaec (aec_buffer_encode) from the samples below, checked by its decoder: every kind of block
// (zero blocks, second extension, split, raw), several intervals, 8, 12 and 16 bits.
const CAS: { genre: string; bits: number; bloc: number; rsi: number; drapeaux: number; n: number; donnees: string }[] = JSON.parse(
  readFileSync(new URL("./fixtures/aec_cas.json", import.meta.url), "utf8"),
);

/** The samples of a case, made as the fixture's script made them. */
function samples(genre: string, n: number, bits: number): number[] {
  const xmax = 2 ** bits - 1;
  let s = 12345;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s = (s * 48271) % 2147483647;
    const r = Math.floor(s / 256);
    let v: number;
    if (genre === "constante") v = Math.floor(xmax / 3);
    else if (genre === "rampe") v = Math.floor(i / 5) % (xmax + 1);
    else if (genre === "bruit") v = r % (xmax + 1);
    else if (genre === "bords") v = Math.floor(i / 50) % 2 === 0 ? 0 : xmax;
    else v = [7, Math.floor((i % 300) / 3), 100 + (r % 9), r % (xmax + 1)][Math.floor(i / 300) % 4] % (xmax + 1);
    out.push(v);
  }
  return out;
}

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));
const params = (c: (typeof CAS)[number]) => ({ bitsPerSample: c.bits, blockSize: c.bloc, rsi: c.rsi, flags: c.drapeaux });

describe("decodeAec", () => {
  it.each(CAS.map((c) => [`${c.genre}, ${c.bits} bits, blocs de ${c.bloc}, intervalle de ${c.rsi}`, c] as const))("gives libaec's samples: %s", (_, c) => {
    const s = samples(c.genre, c.n, c.bits);
    expect(Array.from(decodeAec(bytes(c.donnees), params(c), c.n))).toEqual(s);
  });

  it("stops at the samples asked for, and gives only the ranges asked for", () => {
    const c = CAS.find((x) => x.genre === "mixte" && x.rsi === 128)!;
    const s = samples(c.genre, c.n, c.bits);
    expect(Array.from(decodeAec(bytes(c.donnees), params(c), 4500))).toEqual(s.slice(0, 4500));
    const part = decodeAec(bytes(c.donnees), params(c), 4500, [[4100, 4120], [10, 12]]);
    expect(Array.from(part.subarray(4100, 4121))).toEqual(s.slice(4100, 4121));
    expect(Array.from(part.subarray(10, 13))).toEqual(s.slice(10, 13));
    expect(part[4099]).toBe(0);
    expect(part[4121]).toBe(0);
  });

  it("throws on a stream cut short, at any length, and never reads past it", () => {
    for (const c of CAS) {
      const all = bytes(c.donnees);
      for (const keep of [0, 1, Math.floor(all.length / 3), all.length - 1]) {
        expect(() => decodeAec(all.subarray(0, keep), params(c), c.n), `${c.genre} coupé à ${keep}`).toThrow(/AEC/);
      }
    }
  });

  it("ends, in an error or in samples, on any garbage, and quickly", () => {
    let s = 7;
    for (let t = 0; t < 200; t++) {
      const junk = new Uint8Array(64 + (t % 50)).map(() => ((s = (s * 48271) % 2147483647) >>> 16) & 0xff);
      try {
        const x = decodeAec(junk, { bitsPerSample: 12, blockSize: 32, rsi: 128, flags: 0x0e }, 5000);
        expect(Math.max(...x)).toBeLessThanOrEqual(4095);
      } catch (e) {
        expect(String(e)).toMatch(/AEC/);
      }
    }
  });

  it("refuses what it does not decode, rather than misread it", () => {
    const d = new Uint8Array(16);
    expect(() => decodeAec(d, { bitsPerSample: 12, blockSize: 32, rsi: 128, flags: 0x0f }, 10)).toThrow(/signées/);
    expect(() => decodeAec(d, { bitsPerSample: 12, blockSize: 32, rsi: 128, flags: 0x06 }, 10)).toThrow(/prétraitement/);
    expect(() => decodeAec(d, { bitsPerSample: 12, blockSize: 32, rsi: 128, flags: 0x1e }, 10)).toThrow(/restreint/);
    expect(() => decodeAec(d, { bitsPerSample: 12, blockSize: 32, rsi: 128, flags: 0x2e }, 10)).toThrow(/octet/);
    expect(() => decodeAec(d, { bitsPerSample: 32, blockSize: 32, rsi: 128, flags: 0x0e }, 10)).toThrow(/bits/);
  });
});

// Météo-France's PHEALTH grid over the island (calcul du 25/12/2026 à 0 h UTC), cut to 48 × 40 points and packed again by
// libaec with the file's parameters; the reference values are libaec's, by row.
const GRIB = readFileSync(new URL("./fixtures/phealth_uv_reunion.grib2", import.meta.url));
const REF: { categorie: number; parametre: number; lat1: number; lon1: number; ni: number; nj: number; sommes_lignes: number[]; min: number; max: number; premier: number; dernier: number }[] =
  JSON.parse(readFileSync(new URL("./fixtures/phealth_uv_reunion.json", import.meta.url), "utf8"));

describe("readGrib2", () => {
  it("reads the four messages: the UV index and the clear-sky one, the maximum over 24 h of the day and the next", () => {
    const ms = readGrib2(GRIB);
    expect(ms.map((m) => [m.category, m.parameter, m.reference, m.validEnd, m.statistic, m.periodHours])).toEqual([
      [4, 51, "2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z", 2, 24],
      [4, 51, "2026-12-25T00:00:00Z", "2026-12-27T00:00:00Z", 2, 24],
      [4, 50, "2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z", 2, 24],
      [4, 50, "2026-12-25T00:00:00Z", "2026-12-27T00:00:00Z", 2, 24],
    ]);
    expect(ms[0].grid).toMatchObject({ ni: 48, nj: 40, lat1: -20.65, lon1: 54.95, di: 0.025, dj: 0.025, scan: 0 });
  });

  it("gives libaec's values, row by row", () => {
    readGrib2(GRIB).forEach((m, k) => {
      const ref = REF[k];
      const w = gribWindow(m, 0, ref.nj - 1, 0, ref.ni - 1);
      w.forEach((row, j) => expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(ref.sommes_lignes[j], 3));
      expect(w[0][0]).toBeCloseTo(ref.premier, 5);
      expect(w.at(-1)!.at(-1)!).toBeCloseTo(ref.dernier, 5);
      expect(Math.min(...w.flat())).toBeCloseTo(ref.min, 5);
      expect(Math.max(...w.flat())).toBeCloseTo(ref.max, 5);
    });
  });

  it("throws on a file cut short, a message whose data are cut, or a window off the grid", () => {
    expect(() => readGrib2(GRIB.subarray(0, GRIB.length - 10))).toThrow(/GRIB/);
    expect(() => readGrib2(GRIB.subarray(0, 100))).toThrow(/GRIB/);
    // The first message's packed data cut to half: the message reads, its values do not.
    const m = readGrib2(GRIB)[0];
    const cut = { ...m, data: m.data.subarray(0, m.data.length >> 1) };
    expect(() => gribWindow(cut, 0, 39, 0, 47)).toThrow(/AEC/);
    expect(() => gribWindow(m, 0, 40, 0, 47)).toThrow(/fenêtre/);
  });
});
