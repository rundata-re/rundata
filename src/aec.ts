/**
 * Just enough Adaptive Entropy Coding (CCSDS 121.0-B, the « CCSDS » packing of GRIB2, data template 5.42) to read
 * Météo-France's grids: unsigned samples of up to 24 bits, with the unit-delay preprocessor, as libaec decodes them.
 * Anything this does not handle (signed samples, no preprocessing, the restricted code set) is refused rather than
 * misread, and a stream that ends early or holds a code it cannot hold throws: the caller falls back to its other source.
 *
 * The stream is a run of reference sample intervals (`rsi` blocks of `blockSize` samples). Each interval starts with
 * the raw value of its first sample (the reference); every other sample is the difference to the one before, folded
 * into a non-negative number (mapped residual). Each block starts with an identifier of `idLen` bits that says how its
 * residuals are written: zero blocks, the second extension (pairs), k split bits, or raw.
 */

/** The ways a block can be written, by its identifier (libaec's id_table). */
const ROS = 5; // zero blocks: this count means « up to the end of the segment of 64 blocks, or of the interval »
const SE_MAX = 90; // the second extension's largest code (libaec's SE_TABLE_SIZE)

export interface AecParams {
  bitsPerSample: number;
  blockSize: number;
  rsi: number;
  /** libaec's flags: 1 signed, 2 three bytes, 4 most significant byte first, 8 preprocessed, 16 restricted, 32 interval padded to a byte (refused). */
  flags: number;
}

/** The pair (sum, offset) of each code of the second extension: code m stands for the pair whose sum is SE[2m]. */
const SE = (() => {
  const t: number[] = [];
  let k = 0;
  for (let i = 0; i < 13; i++) {
    const ms = k;
    for (let j = 0; j <= i; j++, k++) t.push(i, ms);
  }
  return t;
})();

/**
 * The first `count` samples of a stream, as numbers. `count` may be less than the stream holds: decoding stops there
 * (the island is in the first three quarters of the grid). Only the samples of `ranges` (first and last index, both
 * included; all of them by default) are given, the others are 0. Throws on a stream that ends before them.
 */
