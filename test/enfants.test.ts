import { describe, expect, it } from "vitest";
import { ageIn, ageRange, extrait, themesIn } from "../src/providers/agenda-mots.js";
import { distanceKm } from "../src/geo.js";
import { INSEE } from "../src/places/insee.js";
import { CHILDREN, enfantsAnswer, kindAsked } from "../src/tools/enfants.js";
import * as enfants from "../src/vie/enfants.js";
import { zoomControls } from "../src/web/carte-zoom.js";
import { communePage } from "../src/web/commune.js";
import { ASK_FRANCAIS, ASK_KREOL, enfantsCommunePage, enfantsPage, LEAD, TITLE } from "../src/web/enfants.js";
import { esc } from "../src/web/map.js";
import { pageOf } from "../src/web/places.js";
import { deadAnchors, doubleIds, mapLinks, mapPoints, tabStops } from "./cartes.js";

const O = "https://rundata.re";
const NOW = new Date("2026-10-24T06:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const NBSP = " ";
const flat = (s: string) => s.replaceAll(NBSP, " ");

describe("the ages an event's text gives", () => {
  it("are kept in the organiser's words, never guessed", () => {
    expect(ageIn("Public : À partir de 6 mois à 6 ans. Lecture et comptines.")).toBe("À partir de 6 mois à 6 ans");
    expect(ageIn("Atelier Mahjong, ouvert aux enfants dès 10 ans")).toBe("dès 10 ans");
    expect(ageIn("Pour les 6–10 ans")).toBe("6–10 ans");
    expect(ageIn("Spectacle 8 ans et plus")).toBe("8 ans et plus");
    expect(ageRange("À partir de 6 mois à 6 ans")).toEqual({ min: 0.5, max: 6 });
    expect(ageRange("de 3 à 12 ans")).toEqual({ min: 3, max: 12 });
    expect(ageRange("jusqu'à 8 ans")).toEqual({ max: 8 });
  });

  it("leave out an adult's age, a festival's history and an age a price is given for", () => {
    expect(ageIn("Soirée dès 18 ans")).toBeUndefined();
    expect(ageIn("Rencontre pour les 20-25 ans")).toBeUndefined();
    expect(ageIn("Plus de 10 ans que le festival existe")).toBeUndefined();
    expect(ageIn("Concert. Gratuit jusqu'à 12 ans")).toBeUndefined();
    expect(ageIn("Tarif réduit 3-12 ans")).toBeUndefined();
  });

  it("say the event is for children, an age said beyond the first sentence too", () => {
    expect(extrait("Atelier Mahjong. Ouvert aux enfants dès 10 ans.")).toEqual({ description: "Atelier Mahjong.", themes: ["enfants"], age: "dès 10 ans" });
  });
});

describe("the agenda's children's theme", () => {
  it("is not what is for parents or what collects toys", () => {
    expect(themesIn("Village solidarité famille et jeunesse")).not.toContain("enfants");
    expect(themesIn("Atelier pour les parents : le cerveau de l'enfant")).not.toContain("enfants");
    expect(themesIn("Collecte de jouets pour les enfants")).not.toContain("enfants");
    expect(themesIn("Spectacle à voir en famille")).toContain("enfants");
    expect(themesIn("Atelier pour enfants")).toContain("enfants");
  });
});

describe("the places to go with children", () => {
  it("are of the 24 communes, of the page's kinds, each with a place on the island", () => {
    expect(enfants.LIEUX.length).toBeGreaterThan(400);
    const kinds = new Set(enfants.TYPES.map((t) => t.type));
    for (const l of enfants.LIEUX) {
      expect(INSEE[l.commune], l.commune).toBeDefined();
      expect(kinds.has(l.type)).toBe(true);
      expect(l.lon > 55.2 && l.lon < 55.85 && l.lat > -21.4 && l.lat < -20.85, enfants.nameOf(l)).toBe(true);
    }
    expect(new Set(enfants.LIEUX.map((l) => l.commune)).size).toBe(24);
    // The students' libraries and the schools' pools are not places for children.
    expect(enfants.LIEUX.some((l) => (l.type === "mediatheque" && /universitaire/i.test(l.nom)) || (l.type === "piscine" && /coll[èe]ge|inspe/i.test(l.nom)))).toBe(false);
  });

  it("hold no place twice: the same name but for case, accents and hyphens, of the same kind, within 100 m (build-enfants.py)", () => {
    const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const doubles = enfants.LIEUX.flatMap((a, i) =>
      enfants.LIEUX.slice(i + 1).filter((b) => a.nom && a.type === b.type && a.commune === b.commune && fold(a.nom) === fold(b.nom) && distanceKm(a.lon, a.lat, b.lon, b.lat) < 0.1).map((b) => `${a.nom} / ${b.nom}`));
    expect(doubles).toEqual([]);
    // Further apart, two places: the two playgrounds of Terre Sainte, Saint-Pierre, 990 m apart, both kept.
    const terreSainte = enfants.LIEUX.filter((l) => l.commune === "Saint-Pierre" && l.type === "aire_de_jeux" && fold(l.nom) === "aire de jeux de terre sainte");
    expect(terreSainte).toHaveLength(2);
    expect(distanceKm(terreSainte[0].lon, terreSainte[0].lat, terreSainte[1].lon, terreSainte[1].lat)).toBeGreaterThan(0.9);
  });

  // /pages/equipement/ is a 404, /pages/fiches/ the search page whatever the number: the sheet is the form the site links to.
  it("link a place of Data ES to its sheet, in the form Data ES links to itself", () => {
    const dataEs = enfants.LIEUX.filter((l) => l.source === "data_es");
    expect(dataEs.length).toBeGreaterThan(300);
    for (const l of dataEs) expect(l.lien, enfants.nameOf(l)).toMatch(/^https:\/\/equipements\.sports\.gouv\.fr\/pages\/fiche\/\?refine\.equip_numero=E\d{3}I974\d{6}$/);
  });

  it("give the map's ages as a fact, else an indication by kind, marked as ours", () => {
    const given = enfants.LIEUX.find((l) => l.age?.min === 3 && l.age.max === 14)!;
    expect(enfants.ageOf(given)).toEqual({ texte: `3–14${NBSP}ans`, fait: true, bands: ["3-6", "6-12", "12-17"] });
    const playground = enfants.LIEUX.find((l) => l.type === "aire_de_jeux" && !l.age)!;
    expect(enfants.ageOf(playground)).toEqual({ texte: `3–12${NBSP}ans · indicatif`, fait: false, bands: ["3-6", "6-12"] });
    const skate = enfants.LIEUX.find((l) => l.type === "sport")!;
    expect(enfants.ageOf(skate).texte).toBe(`6–17${NBSP}ans · indicatif`);
    const pool = enfants.LIEUX.find((l) => l.type === "piscine")!;
    expect(enfants.ageOf(pool)).toMatchObject({ texte: "Tous âges · indicatif", fait: false, bands: ["0-3", "3-6", "6-12", "12-17"] });
    expect(enfants.agesSaid({ min: 0.5, max: 6 })).toBe(`6${NBSP}mois – 6${NBSP}ans`);
    expect(enfants.agesSaid({ max: 8 })).toBe(`jusqu'à 8${NBSP}ans`);
    expect(enfants.agesSaid({ min: 1 })).toBe(`dès 1${NBSP}an`);
  });

  it("say a place's hours as the brand kit writes a span: « 9 h–18 h », all with their minutes when one time of the place has some", () => {
    const at = (h: string) => enfants.hoursToday({ horaires_osm: h } as enfants.Lieu, NOW);
    // NOW is a Saturday in La Réunion.
    expect(at("Tu-Fr 10:00-17:00; Sa 10:00-12:00,13:30-17:00")).toBe("10:00–12:00 et 13:30–17:00");
    // One place, one way (the brand kit, 30/10/2026): minutes on Sunday only, Saturday's hours with theirs too.
    expect(at("Sa 13:00-17:00; Su 09:30-17:00")).toBe("13:00–17:00");
    expect(at("Mo-Su 09:00-18:00")).toBe(`9${NBSP}h–18${NBSP}h`);
    expect(at("Mo-Su 09:30-17:00")).toBe("09:30–17:00");
    expect(at("Mo-Fr 09:00-18:00")).toBeUndefined();
  });

  it("count a kind in the validated words, one and several", () => {
    expect(enfants.counted("aire_de_jeux", 1)).toBe("1 aire de jeux");
    expect(enfants.counted("parc", 1)).toBe("1 parc ou jardin");
    expect(enfants.counted("parc", 2)).toBe("2 parcs et jardins");
    expect(enfants.counted("animaux", 3)).toBe("3 zoos et aquariums");
    expect(enfants.counted("escalade", 1)).toBe("1 site d'escalade");
  });

  it("put an age in each band it overlaps, and an event without one in none of its own", () => {
    expect(enfants.bandsOf({ min: 0.5, max: 6 })).toEqual(["0-3", "3-6"]);
    expect(enfants.bandsOf({ min: 10 })).toEqual(["6-12", "12-17"]);
    expect(enfants.eventAge("dès 10 ans")).toEqual({ texte: "dès 10 ans", fait: true, bands: ["6-12", "12-17"] });
    expect(enfants.eventAge(undefined)).toMatchObject({ texte: "Âge non précisé", fait: false });
  });
});

describe("annuaire_services_publics, asked about children", () => {
  it("is asked for children and for the kinds of places, not for a town hall", () => {
    for (const q of ["enfants", "aire de jeux", "piscine", "médiathèque", "skatepark", "zoo"]) expect(CHILDREN.test(q), q).toBe(true);
    for (const q of ["mairie", "CAF", "pharmacie"]) expect(CHILDREN.test(q), q).toBe(false);
    expect(kindAsked("aire de jeux")).toBe("aire_de_jeux");
    expect(kindAsked("enfants")).toBeUndefined();
  });

  it("lists a commune's places by kind, with their ages and where the list falls short", () => {
    const b = body(enfantsAnswer("enfants", "Saint-Leu", NOW));
    expect(b.resume).toMatch(/^\d+ lieux pour les enfants à Saint-Leu d'après les cartes ouvertes : \d+ aires de jeux, \d+ parcs et jardins, 1 piscine/);
    expect(b.lieux.every((l: { commune: string }) => l.commune === "Saint-Leu")).toBe(true);
    expect(b.lieux.find((l: { type: string }) => l.type === "Aires de jeux")).toMatchObject({ age_d_apres_la_source: false });
    expect(b.page).toBe(`${O}/enfants/saint-leu`);
    expect(b.avertissements.join(" ")).toMatch(/monenfant\.fr/);
    expect(b.avertissements.join(" ")).toMatch(/evenements, quoi = « enfants »/);
    expect(b.sources.map((s: { source: string }) => s.source).join(" ")).toMatch(/OpenStreetMap/);
  });

  it("gives a commune with many places its nearest only, with their distance, all of them on its page", () => {
    const b = body(enfantsAnswer("enfants", "Saint-Denis", NOW));
    expect(b.resume).toMatch(/^\d{3} lieux pour les enfants à Saint-Denis d'après les cartes ouvertes : .+\. Ci-dessous les 15 plus proches de Saint-Denis\u00a0; tous sur la page de la commune\.$/);
    expect(b.lieux).toHaveLength(15);
    expect(b.lieux.every((l: { distance_km: number }) => l.distance_km >= 0)).toBe(true);
    expect(b.lieux.map((l: { distance_km: number }) => l.distance_km)).toEqual([...b.lieux.map((l: { distance_km: number }) => l.distance_km)].sort((x, y) => x - y));
    expect(b.page).toBe(`${O}/enfants/saint-denis`);
    expect(JSON.stringify(b).length).toBeLessThan(9_000);
    const jeux = body(enfantsAnswer("aire de jeux", "Saint-Denis", NOW));
    expect(jeux.lieux).toHaveLength(15);
    expect(jeux.resume).toMatch(/^\d+ aires de jeux à Saint-Denis .+ Ci-dessous les 15 plus proches/);
  });

  it("answers a kind asked alone, the nearest when the commune has none", () => {
    const b = body(enfantsAnswer("ludothèque", "Saint-Denis", NOW));
    expect(b.resume).toMatch(/^Aucun lieu de ce type à Saint-Denis dans les sources\. Les plus proches : Case à jeux, à l'Entre-Deux, à \d+/);
    expect(b.lieux[0].distance_km).toBeGreaterThan(0);
    const all = body(enfantsAnswer("piscine", undefined, NOW));
    expect(all.resume).toMatch(/^Piscines dans les sources : \d+, dans \d+ communes\. Donner une commune/);
    expect(body(enfantsAnswer("enfants", "Nulle-Part", NOW)).erreur).toMatch(/introuvable/);
  });
});

describe("a pool's hours, which no open source gives", () => {
  it("are said not published, the commune's pages linked where they were checked, on the tool and on both pages", () => {
    const pools = enfants.LIEUX.filter((l) => l.type === "piscine");
    for (const l of pools) expect(enfants.poolHours(l)?.texte).toMatch(/^Horaires et fermetures\u00a0: non publiés en données ouvertes/);
    expect(enfants.LIEUX.filter((l) => l.type !== "piscine").every((l) => !enfants.poolHours(l))).toBe(true);
    // Hours by month (Piscine du Butor, OpenStreetMap, 22/12/2026) are not read: the pool still says it, never nothing.
    const butor = enfants.LIEUX.find((l) => l.nom === "Piscine du Butor" && l.commune === "Saint-Denis")!;
    expect(butor.horaires_osm).toMatch(/^Nov-Apr: /);
    expect(enfants.hoursToday(butor, NOW)).toBeUndefined();
    expect(enfants.poolHours(butor)?.texte).toMatch(/^Horaires et fermetures\u00a0: non publiés en données ouvertes/);
    // Hours that are read stand instead of the sentence.
    expect(enfants.poolHours({ ...butor, horaires_osm: "Mo-Sa 09:00-18:00" })).toBeUndefined();
    const b = body(enfantsAnswer("piscine", "Saint-Philippe", NOW));
    const baril = b.lieux.find((l: { nom: string }) => /Puits des Anglais/.test(l.nom));
    expect(baril.horaires).toBe("Horaires et fermetures\u00a0: non publiés en données ouvertes\u00a0; la mairie les annonce sur ses pages");
    expect(baril.horaires_lien).toBe("https://saintphilippe.re/?s=piscine");
    const leu = body(enfantsAnswer("piscine", "Saint-Leu", NOW)).lieux[0];
    expect(leu.horaires).toBe("Horaires et fermetures\u00a0: non publiés en données ouvertes");
    expect(leu.horaires_lien).toBeUndefined();
    const link = '(<a href="https://saintphilippe.re/?s=piscine" rel="noopener">site de la mairie de Saint-Philippe</a>)';
    expect(enfantsCommunePage(O, pageOf("saint-philippe")!, null, NOW)).toContain(link);
    const island = enfantsPage(O, null, NOW);
    expect(island).toContain(link);
    expect(island.split("Horaires et fermetures\u00a0: non publiés en données ouvertes").length - 1).toBe(pools.length);
  });
});

describe("the children's page", () => {
  const row = (titre: string, date: string, age?: string) =>
    ({ titre, quand: "samedi 24/10 de 10:00 à 11:00", date, commune: "Saint-Leu", lieu: "Médiathèque", genres: ["enfants"], lien: "https://example.re/", publie_par: "Saint-Leu", ...(age ? { age } : {}) }) as any;
  const data = { value: { ce_week_end: [row("Heure du conte", "2026-10-24T10:00", "À partir de 6 mois à 6 ans")], evenements: [row("Heure du conte", "2026-10-24T10:00", "À partir de 6 mois à 6 ans"), row("Marionnettes", "2026-10-28T15:00")] }, fetchedAt: NOW } as any;
  const html = enfantsPage(O, data, NOW);

  it("keeps the map's counts out of the Tab order: each commune is a row below", () => {
    expect(mapPoints(html)).toBe(24);
    expect(tabStops(html)).toBe(0);
  });

  it("says the validated words, with French spacing", () => {
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(html).toContain("Avec les enfants à La Réunion");
    expect(html).toContain(esc(LEAD));
    expect(LEAD).toContain(`skateparks${NBSP}: les lieux`);
    expect(LEAD).toContain(`De 0 à 17${NBSP}ans`);
    expect(flat(html)).toContain("Ce que vous ne trouverez pas ici.</b> Les accueils de loisirs (centres aérés)");
    expect(html).toContain('<a href="https://monenfant.fr" rel="noopener" aria-label="monenfant.fr"><span class="adrweb">monenfant.<wbr>fr</span></a>');
    expect(flat(html)).toContain(esc("Lieux : © les contributeurs d'OpenStreetMap (ODbL) ; recensement des équipements sportifs (Data ES, ministère des Sports)"));
    expect(flat(html)).toContain(esc("Les âges en gras viennent de l'organisateur ou de la carte."));
    // The question to ask an AI, in Creole and in French, a no-break space before each « ? ».
    expect(ASK_KREOL).toBe(`Kosa néna pou fé ek marmay sé wikenn la${NBSP}? Gèt si https://rundata.re/enfants é di amwin.`);
    expect(ASK_FRANCAIS).toBe(`Où aller avec les enfants ce week-end à La Réunion${NBSP}? Lis https://rundata.re/enfants et propose-moi des lieux et des activités pour leur âge, près de chez moi.`);
    // The address cut after a « / » or a « . » rather than inside a word, with the text at 200 %.
    expect(html).toContain(`<p class="askq">« ${esc(ASK_KREOL).replace("https://rundata.re/enfants", '<span class="adrweb">https://<wbr>rundata.<wbr>re/<wbr>enfants</span>')} »</p>`);
    expect(html).toContain(`https://claude.ai/new?q=${encodeURIComponent(ASK_FRANCAIS)}`);
    // Never all the places, never open without the source's hours.
    expect(html).not.toMatch(/tous les lieux|toutes les activités/i);
  });

  it("lists the weekend's activities first, the organiser's age in bold, else « Âge non précisé »", () => {
    const act = html.slice(html.indexOf('id="h-act"'), html.indexOf('id="h-lieux"'));
    expect(act.indexOf("Ce week-end")).toBeLessThan(act.indexOf("Dans les deux semaines"));
    expect(act).toContain('<span class="age">À partir de 6 mois à 6 ans</span>');
    expect(act).toContain('data-b="0-3 3-6" data-t="agenda"');
    expect(act).toContain('<span class="age i">Âge non précisé</span>');
    // An event of the weekend is not listed again below.
    expect(act.match(/Heure du conte/g)).toHaveLength(1);
  });

  it("filters by the validated bands and kinds, in their order", () => {
    const form = html.slice(html.indexOf('<form id="kf"'), html.indexOf("</form>", html.indexOf('<form id="kf"')));
    const options = [...form.matchAll(/<option value="[^"]*">([^<]+)<\/option>/g)].map((m) => m[1]);
    expect(options.slice(0, 5)).toEqual(["Tous", "Tout-petits, 0–3 ans", "3–6 ans", "6–12 ans", "Ados, 12–17 ans"]);
    expect(options.slice(5, 9)).toEqual(["Tous", "Activités et spectacles", "Aires de jeux", "Parcs et jardins"]);
    expect(options.at(-1)).toBe("Ludothèques");
  });

  it("takes each commune of the map to its places, folded, each id once", () => {
    const links = mapLinks(html);
    expect(links).toHaveLength(24);
    expect(deadAnchors(html)).toEqual([]);
    expect(doubleIds(html)).toEqual([]);
    expect(html).toContain('<li class="card tgt" id="c-saint-leu" data-k><details><summary><h3>Saint-Leu');
    expect(html).toMatch(/<span class="age i n">3–12 ans · indicatif<\/span>/);
    // The script builds no code from a text: the indicated ages' note is read from the page.
    expect(html).toContain(`<div id="enf" data-note="${esc(enfants.INDICATIF_NOTE)}">`);
    const script = html.indexOf("<script>(()=>{const note");
    expect(script).toBeGreaterThan(0);
    expect(html.slice(script, html.indexOf("</script>", script))).not.toContain("Indication de rundata.re");
  });

  it("counts a commune's places, which a filter turns into « 1 lieu sur 15 », and says where the hours come from", () => {
    expect(html).toMatch(/<h3>Saint-Leu <span class="note" data-n="21" data-s="lieu" data-p="lieux">21 lieux<\/span><\/h3><\/summary><div class="kinds">/);
    expect(html).toContain('data-n="1" data-s="activité" data-p="activités">1 activité</span>');
    expect(html).toContain('" sur "+all');
    expect(flat(html)).toContain(esc("Les horaires viennent d'OpenStreetMap : vérifiez auprès du lieu avant de vous déplacer, surtout un jour férié."));
    expect(html.indexOf("Les horaires viennent")).toBeGreaterThan(html.indexOf("Ce que vous ne trouverez pas ici"));
  });

  it("says, when the agenda has nothing for children, that it does not say everything", () => {
    const none = enfantsPage(O, { value: { ce_week_end: [], evenements: [] }, fetchedAt: NOW } as any, NOW);
    expect(flat(none)).toContain("Les agendas lus par rundata.re n'annoncent pas d'activité pour les enfants dans les deux semaines qui viennent. Ils ne disent pas tout : voyez aussi les ");
    expect(none).toContain('<a href="/evenements">sorties</a>');
    expect(none).not.toMatch(/Aucune activité/);
  });

  it("is on the commune's page: the number first, its three biggest kinds", () => {
    const leu = communePage(O, pageOf("saint-leu")!, { place: null }, NOW);
    expect(leu).toContain('href="/enfants/saint-leu"');
    expect(leu).toContain("6 skateparks et city-stades · 4 aires de jeux · 4 musées · …");
  });

  it("keeps its places when the agenda is not there", () => {
    const empty = enfantsPage(O, null, NOW);
    expect(empty).toContain("agenda des enfants se charge");
    expect(empty).toContain('id="c-saint-leu"');
  });

  it("says, under an event from a commune's site, that site and when it was read; its link in the same window", () => {
    const tampon = { ...row("Atelier contes", "2026-10-24T10:00"), commune: "Petite-Île", publie_par: "Ville de Petite-Île", lien: "https://www.petite-ile.re/", source: "site de la commune de Petite-Île, lu le samedi 24/10 à 08:00" };
    const page = enfantsPage(O, { value: { ce_week_end: [tampon], evenements: [tampon] }, fetchedAt: NOW } as any, NOW);
    expect(page).toContain(`Source\u00a0: site de la commune de Petite-Île, lu le samedi 24/10 à 08:00`);
    expect(page).not.toContain("Ville de Petite-Île");
    expect(page).toContain(`<a href="https://www.petite-ile.re/" rel="noopener">Atelier contes</a>`);
  });
});

describe("a commune's children's page", () => {
  const row = (titre: string, commune: string, date: string) =>
    ({ titre, quand: "samedi 24/10 de 10:00 à 11:00", date, commune, lieu: "Médiathèque", genres: ["enfants"], lien: "https://example.re/", publie_par: commune }) as any;
  const data = { value: { ce_week_end: [row("Heure du conte", "Saint-Denis", "2026-10-24T10:00")], evenements: [row("Heure du conte", "Saint-Denis", "2026-10-24T10:00"), row("Marionnettes", "Saint-Leu", "2026-10-28T15:00")] }, fetchedAt: NOW } as any;
  const html = enfantsCommunePage(O, pageOf("saint-denis")!, data, NOW);
  const map = html.slice(html.indexOf('<svg id="ecm"'), html.indexOf("</svg>", html.indexOf('<svg id="ecm"')));

  it("puts each of the commune's places on its map, a dot leading to its row, each id once", () => {
    const n = enfants.inCommune("Saint-Denis").length;
    // 120 with the playground of Domenjod, in Saint-Denis's contour (the nearest place had put it in Sainte-Marie).
    expect(n).toBe(120);
    const dots = [...map.matchAll(/<a class="sp" href="#lieu-(\d+)" data-i="(\d+)" data-t="([a-z_]+)" data-pn="[^"]+"[^>]*><title>/g)];
    expect(dots).toHaveLength(n);
    // Each place is a row of the list below: its dot out of the Tab order.
    expect(dots.every(([a]) => a.includes('tabindex="-1"'))).toBe(true);
    expect(tabStops(html)).toBe(0);
    for (const [, href, i, t] of dots) {
      expect(href).toBe(i);
      expect(html).toContain(`<li id="lieu-${i}" class="tgt" data-i="${i}" data-t="${t}"`);
    }
    expect(doubleIds(html)).toEqual([]);
    // Framed on the commune, its outline marked; the relief from the site's own image, no tiles from elsewhere.
    expect(map).toMatch(/viewBox="[\d. ]+" data-box="[\d. ]+"/);
    expect(map).toContain('<path class="hl" d="');
    expect(map).not.toMatch(/https?:\/\//);
  });

  it("filters by the kinds the commune has, each with its count, and works without its script", () => {
    expect(html).toContain('<form id="ecf" class="kchips" hidden role="search"');
    expect(html).toMatch(/<input type="radio" name="t" value="piscine"> <i class="ksw f-eau"><\/i>Piscines <span class="n">9<\/span><\/label>/);
    expect(html).not.toContain('value="escalade"');
    // Hidden until the script shows them: without it, the dots are links to the rows, the list is whole.
    // The zoom of every map that zooms (carte-zoom.ts), 12 times closer at most, its buttons before the backgrounds.
    expect(html).toContain(`data-fd="ecm" data-zoom="12"`);
    expect(html).toContain(`</svg>${zoomControls("ecm", "commune")}<p class="fd-w" id="fd-w-ecm"`);
    expect(html).toContain('svg.dispatchEvent(new CustomEvent("zshow",{detail:{x:+c.getAttribute("cx"),y:+c.getAttribute("cy")}}))');
    expect(html).toContain('<div id="ecs" class="card ksheet" hidden aria-live="polite">');
    expect(html).toMatch(/<button type="button" class="tomap f-[a-z]+" hidden aria-label="/);
  });

  it("keeps each kind's dot after its last word, a plain space after it, so that the word can be cut with a hyphen", () => {
    const heads = [...html.slice(html.indexOf('<div id="ecl">')).matchAll(/<h3>([^<]*)<span class="note">([^<]*)<\/span><\/h3>/g)];
    expect(heads.length).toBeGreaterThan(3);
    // Never « bibliothèques·10 » glued by two no-break spaces: Chrome would never hyphenate « bibliothèques ».
    expect(heads.filter(([, nom, n]) => !nom.endsWith("\u00a0") || !/^· \d+$/.test(n))).toEqual([]);
    expect(html).toMatch(/<h3>Médiathèques et bibliothèques\u00a0<span class="note">· \d+<\/span><\/h3>/);
  });

  it("keeps the agenda to the commune, from the copy of /enfants", () => {
    expect(html).toContain("Heure du conte");
    expect(html).not.toContain("Marionnettes");
    const leu = enfantsCommunePage(O, pageOf("saint-leu")!, data, NOW);
    expect(leu).toContain("Marionnettes");
    expect(leu).not.toContain("Heure du conte");
    const none = enfantsCommunePage(O, pageOf("les-avirons")!, data, NOW);
    expect(none).toContain('<a href="/enfants">');
    expect(enfantsCommunePage(O, pageOf("les-avirons")!, null, NOW)).toContain("agenda des enfants se charge");
  });

  it("says the validated words, with French spacing", () => {
    const n = enfants.inCommune("Saint-Denis").length;
    expect(html).toContain(`<title>Avec les enfants à Saint-Denis${NBSP}: où aller · La Réunion (974)</title>`);
    expect(flat(html)).toContain(`Aires de jeux, parcs, piscines, médiathèques : les ${n} lieux où aller avec les enfants à Saint-Denis, sur une carte, et les activités du week-end.`);
    expect(html).toContain(`<p class="lead">Les ${n} lieux pour les enfants de Saint-Denis, sur la carte${NBSP}: choisissez un type, ou un point pour voir sa fiche.</p>`);
    expect(html).toContain('aria-label="Choisir un type de lieu"');
    expect(html).toMatch(/value="mediatheque"> <i class="ksw f-culture"><\/i>Médiathèques <span class="n">/);
    expect(html).toContain(`aria-label="Voir sur la carte${NBSP}: `);
    // A colour is named with the filters of its kinds in the commune (wording validated on 29/10).
    expect(html).toContain("<span><i class=\"ksw f-culture\"></i>Médiathèques et musées</span>");
    const none = flat(enfantsCommunePage(O, pageOf("les-avirons")!, data, NOW));
    expect(none).toContain(`Les agendas lus par rundata.re n'annoncent pas d'activité pour les enfants aux Avirons dans les deux semaines qui viennent. Ils ne disent pas tout : voyez aussi <a href="/enfants">les activités dans toute l'île</a>.`);
    expect(html).toContain('<p><a href="/enfants">Les 24 communes →</a></p>');
  });

  it("gives each commune its own « à » and « de », and a short button back to the whole commune", () => {
    const port = flat(enfantsCommunePage(O, pageOf("le-port")!, data, NOW));
    const avirons = flat(enfantsCommunePage(O, pageOf("les-avirons")!, data, NOW));
    expect(port).toContain("Avec les enfants au Port");
    expect(avirons).toContain("Avec les enfants aux Avirons");
    expect(avirons).toContain("pour les enfants des Avirons, sur la carte");
    // Not \b: « à » is not a word character for it, so \bà never matches after a space.
    for (const page of [port, avirons]) expect(page).not.toMatch(/(?<!\p{L})(à|de) Les? /u);
    expect(html).toMatch(/<button type="button" data-z="0" aria-label="[^"]*Recentrer sur toute la commune">[^<]*Recentrer<\/button>/);
  });

  it("names a place without a name of its own by its kind and where it is, and says no more on its sheet", () => {
    const page = enfantsCommunePage(O, pageOf("entre-deux")!, data, NOW);
    // « Aire de jeux » on the map is a kind, not a name: the commune stands in for the missing district.
    const generic = enfants.inCommune("Entre-Deux").find((l) => l.nom === "Aire de jeux" && !l.quartier)!;
    expect(enfants.named(generic)).toBe(false);
    expect(enfants.nameOf(generic)).toBe("Aire de jeux");
    expect(page).toMatch(/<li id="lieu-\d+" class="tgt" data-i="\d+" data-t="aire_de_jeux"><span><span class="nm">(<a [^>]+>)?Aire de jeux, Entre-Deux</);
    expect(page).toMatch(/<li id="lieu-\d+" class="tgt" data-i="\d+" data-t="aire_de_jeux"><span><span class="nm">(<a [^>]+>)?Aire de jeux, Bras Long</);
    expect(page).toContain("<title>Aire de jeux, Entre-Deux</title>");
    expect(page).not.toContain('data-n="Aire de jeux"');
    // A named place keeps its kind and district on its sheet.
    expect(html).toMatch(/data-t="piscine" data-n="Piscine"/);
    expect(page).toContain("tp.hidden=!k");
  });

  it("is where /enfants takes each commune, by its map and its card", () => {
    const all = enfantsPage(O, data, NOW);
    for (const p of ["saint-denis", "les-avirons", "l-etang-sale"]) expect(all).toContain(`href="/enfants/${p}"`);
    expect(mapLinks(all).filter((l) => l.href.startsWith("/enfants/"))).toHaveLength(24);
    expect(flat(all)).toContain("La carte des lieux du Port");
    expect(flat(all)).toContain("La carte des lieux des Avirons");
  });
});

describe("the commune of a place for children", () => {
  // Near a boundary, the nearest place of the gazetteer may be across it: the commune comes from the official contour
  // (geo.api.gouv.fr), as the other lists. Two playgrounds the nearest place had put next door (24/11/2026).
  it("is the one whose contour holds it, not the nearest place's", () => {
    const at = (lien: string) => enfants.LIEUX.find((l) => l.lien === lien)!;
    expect(at("https://www.openstreetmap.org/way/1238360218").commune).toBe("Le Tampon");
    expect(at("https://www.openstreetmap.org/node/6981664033").commune).toBe("Saint-Denis");
  });
});
