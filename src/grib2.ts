/**
 * Just enough GRIB edition 2 to read Météo-France's PHEALTH grids: messages of one field on a regular latitude-longitude
 * grid (template 3.0), a product of template 4.0 or 4.8 (a value at a time, or a statistic over a period), packed by
 * CCSDS (template 5.42, src/aec.ts), without a bitmap. Anything else is refused rather than misread; a message cut
 * short throws.
 */
import { decodeAec } from "./aec.js";

export interface GribMessage {
  /** Discipline, parameter category and number (0, 4, 51: the UV index). */
  discipline: number;
  category: number;
  parameter: number;
  /** The run's reference time, ISO in UTC. */
  reference: string;
  /** Template 4.8: the end of the period the statistic covers, ISO in UTC; template 4.0: the forecast's time. */
  validEnd: string;
  /** Template 4.8: the statistic (0 average, 1 accumulation, 2 maximum, 3 minimum) and the period in hours. */
  statistic?: number;
  periodHours?: number;
  grid: { ni: number; nj: number; lat1: number; lon1: number; lat2: number; lon2: number; di: number; dj: number; scan: number };
  /** Section 5 (template 5.42) and the packed data of section 7, kept until a window is asked for. */
  pack: { count: number; r: number; e: number; d: number; bits: number; flags: number; blockSize: number; rsi: number };
  data: Uint8Array;
}

const ISO = (y: number, mo: number, d: number, h: number, mi: number, s: number) =>
  new Date(Date.UTC(y, mo - 1, d, h, mi, s)).toISOString().replace(".000Z", "Z");

/** GRIB's signed integers: the top bit is the sign, the rest the magnitude. */
const signed = (v: number, bits: number) => (v >= 2 ** (bits - 1) ? -(v - 2 ** (bits - 1)) : v);

const UNIT_HOURS: Record<number, number> = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12 };

/** The messages of a GRIB2 file, in their order. */
export function readGrib2(buffer: ArrayBuffer | Uint8Array): GribMessage[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: GribMessage[] = [];
  let o = 0;
  while (o + 16 <= bytes.length) {
    if (view.getUint32(o) !== 0x47524942) throw new Error(`GRIB : pas de message à l'octet ${o}`);
    if (bytes[o + 7] !== 2) throw new Error(`GRIB : édition ${bytes[o + 7]} non prise en charge`);
    const total = view.getUint32(o + 8) * 2 ** 32 + view.getUint32(o + 12);
    if (total < 16 + 4 || o + total > bytes.length) throw new Error("GRIB : message tronqué");
    if (String.fromCharCode(...bytes.subarray(o + total - 4, o + total)) !== "7777") throw new Error("GRIB : fin de message absente");
    const m: Partial<GribMessage> = { discipline: bytes[o + 6] };
    let p = o + 16;
    const end = o + total - 4;
    while (p < end) {
      if (p + 5 > end) throw new Error("GRIB : section tronquée");
      const len = view.getUint32(p);
      const sec = bytes[p + 4];
      if (len < 5 || p + len > end) throw new Error(`GRIB : section ${sec} tronquée`);
      const u16 = (i: number) => view.getUint16(p + i);
      const u32 = (i: number) => view.getUint32(p + i);
      if (sec === 1) {
        m.reference = ISO(u16(12), bytes[p + 14], bytes[p + 15], bytes[p + 16], bytes[p + 17], bytes[p + 18]);
      } else if (sec === 3) {
        if (u16(12) !== 0) throw new Error(`GRIB : grille de gabarit 3.${u16(12)} non prise en charge`);
        m.grid = {
          ni: u32(30), nj: u32(34),
          lat1: signed(u32(46), 32) / 1e6, lon1: signed(u32(50), 32) / 1e6,
          lat2: signed(u32(55), 32) / 1e6, lon2: signed(u32(59), 32) / 1e6,
          di: u32(63) / 1e6, dj: u32(67) / 1e6, scan: bytes[p + 71],
        };
      } else if (sec === 4) {
        const tpl = u16(7);
        if (tpl !== 0 && tpl !== 8) throw new Error(`GRIB : produit de gabarit 4.${tpl} non pris en charge`);
        m.category = bytes[p + 9];
        m.parameter = bytes[p + 10];
        const unit = UNIT_HOURS[bytes[p + 17]];
        if (unit === undefined) throw new Error(`GRIB : unité de temps ${bytes[p + 17]} non prise en charge`);
        if (tpl === 8) {
          m.validEnd = ISO(u16(34), bytes[p + 36], bytes[p + 37], bytes[p + 38], bytes[p + 39], bytes[p + 40]);
          m.statistic = bytes[p + 46];
          const pu = UNIT_HOURS[bytes[p + 48]];
          if (pu === undefined) throw new Error(`GRIB : unité de période ${bytes[p + 48]} non prise en charge`);
          m.periodHours = u32(49) * pu;
        } else {
          m.validEnd = m.reference
            ? new Date(Date.parse(m.reference) + signed(u32(18), 32) * unit * 3600_000).toISOString().replace(".000Z", "Z")
            : undefined;
        }
      } else if (sec === 5) {
        if (u16(9) !== 42) throw new Error(`GRIB : compression de gabarit 5.${u16(9)} non prise en charge`);
        m.pack = {
          count: u32(5), r: view.getFloat32(p + 11), e: signed(u16(15), 16), d: signed(u16(17), 16),
          bits: bytes[p + 19], flags: bytes[p + 21], blockSize: bytes[p + 22], rsi: u16(23),
        };
      } else if (sec === 6) {
        if (bytes[p + 5] !== 255) throw new Error("GRIB : masque de points non pris en charge");
      } else if (sec === 7) {
        m.data = bytes.subarray(p + 5, p + len);
      }
      p += len;
    }
    if (!m.reference || !m.grid || !m.validEnd || !m.pack || !m.data || m.category === undefined)
      throw new Error("GRIB : message incomplet");
    if (m.pack.count !== m.grid.ni * m.grid.nj) throw new Error("GRIB : nombre de points différent de la grille");
    out.push(m as GribMessage);
    o += total;
  }
  return out;
}

/**
 * A window of a message's grid: the values of the rows `j0` to `j1` and the columns `i0` to `i1` (from the first point,
 * as the file stores them), row by row. Only the samples up to the window's last one are unpacked.
 */
export function gribWindow(m: GribMessage, j0: number, j1: number, i0: number, i1: number): number[][] {
  const { ni, nj, scan } = m.grid;
  if (scan !== 0) throw new Error(`GRIB : ordre de balayage ${scan} non pris en charge`);
  if (!(0 <= j0 && j0 <= j1 && j1 < nj && 0 <= i0 && i0 <= i1 && i1 < ni)) throw new Error("GRIB : fenêtre hors de la grille");
  const k = m.pack;
  const ranges: [number, number][] = [];
  for (let j = j0; j <= j1; j++) ranges.push([j * ni + i0, j * ni + i1]);
  const x = decodeAec(m.data, { bitsPerSample: k.bits, blockSize: k.blockSize, rsi: k.rsi, flags: k.flags }, j1 * ni + i1 + 1, ranges);
  const scale = 2 ** k.e;
  const div = 10 ** k.d;
  const rows: number[][] = [];
  for (let j = j0; j <= j1; j++) {
    const row: number[] = [];
    for (let i = i0; i <= i1; i++) row.push((k.r + x[j * ni + i] * scale) / div);
    rows.push(row);
  }
  return rows;
}