export function decodeAec(data: Uint8Array, p: AecParams, count: number, ranges: [number, number][] = [[0, count - 1]]): Uint32Array {
  const n = p.bitsPerSample;
  if (!(n >= 1 && n <= 24)) throw new Error(`AEC : ${n} bits par valeur non pris en charge`);
  if (p.flags & 1) throw new Error("AEC : valeurs signées non prises en charge");
  if (!(p.flags & 8)) throw new Error("AEC : données sans prétraitement non prises en charge");
  if (p.flags & 16) throw new Error("AEC : jeu de codes restreint non pris en charge");
  if (p.flags & 32) throw new Error("AEC : intervalles alignés sur l'octet non pris en charge");
  if (!(p.blockSize >= 8 && p.blockSize <= 64 && p.blockSize % 2 === 0)) throw new Error(`AEC : blocs de ${p.blockSize} valeurs non pris en charge`);
  if (!(p.rsi >= 1 && p.rsi <= 4096)) throw new Error(`AEC : intervalle de ${p.rsi} blocs non pris en charge`);
  const idLen = n > 16 ? 5 : n > 8 ? 4 : 3;
  const uncomp = (1 << idLen) - 1;
  const xmax = n === 32 ? 0xffffffff : (1 << n) - 1;
  const J = p.blockSize;
  // The bits not used yet of the bytes read: `acc` holds the last `have` of them (at most 32), first bit highest.
  let at = 0; // the next byte to read
  let acc = 0;
  let have = 0;
  const fill = () => {
    while (have <= 24) {
      if (at >= data.length) return;
      acc = ((acc << 8) | data[at++]) >>> 0;
      have += 8;
    }
  };
  const bits = (k: number): number => {
    if (have < k) {
      fill();
      if (have < k) throw new Error("AEC : données tronquées");
    }
    have -= k;
    const v = (acc >>> have) & ((1 << k) - 1);
    acc &= have === 32 ? 0xffffffff : (1 << have) - 1;
    return k === 32 ? v >>> 0 : v;
  };
  // A fundamental sequence: the number of zeros before the next one.
  const fs = (): number => {
    let z = 0;
    for (;;) {
      if (acc === 0) {
        z += have;
        have = 0;
        fill();
        if (have === 0) throw new Error("AEC : données tronquées");
        continue;
      }
      const lead = Math.clz32(acc) - (32 - have);
      z += lead;
      have -= lead + 1;
      acc &= (1 << have) - 1;
      return z;
    }
  };

  // First the entropy decoding: each sample's raw value (a reference) or mapped residual, in a buffer with room for
  // the longest run of zero blocks past `count`; then the preprocessor undone, in one pass.
  const res = new Uint32Array(count + 64 * J);
  const st = new Float64Array(3);
  let o = 0;
  while (o < count) {
    // One reference sample interval.
    for (let b = 0; b < p.rsi && o < count; ) {
      const ref = b === 0;
      const id = bits(idLen);
      if (id === 0) {
        const second = bits(1);
        if (ref) res[o++] = bits(n);
        if (second) {
          // Second extension: pairs of residuals, one code for each.
          for (let i = ref ? 1 : 0; i < J; ) {
            const m = fs();
            if (m > SE_MAX) throw new Error("AEC : code de seconde extension hors limites");
            const d1 = m - SE[2 * m + 1];
            if ((i & 1) === 0) {
              res[o++] = SE[2 * m] - d1;
              i++;
            }
            res[o++] = d1;
            i++;
          }
          b++;
        } else {
          // Zero blocks: all their residuals are 0 (the buffer is).
          let z = fs() + 1;
          if (z === ROS) z = Math.min(p.rsi - b, 64 - (b % 64));
          else if (z > ROS) z--;
          if (b + z > p.rsi) throw new Error("AEC : blocs nuls au-delà de l'intervalle");
          o += z * J - (ref ? 1 : 0);
          b += z;
        }
      } else if (id === uncomp) {
        for (let i = 0; i < J; i++) res[o++] = bits(n);
        b++;
      } else {
        // k split bits: each residual's high part as a fundamental sequence, then all the low parts.
        const k = id - 1;
        if (ref) res[o++] = bits(n);
        const to = o + (ref ? J - 1 : J);
        st[0] = acc;
        st[1] = have;
        st[2] = at;
        o = splitBlock(data, res, o, to, k, st);
        acc = st[0];
        have = st[1];
        at = st[2];
        b++;
      }
    }
  }

  // The preprocessor undone (CCSDS 121.0-B § 4), over the ranges asked for only: each interval starts with its
  // reference, every other sample is its residual unfolded against the sample before, so a range is unfolded from the
  // start of its interval.
  const out = new Uint32Array(count);
  const interval = p.rsi * J;
  for (const [from, to] of ranges) {
    if (!(0 <= from && from <= to && to < count)) throw new Error("AEC : plage hors des valeurs décodées");
    let last = 0;
    for (let i = from - (from % interval); i <= to; i++) {
      const v = res[i];
      if (i % interval === 0) last = v;
      else {
        if (v > xmax) throw new Error("AEC : résidu hors limites");
        const theta = last < xmax - last ? last : xmax - last;
        if (v <= 2 * theta) last = v & 1 ? last - ((v + 1) >>> 1) : last + (v >>> 1);
        else last = last < xmax - last ? v : xmax - v;
      }
      if (i >= from) out[i] = last;
    }
  }
  return out;
}

/**
 * The samples `o` to `to` of a split block of k bits (the most frequent kind, so the hottest code, apart to be optimized
 * early): their high parts as fundamental sequences, then their low parts. The reader's state in `st` (the bits held,
 * their count, the next byte), read and written back. Returns where the block ends.
 */
function splitBlock(data: Uint8Array, res: Uint32Array, o: number, to: number, k: number, st: Float64Array): number {
  let a = st[0];
  let h = st[1];
  let t = st[2];
  const from = o;
  for (; o < to; o++) {
    let z = 0;
    while (a === 0) {
      z += h;
      h = 0;
      while (h <= 24 && t < data.length) {
        a = ((a << 8) | data[t++]) >>> 0;
        h += 8;
      }
      if (h === 0) throw new Error("AEC : données tronquées");
    }
    const lead = Math.clz32(a) - (32 - h);
    h -= lead + 1;
    a &= (1 << h) - 1;
    res[o] = z + lead;
  }
  if (k) {
    const mask = (1 << k) - 1;
    const scale = 2 ** k;
    for (let i = from; i < to; i++) {
      if (h < k) {
        while (h <= 24 && t < data.length) {
          a = ((a << 8) | data[t++]) >>> 0;
          h += 8;
        }
        if (h < k) throw new Error("AEC : données tronquées");
      }
      h -= k;
      res[i] = res[i] * scale + ((a >>> h) & mask);
      a &= (1 << h) - 1;
    }
  }
  st[0] = a;
  st[1] = h;
  st[2] = t;
  return o;
}
