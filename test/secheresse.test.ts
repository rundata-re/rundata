import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { parse } from "../src/providers/vigieau.js";
import { heuresDites } from "../src/tools/format.js";
import { INSEE } from "../src/places/insee.js";
import * as arrete from "../src/providers/arrete-secheresse.js";
import { enVigueur, plusRecent, restrictionsEau, tableTientEncore } from "../src/tools/secheresse.js";
import * as raa from "../src/providers/raa.js";
import { buildSecheresse } from "../src/web/data.js";
import { secheresseLive, secheressePage, wholeName } from "../src/web/domains.js";
import { deadAnchors, doubleIds, mapLinks, tabStops } from "./cartes.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// VigiEau on 24/10/2026: the drought order of 10/10/2026, Saint-Joseph in crisis.
const raw = readFileSync(new URL("./fixtures/vigieau/zones_974.json", import.meta.url), "utf8");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore());

describe("restrictions d'eau", () => {
  beforeEach(() => vi.stubGlobal("fetch", async () => new Response(raw, { headers: { "content-type": "application/json" } })));
  afterEach(() => vi.unstubAllGlobals());

  it("reads three zones per commune, by its INSEE code", () => {
    const zones = parse(JSON.parse(raw));
    expect(zones).toHaveLength(72);
    expect(zones.find((z) => z.insee === "97412" && z.ressource === "AEP")).toMatchObject({ niveau: "crise", depuis: "2026-10-10" });
    expect(zones.every((z) => z.usages.every((u) => !/[​-‍]/.test(u.nom)))).toBe(true);
  });

  it("sums up the island", async () => {
    const b = body(await restrictionsEau(cache(), undefined));
    // VigiEau still serves the order of 09/10/2026: the levels are those of the order of 12/11/2026 (providers/arrete-secheresse.ts).
    expect(b.resume).toBe("Sécheresse à La Réunion (arrêté n°2026-2094/SG/SCOPP/BCPE du 12/11/2026, en vigueur depuis le 12/11/2026). Eau du robinet : crise à Saint-Joseph\u00a0; alerte renforcée dans 9 communes\u00a0; alerte dans 13 communes\u00a0; vigilance à Sainte-Rose.");
    expect(b.communes[0]).toEqual({
      commune: "Saint-Joseph", eau_du_robinet: "crise", rivieres_et_sources: "crise", nappes: "crise",
      vigieau_differe: [{ commune: "Saint-Joseph", ressource: "rivières et sources", arrete: "crise", vigieau: "alerte renforcée" }],
    });
    expect(b.communes).toHaveLength(24);
  });

  it("leads from each commune of the map to its row of the table", async () => {
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(mapLinks(page)).toHaveLength(24);
    expect(tabStops(page)).toBe(0);
    expect(mapLinks(page).find((l) => l.href === "#c-saint-joseph")?.label).toBe("Saint-Joseph : eau du robinet\u00a0: crise, voir le détail");
    expect(deadAnchors(page)).toEqual([]);
    expect(doubleIds(page)).toEqual([]);
  });

  it("writes VigiEau's hours as the kit does: « de 18 h à 8 h », never « de 18h à 8h »", async () => {
    expect(raw).toContain("arrosés de 18h à 8h");
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(page).toMatch(/arrosés de 18\u00a0h à\s8\u00a0h</);
    expect((page.match(/<small>[^<]*<\/small>/g) ?? []).filter((x) => /\dh\b|\dh\d/.test(x))).toEqual([]);
    expect(heuresDites("entre 7h30 et 19h00, 24h/24, 8 heures")).toBe("entre 07:30 et 19\u00a0h, 24h/24, 8 heures");
  });

  it("keeps the word after an hour: « entre 6 h et 20 h », never « 6 het 20 h »", async () => {
    expect(heuresDites("Interdiction entre 6h et 20h")).toBe("Interdiction entre 6\u00a0h et 20\u00a0h");
    expect(heuresDites("Interdiction entre 6 h et 20 h")).toBe("Interdiction entre 6\u00a0h et 20\u00a0h");
    expect(heuresDites("à partir de 6h30")).toBe("à partir de 06:30");
    expect(heuresDites("avant 20 h")).toBe("avant 20\u00a0h");
    expect(heuresDites("de 8h-12h")).toBe("de 8\u00a0h-12\u00a0h");
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(page).toContain('<td data-label="crise">Interdiction entre 6\u00a0h et 20\u00a0h</td>');
    expect(page).not.toMatch(/\d\u00a0h(?:et|à|de)\b/);
  });

  it("says what each level means once, in « Comment lire cette page », not above the table; the tool's scale unchanged", async () => {
    const b = body(await restrictionsEau(cache(), undefined));
    expect(b.echelle).toBe("Du moins au plus sévère : vigilance (économiser l'eau), alerte, alerte renforcée, crise (seuls les usages prioritaires : santé, salubrité, sécurité).");
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    const head = page.slice(page.indexOf('id="h-communes-eau"'), page.indexOf("<table"));
    expect(head).not.toContain("<ul");
    expect(page.match(/économiser l(?:'|&#39;)eau/g)).toHaveLength(1);
    expect(page.match(/seuls les usages prioritaires/g)).toHaveLength(1);
    expect(page).not.toContain("Du moins au plus sévère");
  });

  it("draws its legend as the charter of the maps wants: each colour as a square then its word, never a coloured word, and nothing else", async () => {
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(page).toContain('<span><svg viewBox="-37 -37 74 74" aria-hidden="true"><rect x="-30" y="-30" width="60" height="60" rx="8" style="fill:#862e9c"/></svg>crise<span class="sr">\u00a0</span></span>');
    const figure = page.slice(page.indexOf('<figure class="card mapcard">'), page.indexOf("</figure>"));
    expect(figure).not.toContain('class="mls"');
    expect(figure).not.toContain("2094");
    expect(page).not.toContain('<span style="color:');
  });

  it("says the order's number once at the top with its link, and once more in VigiEau's note only", async () => {
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    // From the title to « Comment lire cette page », the sources' credits aside.
    const shown = page.slice(page.indexOf("<h1>"), page.indexOf('id="h-lire"')).replace(/<p class="sources">[\s\S]*?<\/p>/g, "");
    expect(shown.match(/n°2026-2094\/SG\/SCOPP\/BCPE du 12\/11\/2026/g)).toHaveLength(2);
    expect(shown).toContain('<a href="https://www.reunion.gouv.fr/contenu/telechargement/54342/411078/file/">arrêté préfectoral n°2026-2094/SG/SCOPP/BCPE du 12/11/2026</a>');
    expect(shown).toContain("VigiEau affiche encore l&#39;arrêté précédent");
  });

  it("gives no column to a level no commune has, leaves empty a cell the order does not fill, and has no table without a restriction", async () => {
    const d = await buildSecheresse(cache());
    const crise = d.interdits.find((x) => x.niveau === "crise")!;
    const sans = {
      ...d,
      interdits: d.interdits.filter((x) => x.niveau !== "vigilance").map((x) => (x === crise ? { ...x, restrictions: x.restrictions.filter((r) => r.usage !== "Arrosage des pelouses") } : x)),
    };
    const uses = (page: string) => page.slice(page.indexOf('<table class="drought niveaux usages">'), page.indexOf("</table>", page.indexOf('<table class="drought niveaux usages">')));
    const t = uses(secheressePage("https://rundata.re", { value: sans, fetchedAt: new Date(), stale: false }));
    expect(t.match(/<th scope="col">/g)).toHaveLength(4);
    expect(t).not.toContain(">vigilance</span>");
    expect(t).toMatch(/<th scope="row">Arrosage des pelouses<\/th><td data-label="alerte">Interdit<\/td><td data-label="alerte renforcée">Interdit<\/td><td><\/td><\/tr>/);
    expect(t).not.toMatch(/—|non concerné/);
    const vide = secheressePage("https://rundata.re", { value: { ...d, communes: [], interdits: [], resume: "Aucune restriction d'eau en vigueur à La Réunion." }, fetchedAt: new Date(), stale: false });
    expect(vide).not.toContain("<table");
    expect(vide).not.toContain('id="h-interdits"');
    expect(vide).toContain("Aucune restriction d&#39;eau en vigueur à La Réunion.");
  });

  it("writes each level's pill in a text readable on its official colour, at least 4.5:1, the colour unchanged", async () => {
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    // White on the purple of « crise » (7.28:1), black on the red of « alerte renforcée » (5.46:1); the sheet's dark ink elsewhere.
    expect(page).toContain('<span class="lvl" style="--c:#862e9c;color:#fff">crise</span>');
    expect(page).toContain('<span class="lvl" style="--c:#f03e3e;color:#000">alerte renforcée</span>');
    expect(page).toContain('<span class="lvl" style="--c:#ff922b">alerte</span>');
  });

  it("says what a private person may not do in a commune", async () => {
    const b = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(b.resume).toBe("Restrictions d'eau à Saint-Joseph : crise pour l'eau du robinet\u00a0; crise pour les nappes souterraines, crise pour les rivières et sources, d'après l'arrêté n°2026-2094/SG/SCOPP/BCPE du 12/11/2026, en vigueur depuis le 12/11/2026.");
    const usages = b.restrictions_eau_du_robinet.map((r: { usage: string }) => r.usage);
    expect(usages).toContain("Arrosage des pelouses");
    expect(usages).not.toContain("Arrosage des golfs");
    expect(b.restrictions_eau_du_robinet.find((r: { usage: string }) => r.usage === "Arrosage des jardins potagers").restriction).toBe("Interdiction entre 6 h et 20 h");
    expect(b.arrete).toMatchObject({ numero: "n°2026-2094/SG/SCOPP/BCPE", signe_le: "12/11/2026", en_vigueur_depuis: "12/11/2026", lien: "https://www.reunion.gouv.fr/contenu/telechargement/54342/411078/file/" });
  });

  it("gives a farmer's rules when asked", async () => {
    const b = body(await restrictionsEau(cache(), "Saint-Joseph", "exploitation"));
    // The withdrawals go by the level of the resource drawn from, not through the tap water (article 3).
    expect(b.restrictions_eau_du_robinet.map((r: { usage: string }) => r.usage)).not.toContain("Prélèvement d’eau pour l’irrigation par aspersion des cultures (hors périmètres irrigués)");
    expect(b.restrictions_puits_forages_rivieres["rivières et sources"]).toContainEqual({ usage: "Prélèvement d’eau pour l’irrigation par aspersion des cultures (hors périmètres irrigués)", restriction: "Interdiction" });
  });

describe("the order of 12/11/2026 while VigiEau serves the one it replaced", () => {
  const served = (edit: (z: Record<string, any>) => void = () => {}) => {
    const zones = JSON.parse(raw);
    for (const z of zones) edit(z);
    return JSON.stringify(zones);
  };
  const withVigieau = (json: string) => vi.stubGlobal("fetch", async () => new Response(json, { headers: { "content-type": "application/json" } }));
  afterEach(() => vi.unstubAllGlobals());

  it("gives Saint-Joseph, Saint-Leu and Saint-Denis the order's levels, VigiEau's beside them where they differ", async () => {
    withVigieau(raw);
    const sj = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(sj.niveaux).toEqual({ eau_du_robinet: "crise", rivieres_et_sources: "crise", nappes: "crise" });
    expect(sj.vigieau_differe).toEqual([{ commune: "Saint-Joseph", ressource: "rivières et sources", arrete: "crise", vigieau: "alerte renforcée" }]);
    const sl = body(await restrictionsEau(cache(), "Saint-Leu"));
    expect(sl.niveaux).toEqual({ eau_du_robinet: "alerte", rivieres_et_sources: "alerte", nappes: "vigilance" });
    expect(sl.vigieau_differe).toEqual([
      { commune: "Saint-Leu", ressource: "eau du robinet", arrete: "alerte", vigieau: "vigilance" },
      { commune: "Saint-Leu", ressource: "rivières et sources", arrete: "alerte", vigieau: "vigilance" },
    ]);
    const sd = body(await restrictionsEau(cache(), "Saint-Denis"));
    expect(sd.niveaux).toEqual({ eau_du_robinet: "alerte renforcée", rivieres_et_sources: "alerte renforcée", nappes: "alerte" });
    expect(sd.vigieau_differe).toBeUndefined();
  });

  it("says, dated, that VigiEau still shows the order of 10/10, before the levels", async () => {
    withVigieau(raw);
    const b = body(await restrictionsEau(cache(), undefined));
    expect(b.vigieau).toMatch(/^VigiEau affiche encore l'arrêté précédent, en vigueur depuis le 10\/10\/2026 \(VigiEau lu le \d\d\/\d\d \d\d:\d\d\)\. Les niveaux donnés ici sont ceux de l'arrêté n°2026-2094\/SG\/SCOPP\/BCPE du 12\/11\/2026, en vigueur depuis le 12\/11\/2026, qui le remplace\.$/);
    // Before the levels, so that an assistant says it first.
    expect(Object.keys(b).slice(0, 3)).toEqual(["arrete", "vigieau", "resume"]);
    expect(Object.keys(body(await restrictionsEau(cache(), "Saint-Leu"))).slice(0, 4)).toEqual(["lieu", "arrete", "vigieau", "resume"]);
    expect(b.sources.map((s: { source: string }) => s.source)).toEqual([arrete.SOURCE.nom, "Restrictions d'eau en cas de sécheresse (VigiEau, arrêtés préfectoraux)"]);
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(page).toContain('<a href="https://www.reunion.gouv.fr/contenu/telechargement/54342/411078/file/">arrêté préfectoral n°2026-2094/SG/SCOPP/BCPE du 12/11/2026</a>, en vigueur depuis le 12/11/2026.');
    expect(page).toContain("VigiEau affiche encore l&#39;arrêté précédent, en vigueur depuis le 10/10/2026");
    expect(page).toContain("VigiEau\u00a0: vigilance</small>");
  });

  it("drops the sentence once VigiEau serves the order, by its date or its file's number, never a date written in the code", async () => {
    for (const edit of [
      (z: Record<string, any>) => z.arrete && (z.arrete.dateDebutValidite = "2026-11-13T00:00:00.000Z"),
      (z: Record<string, any>) => z.arrete && (z.arrete.cheminFichier = "https://regleau.s3.gra.perf.cloud.ovh.net/arrete-restriction/1/a/Arr%C3%AAt%C3%A9%20n%C2%B02026-2094.pdf"),
    ]) {
      withVigieau(served(edit));
      const b = body(await restrictionsEau(cache(), undefined));
      expect(b.vigieau).toBeUndefined();
      expect(b.arrete.numero).toBe("n°2026-2094/SG/SCOPP/BCPE");
      // The same order on VigiEau: a level it gives otherwise is still said.
      expect(b.communes.find((c: { commune: string }) => c.commune === "Saint-Joseph").vigieau_differe).toHaveLength(1);
    }
  });

  it("leaves the table for VigiEau once it serves a later order", async () => {
    withVigieau(served((z) => z.arrete && (z.arrete.dateDebutValidite = "2026-12-05T00:00:00.000Z")));
    const b = body(await restrictionsEau(cache(), "Saint-Leu"));
    expect(b.niveaux).toEqual({ eau_du_robinet: "vigilance", rivieres_et_sources: "vigilance", nappes: "vigilance" });
    expect(b.vigieau).toBeUndefined();
    expect(b.vigieau_differe).toBeUndefined();
    expect(b.arrete).toMatch(/^https:\/\/regleau\./);
  });

  /** VigiEau once it serves order 2094 at the order's own levels (network water: the higher of the two), started on `date`,
   *  its file at `file` when given; `edit` then changes some zones. */
  const updated = (date: string, file?: string, edit: (z: Record<string, any>) => void = () => {}) =>
    served((z) => {
      const [sou, sup] = arrete.ARRETE.niveaux[`974${z.code.slice(-2)}`];
      const rank = (n: string) => ["vigilance", "alerte", "alerte_renforcee", "crise"].indexOf(n);
      z.niveauGravite = z.type === "SOU" ? sou : z.type === "SUP" ? sup : rank(sou) >= rank(sup) ? sou : sup;
      z.arrete.dateDebutValidite = date;
      if (file) z.arrete.cheminFichier = file;
      edit(z);
    });

  it("says nothing of VigiEau once it serves the order at the same levels, by its date or its file's number", async () => {
    for (const json of [
      updated("2026-11-12T00:00:00.000Z"),
      updated("2026-11-14T00:00:00.000Z", "https://regleau.s3.gra.perf.cloud.ovh.net/arrete-restriction/1/a/arrete%202094.pdf"),
    ]) {
      withVigieau(json);
      const ile = body(await restrictionsEau(cache(), undefined));
      expect(ile.vigieau).toBeUndefined();
      expect(ile.communes.filter((c: { vigieau_differe?: unknown }) => c.vigieau_differe)).toEqual([]);
      for (const c of ["Saint-Joseph", "Saint-Leu", "Saint-Denis", "Saint-Benoît", "Salazie"]) {
        const b = body(await restrictionsEau(cache(), c));
        expect(b.vigieau).toBeUndefined();
        expect(b.vigieau_differe).toBeUndefined();
        expect(b.arrete.numero).toBe("n°2026-2094/SG/SCOPP/BCPE");
      }
      const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
      expect(page).not.toContain("VigiEau\u00a0:");
      expect(page).not.toContain("VigiEau affiche encore");
      expect(page).toContain("arrêté préfectoral n°2026-2094/SG/SCOPP/BCPE du 12/11/2026</a>");
    }
  });

  it("still shows VigiEau's level for the one zone where it differs once it serves the order", async () => {
    // Saint-Leu's rivers: alert in the order, vigilance on VigiEau.
    withVigieau(updated("2026-11-12T00:00:00.000Z", undefined, (z) => z.code === "04_974_13" && z.type === "SUP" && (z.niveauGravite = "vigilance")));
    const ile = body(await restrictionsEau(cache(), undefined));
    expect(ile.vigieau).toBeUndefined();
    expect(ile.communes.filter((c: { vigieau_differe?: unknown }) => c.vigieau_differe).map((c: { commune: string }) => c.commune)).toEqual(["Saint-Leu"]);
    const sl = body(await restrictionsEau(cache(), "Saint-Leu"));
    expect(sl.niveaux).toEqual({ eau_du_robinet: "alerte", rivieres_et_sources: "alerte", nappes: "vigilance" });
    expect(sl.vigieau_differe).toEqual([{ commune: "Saint-Leu", ressource: "rivières et sources", arrete: "alerte", vigieau: "vigilance" }]);
    const page = secheressePage("https://rundata.re", { value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false });
    expect(page.split("VigiEau\u00a0:")).toHaveLength(2);
    expect(page).toContain("VigiEau\u00a0: vigilance</small>");
  });

  it("puts Saint-Joseph in crisis first, with the annex's rules for that level, as written", async () => {
    withVigieau(raw);
    const d = await buildSecheresse(cache());
    expect(d.communes[0].commune).toBe("Saint-Joseph");
    const page = secheressePage("https://rundata.re", { value: d, fetchedAt: new Date(), stale: false });
    // « Ce qui est interdit »: a column per level some commune has, from the least to the most severe, crise last.
    const uses = page.slice(page.indexOf('<table class="drought niveaux usages">'));
    const crise = uses.indexOf('<span class="lvl" style="--c:#862e9c;color:#fff">crise</span> <small class="note" style="display:block;font-weight:400">Saint-Joseph</small>');
    expect(crise).toBeGreaterThan(-1);
    expect(crise).toBeGreaterThan(uses.indexOf('alerte renforcée</span> <small class="note" style="display:block;font-weight:400">Cilaos'));
    expect(uses.indexOf('vigilance</span> <small class="note" style="display:block;font-weight:400">Sainte-Rose</small>')).toBeGreaterThan(-1);
    const sj = body(await restrictionsEau(cache(), "Saint-Joseph"));
    const rule = (u: string) => sj.restrictions_eau_du_robinet.find((r: { usage: string }) => r.usage === u)?.restriction;
    expect(rule("Remplissage et maintien du niveau d’eau des plans d’eau de loisirs et piscines privées")).toBe("Interdiction");
    expect(rule("Lavage des véhicules en station de lavage")).toBe("Interdiction");
    expect(rule("Arrosage des jardins potagers")).toBe("Interdiction entre 6 h et 20 h");
    expect(rule("Lavage des bâtiments, façades, toitures, trottoirs, voiries et autres surfaces imperméabilisées (dont les cours)")).toBe("Interdiction\u00a0; Sauf si réalisé par une collectivité ou une entreprise de nettoyage professionnel avec impératif sanitaire ou sécuritaire");
    // Never a word of the press release of 13/11: no « renforcé » nor « allégé » said of a commune.
    expect(page).not.toMatch(/restrictions? (?:d’eau |d'eau )?(?:vont être )?(?:renforcées|allégées)|Annonce de la préfecture/);
  });

  it("writes the 24 communes of article 3, the tap water at the higher of its two levels", () => {
    expect(Object.keys(arrete.ARRETE.niveaux).sort()).toEqual(Object.values(INSEE).sort());
    expect(arrete.ANNEXE).toHaveLength(20);
    expect(arrete.usages("crise", true)).toHaveLength(14);
    expect(arrete.usages("crise", false)).toHaveLength(20);
    const zones = enVigueur([]).zones;
    expect(zones.filter((z) => z.ressource === "AEP" && z.niveau === "alerte_renforcee").map((z) => z.insee).sort()).toEqual(["97403", "97407", "97408", "97409", "97410", "97411", "97421", "97422", "97424"]);
  });
});

describe("restrictions_eau when VigiEau does not answer, without a copy kept", () => {
  const urls: string[] = [];
  beforeEach(() => {
    urls.length = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return new Response("indisponible", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const t = arrete.ARRETE;
  const said = `VigiEau n'a pas répondu. Les niveaux donnés ici sont ceux de l'arrêté ${t.numero} du 12/11/2026, en vigueur depuis le 12/11/2026, d'après son texte (${t.recueil}).`;

  it("answers from the order's table, says VigiEau did not answer, the order's date and its levels by commune, reading nothing else", async () => {
    const r = await restrictionsEau(cache(), undefined);
    expect((r as { isError?: boolean }).isError).toBeUndefined();
    const b = body(r);
    expect(b.erreur).toBeUndefined();
    expect(b.vigieau).toBe(said);
    expect(Object.keys(b).indexOf("vigieau")).toBeLessThan(Object.keys(b).indexOf("resume"));
    expect(b.arrete).toMatchObject({ numero: t.numero, signe_le: "12/11/2026", en_vigueur_depuis: "12/11/2026", lien: t.url });
    expect(b.resume).toContain(`arrêté ${t.numero} du 12/11/2026`);
    expect(b.communes).toHaveLength(24);
    const of = (c: string) => b.communes.find((x: { commune: string }) => x.commune === c);
    expect(of("Saint-Joseph")).toMatchObject({ eau_du_robinet: "crise", rivieres_et_sources: "crise", nappes: "crise" });
    expect(of("Saint-Benoît")).toMatchObject({ rivieres_et_sources: "alerte renforcée", nappes: "alerte renforcée" });
    expect(b.communes.some((x: { vigieau_differe?: unknown }) => x.vigieau_differe)).toBe(false);
    expect(JSON.stringify(b.sources)).not.toContain("VigiEau");
    // VigiEau only: no other source read in its place.
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => new URL(u).hostname.endsWith("vigieau.gouv.fr"))).toBe(true);
  });

  it("says VigiEau answering and not read apart from a VigiEau that does not answer (01/12/2026)", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    const b = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(b.vigieau).toBe(`VigiEau répond, mais rundata.re n'arrive pas à le lire. Les niveaux donnés ici sont ceux de l'arrêté ${t.numero} du 12/11/2026, en vigueur depuis le 12/11/2026, d'après son texte (${t.recueil}).`);
    expect(b.niveaux).toEqual({ eau_du_robinet: "crise", rivieres_et_sources: "crise", nappes: "crise" });
  });

  it("gives a commune its levels and its rules from the order, VigiEau's silence said first", async () => {
    const b = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(b.vigieau).toBe(said);
    expect(b.niveaux).toEqual({ eau_du_robinet: "crise", rivieres_et_sources: "crise", nappes: "crise" });
    expect(b.vigieau_differe).toBeUndefined();
    expect(b.restrictions_eau_du_robinet.length).toBeGreaterThan(0);
    expect(b.resume).toContain(`d'après l'arrêté ${t.numero} du 12/11/2026`);
  });

  it("is shown on /secheresse, the sentence above the levels", async () => {
    const now = new Date("2026-11-16T06:00:00Z");
    const html = secheressePage("https://rundata.re", { value: await buildSecheresse(cache(), now), fetchedAt: now, stale: false }, now);
    expect(html).toContain("VigiEau n&#39;a pas répondu.");
    expect(html).not.toContain("VigiEau affiche encore");
    // Above the levels' table.
    expect(html.indexOf('<table class="drought">')).toBeGreaterThan(html.indexOf("VigiEau n&#39;a pas répondu."));
  });
});

describe("the drought tile of the home page", () => {
  const tile = (levels: [string, string | null][]) =>
    secheresseLive({ value: { communes: levels.map(([commune, eau_du_robinet]) => ({ commune, eau_du_robinet })) } as any, fetchedAt: new Date(), stale: false })!;

  it("says the worst level and where it applies: one commune, several, a name in « Le » or « Les »", async () => {
    expect(tile([["Saint-Joseph", "crise"], ["Saint-Pierre", "alerte renforcée"], ["Cilaos", "alerte"]])).toEqual({ valeur: `crise ${wholeName("à Saint-Joseph")}`, detail: "3 communes sur 24 en alerte ou plus pour l'eau du robinet" });
    expect(tile([["Saint-Joseph", "crise"], ["Saint-Philippe", "crise"], ["Cilaos", "vigilance"]]).valeur).toBe("crise dans 2 communes");
    expect(tile([["Le Tampon", "alerte renforcée"], ["Cilaos", "alerte"]]).valeur).toBe("alerte renforcée au Tampon");
    expect(tile([["Les Avirons", "alerte"], ["Cilaos", "vigilance"]]).valeur).toBe("alerte aux Avirons");
    expect(tile([["Le Port", "crise"]]).valeur).toBe("crise au Port");
    // From the copy of the decree: Saint-Joseph alone in crisis.
    expect(secheresseLive({ value: await buildSecheresse(cache()), fetchedAt: new Date(), stale: false })!.valeur).toBe(`crise à <span class="nm">Saint-Joseph</span>`);
  });

  it("keeps its words when no commune is above vigilance, or there is no restriction", () => {
    expect(tile([["Cilaos", "vigilance"], ["Saint-Leu", "vigilance"]]).valeur).toBe("jusqu'à vigilance");
    expect(tile([["Cilaos", null]]).valeur).toBe("vigilance");
    expect(tile([])).toEqual({ valeur: "aucune restriction", detail: "d'après VigiEau" });
  });
});
});

// 13/11/2026: the prefecture's communiqué contradicted the order n°2026-2094; the levels are those of the order, written
// by hand. What was missing: to know that a newer order is out in the recueil des actes administratifs.
describe("a newer drought order out in the recueil des actes administratifs (tools/secheresse.ts `plusRecent`)", () => {
  const recueil = { titre: "Spécial n° 240 du 21 novembre 2026", numero: 240, date: "2026-11-21", lien: "https://www.reunion.gouv.fr/recueil-240" };
  const pdf = "https://www.reunion.gouv.fr/contenu/telechargement/1/2/file/arrete-2200.pdf";
  const newer: raa.ArreteSecheresse = { titre: "Arrêté n°2026-2200 du 20 novembre 2026 définissant les communes de La Réunion où les usages de l'eau doivent faire l'objet de mesures de vigilance...", numero: "2026-2200", signe_le: "2026-11-20", recueil, pdf };
  const the2094: raa.ArreteSecheresse = { ...newer, numero: "2026-2094", signe_le: "2026-11-12", pdf: arrete.ARRETE.url };
  const copie = (secheresse?: raa.ArreteSecheresse): raa.Copie => ({ actes: [], recueils: [], ...(secheresse && { secheresse }), lu_le: "2026-11-21T06:00:00.000Z" });
  beforeEach(() => vi.stubGlobal("fetch", async () => new Response(raw, { headers: { "content-type": "application/json" } })));
  afterEach(() => {
    horsWorker();
    vi.unstubAllGlobals();
  });

  it("says nothing of the order the levels are from, nor of an older one, and compares the signature days", () => {
    const v = enVigueur(parse(JSON.parse(raw)));
    expect(plusRecent(the2094, v, "2026-10-10")).toBeUndefined();
    expect(plusRecent({ ...newer, signe_le: "2026-11-01" }, v, "2026-10-10")).toBeUndefined();
    expect(plusRecent(undefined, v, "2026-10-10")).toBeUndefined();
    // Another number, signed the same day as the order written by hand: not newer.
    expect(plusRecent({ ...newer, signe_le: arrete.ARRETE.signe_le }, v, "2026-10-10")).toBeUndefined();
  });

  it("says a newer one is out and not taken into account yet, with its number, day, recueil and PDF, never its levels", () => {
    const v = enVigueur(parse(JSON.parse(raw)));
    const r = plusRecent(newer, v, "2026-10-10")!;
    expect(r).toEqual({
      numero: "2026-2200",
      signe_le: "20/11/2026",
      publie: "recueil des actes administratifs spécial n°240 du 21/11/2026",
      lien: pdf,
      texte: "Un arrêté sécheresse plus récent est paru, n°2026-2200, signé le 20/11/2026 (recueil des actes administratifs spécial n°240 du 21/11/2026). " +
        `Il n'est pas encore pris en compte par rundata.re : les niveaux donnés ici sont ceux de l'arrêté ${arrete.ARRETE.numero} du 12/11/2026.`,
    });
  });

  it("says nothing once VigiEau serves it: its levels are then the ones given", () => {
    const v = enVigueur(parse(JSON.parse(raw)));
    expect(plusRecent(newer, v, "2026-11-20")).toBeUndefined();
    expect(plusRecent(newer, v, "2026-11-21")).toBeUndefined();
  });

  it("puts it first in restrictions_eau's answer, for the island and for a place, its source credited", async () => {
    dansLeWorker({ [raa.KV_KEY]: async () => copie(newer) });
    const island = body(await restrictionsEau(cache(), undefined));
    expect(Object.keys(island)[0]).toBe("arrete_plus_recent");
    expect(island.arrete_plus_recent.texte).toContain("Il n'est pas encore pris en compte par rundata.re");
    expect(JSON.stringify(island.sources)).toContain("Recueil des actes administratifs");
    const place = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(Object.keys(place).indexOf("arrete_plus_recent")).toBeLessThan(Object.keys(place).indexOf("resume"));
  });

  it("says nothing without a newer order, or without the recueil's copy", async () => {
    dansLeWorker({ [raa.KV_KEY]: async () => copie(the2094) });
    expect(body(await restrictionsEau(cache(), undefined)).arrete_plus_recent).toBeUndefined();
    dansLeWorker({ [raa.KV_KEY]: async () => null });
    expect(body(await restrictionsEau(cache(), undefined)).arrete_plus_recent).toBeUndefined();
  });

  it("shows it on /secheresse before the levels, with the order's PDF", async () => {
    dansLeWorker({ [raa.KV_KEY]: async () => copie(newer) });
    const now = new Date("2026-11-21T06:00:00Z");
    const html = secheressePage("https://rundata.re", { value: await buildSecheresse(cache(), now), fetchedAt: now, stale: false }, now);
    const at = html.indexOf("Un arrêté sécheresse plus récent est paru");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(html.indexOf('<div class="now">'));
    expect(html).toContain(`<a href="${pdf}">Lire l'arrêté (PDF)</a>`);
    expect(html).toContain("Il n&#39;est pas encore pris en compte par rundata.re");
  });
});

describe("restrictions_eau when VigiEau answers an empty list (every restriction lifted)", () => {
  const recueil = { titre: "Spécial n° 300 du 20 janvier 2027", numero: 300, date: "2027-01-20", lien: "https://www.reunion.gouv.fr/recueil-300" };
  const levee: raa.ArreteSecheresse = { titre: "Arrêté n°2027-0100 du 19 janvier 2027 levant les mesures de restriction des usages de l'eau", numero: "2027-0100", signe_le: "2027-01-19", recueil, pdf: "https://www.reunion.gouv.fr/contenu/telechargement/1/3/file/arrete-0100.pdf" };
  const copie = (secheresse?: raa.ArreteSecheresse): raa.Copie => ({ actes: [], recueils: [], ...(secheresse && { secheresse }), lu_le: "2027-01-20T06:00:00.000Z" });
  const t = arrete.ARRETE;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-21T05:30:00Z"));
    vi.stubGlobal("fetch", async () => new Response("[]", { headers: { "content-type": "application/json" } }));
  });
  afterEach(() => {
    horsWorker();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("holds the order written by hand only within its own dates, and while no later order replaced it", () => {
    expect(tableTientEncore(t, "2026-12-22")).toBe(true);
    expect(tableTientEncore(t, "2026-11-11")).toBe(false);
    expect(tableTientEncore({ ...t, jusqu_au: "2026-12-31" }, "2026-12-31")).toBe(true);
    expect(tableTientEncore({ ...t, jusqu_au: "2026-12-31" }, "2027-01-01")).toBe(false);
    expect(tableTientEncore(t, "2027-01-21", levee)).toBe(false);
    // The order itself, or an older one, seen in the recueil: not a replacement.
    expect(tableTientEncore(t, "2026-12-22", { ...levee, numero: "2026-2094", signe_le: t.signe_le })).toBe(true);
  });

  it("says no restriction once the order is replaced, with VigiEau's hour of reading, for the island and for a commune", async () => {
    dansLeWorker({ [raa.KV_KEY]: async () => copie(levee) });
    const island = body(await restrictionsEau(cache(), undefined));
    expect(island.resume).toBe("Aucune restriction d'eau en vigueur à La Réunion, d'après VigiEau lu le 21/01 09:30.");
    expect(island.communes).toEqual([]);
    expect(island.arrete).toBeUndefined();
    expect(island.vigieau).toBeUndefined();
    expect(JSON.stringify(island.sources)).toContain("VigiEau");
    expect(JSON.stringify(island.sources)).not.toContain("Arrêté sécheresse n°2026-2094");
    const place = body(await restrictionsEau(cache(), "Saint-Joseph"));
    expect(place.resume).toBe("Aucune restriction d'eau en vigueur à Saint-Joseph, d'après VigiEau lu le 21/01 09:30.");
    expect(place.niveaux).toBeUndefined();
  });

  it("keeps the order's levels while it is still in force by its dates, said as the prefecture's", async () => {
    vi.setSystemTime(new Date("2026-12-22T15:00:00Z"));
    dansLeWorker({ [raa.KV_KEY]: async () => null });
    const b = body(await restrictionsEau(cache(), undefined));
    expect(b.vigieau).toBe(`VigiEau n'affiche plus aucune restriction (lu le 22/12 19:00), mais l'arrêté ${t.numero} du 12/11/2026 est encore en vigueur d'après ses dates. Les niveaux donnés ici sont ceux de son texte, publié par la préfecture (${t.recueil}).`);
    expect(Object.keys(b).indexOf("vigieau")).toBeLessThan(Object.keys(b).indexOf("resume"));
    expect(b.arrete).toMatchObject({ numero: t.numero, lien: t.url });
    expect(b.communes).toHaveLength(24);
    expect(b.communes.find((x: { commune: string }) => x.commune === "Saint-Joseph")).toMatchObject({ eau_du_robinet: "crise" });
    // VigiEau's empty list is no level beside the order's.
    expect(b.communes.some((x: { vigieau_differe?: unknown }) => x.vigieau_differe)).toBe(false);
    expect(JSON.stringify(b.sources)).toContain("Préfecture de La Réunion");
  });

  it("never reads an error or an unknown format as an empty list: the last read stays", async () => {
    expect(() => parse({ message: "erreur" } as never)).toThrow();
    expect(() => parse([{ code: "X", type: "Y", nom: "Z", niveauGravite: "inconnu" }])).toThrow(/aucune des 1 zones/);
    expect(parse([])).toEqual([]);
    dansLeWorker({ [raa.KV_KEY]: async () => copie(levee) });
    const c = cache();
    vi.stubGlobal("fetch", async () => new Response(raw, { headers: { "content-type": "application/json" } }));
    await restrictionsEau(c, undefined);
    // An hour and more later, VigiEau answers something that is not its list.
    vi.setSystemTime(new Date("2027-01-21T07:00:00Z"));
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ statusCode: 500, message: "Internal server error" }), { headers: { "content-type": "application/json" } }));
    const b = body(await restrictionsEau(c, undefined));
    expect(b.resume).not.toMatch(/^Aucune restriction/);
    expect(b.communes.length).toBe(24);
  });

  it("shows « aucune restriction » on /secheresse with VigiEau's hour, no table", async () => {
    dansLeWorker({ [raa.KV_KEY]: async () => copie(levee) });
    const now = new Date("2027-01-21T05:30:00Z");
    const html = secheressePage("https://rundata.re", { value: await buildSecheresse(cache(), now), fetchedAt: now, stale: false }, now);
    expect(html).toContain("Aucune restriction d&#39;eau en vigueur à La Réunion, d&#39;après VigiEau lu le 21/01 09:30.");
    expect(html).toContain('<span class="dot"></span>Aucune restriction</p>');
    expect(html).not.toContain("<table");
  });
});
