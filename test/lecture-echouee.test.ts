import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Cache, illisible, MemoryStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { fraicheur, sourceMuette } from "../src/tools/fraicheur.js";
import { injoignable } from "../src/tools/injoignable.js";
import { UpstreamError } from "../src/types.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import { unzip } from "../src/zip.js";

// On 01/12/2026, a text of Météo-France's vigilance in a shape our code did not read made every read fail for hours,
// and /vigilance said « Météo-France ne répond pas » when it did. A source that does not answer (no answer, the network,
// an HTTP 5xx) and one that answers but that our read fails on (our code, an HTTP 4xx) are said apart.
const T0 = Date.parse("2026-12-01T06:00:00Z");

describe("a read that failed: the source silent, or its answer not read", () => {
  it("tells our read's failures and the site's refusals (4xx) from a source that does not answer", () => {
    expect(illisible(new TypeError("Cannot read properties of undefined (reading 'join')"))).toBe(true);
    expect(illisible(new UpstreamError("s", "HTTP 404", 404))).toBe(true);
    expect(illisible(new UpstreamError("s", "HTTP 403", 403))).toBe(true);
    expect(illisible(new UpstreamError("s", "HTTP 503", 503))).toBe(false);
    expect(illisible(new UpstreamError("s", "HTTP 520", 520))).toBe(false);
    expect(illisible(new UpstreamError("s", "HTTP 408", 408))).toBe(false);
    expect(illisible(new UpstreamError("s", "The operation was aborted"))).toBe(false);
  });

  it("serves the last copy as one not read, never naming the source as silent, and its breaker says it again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let t = T0;
    const store = new MemoryStore();
    const cache = new Cache(store, () => t);
    await store.put("k", { value: "avant", fetchedAt: T0 - 10 * 60_000, from: "mf_vigilance" });
    const c = await cache.get("k", 5 * 60, async () => { throw new TypeError("Cannot read properties of undefined (reading 'join')"); });
    expect(c).toMatchObject({ value: "avant", stale: true, illisible: true, from: "mf_vigilance" });
    expect(c.source).toBeUndefined();
    expect((await store.get("k"))?.echec).toMatchObject({ illisible: true });
    // Another process, the breaker open: the same copy, said the same way.
    t += 30_000;
    const other = await new Cache(store, () => t).get("k", 5 * 60, async () => "jamais");
    expect(other).toMatchObject({ stale: true, illisible: true });
    expect(other.source).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("still names a source that does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = new MemoryStore();
    await store.put("k", { value: "avant", fetchedAt: T0 - 10 * 60_000 });
    const c = await new Cache(store, () => T0).get("k", 5 * 60, async () => { throw new UpstreamError("mf_vigilance", "HTTP 503", 503); });
    expect(c).toMatchObject({ stale: true, source: "mf_vigilance" });
    expect(c.illisible).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("says, in an answer's warning, that the source answers but rundata.re cannot read it", () => {
    const nom = (id: string) => (id === "mf_vigilance" ? "Vigilance de Météo-France" : undefined);
    const lue = { key: "vigilance", fetchedAt: Date.parse("2026-12-01T03:11:00Z"), stale: true, freshSeconds: 300, illisible: true as const, from: "mf_vigilance" };
    const { avertissement } = fraicheur({}, [lue], new Date(T0), { nom });
    expect(avertissement).toBe("La source « Vigilance de Météo-France » répond, mais rundata.re n'arrive pas à lire ce qu'elle publie : ce qui vient d'elle date de la lecture du 01/12 à 07:11.");
    expect(avertissement).not.toContain("pas répondu");
    // A source that did not answer: the words as before.
    const muette = fraicheur({}, [{ ...lue, illisible: undefined, source: "mf_vigilance" }], new Date(T0), { nom }).avertissement;
    expect(muette).toContain("n'a pas répondu à la dernière lecture de rundata.re");
    expect(sourceMuette("Séismes", new Date(T0), false, true)).toContain("répond, mais rundata.re n'arrive pas à lire ce qu'elle publie");
  });

  it("says it on a site's notice too", () => {
    const now = new Date(T0);
    expect(injoignable("le site de la CIREST", "01/12 07:00", "01/12 10:00", now, true, true).texte).toBe("Lu le 01/12 à 07:00 : depuis, le site de la CIREST répond, mais rundata.re n'arrive pas à lire ce qu'il publie. Ce qui suit peut avoir changé : voir son site.");
    expect(injoignable("le site de la CIREST", undefined, "01/12 10:00", now, true, true).texte).toBe("Le site de la CIREST répond, mais rundata.re n'a pas pu lire ce qu'il publie à sa dernière lecture (le 01/12 à 10:00)\u00a0: on ne sait donc pas ici ce qu'il annonce en ce moment.");
    expect(injoignable("le site de la CIREST", undefined, "01/12 10:00", now, true, true).court).toBe("rundata.re n'a pas pu lire ce site à sa dernière lecture (le 01/12 à 10:00)");
    expect(injoignable("le site de la CIREST", "01/12 07:00", "01/12 10:00", now, true, true).court).toBe("lu le 01/12 à 07:00, rundata.re n'arrive plus à le lire");
    expect(injoignable("le site de la CIREST", "01/12 07:00", "01/12 10:00", now).texte).toContain("n'a pas répondu depuis");
  });

  it("says on /vigilance whether Météo-France does not answer or answers and is not read", async () => {
    const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
    const f = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer, (n) => n === "CDPV95_FMEE_.txt");
    const v = mf.parse(JSON.parse(f.get("CDPV95_FMEE_.txt")!));
    const now = new Date("2026-10-22T14:00:00Z");
    const page = (more: object) => vigilancePage("https://rundata.re", { value: v, fetchedAt: new Date("2026-10-22T12:10:00Z"), stale: true, ...more }, now);
    const lue = page({ illisible: true });
    expect(lue).toContain("Depuis, le site de Météo-France répond, mais rundata.re n'arrive pas à lire son bulletin : c'est le dernier bulletin lu, un plus récent est peut-être paru.");
    expect(lue).not.toContain("ne répond pas");
    expect(page({ source: "mf_vigilance" })).toContain("Depuis, le site de Météo-France ne répond pas : c'est le dernier bulletin que rundata.re a pu lire, un plus récent est peut-être paru.");
  });
});
