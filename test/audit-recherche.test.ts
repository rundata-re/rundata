import { describe, expect, it } from "vitest";
import { communePage } from "../src/web/commune.js";
import { tracePage } from "../src/web/domains.js";
import { homePage } from "../src/web/home.js";
import { auDernierMot, DESCRIPTION_MAX } from "../src/web/pages.js";
import { pageOf } from "../src/web/places.js";

// What the search audit of 26/12/2026 changed: a description within 155 characters, a hike's own title, and the two pages
// cut from the agenda linked from the tiles that lead to it.
const NOW = new Date("2026-12-26T06:00:00Z");
const O = "https://rundata.re";
const title = (html: string) => /<title>([^<]*)<\/title>/.exec(html)![1].replace(/&#39;/g, "'");

describe("a description past 155 characters, as the layout gives it", () => {
  it("keeps its last whole clause, with a full stop, never a figure without its unit or a day without its hour", () => {
    expect(DESCRIPTION_MAX).toBe(155);
    const mer = "La mer à La Réunion (974) plage par plage : l'eau de 25,1 °C à 25,6 °C, mesurée par satellite le 05/11, et la houle prévue à partir du 06/11, jusqu'à 2,3 m.";
    expect(auDernierMot(mer)).toBe("La mer à La Réunion (974) plage par plage : l'eau de 25,1 °C à 25,6 °C, mesurée par satellite le 05/11, et la houle prévue à partir du 06/11.");
    const avis = "La Plaine-des-Palmistes (974) : eau à ne pas boire dans les secteurs de l'avis ; 5 avis de la CIREST / CISE Réunion en cours ou à venir, lus le 24/10 à 08:00.";
    expect(auDernierMot(avis)).toBe("La Plaine-des-Palmistes (974) : eau à ne pas boire dans les secteurs de l'avis ; 5 avis de la CIREST / CISE Réunion en cours ou à venir.");
    // Within the limit: as it is.
    expect(auDernierMot("Courte.")).toBe("Courte.");
    expect(auDernierMot("x".repeat(155))).toBe("x".repeat(155));
  });

  it("closes a quotation it cuts, its end said by « … », and cuts between two words when no clause is long enough", () => {
    const quote = "Hors gestion ONF ; sur la carte de l'ONF : « Fermé le 02/06/26 · Désordres constatés, glissements de terrain incompatibles avec la présence de randonneurs ».";
    const cut = auDernierMot(quote);
    expect(cut).toBe("Hors gestion ONF ; sur la carte de l'ONF : « Fermé le 02/06/26 · Désordres constatés, glissements de terrain incompatibles avec la présence de… »");
    expect(cut.length).toBeLessThanOrEqual(155);
    const mots = `${"mot ".repeat(50)}fin`;
    expect(auDernierMot(mots)).toMatch(/^(mot )+mot…$/);
    expect(auDernierMot(mots).length).toBeLessThanOrEqual(155);
  });
});

describe("the titles of the audit", () => {
  it("names the GR R2 by what it is, within 60 characters", () => {
    const t = title(tracePage(O, "randonnee", "gr-r2", "GR R2", null, NOW));
    expect(t).toBe("GR R2, la traversée de l'île : trace GPX · La Réunion (974)");
    expect(t.length).toBeLessThanOrEqual(60);
  });
});

describe("the concerts and the weekend, linked from the tiles that lead to the agenda", () => {
  const liens = ['<a href="/evenements/concerts" class="lien-entier">Concerts\u00a0→</a>', '<a href="/evenements/ce-week-end" class="lien-entier">Ce\u00a0week-end\u00a0→</a>'];

  it("on a commune's page, in its Sorties tile", () => {
    const html = communePage(O, pageOf("saint-paul")!, { place: null, commune: null }, NOW);
    const tuile = html.slice(html.indexOf("Sorties"), html.indexOf("</li>", html.indexOf("Sorties")));
    for (const l of liens) expect(tuile).toContain(l);
  });

  it("on the home page, in its Événements tile", () => {
    const html = homePage(O, null, NOW);
    const debut = html.indexOf('class="tile k-agenda');
    expect(debut).toBeGreaterThan(-1);
    const tuile = html.slice(debut, html.indexOf("</li>", debut));
    expect(tuile).toContain(`<p class="tl">${liens.join(" · ")}</p>`);
  });
});
