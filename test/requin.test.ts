import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import baignadesJson from "../src/eau/baignades.json" with { type: "json" };
import { distanceKm } from "../src/geo.js";
import { CSR_URL, inForce, noneLine, requinBlock, SOURCE, STORIES, T, ZONES, zonesNear } from "../src/eau/requin.js";
import { bathingPage, LINE } from "../src/web/baignade.js";
import { placePage } from "../src/web/lieu-page.js";
import { seaPage } from "../src/web/mer-page.js";
import { coastal, PAGES, pageOf } from "../src/web/places.js";

const O = "https://rundata.re";
const NOW = new Date("2026-10-24T16:00:00Z");
const AFTER = new Date("2027-02-16T00:00:00+04:00");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
// What an answer must never say: that a place is free of sharks or of risk, or that a zone is open today.
const NEVER = /pas de requin|sans requin|baignade s[uû]re|sans risque|s[ée]curis|prot[ée]g|(?<!si une zone )est ouverte aujourd'hui|ouvert aujourd'hui/i;

describe("the shark rule and the zones where bathing is allowed", () => {
  // handle() reads the clock (web/site.ts), not the cache's: pinned at NOW, or the pages turn to the lapsed order on
  // their own from 16/02/2027 (23/11/2026).
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
  afterEach(() => void vi.useRealTimers());
  it("apply the decree n° 180 up to the end of 15/02/2027, Réunion time", () => {
    expect(inForce(new Date("2026-02-16T00:00:00+04:00"))).toBe(true);
    expect(inForce(new Date("2027-02-15T23:59:00+04:00"))).toBe(true);
    expect(inForce(AFTER)).toBe(false);
  });

  it("give a lagoon beach its lagoon, and a beach far from any zone where the list comes from", () => {
    const b = requinBlock(NOW, { nom: "L'Hermitage", lon: 55.2265, lat: -21.0743 });
    expect(b.regle).toBe(`${T.regle} ${T.reduit}`);
    expect(b.zones).toEqual([T.intro, "Lagon de l'Hermitage : lagon, baignade permise dans les conditions fixées par la commune (arrêté préfectoral n° 180, art. 2).",
      // What a ZONEX permits, said once under them.
      "ZONEX de l'Hermitage : ZONEX.",
      "ZONEX des Brisants : ZONEX (BSAN et RESSAC).",
      "Roches Noires : zone de baignade fermée par un filet, permise seulement quand elle est ouverte et surveillée.",
      "ZONEX des Roches Noires : ZONEX (BSAN et RESSAC).",
      T.zonex,
      "BSAN : Brigade de sécurité des activités nautiques.", T.ouverture]);
    expect(b.deploiements_du_jour).toEqual({
      texte: "Les filets et les ZONEX déployés dans la journée sont annoncés dans les stories Instagram et Facebook du GIP Centre Sécurité Requin.",
      instagram: "https://www.instagram.com/centresecuriterequin_reunion/",
      facebook: "https://www.facebook.com/centresecuriterequin/",
    });
    expect(b.source_des_zones).toEqual({ texte: "Source : GIP Centre Sécurité Requin", lien: CSR_URL });
    expect(b.drapeaux).toBe(T.drapeaux);
    const none = requinBlock(NOW, { nom: "Sainte-Clotilde", lon: 55.4853, lat: -20.8848 });
    expect(none.zones).toBe("Aucune zone du GIP Centre Sécurité Requin près de Sainte-Clotilde. Hors lagon et espace aménagé et surveillé, la baignade et le surf y sont interdits dans la bande des 300 m (arrêté préfectoral n° 180).");
    // A commune gets every zone of its own, even a few kilometres off.
    expect(zonesNear(55.2882, -21.1678, "Saint-Leu").map((z) => z.nom)).toEqual(["Lagon de Saint-Leu", "ZONEX de Saint-Leu (spots « la passe / le port » et « la Gauche »)"]);
    expect(zonesNear(55.27, -21.01, "Saint-Paul").map((z) => z.type).sort()).toEqual(["bassin", "filet", "filet", "filet_ete", "lagon", "zonex", "zonex", "zonex", "zonex", "zonex"]);
    // No BSAN line where none of its zones is said.
    expect(requinBlock(NOW, { nom: "Manapany", lon: 55.5882, lat: -21.3733 }).zones).not.toContain(T.bsan);
  });

  it("says the Baril pool's days and hours, after the commune of Saint-Philippe and its order, in the answers and on the pages", async () => {
    const LINE_B = "Piscine du Baril les Bains : bassin, ouvert du 1er octobre au 31 mai, du mercredi au samedi (aussi le mardi pendant les vacances scolaires d'octobre à mars), " +
      "de 11:00 à 18:30, jusqu'à 17:30 en avril et en mai\u00a0; fermé du 1er juin au 30 septembre. Baignade interdite pendant le remplissage et la vidange du bassin, et dès un avis de forte houle. " +
      "D'après la commune de Saint-Philippe (arrêté n° 157/2026 AC du 06/11/2026).";
    const URL_B = "https://saintphilippe.re/piscine-de-baril-les-bains-jours-et-horaires-douverture/";
    const URL_A = "https://publiact.fr/documentPublic/1218895";
    // Asked about the pool itself, at its place (not the middle of Le Baril), and for the island, before and after the prefect's order.
    for (const b of [requinBlock(NOW, { nom: "Le Baril", lon: 55.7326, lat: -21.3695 }), requinBlock(NOW, { nom: "Saint-Philippe", lon: 55.7676, lat: -21.3584, commune: "Saint-Philippe" }), requinBlock(NOW), requinBlock(AFTER)]) {
      expect(b.zones).toContain(LINE_B);
      expect(b.zones).toContain(T.ouverture);
      expect(b.horaires_des_zones).toEqual([{
        zone: "Piscine du Baril les Bains", ouverture: expect.stringContaining("du mercredi au samedi"), interdit: expect.stringContaining("forte houle"),
        source: "la commune de Saint-Philippe", lien: URL_B, arrete: { numero: "157/2026 AC", du: "2026-11-06", lien: URL_A }, page_du: "2026-11-24", lu_le: "2026-11-27",
      }]);
      expect(JSON.stringify(b)).not.toContain("Piscine du Baril les Bains : bassin, baignade permise");
    }
    // The pool's point is the pool's, where the ARS samples its water (Bassin du Baril), not the middle of Le Baril 1.9 km west.
    const baril = ZONES.find((z) => z.nom === "Piscine du Baril les Bains")!;
    const ars = baignadesJson.sites.find((x) => x.id === "974000699")!;
    expect(ars.nom).toBe("Bassin du Baril");
    expect(distanceKm(baril.lon, baril.lat, ars.lon, ars.lat)).toBeLessThan(0.1);
    expect(zonesNear(55.7326, -21.3695).map((z) => z.nom)).toEqual(["Piscine du Baril les Bains"]);
    expect(requinBlock(NOW, { nom: "Saint-Leu", lon: 55.2882, lat: -21.1678, commune: "Saint-Leu" })).not.toHaveProperty("horaires_des_zones");
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    for (const path of ["/baignade", "/mer"]) {
      const html = await (await handle(new Request(`${O}${path}`), cache)).text();
      expect(html).toContain(`D&#39;après <a href="${URL_B}">la commune de Saint-Philippe</a> (<a href="${URL_A}">arrêté n°\u00a0157/2026 AC du 06/11/<wbr class="adr">2026</a>).`);
      expect(text(html)).toContain("du mercredi au samedi (aussi le mardi pendant les vacances scolaires d'octobre à mars)");
      expect(text(html)).not.toContain("Piscine du Baril les Bains : bassin, baignade permise");
    }
  });

  it("says Manapany has no watch, after the commune of Saint-Joseph, in the answers and on the pages, with its page", async () => {
    const LINE_M = "Bassin de Manapany : baignade non surveillée, d'après la commune de Saint-Joseph (aucune zone de baignade aménagée, page de 2013).";
    const URL_M = "https://saintjoseph.re/Zones-de-baignade";
    // temperature_mer and qualite_eau both carry requinBlock as risque_requin: near Manapany, and for the island.
    for (const b of [requinBlock(NOW, { nom: "Manapany", lon: 55.5882, lat: -21.3733, commune: "Saint-Joseph" }), requinBlock(NOW), requinBlock(AFTER)]) {
      expect(b.zones).toContain(LINE_M);
      expect(b.zones).toContain(T.ouverture);
      expect(b.drapeaux).toBe(T.drapeaux);
      expect(b.surveillance_des_zones).toEqual([{ zone: "Bassin de Manapany", surveillance: "aucune", source: "la commune de Saint-Joseph", lien: URL_M, page_du: "2013-02-22", lu_le: "2026-11-26" }]);
      expect(JSON.stringify(b)).not.toContain("Bassin de Manapany : bassin");
    }
    // Far from it, no word of its watch.
    expect(requinBlock(NOW, { nom: "Saint-Leu", lon: 55.2882, lat: -21.1678, commune: "Saint-Leu" })).not.toHaveProperty("surveillance_des_zones");
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    for (const path of ["/baignade", "/mer"]) {
      const html = await (await handle(new Request(`${O}${path}`), cache)).text();
      expect(html).toContain(`Bassin de Manapany : baignade non surveillée, d&#39;après <a href="${URL_M}">la commune de Saint-Joseph</a> (aucune zone de baignade aménagée, page de 2013).`);
      expect(text(html)).not.toContain("Bassin de Manapany : bassin");
      expect(text(html)).toContain("regardez le drapeau sur place");
    }
  });

  it("once the decree has ended, say nothing permitted or forbidden on its strength, but keep the commune's ban and the flags", () => {
    const b = requinBlock(AFTER);
    expect(b.regle).toBe(T.echu);
    const lines = (b.zones as string[]).slice(1, -1);
    expect(lines).toHaveLength(ZONES.length);
    for (const l of lines.filter((x) => !/^(Bassin naturel de Grand-Anse|Piscine du Baril les Bains) /.test(x))) expect(l).not.toMatch(/permis|interdit|arrêté|ouvert/);
    // What the GIP says of Grand-Anse comes from it, and the Baril's days and hours from its commune, not from the decree.
    expect(lines).toContain("Bassin naturel de Grand-Anse : de nouveau ouvert au public, d'après le GIP Centre Sécurité Requin (27/10/2026).");
    expect(lines).not.toContain(T.bsan);
    expect(lines).toContain("Filet de la baie de Saint-Paul : filet de baignade ponctuel, déployé en été.");
    expect(lines).toContain("ZONEX des Brisants : ZONEX.");
    expect(b.drapeaux).toBe(T.drapeaux);
    expect(requinBlock(AFTER, { nom: "Sainte-Clotilde", lon: 55.4853, lat: -20.8848 }).zones).toBe("Aucune zone du GIP Centre Sécurité Requin près de Sainte-Clotilde.");
    expect(text(bathingPage(O, AFTER))).not.toMatch(/n°\s180 du 13\/02\/2026, en vigueur/);
  });

  it("put the block on /mer and on every coastal place's page, never on the Hauts", () => {
    const sea = seaPage(O, null, NOW);
    expect(sea).toContain(`<h2 id="h-requin">Baignade et requins</h2>`);
    expect(sea).toContain(`<a href="/baignade">Toutes les zones et la règle →</a>`);
    expect(text(placePage(O, pageOf("l-hermitage")!, null, NOW))).toContain("Lagon de l'Hermitage : lagon, baignade permise");
    expect(placePage(O, pageOf("cilaos")!, null, NOW)).not.toContain("h-requin");
    expect(LINE).toBe(`Baignade et requins : <a href="/baignade">toutes les zones et la règle →</a>`);
    for (const p of PAGES) expect(placePage(O, p, null, NOW).includes(`id="h-requin"`), p.slug).toBe(coastal(p));
  });

  it("give a place's page the rule in one sentence with the order's number, and a link to /mer, which keeps it in full", () => {
    const place = placePage(O, pageOf("saint-gilles-les-bains")!, null, NOW);
    expect(place).toContain("Baignade, surf, bodyboard et paddle sont interdits dans la bande des 300\u00a0m de tout le littoral, sauf dans le lagon, " +
      "les espaces aménagés et surveillés, et les ZONEX ouvertes et surveillées (arrêté préfectoral n°\u00a0180, jusqu&#39;au 15/02/<wbr class=\"adr\">2027). " +
      'Ces zones réduisent le risque requin, elles ne le suppriment pas. <a href="/mer">Les règles et les zones surveillées, sur la page mer →</a>');
    expect(place).not.toContain("Exceptions, dans les conditions fixées par les communes");
    // The place's own line stays.
    expect(text(placePage(O, pageOf("l-hermitage")!, null, NOW))).toContain("Lagon de l'Hermitage : lagon, baignade permise");
    expect(seaPage(O, null, NOW)).toContain("Exceptions, dans les conditions fixées par les communes");
    // Once the order has lapsed, the place says what ruleText says then, never the sentence.
    expect(placePage(O, pageOf("saint-gilles-les-bains")!, null, AFTER)).not.toContain("jusqu&#39;au 15/02");
  });

  it("never say a place is free of sharks or of risk, nor a zone open today", () => {
    const pages = [bathingPage(O, NOW), bathingPage(O, AFTER), seaPage(O, null, NOW), ...PAGES.filter(coastal).flatMap((p) => [placePage(O, p, null, NOW), placePage(O, p, null, AFTER)])];
    for (const html of pages) expect(text(html)).not.toMatch(NEVER);
    for (const now of [NOW, AFTER]) for (const p of PAGES) expect(JSON.stringify(requinBlock(now, { nom: p.nom, ...p.place }))).not.toMatch(NEVER);
  });

  it("serve /baignade with the validated title, description and the zones by commune", async () => {
    const r = await handle(new Request(`${O}/baignade`), new Cache(new MemoryStore(), () => NOW.getTime()));
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain("<title>Baignade et requins à La Réunion (974)\u00a0: où se baigner</title>");
    expect(html).toContain(`<meta name="description" content="Requins\u00a0: baignade et surf interdits à moins de 300\u00a0m du rivage, sauf lagons, bassins, filets et ZONEX surveillés. Zones, drapeaux et arrêté en vigueur.">`);
    expect(html).toContain('<h1>Où se baigner à La Réunion\u00a0?</h1>');
    expect(html).toContain("<p>Le GIP Centre Sécurité Requin ne cite pas de zone dans les autres communes.</p>");
    expect(html).toContain(`<a href="/eau">Qualité de l'eau\u00a0: les contrôles de l'<abbr title="Agence régionale de santé">ARS</abbr>, plage par plage et bassin par bassin\u00a0→</a>`);
    // Not cut at the end of a line.
    expect(html).toContain('Arrêté préfectoral n°\u00a0180 du 13/02/<wbr class="adr">2026');
    // A date may end a line after its last « / »: Chrome found no break in « (27/10/2026). » and cut it bare.
    expect(html).toContain('de nouveau ouvert au public, d&#39;après le GIP Centre Sécurité Requin (27/10/<wbr class="adr">2026).');
    const regle = html.slice(html.indexOf('id="h-regle"'), html.indexOf('id="h-zones"'));
    expect(regle).toMatch(/\d\d\/\d\d\/<wbr class="adr">\d{4}/);
    expect(regle).not.toMatch(/\d\d\/\d\d\/\d{4}/);
    expect(html).toContain("bande des 300\u00a0m de tout le littoral");
    expect(html).toContain("art.\u00a02)");
    expect(html.slice(html.indexOf("<body"))).not.toMatch(/n° 180|300 m |art\. 2/);
    const heads = [...html.slice(html.indexOf('id="h-zones"'), html.indexOf('id="h-drapeaux"')).matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1].replace("&#39;", "'"));
    expect(heads.slice(0, 4)).toEqual(["Saint-Paul", "Les Trois-Bassins", "Saint-Leu", "L'Étang-Salé"]);
    // Every zone under a commune of the page.
    expect(new Set(heads)).toEqual(new Set(ZONES.map((z) => z.commune)));
    expect(html).toContain('href="https://www.reunion.gouv.fr/Publications/Publications-administratives-et-legales/Recueil-des-actes-administratifs/Recueil-des-actes-administratifs-2026/Special-n-35-du-13-fevrier-2026"');
  });

  it("give the zones as the GIP Centre Sécurité Requin corrected them on 27/10/2026, with its name, its link and its stories", async () => {
    const byCommune = (c: string) => ZONES.filter((z) => z.commune === c).map((z) => `${z.nom} (${z.type})`);
    expect(byCommune("Saint-Paul")).toEqual([
      "Filet de la baie de Saint-Paul (filet_ete)", "Piscine naturelle de Boucan-Canot (bassin)", "Boucan-Canot (filet)", "ZONEX de Boucan-Canot (zonex)",
      "ZONEX des Aigrettes (zonex)", "Roches Noires (filet)", "ZONEX des Roches Noires (zonex)", "ZONEX des Brisants (zonex)",
      "Lagon de l'Hermitage (lagon)", "ZONEX de l'Hermitage (zonex)",
    ]);
    expect(byCommune("Les Trois-Bassins")).toEqual(["ZONEX de Trois-Bassins (zonex)"]);
    expect(byCommune("Saint-Leu")).toEqual(["Lagon de Saint-Leu (lagon)", "ZONEX de Saint-Leu (spots « la passe / le port » et « la Gauche ») (zonex)"]);
    expect(byCommune("L'Étang-Salé")).toEqual(["L'Étang-Salé (filet)", "ZONEX de L'Étang-Salé (spot « le bord ») (zonex)"]);
    expect(byCommune("Petite-Île")).toEqual(["Bassin naturel de Grand-Anse (bassin_naturel)"]);
    expect(byCommune("Saint-Philippe")).toEqual(["Piscine du Baril les Bains (bassin)"]);
    expect(ZONES).toHaveLength(19);
    expect(ZONES.filter((z) => z.par).map((z) => z.nom)).toEqual(["ZONEX des Roches Noires", "ZONEX des Brisants", "ZONEX de Saint-Leu (spots « la passe / le port » et « la Gauche »)"]);
    // Trois-Bassins' own ZONEX, even from the commune's centre, up in the Hauts.
    expect(zonesNear(55.29807, -21.10444, "Les Trois-Bassins").map((z) => z.nom)).toContain("ZONEX de Trois-Bassins");
    const all = JSON.stringify(requinBlock(NOW));
    expect(all).toContain("Bassin naturel de Grand-Anse : de nouveau ouvert au public, d'après le GIP Centre Sécurité Requin (27/10/2026).");
    expect(all).toContain("Filet de la baie de Saint-Paul : filet de baignade ponctuel, déployé en été\u00a0; baignade permise seulement quand il est ouvert et surveillé.");
    expect(all).not.toMatch(/Water Patrol|depuis 2014|bassin aménagé/);
    expect(all).toContain("Piscine naturelle de Boucan-Canot : bassin, baignade permise seulement quand il est ouvert et surveillé.");
    expect(requinBlock(AFTER).zones).toContain("Piscine naturelle de Boucan-Canot : bassin.");
    expect(SOURCE.organisme).toBe("Préfecture de La Réunion\u00a0; GIP Centre Sécurité Requin");
    expect(SOURCE.licence).toBe("Information publique (arrêté préfectoral, reunion.gouv.fr)\u00a0; GIP Centre Sécurité Requin : zones reprises avec son accord écrit du 27/10/2026");

    const html = await (await handle(new Request(`${O}/baignade`), new Cache(new MemoryStore(), () => NOW.getTime()))).text();
    expect(html).toContain(`Source\u00a0: <a href="${CSR_URL}">GIP Centre Sécurité Requin</a>.`);
    expect(html).toContain(`<a href="${STORIES.instagram}">Instagram<span class="sr"> (Centre Sécurité Requin)</span></a> et <a href="${STORIES.facebook}">Facebook<span class="sr"> (Centre Sécurité Requin)</span></a> du GIP Centre Sécurité Requin.`);
    expect(html).toContain("<p>BSAN\u00a0: Brigade de sécurité des activités nautiques.</p>");
    // The block of a coastal place's page links them too.
    const place = placePage(O, pageOf("saint-leu")!, null, NOW);
    expect(place).toContain(`<a href="${CSR_URL}">GIP Centre Sécurité Requin</a>`);
    expect(place).toContain(`<a href="${STORIES.instagram}">Instagram<span class="sr"> (Centre Sécurité Requin)</span></a>`);
  });

  it("say « près du Port » when no zone is near a place whose name takes an article", () => {
    expect(noneLine("Le Port", new Date("2026-11-02T10:00:00Z"))).toContain("Centre Sécurité Requin près du Port.");
  });
});
