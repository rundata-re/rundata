import { describe, expect, it } from "vitest";
import { annuaireTool } from "../src/tools/annuaire.js";
import { collecteAnswer, parseLieu } from "../src/tools/collecte.js";
import { resume } from "../src/tools/resume.js";
import * as col from "../src/vie/collecte.js";
import { insecables } from "../src/typographie.js";
import { collectePage, communeOf, ELSEWHERE, horsTco } from "../src/web/collecte.js";
import { pageOf } from "../src/web/places.js";
import { Cache, MemoryStore } from "../src/cache.js";

// The pages write « ' » as &#39; (html`` escapes it).
const h = (s: string) => s.replace(/'/g, "&#39;");

// Saturday 24 October 2026, 14:00 at La Réunion.
const NOW = new Date("2026-10-24T10:00:00Z");
// The year of the calendars read on NOW.
const Y = col.yearShown(col.TCO, col.todayOf(NOW));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const day = (iso: string) => col.todayOf(new Date(`${iso}T08:00:00Z`));
const days = (...isos: string[]) => isos.map(day);
const weekdays = (from: string, step: number, n: number) => Array.from({ length: n }, (_, i) => day(from) + i * step);

describe("the bins' calendars of the West", () => {
  it("holds every calendar of the TCO with its days, and every street with its calendar", () => {
    expect(col.CALENDARS.length).toBeGreaterThan(100);
    expect(col.STREETS.length).toBeGreaterThan(3000);
    expect(col.CALENDARS.every((c) => c.OM && c.OM.length > 40 && c.pdf.startsWith({ tco: "https://www.tco.re/", cirest: "https://www.cirest.fr/", cinor: "https://www.cinor.re/", casud: "https://www.casud.re/", civis: "https://calendrier.collecte.civis.re/" }[c.epci]))).toBe(true);
    expect(col.COMMUNES).toEqual(["Saint-Paul", "La Possession", "Saint-Leu", "Le Port", "Les Trois-Bassins", "Saint-André", "Bras-Panon", "Saint-Benoît", "Salazie", "La Plaine-des-Palmistes", "Saint-Denis", "Sainte-Marie", "Sainte-Suzanne", "Le Tampon", "Saint-Joseph", "Saint-Philippe", "Entre-Deux", "Saint-Pierre", "Saint-Louis", "Petite-Île", "L'Étang-Salé", "Les Avirons", "Cilaos"]);
    // The CIVIS's: 75 calendars of its six communes, each with its whole year (52 to 105 household waste, 26 or 27 sorted).
    const civis = col.CALENDARS.filter((c) => c.epci === "civis");
    expect(civis.length).toBe(75);
    expect(civis.every((c) => c.OM!.length >= 52 && c.CS!.length >= 26 && c.DV!.length >= 18 && c.EN!.length >= 25)).toBe(true);
    expect(new Set(col.STREETS.filter((s) => s.epci === "civis").map((s) => s.commune))).toEqual(new Set(["Saint-Pierre", "Saint-Louis", "Petite-Île", "L'Étang-Salé", "Les Avirons", "Cilaos"]));
    // A street of two calendars without numbers is said with its sector, its places as the gazetteer writes them.
    const secteurs = col.STREETS.filter((s) => s.epci === "civis" && s.nom.includes(", secteur ")).map((s) => s.nom);
    expect(secteurs).toContain("Route Hubert Delisle (CD3), secteur rue de l'Ancienne Usine, Manapany-les-Hauts, Domaine du Relais");
    for (const n of secteurs) expect(n.split(", secteur ")[1], n).not.toMatch(/\b(Charrie|Etang|Ile|Nefles|Riviere)\b|^[A-Z ]+$/);
    expect(col.STREETS.filter((s) => s.epci === "civis" && /\b(Onesime|Etangs?)\b/.test(s.nom)).map((s) => s.nom)).toEqual([]);
    // The CINOR's: 66 calendars; at Saint-Denis the brown bin of the biowaste, always on the grey one's days.
    const nord = col.CALENDARS.filter((c) => c.epci === "cinor");
    expect(nord.length).toBe(66);
    expect(nord.filter((c) => c.BIO).every((c) => c.BIO!.join() === c.OM!.join())).toBe(true);
    expect(nord.filter((c) => c.BIO).length).toBeGreaterThan(30);
    expect(new Set(col.STREETS.filter((s) => s.epci === "cinor").map((s) => s.commune))).toEqual(new Set(["Saint-Denis", "Sainte-Marie", "Sainte-Suzanne"]));
    // A street of several zones is said with its quarter, in French as written (the API writes them in capitals, without
    // accents): never « Camelias », « Ste Clotilde » nor « Bois Nefles ».
    const parts = col.STREETS.filter((s) => s.epci === "cinor" && s.nom.includes(", quartier ")).map((s) => s.nom);
    expect(parts).toContain("Boulevard Doret, quartier Camélias");
    expect(parts).toContain("Rue Tessan, quartier Bois de Nèfles");
    expect(parts).toContain("Rue Manès, quartier Les Cafés / Ravine des Chèvres");
    const quartier = (n: string) => n.split(", quartier ")[1];
    for (const n of parts) expect(quartier(n), n).not.toMatch(/\b(Camelias|Nefles|Riviere|Reserve|Cafes|Chevres|Francois|Ste|St|Cv)\b|^[A-Z ]+$/);
    // The street names too, as the BAN writes them with their accents (the CINOR's API wrote « Résidences Camelias 030 »
    // in a zone and « Camélias 033 » in another); never a common word without its accent.
    const names = col.STREETS.filter((s) => s.epci === "cinor" || s.epci === "casud").map((s) => s.nom);
    expect(names).toContain("Résidences Camélias 030");
    expect(names).toContain("Résidences Camélias 033");
    expect(names).toContain("Allée des Cocos");
    for (const n of names) expect(n).not.toMatch(/(?<!\p{L})(Allee|Cite|Riviere|Pere|Camelias|Ecole|Eglise|General|Marechal)(?!\p{L})/u);
    // Written out and spaced: never « Ch Roussel », a glued bracket (« Chemin des Fougères(en Impasse au 84b…) ») nor a
    // curly apostrophe (« Rue Renoyal de L’escouble »); the bracket that says a stretch is a part after « , ».
    expect(names).toContain("Chemin Roussel");
    expect(names).toContain("Chemin des Fougères, en impasse au 84b-84ter-86-86bis-90");
    expect(names).toContain("Rue Renoyal de l'Escouble");
    expect(names).toContain("Chemin Safer (Grand Coude)");
    for (const n of names) expect(n).not.toMatch(/^Ch\b|\p{L}\(|\( | \)|’/u);
    // And on the page, as written: the bracket of a name kept (the bracket of a TCO district is left out).
    const page = collectePage("https://rundata.re", NOW);
    for (const n of ["Chemin Safer (Grand Coude)", "Impasse Morel (Jean)", "Chemin Coteau Rouge (Beaumont)"]) expect(page, n).toContain(`<li>${n}</li>`);
    expect(page).not.toContain("<li>Allée Célimène (Trois Bassins)</li>");
    // A bracket the CINOR wrote short or broken left out until those names are written again; the others whole.
    const said = (nom: string) => col.streetName(col.STREETS.find((s) => s.nom === nom)!);
    expect(["Chemin de la Vierge (P.cailloux)", "Rue Général de Gaulle (Z.a.)", "Immeuble les Tamarins (Shlmr)", "Route Piton Cailloux (Rle Turpin)", "N2002 N2002 (avenue Mahatma Gandhi (Marine)"].map(said))
      .toEqual(["Chemin de la Vierge", "Rue Général de Gaulle (ZA)", "Immeuble les Tamarins (SHLMR)", "Route Piton Cailloux (ruelle Turpin)", "N2002 (avenue Mahatma Gandhi, Marine)"]);
    for (const n of ["Impasse des Camélias, sur le chemin Henri Cabeu (secteur B)", "Rue Jean XXIII (Bras Sec)", "Impasse Bailly (Mini-Crèche)"]) expect(said(n)).toBe(n);
    for (const s of col.STREETS) expect(col.streetName(s), s.nom).not.toMatch(/\([^)]*$|\.\)$/);
    for (const t of ["(P.cailloux)", "(Shlmr)", "(Rle Turpin)", "(Z.a.)", "N2002 N2002 ("]) expect(page, t).not.toContain(t);
    // And in the tool's answer.
    const safer = col.STREETS.find((s) => s.nom === "Chemin Safer (Grand Coude)")!;
    expect(col.streetLine(safer, day("2026-10-24"))).toMatch(/^Chemin Safer \(Grand Coude\), /);
    expect(body(collecteAnswer(`Chemin Safer Grand Coude, ${safer.commune}`, NOW)).rues.map((r: { rue: string }) => r.rue)).toEqual(["Chemin Safer (Grand Coude)"]);
    expect(body(collecteAnswer(`Chemin Safer (Grand Coude), ${safer.commune}`, NOW)).rues.map((r: { rue: string }) => r.rue)).toEqual(["Chemin Safer (Grand Coude)"]);
    expect(body(collecteAnswer(`Chemin Safer, ${safer.commune}`, NOW)).rues.map((r: { rue: string }) => r.rue)).toContain("Chemin Safer (Grand Coude)");
    expect(col.STREETS.every((s) => s.calendrier === -1 || col.CALENDARS[s.calendrier])).toBe(true);
  });

  it("says a rhythm only when the coming days keep it, else the days themselves", () => {
    const today = day("2026-10-26");
    // Every Monday and Thursday, the Thursday of a holiday moved to the Friday.
    const om = [...weekdays("2026-10-26", 7, 10), ...weekdays("2026-10-29", 7, 10).map((n) => (n === day("2026-11-12") ? day("2026-11-13") : n))].sort((x, y) => x - y);
    expect(col.rhythm(om, today)).toBe("le lundi et le jeudi");
    // Every other Wednesday, one moved to the Thursday by the holiday.
    expect(col.rhythm(days("2026-10-28", "2026-11-12", "2026-11-25", "2026-12-09"), today)).toBe("le mercredi, une semaine sur deux (prochain : 28/10)");
    expect(col.rhythm(days("2026-11-12", "2026-11-25", "2026-12-09"), today)).toBe("le mercredi, une semaine sur deux (prochain : jeudi 12/11)");
    // The third Thursday of the month.
    expect(col.rhythm(days("2026-11-19", "2026-12-17", "2027-01-21"), today)).toBe("le 3e jeudi du mois (prochain : 19/11)");
    expect(col.rhythm(days("2026-11-06", "2026-12-04"), today)).toBe("les vendredis 6/11, 4/12");
    expect(col.rhythm(days("2026-11-13", "2026-11-26", "2026-12-10", "2026-12-24"), today)).toBe("le jeudi, une semaine sur deux (prochain : vendredi 13/11)");
    expect(col.rhythm(days("2026-11-13", "2026-12-03", "2026-12-19", "2026-12-28"), today)).toBe("le vendredi 13/11, le jeudi 3/12 et le samedi 19/12…");
    // The day itself: « aujourd'hui », not its date.
    expect(col.rhythm(days("2026-10-26", "2026-11-09", "2026-11-23"), today)).toBe("le lundi, une semaine sur deux (prochain : aujourd'hui)");
    expect(col.rhythm(days("2026-01-05"), today)).toBeUndefined();
    // One day only: « le lundi 7/12 », never « les lundis 7/12 ».
    expect(col.rhythm(days("2026-12-07"), today)).toBe("le lundi 7/12");
  });

  it("says apart a first day off the rhythm that no holiday of its week moved: the last of another rhythm", () => {
    const today = day("2026-11-06");
    // The TCO's calendar: a Tuesday, the 24/11, then every other Monday from December.
    const dv = days("2026-11-24", "2026-12-07", "2026-12-21");
    const feries = days("2026-11-11", "2026-12-25");
    expect(col.rhythm(dv, today, feries)).toBe("le mardi 24/11, puis le lundi, une semaine sur deux");
    // A holiday earlier in its week moves the day: the rhythm, its next day with its weekday, as before.
    expect(col.rhythm(days("2026-11-13", "2026-11-26", "2026-12-10", "2026-12-24"), today, feries)).toBe("le jeudi, une semaine sur deux (prochain : vendredi 13/11)");
    // Without the calendar's holidays, as before.
    expect(col.rhythm(dv, today)).toBe("le lundi, une semaine sur deux (prochain : mardi 24/11)");
  });

  it("puts the calendar's holiday before the rule: the day it makes it up, or where to check", () => {
    const today = day("2026-11-02");
    const cs = days("2026-10-28", "2026-11-12", "2026-11-25", "2026-12-09");
    const base = { code: "TEST", pdf: "https://www.tco.re/test.pdf", OM: weekdays("2026-10-26", 7, 12), F: days("2026-11-11") };
    expect(col.holidays({ ...base, CS: cs }, today)).toEqual([{ jour: day("2026-11-11"), reportee: day("2026-11-12") }]);
    expect(col.holidayLine({ jour: day("2026-11-11"), reportee: day("2026-11-12") })).toBe("Jour férié le 11/11 : collecte reportée au jeudi 12/11, selon le calendrier du TCO.");
    // The holiday falls on its usual day and nothing makes it up: no day is guessed.
    const wednesdays = weekdays("2026-10-07", 7, 12).filter((n) => n !== day("2026-11-11"));
    expect(col.holidays({ ...base, CS: wednesdays }, today)).toEqual([{ jour: day("2026-11-11"), reportee: undefined }]);
    expect(col.holidayLine({ jour: day("2026-11-11") })).toBe("Jour férié : vérifiez le calendrier du TCO (PDF) →");
    // Not a day of collection: nothing to say.
    expect(col.holidays(base, today)).toEqual([]);
  });

  it("never says a year's days of the next one", () => {
    const victoria = col.findStreets("rue victoria", "La Possession")[0];
    expect(col.streetLine(victoria, day("2027-01-04"))).toBe("rundata.re n'a pas encore trouvé les calendriers 2027 du TCO : il ne peut pas encore donner les jours de collecte.");
    // Before the 1st of January the days are given: they hold until the 31st of December (24/11/2026).
    expect(col.streetLine(victoria, day("2026-12-20"))).toMatch(/\. Jours de collecte valables jusqu'au 31 décembre 2026 : rundata\.re n'a pas encore trouvé les calendriers 2027 du TCO\.$/);
    expect(col.streetLine(victoria, day("2026-12-20"))).not.toContain("ne peut pas encore donner");
    expect(body(collecteAnswer("rue Victoria, La Possession", new Date("2027-01-04T08:00:00Z"))).resume).toBe(col.notYet(col.TCO, day("2027-01-04")));
  });

  it("says a street without a calendar as such, inferring nothing", () => {
    const nc = col.STREETS.find((s) => s.calendrier === -1)!;
    expect(col.streetLine(nc, day("2026-10-24"))).toBe(`${col.streetName(nc)}, ${nc.commune} : les calendriers 2026 du TCO ne donnent pas de jour de collecte pour cette voie, et rundata.re ne sait pas si elle est collectée au porte-à-porte. Renseignez-vous auprès du TCO →`);
    const page = collectePage("https://rundata.re", NOW, nc.commune);
    expect(page).toContain('<h3>Voies sans calendrier du TCO</h3><p>Les calendriers 2026 du TCO ne donnent pas de jour de collecte pour ces voies, et rundata.re ne sait pas si elles sont collectées au porte-à-porte. <a href="https://www.tco.re/contact" rel="noopener">Renseignez-vous auprès du TCO →</a></p>');
    // After the streets that have a calendar.
    expect(page.indexOf("Voies sans calendrier du TCO")).toBeGreaterThan(page.lastIndexOf("du TCO (PDF)</a></p></div>"));
  });

  it("finds a street as people type it", () => {
    expect(col.findStreets("r. victoria", "La Possession")[0]?.nom).toBe("Rue Victoria");
    expect(col.findStreets("ru")).toEqual([]);
    expect(parseLieu("12 rue Victoria, La Possession")).toEqual({ commune: "La Possession", rue: "rue victoria" });
    expect(parseLieu("chemin Tauran 97436 Saint-Leu")).toEqual({ commune: "Saint-Leu", rue: "chemin tauran" });
  });
});

describe("the tool and the pages", () => {
  it("answers for a street, in the validated words, with the calendar's PDF", () => {
    const r = body(collecteAnswer("12 rue Victoria, La Possession", NOW));
    expect(r.resume).toMatch(/^Rue Victoria, La Possession : ordures ménagères le lundi et le jeudi\u00a0; tri le mercredi, une semaine sur deux \(prochain : 28\/10\)/);
    expect(r.rues[0].calendrier_pdf).toMatch(/2026_POSS_01\.pdf$/);
    expect(r.a_savoir).toBe(`Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne. Calendriers 2026 publiés par le TCO (data.tco.re), mis à jour le 06/08/2026, par la CIREST (cirest.fr), lus le ${col.readOn(col.CIREST, 2026).split("-").reverse().join("/")}, par la CINOR (cinor.re), lus le ${col.UPDATED_CINOR.split("-").reverse().join("/")}, par la CASUD (casud.re), lus le ${col.UPDATED_CASUD.split("-").reverse().join("/")}, et par la CIVIS (civis.re), lus le ${col.UPDATED_CIVIS.split("-").reverse().join("/")}. En cas d'alerte cyclonique, la collecte peut être suspendue : suivez les annonces du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS.`);
    expect(r.mis_a_jour).toBe("06/08/2026");
    expect(body(collecteAnswer("rue Inexistante du Test, Saint-Paul", NOW)).resume).toBe("Rue non trouvée dans les calendriers du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS. Vérifiez l'orthographe, ou essayez le nom du quartier.");
    expect(body(collecteAnswer("Saint-Paul", NOW)).resume).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-paul.");
  });

  it("says who collects in a commune whose calendars are not read, never a street to spell again", () => {
    // The South-West is read since the CIVIS's calendars (29/11/2026): Saint-Pierre's streets, never the sentence of who collects.
    const sp = body(collecteAnswer("rue Marius et Ary Leblond, Saint-Pierre 97410", NOW));
    expect(sp.intercommunalite).toBeUndefined();
    expect(sp.resume).toMatch(/^Rue Marius et Ary Leblond, Saint-Pierre : ordures ménagères le lundi et le jeudi\u00a0; tri le vendredi/);
    expect(sp.rues[0].calendrier_pdf).toMatch(/^https:\/\/calendrier\.collecte\.civis\.re\/calendriers2026\/A\d\d(_\d)?\.pdf$/);
    expect(sp.sources.map((s: { attribution: string }) => s.attribution)).toEqual(["CIVIS"]);
    expect(body(collecteAnswer("L'Étang-Salé", NOW)).resume).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/l-etang-sale.");
    // A few numbers of a street on the border, on the neighbouring commune's round, as the site gives them.
    expect(body(collecteAnswer("Route du Zoo, L'Étang-Salé", NOW)).resume).toMatch(/^Route du Zoo, n° 1, L'Étang-Salé : /);
    // The North's streets are read since the CINOR's calendars (26/11/2026): Saint-Denis is one of them.
    const sd = body(collecteAnswer("12 rue de Paris, Saint-Denis", NOW));
    expect(sd.intercommunalite).toBeUndefined();
    expect(sd.resume).toMatch(/^Rue de Paris, Saint-Denis : ordures ménagères /);
    expect(sd.resume).toContain("biodéchets (bac marron)");
    expect(sd.rues[0].calendrier_pdf).toBe("https://www.cinor.re/wp-content/uploads/calendriers/2026/HYPERCENTRE1.pdf");
    // Sainte-Rose: the CIREST's, without a calendar online; said so, with the CIREST's site, never a street to spell again.
    const sr = body(collecteAnswer("rue des Bambous, Sainte-Rose", NOW));
    expect(sr.resume).toBe("Sainte-Rose : le calendrier de collecte de ses rues n'est pas publié en ligne. rundata.re reprend ceux des autres communes de l'Est, ceux du TCO, ceux de la CINOR, ceux de la CASUD et ceux de la CIVIS. Voir le site de la CIREST.");
    expect(sr.intercommunalite).toEqual({ nom: "CIREST", site: "https://www.cirest.fr/collecte-des-dechets/" });
    // Every commune of the island once: 23 read, Sainte-Rose apart.
    const others = col.AILLEURS.flatMap((e) => e.communes);
    expect(others).toEqual(["Sainte-Rose"]);
    expect(new Set([...others, ...col.COMMUNES]).size).toBe(24);
    expect(others.length + col.COMMUNES.length).toBe(24);
    // A street of the West named after a town of the East is still a street of the West.
    expect(body(collecteAnswer("rue Victoria, La Possession", NOW)).intercommunalite).toBeUndefined();
  });

  it("says on the page, for a commune whose calendars are not read typed in the search box, the tool's sentence and its link", () => {
    const page = collectePage("https://rundata.re", NOW);
    const sr = horsTco("rue des Bambous, Sainte-Rose", ELSEWHERE)!;
    // The tool's sentence, the site of who collects there a link on its last words.
    expect(sr.avant + sr.lien + sr.apres).toBe(insecables(body(collecteAnswer("rue des Bambous, Sainte-Rose", NOW)).resume));
    expect([sr.lien, sr.url, sr.apres]).toEqual(["le site de la CIREST", "https://www.cirest.fr/collecte-des-dechets/", "."]);
    expect(sr.avant).toMatch(/^Sainte-Rose\u00a0: le calendrier/);
    // As people type it: alone, accents or capitals left out, a postcode after it; the East's towns never in a street of the West.
    expect(horsTco("sainte rose", ELSEWHERE)?.c).toBe("Sainte-Rose");
    expect(horsTco("SAINTE-ROSE 97439", ELSEWHERE)?.c).toBe("Sainte-Rose");
    // Saint-Denis is read now: its streets, never the sentence of who collects elsewhere.
    expect(horsTco("12 rue de Paris, Saint-Denis", ELSEWHERE)).toBeUndefined();
    expect(horsTco("chemin Bœuf Mort, LE TAMPON 97430", ELSEWHERE)).toBeUndefined();
    // The South-West is read now too.
    expect(horsTco("rue de la Paix, SAINT-PIERRE 97410", ELSEWHERE)).toBeUndefined();
    expect(horsTco("L'Etang-Salé", ELSEWHERE)).toBeUndefined();
    expect(horsTco("Saint-Paul", ELSEWHERE)).toBeUndefined();
    expect(horsTco("rue de Saint-Denis, Le Port", ELSEWHERE)).toBeUndefined();
    expect(ELSEWHERE.map((x) => x.c).sort()).toEqual(col.AILLEURS.flatMap((e) => e.communes).sort());
    // In the page's script, with the data it reads; a street not found still says to spell it again, and that only the
    // West is read, in the tool's words (its a_savoir).
    expect(page).toContain(`hors=${horsTco}`);
    expect(page).toContain(JSON.stringify(ELSEWHERE[0]).slice(0, 40));
    expect(page).toContain("Rue non trouvée dans les calendriers du TCO, de la CIREST, de la CINOR, de la CASUD et de la CIVIS. Vérifiez l'orthographe, essayez le nom du quartier, ou cherchez dans la liste ci-dessous. Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne.".replace(/'/g, "&#39;"));
    // Said under the field too, before anything is typed.
    expect(page).toContain(`aria-describedby="ouest"></label>\n  <p class="note" id="ouest">Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne.</p>`);
    expect(body(collecteAnswer("rue Inexistante du Test, Saint-Paul", NOW)).a_savoir).toMatch(/^Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne\. /);
  });

  it("is what annuaire_services_publics answers about the bins, not the déchèteries", async () => {
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const r = body(await annuaireTool(cache, "collecte des déchets verts", "rue Victoria, La Possession", NOW));
    expect(r.rues[0].rue).toBe("Rue Victoria");
  });

  it("gives /collecte and a page per commune, every street of it, grouped by calendar", () => {
    const all = collectePage("https://rundata.re", NOW);
    expect(all).toContain(`<title>Collecte des déchets ${Y} à La Réunion : jours par rue</title>`);
    expect(all).toContain(`<h2 id="h-voies">Toutes les rues de l'île, sauf Sainte-Rose</h2>`);
    // A commune of the South-West: the CIVIS named, its calendars' PDFs.
    const pierre = collectePage("https://rundata.re", NOW, "Saint-Pierre");
    expect(pierre).toContain(`<p class="pill">Calendriers de la <abbr title="Communauté intercommunale des villes solidaires">CIVIS</abbr> · ${Y}</p>`);
    expect(pierre).toContain("<li>Rue Marius et Ary Leblond</li>");
    expect(pierre).toContain("de la CIVIS (PDF)</a>");
    expect(all).toContain("<h1>Quel jour passent les poubelles ?</h1>");
    expect(communeOf("trois-bassins")).toBe("Les Trois-Bassins");
    const sp = collectePage("https://rundata.re", NOW, "Saint-Paul");
    expect(sp).toContain(`<title>Collecte des déchets Saint-Paul (TCO) : jours par rue · ${Y}</title>`);
    expect(sp).toContain("<h1>Quel jour passent les poubelles à Saint-Paul ?</h1>");
    expect(sp).toContain(`content="Calendrier ${Y} de collecte des déchets à Saint-Paul (974)`);
    expect(sp).toContain("<li>Rue Leconte Delisle</li>");
    expect(sp).not.toContain("Rue Victoria");
    expect(sp).toContain('<a href="/decheteries">');
    expect(collectePage("https://rundata.re", NOW, "Le Port")).toContain("Les rues du Port");
    // A commune of the East: the CIREST named, its calendars' PDFs; the TCO's never.
    const sa = collectePage("https://rundata.re", NOW, "Saint-André");
    expect(sa).toContain(`<p class="pill">Calendriers de la CIREST · ${Y}</p>`);
    expect(sa).toContain(`d'après les calendriers ${Y} publiés par la CIREST.`.replaceAll("'", "&#39;"));
    // Its 2026 PDFs taken down by the CIREST: one link to its page.
    expect(sa).toContain('rel="noopener">calendriers de la CIREST</a>');
    expect(sa).toContain("<li>Allée Alamandas</li>");
    expect(sa).not.toContain("du TCO (PDF)");
    // Each of the East's five pages names the CIREST as its source; the West's old sentence is said nowhere.
    for (const c of ["Saint-André", "Bras-Panon", "Saint-Benoît", "Salazie", "La Plaine-des-Palmistes"]) {
      const p = collectePage("https://rundata.re", NOW, c);
      expect(p, c).toContain(`<p class="pill">Calendriers de la CIREST · ${Y}</p>`);
      expect(p, c).toContain(`publiés par la CIREST.`);
      expect(p, c).not.toContain("Seulement les 5 communes");
    }
    expect(collectePage("https://rundata.re", NOW)).not.toContain("Seulement les 5 communes");
    expect(sp).toMatch(/<p class="pill">Calendriers du (<abbr [^>]+>)?TCO(<\/abbr>)? · 2026<\/p>/);
  });

  it("links the CIREST's page, never a PDF taken down, for the calendars of Saint-André and Salazie", () => {
    const dead = /calendriers_collecte\/(saintandre|salazie)\/[A-Z0-9]+\.pdf/;
    const east = col.CALENDARS.filter((c) => c.epci === "cirest" && c.annee === 2026);
    expect(east.filter((c) => /^SAL?\d\d$/.test(c.code)).map((c) => c.pdf)).toEqual(Array(16).fill("https://www.cirest.fr/collecte-des-dechets/"));
    for (const commune of ["Saint-André", "Salazie"]) {
      const p = collectePage("https://rundata.re", NOW, commune);
      expect(p, commune).not.toMatch(dead);
      expect(p, commune).toContain('href="https://www.cirest.fr/collecte-des-dechets/"');
      expect(p, commune).not.toContain("de la CIREST (PDF)");
    }
    expect(collectePage("https://rundata.re", NOW)).not.toMatch(dead);
    // Bras-Panon keeps its 2026 PDFs, still online.
    expect(collectePage("https://rundata.re", NOW, "Bras-Panon")).toContain("calendriers_collecte/braspanon/BP01.pdf");
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", NOW)).rues[0].calendrier_pdf).toMatch(/braspanon\/BP0\d\.pdf$/);
  });

  it("reads the CIREST's calendars: a street of the East, its days, its PDF and the CIREST's date", () => {
    const r = body(collecteAnswer("allée Alamandas, Saint-André", NOW));
    expect(r.resume).toBe("Allée Alamandas, Saint-André : ordures ménagères le mercredi\u00a0; tri le lundi, une semaine sur deux (prochain : 2/11)\u00a0; déchets verts les mercredis 4/11, 2/12\u00a0; encombrants le vendredi 30/10 et le mercredi 30/12.");
    // 28/12/2026: the CIREST took its 2026 PDFs of Saint-André and Salazie down (their 2027 ones are elsewhere): no PDF, its page.
    expect(r.rues[0].calendrier_pdf).toBeUndefined();
    expect(r.rues[0].contact).toBe("https://www.cirest.fr/collecte-des-dechets/");
    expect(r.mis_a_jour).toBe(col.readOn(col.CIREST, 2026).split("-").reverse().join("/"));
    expect(r.sources.map((s: { attribution: string }) => s.attribution)).toEqual(["CIREST"]);
    // Every calendar of the East holds its whole year: each week's household waste, the bulky waste some days.
    const east = col.CALENDARS.filter((c) => c.epci === "cirest" && c.annee === 2026);
    expect(east).toHaveLength(45);
    for (const c of east) {
      expect(c.OM!.length).toBeGreaterThanOrEqual(52);
      expect(c.EN!.length).toBeGreaterThan(0);
    }
    expect(col.STREETS.filter((s) => s.epci === "cirest").length).toBeGreaterThan(1500);
    expect(col.STREETS.some((s) => s.commune === "Sainte-Rose")).toBe(false);
    // The « Œ » the CIREST's page gives in Latin-9 (« ¼ » read as UTF-8) put back: « œillets » finds its street.
    expect(col.STREETS.filter((s) => /[¼½]/.test(s.nom)).map((s) => s.nom)).toEqual([]);
    // The article the CIREST writes last, between brackets (« CHEMIN ¼ILLETS (DES) »), put back after the street's kind:
    // the name as one says it finds the street.
    for (const q of ["oeillets", "œillets", "chemin des oeillets", "Chemin des Œillets"]) expect(col.findStreets(q, "Salazie").map((s) => s.nom), q).toContain("Chemin des Œillets");
    expect(col.STREETS.filter((s) => /\((?:de la|de l'|des|du|de|la|le|les|l')\)$/i.test(s.nom)).map((s) => s.nom)).toEqual([]);
    expect(col.findStreets("chemin de l'aloès", "Salazie").map((s) => s.nom)).toContain("Chemin de l'Aloès");
    expect(col.findStreets("allée soeurs", "Saint-André").map((s) => s.nom)).toContain("Allée Sœurs");
  });

  it("tells apart, under their heading, the groups of a commune that share it: the collection that parts them", () => {
    const page = collectePage("https://rundata.re", new Date("2026-11-08T08:00:00Z"));
    // Saint-Paul: two calendars of 39 streets, their household waste on the same days, their sorting not.
    const head = "Ordures ménagères le samedi 14/11, le vendredi 20/11 et le vendredi 27/11…\u00a0<span class=\"note\">· Saint-Paul, 39\u00a0rues</span>";
    expect(page).toContain(`${head}<br><span class="note">tri le lundi, une semaine sur deux (prochain : 16/11)</span></h4>`);
    expect(page).toContain(`${head}<br><span class="note">tri le mardi, une semaine sur deux (prochain : 17/11)</span></h4>`);
    // A heading no other group shares stays as it was.
    // « Possession » in a <span>: glued to « La », Chrome would cut it with no hyphen, « Posse|ssion ».
    expect(page).toContain("Ordures ménagères le jeudi\u00a0<span class=\"note\">· La\u00a0<span>Possession,</span> 26\u00a0rues</span></h4>");
    expect(page).toContain("· Le\u00a0<span>Port,</span> ");
    expect(page).toContain("· Les\u00a0<span>Trois-Bassins,</span> ");
    expect(page).not.toMatch(/(La|Le|Les)\u00a0(?!<span>)\p{Lu}/u);
    const heads = page.split('class="card groupe"').slice(1).map((g) => g.split("</summary>")[0]);
    expect(heads.length).toBeGreaterThan(100);
    expect(new Set(heads).size).toBe(heads.length);
  });

  it("makes one group of two calendars of a commune with the same days to the end of the year, both PDFs kept", () => {
    const page = collectePage("https://rundata.re", new Date("2026-11-08T08:00:00Z"));
    const groups = page.split('class="card groupe"').slice(1);
    const both = groups.filter((g) => g.includes("calendrier 2026_POSS_11 du TCO") || g.includes("calendrier 2026_POSS_56 du TCO"));
    expect(both).toHaveLength(1);
    for (const s of ["Impasse des Becs Roses", "Rue Hippolyte Piot", 'aria-label="calendrier 2026_POSS_11 du TCO (PDF)"', "du TCO (PDF)</a> · <a", 'aria-label="calendrier 2026_POSS_56 du TCO (PDF)"']) expect(both[0]).toContain(s);
  });

  it("renders /collecte and a commune's page every day of December, a calendar's days run out or not, then says on 1 January that the year's calendars are not out", () => {
    for (let d = 1; d <= 31; d++) {
      const now = new Date(Date.UTC(2026, 11, d, 8));
      for (const commune of [undefined, "Saint-Paul"]) expect(collectePage("https://rundata.re", now, commune)).toContain("</html>");
    }
    const sp = collectePage("https://rundata.re", new Date("2027-01-01T08:00:00Z"), "Saint-Paul");
    expect(sp).toContain(h(`<p class="card">${col.notYet(col.TCO, day("2027-01-01"))}</p>`));
    expect(sp).not.toContain('class="card groupe"');
    // The island's page: those with nothing of 2027 in one card, the CIREST's communes still waiting in their own,
    // Saint-André's and Salazie's 2027 days below.
    const all = collectePage("https://rundata.re", new Date("2027-01-01T08:00:00Z"));
    expect(all).toContain(h(`<p class="card">${col.notYet({ du: "du TCO et de la CASUD" }, day("2027-01-01"))}</p>`));
    // The CINOR's and the CIVIS's, published and being read: each its own card, its page linked.
    for (const [nom, url] of [["CINOR", col.CINOR_PAGE], ["CIVIS", "https://calendrier.collecte.civis.re/"]]) expect(all).toContain(`<p class="card">La ${nom} a publié ses calendriers 2027. rundata.re les lit en ce moment\u00a0; en attendant, ils sont sur <a href="${url}" rel="noopener">le site de la ${nom}</a>.</p>`);
    expect(all).toContain(h(`<p class="card">${col.notYet(col.CIREST, day("2027-01-01"), ["Bras-Panon", "La Plaine-des-Palmistes", "Saint-Benoît"]).replace("La\u00a0Plaine-des-Palmistes", "La\u00a0<span>Plaine-des-Palmistes</span>")}</p>`));
    expect(all).toContain('class="card groupe"');
  });

  it("says in late November that the days shown hold until the 31st of December, never that it cannot give them", () => {
    const now = new Date("2026-11-24T08:00:00Z");
    for (const commune of [undefined, "Saint-Paul"]) {
      const page = collectePage("https://rundata.re", now, commune);
      const who = commune ? col.TCO : { du: "du TCO, de la CINOR, de la CASUD et de la CIVIS" };
      expect(page).toContain(`<p class="card">${col.untilYearEnd(who, day("2026-11-24")).replaceAll("'", "&#39;")}</p>`);
      expect(page).not.toContain(h(col.notYet(col.epciDe(commune), day("2026-11-24"))));
      expect(page).toContain('class="card groupe"');
    }
    expect(col.untilYearEnd(col.TCO, day("2026-11-24"))).toBe("Jours de collecte valables jusqu'au 31 décembre 2026 : rundata.re n'a pas encore trouvé les calendriers 2027 du TCO.");
    // On /collecte, which lists the East's, the North's and the South's streets too, all five named, the CIREST apart
    // with its communes still waiting (Saint-André's and Salazie's 2027 are out); on a commune's page, who collects there.
    expect(collectePage("https://rundata.re", now)).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 du TCO, de la CINOR, de la CASUD et de la CIVIS."));
    expect(collectePage("https://rundata.re", now)).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon, La\u00a0<span>Plaine-des-Palmistes</span> et Saint-Benoît."));
    expect(collectePage("https://rundata.re", now, "Cilaos")).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIVIS."));
    expect(collectePage("https://rundata.re", now, "Sainte-Marie")).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 de la CINOR."));
    expect(collectePage("https://rundata.re", now, "Salazie")).not.toContain("les calendriers 2027 de la CIREST");
    expect(collectePage("https://rundata.re", now, "Bras-Panon")).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon."));
    const jan = new Date("2027-01-01T08:00:00Z");
    expect(collectePage("https://rundata.re", jan)).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 du TCO et de la CASUD"));
    expect(collectePage("https://rundata.re", jan, "Saint-Benoît")).toContain(h("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Saint-Benoît : "));
    // Without its commune: Saint-André's « Rue Victoria », whose 2027 days are out; La Possession's waits for the TCO's.
    expect(body(collecteAnswer("rue Victoria", jan)).resume).toMatch(/^Rue Victoria, Saint-André : ordures ménagères /);
    expect(body(collecteAnswer("rue Inexistante du Test", jan)).resume).toBe(`${col.notYet(col.CINOR, day("2027-01-01"))} ${col.notYet(col.CIVIS, day("2027-01-01"))} ${col.notYet({ du: "du TCO et de la CASUD" }, day("2027-01-01"))} ${col.notYet(col.CIREST, day("2027-01-01"), ["Bras-Panon", "La Plaine-des-Palmistes", "Saint-Benoît"])}`);
    expect(body(collecteAnswer("rue Victoria, La Possession", jan)).resume).toMatch(/^rundata\.re n'a pas encore trouvé les calendriers 2027 du TCO /);
    const r = body(collecteAnswer("rue Victoria, La Possession", now));
    expect(JSON.stringify(r)).toContain(col.untilYearEnd(col.TCO, day("2026-11-24")));
    expect(JSON.stringify(r)).not.toContain("ne peut pas encore donner");
  });

  it("gives a group's PDFs in a row up to three calendars, folded under their number past that", () => {
    const group = (iso: string, code: string) => collectePage("https://rundata.re", new Date(`${iso}T08:00:00Z`)).split('class="card groupe"').slice(1).filter((g) => g.includes(`calendrier ${code} du TCO`));
    // La Possession on 18/12: three calendars, three links in a row.
    const [three] = group("2026-12-18", "2026_POSS_29");
    for (const c of ["2026_POSS_40", "2026_POSS_29", "2026_POSS_32"]) expect(three).toContain(`aria-label="calendrier ${c} du TCO (PDF)">`);
    expect(three).toContain('<p class="note">La Possession · <a');
    expect(three).not.toContain("calendriers du TCO (PDF)</summary>");
    // Saint-Paul on 05/12: four calendars, folded under « 4 calendriers du TCO (PDF) ».
    const [four] = group("2026-12-05", "2026_SP1_34");
    expect(four).toContain('<details class="note"><summary>Saint-Paul · 4\u00a0calendriers du TCO (PDF)</summary><p><a');
    for (const c of ["2026_SP1_34", "2026_SP1_18", "2026_SP1_22", "2026_SP1_20"]) expect(four).toContain(`aria-label="calendrier ${c} du TCO (PDF)">`);
  });

  it("parts two calendars said alike by the first day that tells them apart, later in the year", () => {
    // From Monday 2 November: the household waste every Monday, the green waste every other Thursday, then the last on
    // Wednesday 30 December for one, Thursday 31 for the other, past the eight weeks the rhythm reads.
    const today = day("2026-11-02");
    const cal = (last: string) => ({ code: last, pdf: "", OM: weekdays("2026-11-02", 7, 9), DV: [...days("2026-11-05", "2026-11-19", "2026-12-03", "2026-12-17"), day(last)] });
    const [a, b] = [cal("2026-12-31"), cal("2026-12-30")];
    expect(col.rhythmOf(a, today)).toBe(col.rhythmOf(b, today));
    expect(col.sameDays(a, b, today)).toBe(false);
    expect(col.sameDays(a, cal("2026-12-31"), today)).toBe(true);
    expect(col.firstApart(a, [b], today)).toBe("déchets verts le jeudi 31/12");
    expect(col.firstApart(b, [a], today)).toBe("déchets verts le mercredi 30/12");
  });

  it("sends the day's summary of a commune of the West to its page, never a day without a street", () => {
    const sp = resume(pageOf("saint-paul")!, {} as never, NOW);
    expect(sp.collecte_dechets?.texte).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-paul.");
    expect(sp.resume).toContain("collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-paul");
    expect(resume(pageOf("saint-denis")!, {} as never, NOW).collecte_dechets?.texte).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-denis.");
    expect(resume(pageOf("le-tampon")!, {} as never, NOW).collecte_dechets?.texte).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/le-tampon.");
    expect(resume(pageOf("saint-pierre")!, {} as never, NOW).collecte_dechets?.texte).toBe("Collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-pierre.");
    expect(resume(pageOf("sainte-rose")!, {} as never, NOW).collecte_dechets).toBeUndefined();
  });
});

describe("the names of the CINOR and the CASUD as they read (27/11/2026)", () => {
  const said = (nom: string) => col.streetName(col.STREETS.find((s) => s.nom === nom)!);
  it("writes once a word written twice, out the short forms and acronyms, and without a space before « , »", () => {
    expect([
      "N2002 N2002 (avenue Mahatma Gandhi (Marine)", "Chemin Chemin Guevara", "Route Route de Bellevue, chemin Robert", "Boulevard Boulevard Lenepveu",
      "Lotissement des Maraîchers (Sidr Triskell)", "Zac Triangle", "Lot Duparc", "Rue Heliconia (Lot Palme Royale)", "Rue Raoûl Nativel, ex partie chemin Vierge Imm Sodiac",
      "Impasse Rameya (R Notre Dame des Rochers)", "Chemin des Niaoulis (Bande de Roulement du 91 au 155)", "Impasse (1) des Pruniers",
      "Lotissement Equinoxes, n° 15-15b-17-17b-19-19b-21-21b-23-23b-25-25b , ch.commins", "Chemin Fontaine, n° 2 -2b-4-6-10-10b",
    ].map(said)).toEqual([
      "N2002 (avenue Mahatma Gandhi, Marine)", "Chemin Guevara", "Route de Bellevue, chemin Robert", "Boulevard Lenepveu",
      "Lotissement des Maraîchers (SIDR Triskell)", "ZAC Triangle", "Lotissement Duparc", "Rue Heliconia (lotissement Palme Royale)", "Rue Raoûl Nativel, ex partie chemin Vierge immeuble SODIAC",
      "Impasse Rameya (rue Notre Dame des Rochers)", "Chemin des Niaoulis (bande de roulement du 91 au 155)", "Impasse des Pruniers (1)",
      "Lotissement Equinoxes, n° 15-15b-17-17b-19-19b-21-21b-23-23b-25-25b, chemin Commins", "Chemin Fontaine, n° 2-2b-4-6-10-10b",
    ]);
    // Names that are names: kept as they are.
    for (const n of ["Rue Ylang Ylang", "Allée Monsieur Lou Lou", "Impasse des Pruniers", "Rue (chemin) Lanternes"]) expect(said(n)).toBe(n);
    // Nowhere a word of a kind of way twice, a space before « , », a short form the CINOR wrote.
    for (const s of col.STREETS.filter((x) => x.epci === "cinor" || x.epci === "casud")) {
      expect(col.streetName(s), s.nom).not.toMatch(/^(\p{L}+|N\d+) \1\b| ,|\b(?:Lot|Imm|Rle|Shlmr|Sidr|Zac)\b|\bch\./u);
    }
  });
  it("finds a street by its name as it reads and as the CINOR wrote it", () => {
    for (const q of ["Lotissement Duparc", "Lot Duparc"]) expect(col.findStreets(q).map(col.streetName), q).toContain("Lotissement Duparc");
    expect(col.findStreets("N2002 avenue Mahatma Gandhi").map(col.streetName)).toContain("N2002 (avenue Mahatma Gandhi, Marine)");
    expect(col.findStreets("Chemin Guevara").map(col.streetName)[0]).toBe("Chemin Guevara");
  });
});
