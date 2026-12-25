import { describe, expect, it } from "vitest";
import { chiffres, inventaire } from "../src/chiffres.js";
import { INSEE } from "../src/places/insee.js";
import { toutesLesSources } from "../src/server.js";
import { resume } from "../src/tools/resume.js";
import { aujourdhuiPage } from "../src/web/aujourdhui.js";
import { communePage } from "../src/web/commune.js";
import { chiffresPage } from "../src/web/chiffres.js";
import { monumentsCouche } from "../src/web/couches.js";
import { homePage } from "../src/web/home.js";
import { pageOf } from "../src/web/places.js";
import { FICHIER_DU, MONUMENTS, ofCommune, protege, SOURCE } from "../src/vie/monuments.js";

const NOW = new Date("2026-11-03T08:00:00Z");

describe("the historic monuments (vie/monuments.ts)", () => {
  it("are those of the base Mérimée protected now, each with its communes", () => {
    // 206 rows of 974 in the file of 29/10/2026: a notice that only sends to another, and a delisted chimney, left out.
    expect(MONUMENTS.length).toBe(204);
    expect(MONUMENTS.some((m) => m.ref === "PA97400065")).toBe(false);
    expect(new Set(MONUMENTS.map((m) => m.ref)).size).toBe(MONUMENTS.length);
    const codes = new Set(Object.values(INSEE));
    for (const m of MONUMENTS) {
      expect(m.ref).toMatch(/^PA\d{8}$|^PA974\d{5}$/);
      expect(m.nom, m.ref).not.toBe("");
      expect(m.insee.every((c) => codes.has(c)), m.ref).toBe(true);
    }
    expect(MONUMENTS.filter((m) => m.lon != null).length).toBe(202);
    expect(FICHIER_DU).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(SOURCE.licence).toBe("Licence Ouverte Etalab 2.0");
  });

  it("write their names and addresses with French quotes, without a space too many", () => {
    // The base writes « " Mon Repos " »: no space inside the quotes, and never two in a row.
    expect(MONUMENTS.find((m) => m.ref === "PA97400071")?.nom).toBe("Propriété « Mon Repos »");
    for (const m of MONUMENTS) {
      for (const s of [m.nom, m.adresse ?? ""]) {
        expect(s, m.ref).not.toMatch(/« \s|\s »|\s\s/);
        expect(s, m.ref).not.toContain('"');
      }
    }
  });

  it("put a monument on two communes under both", () => {
    const lazarets = (nom: string) => ofCommune(nom).find((m) => m.nom === "Lazarets de la Grande Chaloupe");
    expect(lazarets("Saint-Denis")).toBeDefined();
    expect(lazarets("La Possession")).toBeDefined();
  });

  it("say their protection and their centuries", () => {
    const m = { ref: "PA00000000", nom: "x", insee: ["97411"], protection: "inscrit", partiel: true, siecles: ["18e", "19e"] } as const;
    expect(protege(m)).toBe("inscrit en partie · 18e et 19e s.");
    expect(protege({ ...m, partiel: undefined, protection: "classé", siecles: undefined })).toBe("classé");
  });
});

