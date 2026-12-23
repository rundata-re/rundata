import { a, de, deNom } from "../src/articles.js";
import { describe, expect, it } from "vitest";
import { resume } from "../src/tools/resume.js";
import { aCommune, aujourdhuiPage, dayLines, descriptionOf, FICHE, H1, HOOK, LINK, stationCommune, titleOf, urgent } from "../src/web/aujourdhui.js";
import type { Resume } from "../src/tools/resume.js";
import { CYCLONE_STEPS } from "../src/tools/vigilance.js";
import { esc } from "../src/web/map.js";
import { pageOf, PAGES } from "../src/web/places.js";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { texteVisible } from "../src/robots.js";
import { NON_LU } from "./non-lu.js";

const NOW = new Date("2026-10-24T11:10:00Z");
const COMMUNES = PAGES.filter((p) => p.commune);
const copy = <T>(value: T) => ({ value, fetchedAt: new Date(NOW.getTime() - 60_000), stale: false });
const full = (nom: string) => ({
  meteo: copy({ meteo: { resume: "", sources: [], stations: [{ station: nom, source: "meteofrance", altitude_m: 10, heure_mesure: "24/10 15:10", age_min: 0, mesures: { temperature: "24,5 °C" }, avertissements: [] }] } }),
  agenda: copy({ resume: "", nombre: 12, couverture: "", a_savoir: "", sources: [], ce_week_end: [], evenements: Array.from({ length: 12 }, (_, i) => ({ titre: `Fête ${i}`, commune: nom, date: "2026-10-24T20:00", quand: "samedi 24/10 à 20:00", lien: "https://example.org" })) }),
  coupures: copy({ resume: "", couverture: "", a_savoir: "", sources: [], communes_suivies: [], avis: [{ titre: "Coupure", communes: [nom], distributeur: "runéo", lien: "https://example.org" }] }),
});

