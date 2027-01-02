import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as Jeux from "../src/vie/collecte-jeux.js";

// The year of the day at La Réunion picks each intercommunality's calendars: the year's own up to the 31st of December,
// the next year's from the 1st of January once out, else « pas encore trouvés ». At La Réunion (UTC+4), the 31st of
// December at 23:59 is 19:59 UTC, the 1st of January at 00:00 is 20:00 UTC.
const LAST_MINUTE = new Date("2026-12-31T19:59:00Z");
const NEW_YEAR = new Date("2026-12-31T20:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// The pages write « ' » as &#39; (html`` escapes it).
const h = (s: string) => s.replace(/'/g, "&#39;");

describe("the real files: the CIREST's 2027 out for Saint-André and Salazie only", async () => {
  const col = await import("../src/vie/collecte.js");
  const { collecteAnswer } = await import("../src/tools/collecte.js");
  const { collectePage } = await import("../src/web/collecte.js");

  it("gives 2026's days until the 31st of December at 23:59, then says on the 1st at 00:00 that 2027's are not out", () => {
    expect(body(collecteAnswer("rue Victoria, La Possession", LAST_MINUTE)).rues[0].calendrier_pdf).toMatch(/2026_POSS_01\.pdf$/);
    const jan = col.todayOf(NEW_YEAR);
    expect(col.yearOf(jan)).toBe(2027);
    expect(body(collecteAnswer("rue Victoria, La Possession", NEW_YEAR)).resume).toBe(col.notYet(col.TCO, jan));
    expect(col.notYet(col.TCO, jan)).toBe("rundata.re n'a pas encore trouvé les calendriers 2027 du TCO : il ne peut pas encore donner les jours de collecte.");
    for (const commune of ["Saint-Paul", "Bras-Panon"]) {
      const page = collectePage("https://rundata.re", NEW_YEAR, commune);
      expect(page).toContain(h(`<p class="card">${col.notYet(col.epciDe(commune), jan, commune === "Bras-Panon" ? [commune] : undefined)}</p>`));
      expect(page).not.toContain('class="card groupe"');
      expect(collectePage("https://rundata.re", LAST_MINUTE, commune)).toContain('class="card groupe"');
    }
    for (const commune of ["Saint-André", "Salazie"]) {
      const page = collectePage("https://rundata.re", NEW_YEAR, commune);
      expect(page).toContain('class="card groupe"');
      expect(page).not.toContain("pas encore trouvé");
      expect(page).toMatch(/<title>Collecte des déchets [^<]* · 2027<\/title>/);
    }
  });

  it("gives Saint-André's and Salazie's 2027 days from the 1st of January, the other communes of the CIREST waiting", () => {
    const jan = col.todayOf(NEW_YEAR);
    const sa = body(collecteAnswer("allée des Alamandas, Saint-André", NEW_YEAR));
    expect(sa.resume).toMatch(/^Allée des Alamandas, Saint-André : ordures ménagères le mercredi\u00a0; tri le lundi, une semaine sur deux \(prochain : 4\/1\)/);
    expect(sa.rues[0].calendrier_pdf).toMatch(/\/saintandre\/2549-CI-CIREST%20Calendrier%202027%20SA_03\.pdf$/);
    expect(sa.mis_a_jour).toBe(col.readOn(col.CIREST, 2027).split("-").reverse().join("/"));
    expect(body(collecteAnswer("chemin du Butor, Salazie", NEW_YEAR)).rues[0].calendrier_pdf).toMatch(/\/salazie\/2549-CI-CIREST%20Calendrier%202027%20SAL_0\d\.pdf$/);
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", NEW_YEAR)).resume).toBe("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon : il ne peut pas encore donner les jours de collecte.");
    // Saint-André's 15 sectors and Salazie's 2, each with its 2027 PDF.
    const cals = col.CALENDARS.filter((c) => c.epci === "cirest" && c.annee === 2027);
    expect(cals.map((c) => c.code)).toEqual([...Array.from({ length: 15 }, (_, i) => `SA${String(i + 1).padStart(2, "0")}`), "SAL01", "SAL02"]);
    for (const c of cals) expect(c.pdf, c.code).toMatch(/2549-CI-CIREST%20Calendrier%202027%20SAL?_\d\d\.pdf$/);
    expect(col.honesty(jan)).toContain(`par la CIREST (cirest.fr) pour 2027 (Saint-André et Salazie), lus le ${col.readOn(col.CIREST, 2027).split("-").reverse().join("/")}, `);
  });

  it("names on the 1st of January only the year and the intercommunalities whose calendars are read, as the tool does", async () => {
    const { collecteDit } = await import("../src/web/commune.js");
    const jan = col.todayOf(NEW_YEAR);
    // /collecte: the CIREST's 2027 for two communes, the four others not out: never « 2027 » of all five.
    const all = collectePage("https://rundata.re", NEW_YEAR);
    expect(all).toContain('<p class="pill">Calendriers de la CIREST · 2027</p>');
    expect(all).toContain(h("d'après les calendriers 2027 publiés par la CIREST."));
    expect(all).not.toContain("calendriers 2027 publiés par le TCO");
    // A commune with nothing of 2027: no year in its title, band, lead or description, never 2026's.
    const sp = collectePage("https://rundata.re", NEW_YEAR, "Saint-Paul");
    expect(sp).toContain("<title>Collecte des déchets Saint-Paul (TCO) : jours par rue</title>");
    expect(sp).toMatch(/<p class="pill">Calendriers du (<abbr [^>]+>)?TCO(<\/abbr>)?<\/p>/);
    expect(sp).toContain(h("d'après les calendriers publiés par le TCO."));
    expect(sp).not.toMatch(/2026 publiés|Calendrier 2026|· 2026/);
    // The commune's card and the tool say the same as the page.
    expect(collecteDit("Saint-Paul", NEW_YEAR)).toBe("ordures ménagères, tri et déchets verts : rundata.re n'a pas encore trouvé le calendrier 2027 du TCO");
    expect(collecteDit("Saint-André", NEW_YEAR)).toBe("ordures ménagères, tri et déchets verts, d'après le calendrier 2027 de la CIREST");
    expect(collecteDit("Saint-Paul", LAST_MINUTE)).toBe("ordures ménagères, tri et déchets verts, d'après le calendrier 2026 du TCO");
    expect(body(collecteAnswer("Saint-Paul", NEW_YEAR)).resume).toBe(`Collecte des déchets : le jour de votre rue sur rundata.re/collecte/saint-paul. ${col.notYet(col.TCO, jan)}`);
    expect(body(collecteAnswer("Bras-Panon", NEW_YEAR)).resume).toContain(col.notYet(col.CIREST, jan, ["Bras-Panon"]));
    expect(body(collecteAnswer("Saint-André", NEW_YEAR)).resume).not.toContain("pas encore trouvé");
    expect(body(collecteAnswer("Saint-Paul", LAST_MINUTE)).resume).not.toContain("pas encore trouvé");
    // Before the 1st, unchanged: the year's own calendars, with who published them.
    expect(collectePage("https://rundata.re", LAST_MINUTE, "Saint-Paul")).toContain("<title>Collecte des déchets Saint-Paul (TCO) : jours par rue · 2026</title>");
  });

  it("says of the CINOR and the CIVIS that their 2027 is published and being read, with their page, alike on the pages and in the tool", async () => {
    const { collecteDit } = await import("../src/web/commune.js");
    const jan = col.todayOf(NEW_YEAR);
    for (const [e, nom, commune, rue] of [[col.CINOR, "La CINOR", "Saint-Denis", "rue de Paris"], [col.CIVIS, "La CIVIS", "Saint-Pierre", "rue des Bons Enfants"]] as const) {
      const dit = `${nom} a publié ses calendriers 2027. rundata.re les lit en ce moment\u00a0; en attendant, ils sont sur le site ${e.du}.`;
      expect(col.notYet(e, jan)).toBe(dit);
      const officiels = [{ intercommunalite: e.source.attribution, page: e.source.url }];
      const r = body(collecteAnswer(`${rue}, ${commune}`, NEW_YEAR));
      expect(r.resume).toBe(dit);
      expect(r.calendriers_officiels).toEqual(officiels);
      const c = body(collecteAnswer(commune, NEW_YEAR));
      expect(c.resume).toContain(dit);
      expect(c.calendriers_officiels).toEqual(officiels);
      const page = collectePage("https://rundata.re", NEW_YEAR, commune);
      expect(page).toContain(`<p class="card">${dit.replace(`le site ${e.du}`, `<a href="${e.source.url}" rel="noopener">le site ${e.du}</a>`)}</p>`);
      expect(page).not.toContain("pas encore trouvé");
      expect(collecteDit(commune, NEW_YEAR)).toBe(`ordures ménagères, tri et déchets verts : ${e.nom} a publié son calendrier 2027, rundata.re le lit en ce moment`);
    }
    // The others keep their words, without that link.
    for (const lieu of ["Saint-Paul", "Le Tampon", "Bras-Panon"]) {
      const r = body(collecteAnswer(lieu, NEW_YEAR));
      expect(r.resume).toContain("rundata.re n'a pas encore trouvé les calendriers 2027");
      expect(r.calendriers_officiels).toBeUndefined();
    }
    // Another year: not said published by what was seen of 2027.
    expect(col.notYet(col.CINOR, col.todayOf(new Date("2028-01-02T08:00:00Z")))).toContain("pas encore trouvé les calendriers 2028 de la CINOR");
  });

  it("answers a street searched where calendars are missing as the cards and the tool do, never as misspelled", () => {
    const jan = col.todayOf(NEW_YEAR);
    const rien = (page: string) => page.match(/<(p|div) id="rien" hidden>(.*?)<\/\1>(?=<\/section>)/s)![2];
    const dit = (s: string) => rien(s).replaceAll("&#39;", "'");
    const lien = (e: typeof col.CINOR) => `<a href="${e.source.url}" rel="noopener">${col.siteDe(e)}</a>`;
    // A commune none of whose calendars of the year is held: its card's sentence, with its link.
    expect(dit(collectePage("https://rundata.re", NEW_YEAR, "Saint-Denis"))).toBe(`<p>${col.notYet(col.CINOR, jan).replace(col.siteDe(col.CINOR), lien(col.CINOR))}</p>`);
    expect(dit(collectePage("https://rundata.re", NEW_YEAR, "Saint-Paul"))).toBe(`<p>${col.notYet(col.TCO, jan)}</p>`);
    expect(dit(collectePage("https://rundata.re", NEW_YEAR, "Bras-Panon"))).toBe(`<p>${col.notYet(col.CIREST, jan, ["Bras-Panon"])}</p>`);
    // The island's page: what the tool says of a street without its commune, a sentence each.
    const ile = dit(collectePage("https://rundata.re", NEW_YEAR));
    const phrases = col.waiting(col.EPCIS, jan, 2027, col.notYet);
    expect(body(collecteAnswer("rue Inexistante du Test", NEW_YEAR)).resume).toBe(phrases.join(" "));
    expect(ile.match(/<p>/g)).toHaveLength(phrases.length);
    for (const e of [col.CINOR, col.CIVIS]) expect(ile).toContain(lien(e));
    for (const c of [undefined, "Saint-Denis", "Saint-Paul", "Bras-Panon"]) expect(collectePage("https://rundata.re", NEW_YEAR, c)).not.toMatch(/Vérifiez l&#39;orthographe|liste ci-dessous/);
    // Every calendar of the page held: a street not found is said so, as before.
    for (const c of ["Saint-André", "Salazie"]) expect(dit(collectePage("https://rundata.re", NEW_YEAR, c))).toMatch(/^Rue non trouvée dans les calendriers .* Vérifiez l'orthographe, .*liste ci-dessous\./);
    expect(dit(collectePage("https://rundata.re", LAST_MINUTE, "Saint-Denis"))).toMatch(/^Rue non trouvée/);
  });

  it("says in December that the days hold until the 31st for the CIREST's communes still waiting only", () => {
    const dec = new Date("2026-12-24T08:00:00Z");
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", dec)).resume).toContain("Jours de collecte valables jusqu'au 31 décembre 2026 : rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon.");
    expect(body(collecteAnswer("chemin du Butor, Salazie", dec)).resume).not.toContain("valables jusqu'au");
    // No day left of 2026 (the 31st is a Thursday, its household waste on Wednesday): said, never « : . ».
    expect(body(collecteAnswer("allée Alamandas, Saint-André", LAST_MINUTE)).resume).toBe("Allée Alamandas, Saint-André : plus de collecte d'ici le 31 décembre 2026. rundata.re donnera les jours 2027 à partir du 1er janvier.");
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", LAST_MINUTE)).resume).toBe("Chemin Abeilles, Bras-Panon : plus de collecte d'ici le 31 décembre 2026. rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon.");
    // The other communes' names each kept on one line (« La » alone at a line's end at 390 px).
    expect(col.notYet(col.CIREST, LAST_MINUTE, ["Bras-Panon", "La Plaine-des-Palmistes"])).toContain("pour Bras-Panon et La\u00a0Plaine-des-Palmistes :");
  });

  it("puts no full stop after a rhythm cut short by « … »", () => {
    expect(col.stop("tri le 4/11, le 18/11, le 2/12…")).toBe("tri le 4/11, le 18/11, le 2/12…");
    expect(col.stop("tri le mercredi")).toBe("tri le mercredi.");
    const oct = new Date("2026-10-06T08:00:00Z");
    const lines = col.STREETS.filter((s) => s.annee === 2026).map((s) => col.streetLine(s, col.todayOf(oct)));
    expect(lines.some((l) => l.endsWith("…"))).toBe(true);
    expect(lines.filter((l) => l.includes("…."))).toEqual([]);
  });

  it("keeps each year's days in its own year", () => {
    for (const c of col.CALENDARS) {
      for (const k of ["OM", "BIO", "CS", "DV", "EN", "F"] as const) for (const n of c[k] ?? []) expect(col.yearOf(n), c.code).toBe(c.annee);
    }
  });

  it("never gives a 2026 street's days on the 1st of January, even when asked for it directly", () => {
    const jan = col.todayOf(NEW_YEAR);
    const s = col.findStreets("rue Victoria", "La Possession")[0];
    expect(s.annee).toBe(2026);
    expect(col.streetLine(s, jan)).toBe(col.notYet(col.TCO, jan));
    expect(col.streetLine(s, col.todayOf(LAST_MINUTE))).not.toBe(col.notYet(col.TCO, jan));
    // A street the TCO gives no calendar in 2026: not « no calendar in 2027 » either, which nobody has said yet.
    const none = col.findStreets("Aurère", "La Possession").find((x) => x.calendrier < 0)!;
    expect(col.streetLine(none, col.todayOf(LAST_MINUTE))).toContain(col.noCalendar(2026));
    expect(col.streetLine(none, jan)).toBe(col.notYet(col.TCO, jan));
  });
});

describe("one intercommunality on 2027 while the others stay on 2026", () => {
  // Made up for this test only, nowhere else: the TCO's streets on one calendar of 2027 collecting each Wednesday.
  const WEDNESDAYS_2027 = Array.from({ length: 52 }, (_, i) => 6 + i * 7);
  let col: typeof import("../src/vie/collecte.js");
  let collecteAnswer: typeof import("../src/tools/collecte.js").collecteAnswer;
  let collectePage: typeof import("../src/web/collecte.js").collectePage;

  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("../src/vie/collecte-jeux.js", async () => {
      const real = await vi.importActual<typeof Jeux>("../src/vie/collecte-jeux.js");
      const tco = real.JEUX.find((j) => j.epci === "tco")!;
      const essai: Jeux.Jeu = {
        epci: "tco",
        annee: 2027,
        mis_a_jour: "2027-01-05",
        calendriers: [{ code: "ESSAI_2027", pdf: "https://www.tco.re/essai-2027.pdf", OM: WEDNESDAYS_2027, F: [1] }],
        voies: tco.voies.map(([nom, commune, k]) => [nom, commune, k < 0 ? -1 : 0]),
      };
      // And the CINOR's, its streets on the same Wednesdays: once its year is held, it is no longer said being read.
      const cinor = real.JEUX.find((j) => j.epci === "cinor")!;
      const lue: Jeux.Jeu = { ...essai, epci: "cinor", voies: cinor.voies.map(([nom, commune]) => [nom, commune, 0]) };
      return { ...real, JEUX: [...real.JEUX, essai, lue] };
    });
    col = await import("../src/vie/collecte.js");
    collecteAnswer = (await import("../src/tools/collecte.js")).collecteAnswer;
    collectePage = (await import("../src/web/collecte.js")).collectePage;
  });
  // The made-up 2027 dropped after: the files after this one in the same modules (vitest.config.ts, isolate false)
  // load the real calendars, not this one (test/collecte.test.ts said 2027's out on the 1st of January).
  afterAll(() => {
    vi.doUnmock("../src/vie/collecte-jeux.js");
    vi.resetModules();
  });

  it("gives the TCO's 2026 days on the 31st of December at 23:59, its 2027 days from the 1st at 00:00", () => {
    const dec = body(collecteAnswer("rue Victoria, La Possession", LAST_MINUTE));
    expect(dec.rues[0].calendrier_pdf).toMatch(/2026_POSS_01\.pdf$/);
    expect(dec.resume).not.toContain("ESSAI");
    // 2027's are out: no « valables jusqu'au 31 décembre » for the TCO, still for the CIREST.
    expect(dec.resume).not.toContain("valables jusqu'au");
    // No day left of 2026 there: the CIREST's 2027 not out, without « valables jusqu'au » (no day for it to hold).
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", LAST_MINUTE)).resume).toContain(". rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon.");
    const jan = body(collecteAnswer("rue Victoria, La Possession", NEW_YEAR));
    expect(jan.resume).toBe("Rue Victoria, La Possession : ordures ménagères le mercredi.");
    expect(jan.rues[0].calendrier_pdf).toBe("https://www.tco.re/essai-2027.pdf");
    expect(jan.mis_a_jour).toBe("05/01/2027");
  });

  it("says 2027 not out for the others, never their 2026 days", () => {
    const jan = col.todayOf(NEW_YEAR);
    const waiting = col.notYet(col.CIREST, jan, ["Bras-Panon", "La Plaine-des-Palmistes", "Saint-Benoît"]);
    expect(body(collecteAnswer("chemin Abeilles, Bras-Panon", NEW_YEAR)).resume).toBe("rundata.re n'a pas encore trouvé les calendriers 2027 de la CIREST pour Bras-Panon : il ne peut pas encore donner les jours de collecte.");
    // A street asked without its commune, among no 2027 calendar: those not out said, not « rue non trouvée ».
    expect(body(collecteAnswer("rue Inexistante du Test", NEW_YEAR)).resume).toBe(`${col.notYet(col.CIVIS, jan)} ${col.notYet(col.CASUD, jan)} ${waiting}`);
    expect(col.enLecture(col.CINOR, 2027)).toBe(false);
    expect(collectePage("https://rundata.re", NEW_YEAR, "Saint-Denis")).not.toContain("les lit en ce moment");
    expect(collectePage("https://rundata.re", NEW_YEAR, "Saint-Denis")).toContain('class="card groupe"');
    expect(collectePage("https://rundata.re", NEW_YEAR, "Saint-Denis")).toMatch(/<p id="rien" hidden>Rue non trouvée/);
    const all = collectePage("https://rundata.re", NEW_YEAR);
    expect(all).toContain(h(`<p class="card">${col.notYet(col.CASUD, jan)}</p>`));
    expect(all).toContain(h(`<p class="card">${waiting.replace("La\u00a0Plaine-des-Palmistes", "La\u00a0<span>Plaine-des-Palmistes</span>")}</p>`));
    expect(all).toContain("calendrier ESSAI_2027 du TCO (PDF)");
    expect(all).not.toMatch(/calendrier (2026_|BP\d)/);
    const bp = collectePage("https://rundata.re", NEW_YEAR, "Bras-Panon");
    expect(bp).toContain("<title>Collecte des déchets Bras-Panon (CIREST) : jours par rue</title>");
    // No year above no day: neither 2026, whose days are not given, nor 2027, not out for Bras-Panon.
    expect(bp).toContain('<p class="pill">Calendriers de la CIREST</p>');
    expect(bp).toContain(h("d'après les calendriers publiés par la CIREST."));
    expect(bp).not.toContain('class="card groupe"');
    expect(collectePage("https://rundata.re", NEW_YEAR, "Saint-Paul")).toContain("<title>Collecte des déchets Saint-Paul (TCO) : jours par rue · 2027</title>");
  });

  it("never reads a 2027 day in a 2026 calendar, nor the reverse", () => {
    const dec = col.todayOf(LAST_MINUTE);
    const jan = col.todayOf(NEW_YEAR);
    for (const c of col.CALENDARS) {
      expect(col.rhythmOf(c, c.annee === 2026 ? jan : dec), c.code).toBeUndefined();
      for (const k of ["OM", "BIO", "CS", "DV", "EN", "F"] as const) for (const n of c[k] ?? []) expect(col.yearOf(n), c.code).toBe(c.annee);
    }
    // On the 31st, the TCO's streets are 2026's only; on the 1st, 2027's only.
    expect(col.findStreets("rue victoria", "La Possession", dec).every((s) => s.annee === 2026)).toBe(true);
    expect(col.findStreets("rue victoria", "La Possession", jan).every((s) => s.annee === 2027)).toBe(true);
  });

  it("says each one's year in the sources when they differ, once when they are the same", () => {
    const jan = col.todayOf(NEW_YEAR);
    expect(col.honesty(jan)).toMatch(/^Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne\. Calendriers publiés par le TCO \(data\.tco\.re\) pour 2027, mis à jour le 05\/01\/2027, par la CIREST \(cirest\.fr\) pour 2027 \(Saint-André et Salazie\), lus le \d\d\/\d\d\/2026, par la CINOR \(cinor\.re\) pour 2027, lus le 05\/01\/2027, par la CASUD \(casud\.re\) pour 2026, /);
    expect(col.honesty(col.todayOf(LAST_MINUTE))).toMatch(/ Calendriers 2026 publiés par le TCO \(data\.tco\.re\), mis à jour le 06\/08\/2026, par la CIREST/);
  });
});
