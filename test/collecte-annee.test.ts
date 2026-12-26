import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as Jeux from "../src/vie/collecte-jeux.js";

// The year of the day at La Réunion picks each intercommunality's calendars: the year's own up to the 31st of December,
// the next year's from the 1st of January once out, else « pas encore publiés ». At La Réunion (UTC+4), the 31st of
// December at 23:59 is 19:59 UTC, the 1st of January at 00:00 is 20:00 UTC.
const LAST_MINUTE = new Date("2026-12-31T19:59:00Z");
const NEW_YEAR = new Date("2026-12-31T20:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

describe("the real files: no calendar of 2027 is out yet", async () => {
  const col = await import("../src/vie/collecte.js");
  const { collecteAnswer } = await import("../src/tools/collecte.js");
  const { collectePage } = await import("../src/web/collecte.js");

  it("gives 2026's days until the 31st of December at 23:59, then says on the 1st at 00:00 that 2027's are not out", () => {
    expect(body(collecteAnswer("rue Victoria, La Possession", LAST_MINUTE)).rues[0].calendrier_pdf).toMatch(/2026_POSS_01\.pdf$/);
    const jan = col.todayOf(NEW_YEAR);
    expect(col.yearOf(jan)).toBe(2027);
    expect(body(collecteAnswer("rue Victoria, La Possession", NEW_YEAR)).resume).toBe(col.notYet(col.TCO, jan));
    expect(col.notYet(col.TCO, jan)).toBe("Les calendriers 2027 du TCO ne sont pas encore publiés : rundata.re ne peut pas encore donner les jours de collecte.");
    for (const commune of [undefined, "Saint-Paul", "Saint-André"]) {
      const page = collectePage("https://rundata.re", NEW_YEAR, commune);
      expect(page).toContain(`<p class="card">${col.notYet(col.epciDe(commune), jan)}</p>`);
      expect(page).not.toContain('class="card groupe"');
      expect(collectePage("https://rundata.re", LAST_MINUTE, commune)).toContain('class="card groupe"');
    }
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
      return { ...real, JEUX: [...real.JEUX, essai] };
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
    expect(body(collecteAnswer("allée Alamandas, Saint-André", LAST_MINUTE)).resume).toContain("Jours de collecte valables jusqu'au 31 décembre 2026 : les calendriers 2027 de la CIREST ne sont pas encore publiés.");
    const jan = body(collecteAnswer("rue Victoria, La Possession", NEW_YEAR));
    expect(jan.resume).toBe("Rue Victoria, La Possession : ordures ménagères le mercredi.");
    expect(jan.rues[0].calendrier_pdf).toBe("https://www.tco.re/essai-2027.pdf");
    expect(jan.mis_a_jour).toBe("05/01/2027");
  });

  it("says 2027 not out for the others, never their 2026 days", () => {
    const jan = col.todayOf(NEW_YEAR);
    expect(body(collecteAnswer("allée Alamandas, Saint-André", NEW_YEAR)).resume).toBe("Les calendriers 2027 de la CIREST ne sont pas encore publiés : rundata.re ne peut pas encore donner les jours de collecte.");
    // A street asked without its commune, not among the TCO's: those not out said, not « rue non trouvée ».
    expect(body(collecteAnswer("allée Alamandas", NEW_YEAR)).resume).toBe(col.notYet({ du: "de la CIREST, de la CINOR, de la CASUD et de la CIVIS" }, jan));
    const all = collectePage("https://rundata.re", NEW_YEAR);
    expect(all).toContain(`<p class="card">${col.notYet({ du: "de la CIREST, de la CINOR, de la CASUD et de la CIVIS" }, jan)}</p>`);
    expect(all).toContain("calendrier ESSAI_2027 du TCO (PDF)");
    expect(all).not.toMatch(/calendrier (2026_|SA\d|BP\d)/);
    const sa = collectePage("https://rundata.re", NEW_YEAR, "Saint-André");
    expect(sa).toContain("<title>Collecte des déchets Saint-André 2026 : jours par rue · 974</title>");
    expect(sa).not.toContain('class="card groupe"');
    expect(collectePage("https://rundata.re", NEW_YEAR, "Saint-Paul")).toContain("<title>Collecte des déchets Saint-Paul 2027 : jours par rue · 974</title>");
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
    expect(col.honesty(jan)).toMatch(/^Toutes les communes sauf Sainte-Rose, dont les calendriers ne sont pas publiés en ligne\. Calendriers publiés par le TCO \(data\.tco\.re\) pour 2027, mis à jour le 05\/01\/2027, par la CIREST \(cirest\.fr\) pour 2026, lus le \d\d\/\d\d\/2026, /);
    expect(col.honesty(col.todayOf(LAST_MINUTE))).toMatch(/ Calendriers 2026 publiés par le TCO \(data\.tco\.re\), mis à jour le 06\/08\/2026, par la CIREST/);
  });
});