describe("the page of a commune's day", () => {
  it("says the sea at the buoy first, then the satellite, on the same line", () => {
    const p = pageOf("saint-pierre")!;
    const mer = copy({
      plages: [{ nom: "Terre-Sainte", commune: "Saint-Pierre", lon: 55.48, lat: -21.34, valeur: 25.2, jour: "2026-10-23" }],
      bouees: [{ t: NOW.getTime() - 3_600_000, nature: "mesure", bouee: "Saint-Pierre (large)", reseau: "Candhis (Cerema)", mesuree_a: "24/10 14:10", temperature_eau: "25,8\u00a0°C" }],
      sources: [],
    });
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, { ...full(p.nom), mer } as never, NOW), null);
    const ligne = /<li>Mer :.*?<\/li>/.exec(html)?.[0] ?? "";
    expect(ligne).toMatch(/^<li>Mer : <b>25,8.°C<\/b> <span class="note">bouée Saint-Pierre \(large\) du Cerema, à \d+ km, à 14:10<\/span>, satellite.: <b>25.°C<\/b>/);
  });

  it("names the commune with the right preposition, in titles that fit", () => {
    expect(COMMUNES.map((p) => aCommune(p.nom))).toEqual(expect.arrayContaining(["au Port", "au Tampon", "aux Avirons", "aux Trois-Bassins", "à l'Entre-Deux", "à L'Étang-Salé", "à La Possession", "à Saint-Paul"]));
    // The same in every sentence of the site and the tools (articles.ts), and « de » elided before a vowel.
    expect([a("Entre-Deux"), de("Entre-Deux"), de("Le Port"), deNom("Alternéo"), deNom("Citalis")]).toEqual(["à l'Entre-Deux", "de l'Entre-Deux", "du Port", "d'Alternéo", "de Citalis"]);
    for (const p of COMMUNES) {
      expect(titleOf(p).length, titleOf(p)).toBeLessThanOrEqual(60);
      expect(H1(p)).not.toMatch(/à Les? /);
      expect(HOOK(p).length, HOOK(p)).toBeLessThanOrEqual(144);
    }
    // One form for every commune, the short one where it would not fit (UX review of 04/11/2026).
    expect(titleOf(pageOf("le-port")!)).toBe("La journée au Port : eau, météo, sorties · La Réunion (974)");
    expect(titleOf(pageOf("cilaos")!)).toBe("La journée à Cilaos : eau, météo, sorties · La Réunion (974)");
    expect(titleOf(pageOf("saint-paul")!)).toBe("La journée à Saint-Paul · La Réunion (974)");
    expect(titleOf(pageOf("la-plaine-des-palmistes")!)).toBe("La journée à La Plaine-des-Palmistes · La Réunion (974)");
    expect(COMMUNES.filter((p) => titleOf(p).endsWith(" : eau, météo, sorties · La Réunion (974)")).length).toBe(2);
    expect(COMMUNES.every((p) => titleOf(p).length <= 60 && titleOf(p).endsWith(" · La Réunion (974)"))).toBe(true);
    expect(H1(pageOf("le-port")!)).toBe("La journée au Port");
    // Each link says what is on the other side.
    expect(LINK(pageOf("le-port")!)).toBe("La journée au Port : eau, vigilance, météo, sorties →");
    expect(FICHE(pageOf("le-port")!)).toBe("La fiche du Port : mairie, écoles, médecins, élections →");
    for (const p of COMMUNES) expect(HOOK(p)).not.toMatch(/sur une (seule )?page|tout ce qui compte/i);
  });

  it("says the day's figures in its description, each only when there is one", () => {
    const p = pageOf("saint-paul")!;
    // The site's narrow space before the unit.
    expect(descriptionOf(p, resume(p, full(p.nom) as never, NOW)).replace(/\u202f/g, " ")).toBe("Aujourd'hui à Saint-Paul (974) : 24,5 °C mesurés le 24/10 à 15:10, 12 sorties. Eau, vigilance, routes, sorties : la journée de la commune.");
    expect(descriptionOf(p, resume(p, {}, NOW))).toBe("La journée à Saint-Paul (974) : eau, vigilance, météo, routes, sorties.");
    // Too long for all its figures: the last ones left out, never all of them.
    const long = descriptionOf(pageOf("la-plaine-des-palmistes")!, resume(pageOf("la-plaine-des-palmistes")!, full("La Plaine-des-Palmistes") as never, NOW));
    expect(long).toMatch(/^Aujourd'hui à La Plaine-des-Palmistes \(974\) : 24,5\u202f°C mesurés le 24\/10 à 15:10[,.]/);
    for (const c of COMMUNES) expect(descriptionOf(c, resume(c, full(c.nom) as never, NOW)).length).toBeLessThanOrEqual(152);
  });

  it("shows what it has, links what it has not, and never the tap water's analyses", () => {
    const p = pageOf("entre-deux")!;
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, full(p.nom) as never, NOW, [{ partie: "électricité", raison: "pas de copie récente", outil: "electricite", page: "https://rundata.re/electricite" }]), null);
    expect(html).toContain("<h1>La journée à l&#39;Entre-Deux</h1>");
    expect(html).toContain('<li aria-current="page">La journée</li>');
    expect(html).toContain('<a href="/communes/entre-deux">La fiche de l&#39;Entre-Deux : mairie, écoles, médecins, élections →</a>');
    // The card's link names the commune for screen readers: the menu has a « Coupures d'eau » too, to the island's page.
    expect(html).toContain(`<a href="/coupures-eau/entre-deux">Coupures d&#39;eau<span class="sr"> à l&#39;Entre-Deux</span></a>`);
    expect(html).toContain('<p class="hook">Aujourd&#39;hui à l&#39;Entre-Deux : la mesure, la vigilance, l&#39;eau, les routes, l&#39;actu, les sorties et la vie pratique.</p>');
    expect(html).toContain("Fête 0");
    expect(html).toContain('<a href="/electricite">électricité</a>');
    expect(html).not.toMatch(/conforme/);
    expect(html).toContain(`<a href="https://www.infotrafic.re/" rel="noopener" aria-label="la carte officielle sur infotrafic.re ↗">la carte officielle sur <span class="adrweb">infotrafic.<wbr>re</span> ↗</a>`);
    expect(html).not.toMatch(/waze/i);
    // The hero's island situating the commune, as on its page, left out on a phone.
    expect(html).toMatch(/<figure class="card mapcard nophone"><svg [^>]*aria-label="Carte de La Réunion \(974\) situant [^"]*Entre-Deux"/);
    expect(html).toContain('<path class="hl"');
  });

  it("gives the practical side of the day: the market, the skips of the TCO, the fuel, the duty pharmacy", () => {
    const p = pageOf("saint-paul")!;
    const dechets = copy({ sources: [], etats: [{ lien: "https://www.tco.re/annuaire-tco/centre-de-proprete-de-plateau-caillou", maj: "2026-10-24T14:30:00+04:00", accepte: { dechets_verts: true } }] });
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, { ...full(p.nom), dechets } as never, NOW), null);
    expect(html).toContain('<h2 id="h-pratique">Vie pratique</h2>');
    expect(html).toContain(`Marché aujourd'hui : <a href="https://www.mairie-saintpaul.re/marches-forains/" rel="noopener"><b>Marché forain de Saint-Paul</b></a> <span class="note">de 7\u00a0h à 12\u00a0h, Quai Gilbert, d&#39;après le site de la mairie de Saint-Paul</span>`);
    expect(html).toContain("<b>déchets verts acceptés dans 1 sur 1</b>");
    expect(html).toContain('<a href="/decheteries#saint-paul">les bennes →</a>');
    expect(html).toContain('Pharmacie de garde (nuits, dimanches, jours fériés) : <b><a href="https://www.3237.fr/" rel="noopener" aria-label="3237.fr"><span class="adrweb">3237.<wbr>fr</span></a></b>, ou le 32 37 (payant)');
    // Without the prices of the month, no fuel line; elsewhere than the TCO, no skips.
    // The line as the page writes it, « Carburants (prix maximum du mois) : », or in the tile « Carburants » and its colon.
    expect(html).not.toMatch(/Carburants[\s\u00a0(]/);
    const tampon = pageOf("le-tampon")!;
    expect(aujourdhuiPage("https://rundata.re", tampon, resume(tampon, full(tampon.nom) as never, NOW), null)).not.toContain("Déchèteries :");
  });

  it("gives the forain on its day before the covered market, kept apart, and never says there is no market", () => {
    // Saturday 24/10 at 15:10: the forain of Saint-Pierre, its day and hours from the town hall's page, dated; the
    // covered market, open all week, apart.
    const sp = pageOf("saint-pierre")!;
    const html = aujourdhuiPage("https://rundata.re", sp, resume(sp, full(sp.nom) as never, NOW), null);
    expect(html).toContain(`Marché aujourd'hui : <a href="https://www.saintpierre.re/decouvrez-saint-pierre/le-cadre-de-vie/les-marches-de-saint-pierre/le-marche-forain" rel="noopener"><b>Marché forain de Saint-Pierre</b></a> <span class="note">de 5\u00a0h à 12\u00a0h, Boulevard Hubert Delisle, lieu-dit « Les Filaos », d&#39;après le site de la mairie de Saint-Pierre (page du 23/01/2023)</span>`);
    expect(html).toContain(`Marché permanent : <a href="https://www.openstreetmap.org/way/67648500" rel="noopener"><b>Marché couvert de Saint-Pierre</b></a> <span class="note">du lundi au samedi de 7\u00a0h à 17\u00a0h, Rue Victor le Vigoureux</span>`);
    expect(html).not.toMatch(/Marché aujourd'hui : <a [^>]*><b>Marché couvert/);
    expect(html.indexOf("Marché forain de Saint-Pierre")).toBeLessThan(html.indexOf("Marché couvert de Saint-Pierre"));
    // Its days taken from its site: no other link to it for the days and hours.
    expect(html).not.toContain("Jours et horaires des marchés");
    // On Wednesday, no forain: the flower market, and the covered market apart, never « the market of the day ».
    const wed = new Date("2026-10-28T04:00:00Z");
    const w = aujourdhuiPage("https://rundata.re", sp, resume(sp, full(sp.nom) as never, wed), null);
    expect(w).toMatch(/Marché aujourd'hui : <a [^>]*><b>Marché aux fleurs de Saint-Pierre<\/b>/);
    expect(w).not.toMatch(/Marché aujourd'hui : <a [^>]*><b>Marché couvert/);
    expect(w).toContain("Marché permanent : ");
    // Days no source gives: said so, by name; the town hall's site linked when its page gives no day with hours.
    const lt = pageOf("le-tampon")!;
    const t = aujourdhuiPage("https://rundata.re", lt, resume(lt, full(lt.nom) as never, NOW), null);
    expect(t).toContain(`<b>Marché forain du Tampon</b></a> <span class="note">de 6\u00a0h à 13\u00a0h, Esplanade Benjamin Hoarau, d&#39;après le site de la mairie du Tampon (page du 23/10/2026)</span>`);
    expect(t).toMatch(/<li>Autres marchés : <a [^>]*><b>Marché Couvert du Tampon<\/b><\/a>, .*, <span class="note">jours et heures non donnés par OpenStreetMap, relevé le \d\d\/\d\d\/\d{4}<\/span><\/li>/);
    expect(t).not.toContain("non trouvé");
    const ci = pageOf("cilaos")!;
    expect(aujourdhuiPage("https://rundata.re", ci, resume(ci, full(ci.nom) as never, NOW), null)).toMatch(/<li>Jours et horaires des marchés : <a href="https:\/\/ville-cilaos\.fr\/" rel="noopener"[^>]*>site de la mairie de Cilaos →<\/a><\/li>/);
    expect(t).not.toMatch(/pas de marché|aucun marché/i);
    // Under the markets of the day: « Autres marchés ».
    const sp2 = aujourdhuiPage("https://rundata.re", pageOf("saint-paul")!, resume(pageOf("saint-paul")!, full("Saint-Paul") as never, NOW), null);
    expect(sp2).toMatch(/<li>Autres marchés : <a [^>]*><b>Marché Artisanal<\/b><\/a>/);
    // A town hall's page of 2020: its date said.
    const sl = pageOf("saint-louis")!;
    const l = aujourdhuiPage("https://rundata.re", sl, resume(sl, full(sl.nom) as never, wed), null);
    expect(l).toContain(`<b>Marché forain de la ZAC Avenir</b></a> <span class="note">de 6\u00a0h à 13\u00a0h, Place Raymond Barre, ZAC Avenir, d&#39;après le site de la mairie de Saint-Louis (page du 14/05/2020)</span>`);
  });

  it("says nothing instead of a mairie's notices of power cuts under the practical side: Sainte-Suzanne's are read since 20/11/2026", () => {
    const p = pageOf("sainte-suzanne")!;
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, full(p.nom) as never, NOW), null);
    expect(html).toContain("(payant)</li></ul></div>");
    expect(html).not.toContain("non repris");
  });
});

