import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { lues, RELEVES } from "../src/eau/distributeurs.js";
import { coupuresEau } from "../src/tools/coupures.js";
import { tapNote } from "../src/tools/eau.js";
import { enumeration } from "../src/tools/format.js";
import { avisLus } from "../src/web/coupures.js";
import { buildCoupures } from "../src/web/data.js";
import { coupuresPage, couvertureCourte } from "../src/web/domains.js";
import { distributeursLus } from "../src/web/eau-cyclone.js";

// The communes whose notices are read, and the distributors read, follow the hour of the page or answer they are
// written in, as the rest of it does (waterLive, muetPour): a commune whose distributor changes at midnight (RELEVES)
// is read or not from that midnight, in a page or answer drawn for that hour. Here an invented change: La Possession
// to a distributor whose notices are not read, the only commune of Eaux de La Possession, from 01/01/2027.
const AVANT = new Date("2026-12-31T19:59:00Z"); // 23:59 on 31/12 at La Réunion
const APRES = new Date("2026-12-31T20:00:00Z"); // 00:00 on 01/01
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const releves = RELEVES as Record<string, (typeof RELEVES)[string]>;

beforeAll(() => {
  releves["La Possession"] = { ars: "AUTRE DISTRIBUTEUR", depuis: APRES.toISOString(), dit: "1er janvier 2027", par: "un essai", lien: "https://exemple.re/" };
});
afterAll(() => {
  delete releves["La Possession"];
});
afterEach(() => vi.unstubAllGlobals());

/** Every source answers, with no notice. */
function vide() {
  vi.stubGlobal("fetch", async (url: string) => (/json|wp-json/.test(url) ? new Response("[]") : new Response("<rss><channel></channel></rss>")));
}

describe("the communes and distributors read, at the hour of the page", () => {
  it("lose a commune whose distributor's notices are no longer read from its midnight, not before", () => {
    expect(lues(AVANT)).toContain("La Possession");
    expect(lues(APRES)).not.toContain("La Possession");
    expect(lues(APRES)).toHaveLength(lues(AVANT).length - 1);
    expect(avisLus("La Possession", AVANT)).toBe(true);
    expect(avisLus("La Possession", APRES)).toBe(false);
    // Its distributor read for no other commune: one less in « Les avis de N distributeurs sont relus ».
    expect(distributeursLus(APRES)).toBe(distributeursLus(AVANT) - 1);
  });

  it("are those of that hour in the tool's coverage and the page's list, its link and its tap note", async () => {
    vide();
    const at = async (now: Date) => {
      const c = new Cache(new MemoryStore(), () => now.getTime());
      return { outil: body(await coupuresEau(c, undefined, now)), page: await buildCoupures(c, now) };
    };
    const [avant, apres] = [await at(AVANT), await at(APRES)];
    expect(avant.outil.couverture).toContain(`Avis lus pour ${enumeration(lues(AVANT))} (`);
    expect(apres.outil.couverture).toContain(`Avis lus pour ${enumeration(lues(APRES))} (`);
    expect(avant.page.communes_suivies).toEqual(lues(AVANT));
    expect(apres.page.communes_suivies).toEqual(lues(APRES));
    // « Avis lus pour 23 communes », its link to the list at the foot of /coupures-eau.
    expect(couvertureCourte(avant.page.couverture, AVANT)).toContain(`>${lues(AVANT).length} communes</a>`);
    expect(couvertureCourte(apres.page.couverture, APRES)).toContain(`>${lues(APRES).length} communes</a>`);
    expect(tapNote("page", AVANT)).toContain(`(${enumeration(lues(AVANT))})`);
    expect(tapNote("outil", APRES)).toContain(`(${enumeration(lues(APRES))})`);
  });
});

describe("the island map of /coupures-eau, at the hour of the page", () => {
  // Bras-Panon read through runéo until 31/12, through the CIREST from 01/01 at 00:00 (RELEVES): runéo silent, the
  // commune is said silent on a page drawn before that midnight, and no longer on a page drawn from it.
  const value = (now: Date) => ({
    communes_suivies: ["Bras-Panon"], avis: [], ne_pas_boire: [],
    injoignable: [{ site: "https://www.runeo.re/", de: "runéo", texte: "Le site runéo n'a pas répondu." }],
    resume: "", couverture: "", a_savoir: "", sources: [], avis_lus_le: now.toISOString(),
  });
  const map = (now: Date) => coupuresPage("https://rundata.re", { value: value(now) as never, fetchedAt: now.getTime(), stale: false }, now);
  const said = (html: string) => html.match(/aria-label="Bras-Panon : ([^"]*)"/)?.[1] ?? "";

  it("judges Bras-Panon silent or not from the now it is given", () => {
    expect(said(map(AVANT))).toBe("site sans réponse à la dernière lecture, voir le détail");
    expect(said(map(APRES))).toBe("aucun avis en cours (site lu), voir le détail");
  });
});