describe("a commune's monuments on its fiche, a line on its day's page", () => {
  const fiche = (slug: string) => communePage("https://rundata.re", pageOf(slug)!, { place: null, commune: null }, NOW);
  const section = (slug: string) => fiche(slug).replace(/[\u00a0\u202f]/g, " ").match(/<section id="patrimoine".*?<\/section>/s)?.[0];

  it("lists them folded whole on the fiche, each to its notice, the other commune said, the base credited", () => {
    const html = section("saint-denis")!;
    expect(html).toMatch(/^<section id="patrimoine" aria-labelledby="h-patrimoine"><details class="card plus cplie"><summary><h2 id="h-patrimoine">Monuments historiques <span class="nw">à Saint-Denis<\/span> <span class="note">· \d+<\/span><\/h2><\/summary>/);
    expect(html).toContain('<a href="https://pop.culture.gouv.fr/notice/merimee/PA97400026" rel="noopener">Lazarets de la Grande Chaloupe</a> <span class="note">inscrit · 19e s. · aussi à La Possession</span>');
    expect(html).toMatch(/<p>\d+ monuments classés ou inscrits, d'après la base Mérimée du ministère de la Culture, liste du 29\/10\/2026 : chaque nom mène à sa notice\.<\/p>/);
    // Its source said with the page's others, at its end.
    expect(fiche("saint-denis")).toContain("Immeubles protégés au titre des Monuments historiques (base Mérimée)\u00a0— Licence Ouverte Etalab 2.0");
    expect(section("cilaos")).toContain("<p>Un monument classé ou inscrit, d'après la base Mérimée du ministère de la Culture, liste du 29/10/2026 : chaque nom mène à sa notice.</p>");
    // None in the base: nothing on the fiche.
    expect(section("les-trois-bassins")).toBeUndefined();
  });

  it("is a line on the day's page, to the fiche's list, no more the list", () => {
    const p = pageOf("saint-denis")!;
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, {}, NOW), null);
    const n = ofCommune("Saint-Denis").length;
    expect(html).toContain(`<p class="note"><a href="/communes/saint-denis#patrimoine">Les ${n} monuments historiques de Saint-Denis</a>, sur la fiche de la commune.</p>`);
    expect(html).not.toContain('id="h-patrimoine"');
    expect(html).not.toContain("pop.culture.gouv.fr");
    const cilaos = pageOf("cilaos")!;
    expect(aujourdhuiPage("https://rundata.re", cilaos, resume(cilaos, {}, NOW), null)).toContain(">Le monument historique de Cilaos</a>");
    const none = pageOf("les-trois-bassins")!;
    const without = aujourdhuiPage("https://rundata.re", none, resume(none, {}, NOW), null);
    expect(without).not.toContain("#patrimoine");
    expect(without).not.toContain("base Mérimée");
  });
});

describe("the monuments' layer of /carte", () => {
  it("has those with a point, each leading to its commune's monuments", () => {
    const j = monumentsCouche(MONUMENTS, FICHIER_DU);
    expect(j.objets.length).toBe(202);
    // A place near them, not the building itself: their points stand tens to hundreds of metres from their address.
    expect(j.precision).toBe("lieu");
    expect(j.objets.every((o) => o.precision === "lieu")).toBe(true);
    const l = j.objets.find((o) => o.nom === "Lazarets de la Grande Chaloupe")!;
    expect([l.commune, l.lien]).toEqual(["Saint-Denis, La Possession", "/communes/saint-denis#patrimoine"]);
    expect(l.infos).toEqual({ type: "inscrit · 19e s.", notice: "https://pop.culture.gouv.fr/notice/merimee/PA97400026" });
  });
});

describe("the monuments' category", () => {
  it("is a section of /chiffres with its source, never a tile of the home page", () => {
    const html = chiffresPage("https://rundata.re", chiffres(toutesLesSources(), undefined, NOW, 0), inventaire(toutesLesSources()));
    // With the SIT's remarkable places (vie/decouvrir.ts).
    const at = html.indexOf('<h3 id="sources-patrimoine">Patrimoine <small>· 2 sources</small></h3>');
    expect(at).toBeGreaterThan(0);
    expect(html.slice(at, html.indexOf("<h3", at + 1))).toContain("Immeubles protégés au titre des Monuments historiques (base Mérimée)");
    const home = homePage("https://rundata.re", null, NOW);
    const grid = home.slice(home.indexOf('<ul class="tiles"'), home.indexOf("</ul>", home.indexOf('<ul class="tiles"')));
    expect(grid).not.toContain("k-patrimoine");
    expect(grid).not.toContain("Patrimoine");
    // The two without a page stay there.
    expect(grid).toContain('class="tile k-services wide');
    expect(grid).toContain('class="tile k-terrain wide');
  });
});