describe("the town hall in the page of a commune's day", () => {
  it("says its hours are absent from the directory when its entry gives none", () => {
    const p = pageOf("saint-paul")!;
    const hall = { nom: "Mairie - Ville A", insee: "97415", adresse: "Rue A", lon: null, lat: null, horaires: [], fiche: "https://lannuaire.service-public.fr/x" };
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, { ...full(p.nom), commune: copy({ sources: [], mairie: hall }) } as never, NOW), null);
    expect(html).toContain("<li>Mairie : <b>horaires absents de l'annuaire</b>");
  });

  // Its hours Monday to Friday; the line read at several times of a week, and on a holiday.
  const HALL = { nom: "Mairie de Saint-Paul", insee: "97415", adresse: "1 place du Général de Gaulle", lon: null, lat: null, fiche: "", telephone: "0262 45 90 00", horaires: [{ de: "lundi", a: "vendredi", plages: [["07h30", "12h00"], ["13h00", "16h00"]] }] };
  const line = (iso: string, ferie?: string) => {
    const at = new Date(iso);
    const c = <T>(value: T) => ({ value, fetchedAt: new Date(at.getTime() - 60_000), stale: false });
    const p = pageOf("saint-paul")!;
    const copies = { commune: c({ sources: [], mairie: HALL }), ...(ferie ? { calendrier: c({ jours_feries: { aujourd_hui: ferie, prochains: [], note: "" } }) } : {}) };
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, copies as never, at), null);
    return html.match(/<li>Mairie : .*?<\/li>/)![0];
  };

  it("says « fermée » once: closed all day, closed at this hour, or a holiday", () => {
    // Saturday 24/10, 14:00: no hours today, said once (« fermée fermée aujourd'hui » before).
    const saturday = line("2026-10-24T10:00:00Z");
    expect(saturday).toMatch(/^<li>Mairie : <b>fermée aujourd'hui<\/b> · 0262\u00a0<wbr class="adr">45\u00a0<wbr class="adr">90\u00a0<wbr class="adr">00<\/li>$/);
    // Monday 26/10, 10:00 open, and 17:00 closed: the day's hours after the state.
    expect(line("2026-10-26T06:00:00Z")).toMatch(/^<li>Mairie : <b>ouverte<\/b> <span class="note">07:30–12:00 et 13:00–16:00<\/span> · 0262/);
    const evening = line("2026-10-26T13:00:00Z");
    expect(evening).toMatch(/^<li>Mairie : <b>fermée depuis 16:00<\/b> · 0262/);
    // Wednesday 11/11, a holiday on a weekday of its hours.
    const holiday = line("2026-11-11T06:00:00Z", "Armistice 1918");
    expect(holiday).toMatch(/^<li>Mairie : <b>sans doute fermée, jour férié<\/b> · 0262/);
    for (const l of [saturday, evening, holiday]) expect(l.match(/fermée/g), l).toHaveLength(1);
  });

  // Before it opens, « fermée 8 h–16 h » read « fermée de 8 h à 16 h » (24/11/2026): when it opens, and until when, in
  // the validated words; one writing of the hours on the line, with minutes when one of the day's has some.
  it("says when a closed town hall opens, reopens, or closed, never « fermée » before its hours", () => {
    // Monday 26/10 (07:30–12:00 and 13:00–16:00): 06:00, 12:30, then 17:00.
    expect(line("2026-10-26T02:00:00Z")).toMatch(/^<li>Mairie : <b>ouvre à 07:30<\/b> <span class="note">\(jusqu&#39;à 12:00, puis 13:00–16:00\)<\/span> · 0262/);
    expect(line("2026-10-26T08:30:00Z")).toMatch(/^<li>Mairie : <b>rouvre à 13:00<\/b> <span class="note">\(jusqu&#39;à 16:00\)<\/span> · 0262/);
    // Its hours of one span, round: « 8 h », as Saint-Leu's at 07:15 on 24/11/2026; and its true closing, never rounded.
    const p = pageOf("saint-leu")!;
    const at = (iso: string, plages: [string, string][]) => {
      const now = new Date(iso);
      const c = <T>(value: T) => ({ value, fetchedAt: new Date(now.getTime() - 60_000), stale: false });
      const hall = { ...HALL, nom: "Mairie de Saint-Leu", horaires: [{ de: "lundi", a: "vendredi", plages }] };
      const r = resume(p, { commune: c({ sources: [], mairie: hall }) } as never, now);
      return { li: aujourdhuiPage("https://rundata.re", p, r, null).match(/<li>Mairie : .*?<\/li>/)![0], etat: r.mairie?.etat };
    };
    const matin = at("2026-11-24T03:15:00Z", [["08h00", "16h00"]]);
    expect(matin.li).toMatch(/^<li>Mairie : <b>ouvre à 8\u00a0h<\/b> <span class="note">\(jusqu&#39;à 16\u00a0h\)<\/span>/);
    expect(at("2026-11-24T13:00:00Z", [["08h00", "16h30"]]).li).toMatch(/^<li>Mairie : <b>fermée depuis 16:30<\/b>/);
    // The tool says it word for word (rule of the site and the tools saying the same thing).
    expect(matin.etat).toBe("ouvre à 8\u00a0h (jusqu'à 16\u00a0h)");
    expect(at("2026-11-24T06:00:00Z", [["08h00", "16h00"]]).etat).toBeUndefined();
  });
});

describe("a commune whose distributor's notices are not read (20/11/2026)", () => {
  it("names the distributor and links its site, as /coupures-eau says it, never « voir la mairie » alone", () => {
    // L'Entre-Deux: Sudéau's, read nowhere (Saint-Joseph's and Le Tampon's are read on the towns' sites since 24/11/2026).
    const p = pageOf("entre-deux")!;
    const none = { ...full(p.nom), coupures: copy({ resume: "", couverture: "", a_savoir: "", sources: [], communes_suivies: [], avis: [] }) };
    const r = resume(p, none as never, NOW);
    expect(r.coupures_eau?.note).toBe("Sudéau publie ses avis de coupure sur son site, rubrique «\u00a0L'eau dans ma commune\u00a0»\u00a0; la mairie peut aussi vous renseigner.");
    expect(r.coupures_eau?.site_distributeur).toBe("https://www.sudeau.re/");
    const html = aujourdhuiPage("https://rundata.re", p, r, null);
    expect(html).toContain('<a href="https://www.sudeau.re/" rel="noopener">Le site de Sudéau ↗</a>');
    expect(html).not.toContain("Les avis du distributeur à l&#39;Entre-Deux");
  });
});

describe("a commune's day page, with its water notices not read (23/11/2026)", () => {
  it("says where its distributor publishes them, never that they are not read, on every commune's page", async () => {
    // With the water's copy and no notice in it: the card a test rendering cold never sees. On each commune's page,
    // in the sitemap or not (none is since 24/11/2026, web/sitemap-gardees.ts): they stay online.
    const xml = await (await handle(new Request("https://rundata.re/sitemap.xml"), new Cache(new MemoryStore()))).text();
    expect(xml).not.toContain("<loc>https://rundata.re/aujourdhui/");
    const fautes: string[] = [];
    for (const p of COMMUNES) {
      const none = { ...full(p.nom), coupures: copy({ resume: "", couverture: "", a_savoir: "", sources: [], communes_suivies: [], avis: [] }) };
      const r = resume(p, none as never, NOW);
      const said = [r.coupures_eau?.note ?? "", texteVisible(aujourdhuiPage("https://rundata.re", p, r, null))].join("\n").match(NON_LU);
      if (said) fautes.push(`${p.slug} : « ${said[0]} »`);
    }
    expect(fautes.join("\n")).toBe("");
    // L'Entre-Deux, served by Sudéau (Le Tampon live on 23/11/2026 with « ne sont pas lus », read since 24/11/2026, as Saint-Joseph).
    const tampon = resume(pageOf("entre-deux")!, { ...full(pageOf("entre-deux")!.nom), coupures: copy({ resume: "", couverture: "", a_savoir: "", sources: [], communes_suivies: [], avis: [] }) } as never, NOW);
    expect(tampon.coupures_eau?.note).toBe("Sudéau publie ses avis de coupure sur son site, rubrique «\u00a0L'eau dans ma commune\u00a0»\u00a0; la mairie peut aussi vous renseigner.");
  });
});

describe("a cut whose notice writes no start hour (20/11/2026)", () => {
  it("says its end, never « undefined → … »", () => {
    const p = pageOf("saint-paul")!;
    const r = resume(p, full(p.nom) as never, NOW);
    const avis = (r.coupures_eau as unknown as { avis: { coupure?: { de?: string; a?: string } }[] }).avis;
    avis[0].coupure = { de: undefined, a: "vendredi 20/11 à 12:00" };
    const html = aujourdhuiPage("https://rundata.re", p, r, null);
    expect(html).toContain("jusqu&#39;au vendredi 20/11 à 12:00");
    expect(html).not.toContain("undefined →");
    avis[0].coupure = { de: "jeudi 19/11 à 08:00", a: "vendredi 20/11 à 12:00" };
    expect(aujourdhuiPage("https://rundata.re", p, r, null)).toContain("jeudi 19/11 à 08:00 → vendredi 20/11 à 12:00");
  });
});

describe("the top of the page of a commune's day", () => {
  const p = pageOf("salazie")!;
  const vigil = (maintenant: string, above: boolean, alerte_cyclonique?: string) => ({ maintenant, au_dessus_du_vert: above, alerte_cyclonique });
  const day = (x: object) => ({ pharmacie_de_garde: { site: "https://www.3237.fr/" }, ...x }) as unknown as Resume;
  const green = vigil("Vigilance météo : pas de vigilance pour l'Est (Météo-France), la zone de Salazie.", false);

  it("says first what asks to act, with the zone of Météo-France and never the commune, red only for orange or red", () => {
    const water = { avis: [{ titre: "Avis", ne_pas_boire: true }, { titre: "Coupure" }] };
    const top = urgent(p, day({ coupures_eau: water, vigilance: vigil("Vigilance météo : jaune fortes pluies pour l'Est (Météo-France), la zone de Salazie.", true) }));
    expect(top).toBe('<ul class="urgence" aria-label="À savoir d\'abord">' +
      '<li>Eau à ne pas boire\u00a0: 1 avis en cours à Salazie, dans les secteurs nommés par l\'avis. <a href="/coupures-eau/salazie">Voir l\'avis</a></li>' +
      "<li>Vigilance jaune fortes pluies pour l&#39;Est (Météo-France). <a href=\"/vigilance\">Voir les consignes</a></li></ul>");
    // The kit's orange for orange, never red; red for red and violet; the highest level named gives the colour.
    expect(urgent(p, day({ vigilance: vigil("Vigilance météo : orange vent violent pour l'Est (Météo-France), la zone de Salazie.", true) }))).toContain('<li class="orange">Vigilance orange vent violent pour l&#39;Est');
    expect(urgent(p, day({ vigilance: vigil("Vigilance météo : jaune fortes pluies, rouge vent violent pour l'Est (Météo-France), la zone de Salazie.", true) }))).toContain('<li class="rouge">Vigilance jaune fortes pluies, rouge vent violent');
    const step = (n: number) => `ALERTE CYCLONIQUE ${CYCLONE_STEPS[n]}.`;
    expect(urgent(p, day({ vigilance: vigil("", false, step(3)) }))).toBe('<ul class="urgence" aria-label="À savoir d\'abord"><li class="orange">ALERTE CYCLONIQUE orange, « je me prépare » : danger dans les 24 heures (Météo-France). <a href="/vigilance">Voir les consignes</a></li></ul>');
    expect(urgent(p, day({ vigilance: vigil("", false, step(4)) }))).toContain('<li class="rouge">ALERTE CYCLONIQUE rouge');
    expect(urgent(p, day({ vigilance: vigil("", false, step(5)) }))).toContain('<li class="rouge">ALERTE CYCLONIQUE violette');
    expect(urgent(p, day({ vigilance: vigil("", false, step(2)) }))).toContain("<li>ALERTE CYCLONIQUE pré-alerte");
    expect(urgent(p, day({ coupures_eau: { avis: [{ ne_pas_boire: true }, { ne_pas_boire: true }] } }))).toContain("2 avis en cours à Salazie, dans les secteurs nommés par les avis. <a href=\"/coupures-eau/salazie\">Voir les avis</a>");
    // Nothing to act on: no banner, the green vigilance said among the lines.
    expect(urgent(p, day({ coupures_eau: { avis: [{ titre: "Coupure" }] }, vigilance: green }))).toBe("");
  });

  it("gives a short line by subject, the station with its commune and distance, none when its data is missing", () => {
    expect(stationCommune("Bellevue Bras-Panon")).toBe("Bras-Panon");
    expect(stationCommune("Une station inconnue")).toBeUndefined();
    const meteo = {
      mesure: { station: "Bellevue Bras-Panon", altitude_m: 480, distance_km: 8.5, heure_mesure: "04/11 14:00", mesures: { temperature: "24,8 °C" } },
      prevision: { aujourd_hui: { jour: "mercredi 04/11", temperature_min: "19,1 °C", temperature_max: "24,8 °C", ciel_en_journee: "pluie" } },
    };
    const lines = dayLines(p, day({ meteo, vigilance: green, evenements_du_jour: { liste: [] }, carburants: { prix_maximum: "sans plomb 2,11 €/L, gazole 1,69 €/L" } })).replace(/\u202f/g, " ");
    expect(lines).toBe('<ul class="jour">' +
      "<li><b>Météo\u00a0:</b> 24,8 °C mesurés le 04/11 à 14:00 à la station Bellevue Bras-Panon (Bras-Panon, à 8,5\u00a0km). Prévision du jour\u00a0: 19,1 °C à 24,8 °C, pluie.</li>" +
      "<li><b>Vigilance\u00a0:</b> pas de vigilance pour l&#39;Est (Météo-France).</li>" +
      "<li><b>Sorties\u00a0:</b> aucun événement trouvé aujourd'hui dans les agendas lus.</li>" +
      "<li><b>Carburants\u00a0:</b> prix maximum du mois\u00a0: sans plomb 2,11 €/L, gazole 1,69 €/L.</li>" +
      '<li><b>Pharmacie de garde\u00a0:</b> <a href="https://www.3237.fr/" rel="noopener" aria-label="3237.fr"><span class="adrweb">3237.<wbr>fr</span></a></li></ul>');
    // An event count; no weather nor fuel line without their data, no green line under a banner.
    const few = dayLines(p, day({ vigilance: vigil("Vigilance météo : jaune fortes pluies pour l'Est (Météo-France), la zone de Salazie.", true), evenements_du_jour: { liste: [{}, {}], autres: 1 } }));
    expect(few).toContain("<li><b>Sorties\u00a0:</b> 3 événements aujourd'hui.</li>");
    expect(few).not.toMatch(/Météo\u00a0:|Vigilance\u00a0:|Carburants/);
  });

  it("puts the banner under the title and the lines in place of the paragraph", () => {
    const html = aujourdhuiPage("https://rundata.re", p, resume(p, full(p.nom) as never, NOW), null);
    expect(html).not.toContain('class="lead"');
    expect(html.indexOf("<h1>")).toBeLessThan(html.indexOf('class="hook"'));
    expect(html.indexOf('class="hook"')).toBeLessThan(html.indexOf('<ul class="jour">'));
    expect(html).toContain("<li><b>Sorties\u00a0:</b> 12 événements aujourd'hui.</li>");
    // The question to ask an assistant, in the spelling of the kit, as on /trafic.
    expect(html).toContain(`Kosa i spas ${p.nom} zordi ?`);
    expect(html).not.toContain("jordi");
  });
});

describe("a commune whose own site did not answer", () => {
  it("says it with the hour of the try, in resume_du_jour and on its day's page, beside the other sources' events", () => {
    // Saint-Denis's news, read by the scheduled event: refused at its last try, never read well (20/11/2026).
    const sd = pageOf("saint-denis")!;
    const base = full(sd.nom);
    const non_lus = ["Ville de Saint-Denis : dernière lecture sans succès (le 24/10 à 14:40)"];
    const copies = { ...base, agenda: { ...base.agenda, value: { ...base.agenda.value, non_lus } } };
    const r = resume(sd, copies as never, NOW);
    expect(r.resume).toContain("12 événements aujourd'hui, site de la Ville de Saint-Denis sans réponse (le 24/10 à 14:40)");
    expect(r.evenements_du_jour?.injoignable).toEqual({
      texte: "Le site de la Ville de Saint-Denis n'a pas répondu à la dernière lecture (le 24/10 à 14:40) : rundata.re ne sait pas ce qu'il annonce en ce moment.",
      court: "site de la Ville de Saint-Denis sans réponse (le 24/10 à 14:40)",
      site: "https://www.saintdenis.re/",
    });
    const html = aujourdhuiPage("https://rundata.re", sd, r, null);
    expect(html).toContain("<li><b>Sorties :</b> 12 événements aujourd'hui, site de la Ville de Saint-Denis sans réponse (le 24/10 à 14:40).</li>");
    expect(html).toContain(`<p class="note">Le site de la Ville de Saint-Denis n&#39;a pas répondu à la dernière lecture (le 24/10 à 14:40) : rundata.re ne sait pas ce qu&#39;il annonce en ce moment.</p>`);
    // None found: said too, the agendas read being incomplete.
    const none = resume(sd, { ...copies, agenda: { ...copies.agenda, value: { ...copies.agenda.value, evenements: [] } } } as never, NOW);
    expect(none.resume).toContain("aucun événement trouvé aujourd'hui dans les agendas lus (incomplets), site de la Ville de Saint-Denis sans réponse (le 24/10 à 14:40)");
    // Read well: nothing said.
    expect(resume(sd, base as never, NOW).evenements_du_jour?.injoignable).toBeUndefined();
  });

  // 01/12/2026: its site answers, and the read fails: never said « sans réponse ».
  it("says apart a site that answers but whose read fails", () => {
    const sd = pageOf("saint-denis")!;
    const base = full(sd.nom);
    const non_lus = ["Ville de Saint-Denis : dernière lecture sans succès (le 24/10 à 14:40)"];
    const copies = { ...base, agenda: { ...base.agenda, value: { ...base.agenda.value, non_lus, illisibles: ["Ville de Saint-Denis"] } } };
    const r = resume(sd, copies as never, NOW);
    expect(r.resume).toContain("12 événements aujourd'hui, site de la Ville de Saint-Denis\u00a0: lecture échouée (le 24/10 à 14:40)");
    expect(r.evenements_du_jour?.injoignable).toEqual({
      texte: "Le site de la Ville de Saint-Denis répond, mais rundata.re n'a pas pu lire ce qu'il publie à sa dernière lecture (le 24/10 à 14:40)\u00a0: on ne sait donc pas ici ce qu'il annonce en ce moment.",
      court: "site de la Ville de Saint-Denis\u00a0: lecture échouée (le 24/10 à 14:40)",
      site: "https://www.saintdenis.re/",
    });
  });
});

describe("a commune whose own site was read and announces nothing today (23/11/2026)", () => {
  it("says the site with the hour of its read, in resume_du_jour and on its day's page", () => {
    const sa = pageOf("saint-andre")!;
    const base = full(sa.nom);
    const sites_lus = { "Saint-André": [{ site: "site de la commune de Saint-André", lu_le: "2026-10-24T04:00:00.000Z" }] };
    const copies = { ...base, agenda: { ...base.agenda, value: { ...base.agenda.value, evenements: [], sites_lus } } };
    const r = resume(sa, copies as never, NOW);
    expect(r.resume).toContain("aucun événement trouvé aujourd'hui dans les agendas lus (incomplets), le site de la commune de Saint-André, lu le 24/10 à 08:00, n'en annonce aucun ;");
    expect(r.evenements_du_jour?.sites_lus).toEqual([{ site: "site de la commune de Saint-André", lu_le: "24/10 08:00", a_jour: true }]);
    const html = aujourdhuiPage("https://rundata.re", sa, r, null);
    expect(html).toContain("<li><b>Sorties :</b> aucun événement trouvé aujourd'hui dans les agendas lus, dont le site de la commune de Saint-André, lu le 24/10 à 08:00.</li>");
    expect(html).toContain("<p>Rien d'annoncé aujourd'hui à Saint-André dans les agendas lus, dont le site de la commune, lu le 24/10 à 08:00.</p>");
    // With events of the day, or another commune's site: nothing said of it.
    expect(resume(sa, { ...copies, agenda: { ...copies.agenda, value: { ...copies.agenda.value, evenements: base.agenda.value.evenements } } } as never, NOW).evenements_du_jour?.sites_lus).toBeUndefined();
    const ed = pageOf("entre-deux")!;
    expect(resume(ed, copies as never, NOW).resume).not.toContain("n'en annonce aucun");
    // Read more than a day ago: not « none », the site may have published since.
    const old = { ...copies, agenda: { ...copies.agenda, value: { ...copies.agenda.value, sites_lus: { "Saint-André": [{ ...sites_lus["Saint-André"][0], lu_le: "2026-10-23T04:00:00.000Z" }] } } } };
    const stale = resume(sa, old as never, NOW);
    expect(stale.resume).toContain("aucun événement trouvé aujourd'hui dans les agendas lus (incomplets)\u00a0; le site de la commune de Saint-André n'a pas pu être relu depuis le 23/10 à 08:00\u00a0;");
    expect(stale.resume).not.toContain("n'en annonce aucun");
    const page = aujourdhuiPage("https://rundata.re", sa, stale, null);
    expect(page).toContain("<li><b>Sorties\u00a0:</b> aucun événement trouvé aujourd'hui dans les agendas lus\u00a0; le site de la commune de Saint-André n'a pas pu être relu depuis le 23/10 à 08:00.</li>");
    expect(page).toContain("<p>Rien trouvé aujourd'hui à Saint-André dans les agendas lus. Le site de la commune n'a pas pu être relu depuis le 23/10 à 08:00\u00a0: à vérifier sur son agenda.</p>");
    expect(page).not.toContain("Rien d'annoncé aujourd'hui");
    // Its site already said without answer: said once, that way.
    const silent = { ...copies, agenda: { ...copies.agenda, value: { ...copies.agenda.value, non_lus: ["Ville de Saint-André : dernière lecture sans succès (le 24/10 à 06:00)"] } } };
    const r2 = resume(sa, silent as never, NOW);
    expect(r2.evenements_du_jour?.injoignable?.court).toBe("site de la Ville de Saint-André sans réponse (le 24/10 à 06:00)");
    expect(r2.evenements_du_jour?.sites_lus).toBeUndefined();
    expect(r2.resume).not.toContain("n'en annonce aucun");
  });
});
