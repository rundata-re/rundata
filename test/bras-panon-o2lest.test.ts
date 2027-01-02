import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { CIREST, distributeur, RELEVES } from "../src/eau/distributeurs.js";
import { coupuresEau, muetPour } from "../src/tools/coupures.js";
import { communeFaq } from "../src/web/commune-texte.js";
import { buildCoupures } from "../src/web/data.js";
import { coupuresCommunePage, eauFaq, waterLive } from "../src/web/coupures.js";
import { pageOf } from "../src/web/places.js";

// Bras-Panon: O2LEST succeeds runéo on 01/01/2027 (runéo's flash info of 18/12/2026). Nothing changes before that day,
// everything at its midnight in La Réunion; the new distributor credited to runéo's notice, never to the ARS, whose
// samples still name runéo; its notices read through the CIREST, as at the other communes O2LEST serves; its site
// not linked.
const AVANT = new Date("2026-12-31T19:59:00Z"); // 23:59 on 31/12 at La Réunion
const APRES = new Date("2026-12-31T20:00:00Z"); // 00:00 on 01/01
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const plain = (s: string) => s.replace(/[  ]/g, " ");

/** Every source answers, with no notice. */
function vide() {
  vi.stubGlobal("fetch", async (url: string) => (/json|wp-json/.test(url) ? new Response("[]") : new Response("<rss><channel></channel></rss>")));
}
afterEach(() => vi.unstubAllGlobals());

describe("Bras-Panon's distributor, from runéo to O2LEST on 01/01/2027", () => {
  it("is runéo until 31/12 at 23:59, O2LEST read through the CIREST from 00:00, said by runéo's notice", () => {
    expect(distributeur("Bras-Panon", AVANT)).toEqual({ nom: "runéo", site: "https://www.runeo.re/", avis: true });
    expect(distributeur("Bras-Panon", APRES)).toEqual({
      nom: "O2LEST", site: CIREST.site, avis: true, par: "la CIREST",
      annonce: { par: "runéo", depuis: "1er janvier 2027", lien: RELEVES["Bras-Panon"].lien },
    });
    // The same as at the other communes of the east O2LEST serves, the notice apart.
    const { annonce: _, ...rest } = distributeur("Bras-Panon", APRES)!;
    expect(rest).toEqual(distributeur("Saint-André", APRES));
    // No other commune changes.
    expect(Object.keys(RELEVES)).toEqual(["Bras-Panon"]);
  });

  it("says in the tool where the notices are read and who distributes, credited to runéo, with no link to O2LEST", async () => {
    vide();
    const c = new Cache(new MemoryStore(), () => AVANT.getTime());
    const avant = body(await coupuresEau(c, "Bras-Panon", AVANT));
    expect(avant.avis_lus_sur).toEqual({ publie_par: "runéo", distributeur: "runéo", lien: "https://www.runeo.re/" });
    expect(avant.resume).toContain("sur le site de runéo");
    expect(avant.resume).toContain("D'après l'ARS, runéo y distribue l'eau.");

    const apres = body(await coupuresEau(new Cache(new MemoryStore(), () => APRES.getTime()), "Bras-Panon", APRES));
    expect(apres.avis_lus_sur).toEqual({ publie_par: "la CIREST", distributeur: "O2LEST", lien: CIREST.site });
    expect(apres.resume).toContain("sur le site de la CIREST");
    expect(apres.resume).toContain("D'après runéo, O2LEST distribue l'eau à Bras-Panon depuis le 1er janvier 2027.");
    expect(apres.resume).not.toContain("D'après l'ARS");
    expect(JSON.stringify(apres)).not.toMatch(/o2lest\.re|runeo\.re/);
  });

  it("says it on the commune's water page and in both pages' questions", async () => {
    vide();
    const c = new Cache(new MemoryStore(), () => APRES.getTime());
    const coupures = { value: await buildCoupures(c, APRES), fetchedAt: APRES };
    const page = plain(coupuresCommunePage("https://rundata.re", pageOf("bras-panon")!, { coupures }, APRES));
    expect(page).toContain("<p><b>O2LEST</b> distribue l'eau à Bras-Panon depuis le 1er janvier 2027, d'après runéo.</p>");
    expect(page).toContain(`<a href="${CIREST.site}" rel="noopener">les avis de la CIREST</a>`);
    expect(page).not.toMatch(/o2lest\.re|runeo\.re/);
    expect(page).not.toContain("<b>runéo</b>");
    expect(eauFaq("Bras-Panon", undefined, APRES)[0].a).toBe("O2LEST depuis le 1er janvier 2027, d'après runéo.");
    expect(eauFaq("Bras-Panon", undefined, AVANT)[0].a).toBe("Runéo, d'après l'ARS.");
    expect(plain(communeFaq("Bras-Panon", "bras-panon", [], APRES)[0].a)).toMatch(/^O2LEST depuis le 1er janvier 2027, d'après runéo\. Les avis de coupure sont sur/);
    expect(plain(communeFaq("Bras-Panon", "bras-panon", [], AVANT)[0].a)).toMatch(/^runéo, d'après le contrôle sanitaire de l'ARS\./);
  });

  it("leaves it out of the commune page's water tile, and takes the silent feed of the distributor of that hour", async () => {
    vide();
    const c = new Cache(new MemoryStore(), () => AVANT.getTime());
    const coupures = { value: await buildCoupures(c, AVANT), fetchedAt: AVANT };
    const p = pageOf("bras-panon")!;
    // The tile no longer names it: the page's questions do, tested above.
    expect(waterLive(p, { coupures }, APRES)!.detail).not.toMatch(/distributeur|runéo|O2LEST/);
    const runeo = { site: "https://www.runeo.re/", de: "de runéo" };
    const cirest = { site: CIREST.site, de: "de la CIREST" };
    expect(muetPour([runeo], "Bras-Panon", undefined, AVANT)).toBe(runeo);
    expect(muetPour([runeo], "Bras-Panon", undefined, APRES)).toBeUndefined();
    expect(muetPour([cirest], "Bras-Panon", undefined, APRES)).toBe(cirest);
  });
});
