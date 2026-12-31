import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { astronomicalNight, breaks, darkNight, horizonDe, moon, moonLight, nextPhases, parisDate, schoolBreaks, sun } from "../src/providers/calendrier.js";
import { resolvePlace } from "../src/places/resolve.js";
import { calendrier, ferieDit, nomFerie, longDate, moonOf, nuitOf, ordinaux, UNPUBLISHED } from "../src/tools/calendrier.js";
import { buildCalendrier } from "../src/web/data.js";
import { calendrierCourt, calendrierLive, calendrierPage, COURT_MAX, jourSeul } from "../src/web/calendrier.js";

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

function cacheAt(now: Date) {
  const store = new MemoryStore();
  void store.put("calendrier:scolaire", { value: breaks(fixture("calendrier_scolaire.json").results), fetchedAt: now.getTime() });
  void store.put(`calendrier:feries:${now.getUTCFullYear()}`, { value: fixture("jours_feries.json"), fetchedAt: now.getTime() });
  return new Cache(store, () => now.getTime());
}

describe("calendar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the latest school years when the ministry has more than the 100 rows the API gives", async () => {
    // 35 school years of 5 breaks: 175 rows, sorted and cut to the limit as the API does.
    const rows = Array.from({ length: 35 }, (_, k) => 1993 + k).flatMap((y) =>
      ["Vacances après 1ère période", "Vacances de Noël", "Vacances après 3ème période", "Vacances après 4ème période", "Début des Vacances d'Hiver austral"].map((description, i) => {
        const start = new Date(Date.UTC(y + (i ? 1 : 0), [9, 11, 2, 4, 6][i], 10, 22)).toISOString().replace(".000Z", "+00:00");
        return { description, start_date: start, end_date: start, annee_scolaire: `${y}-${y + 1}` };
      }));
    let asked = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      expect(u.hostname).toBe("data.education.gouv.fr");
      asked++;
      const [field, dir] = u.searchParams.get("order_by")!.split(" ");
      const sorted = [...rows].sort((x, y) => (x as Record<string, string>)[field].localeCompare((y as Record<string, string>)[field]) * (dir === "desc" ? -1 : 1));
      return new Response(JSON.stringify({ total_count: rows.length, results: sorted.slice(0, Number(u.searchParams.get("limit"))) }));
    });
    const now = new Date("2026-10-25T08:00:00Z");
    const got = (await schoolBreaks(new Cache(new MemoryStore(), () => now.getTime()))).value;
    expect(asked).toBe(1);
    expect(got).toHaveLength(100);
    const years = new Set(got.map((b) => b.annee_scolaire));
    expect(years).toContain("2026-2027");
    expect(years).toContain("2027-2028");
    expect(got.at(-1)!.annee_scolaire).toBe("2027-2028");
    // Still in order, the oldest first.
    expect(got.map((b) => b.debut)).toEqual([...got.map((b) => b.debut)].sort());
  });

  it("reads the ministry's dates as Paris midnights", () => {
    expect(parisDate("2026-10-09T22:00:00+00:00")).toBe("2026-10-10");
    expect(parisDate("2026-10-25T23:00:00+00:00")).toBe("2026-10-26");
    expect(longDate("2026-12-20")).toBe("dimanche 20 décembre 2026");
  });

  it("computes sunrise and sunset within a few minutes of the almanac", () => {
    const s = sun("2026-10-23", 55.45, -20.88);
    expect(s.lever.toISOString().slice(11, 16)).toBe("01:41");
    expect(s.coucher.toISOString().slice(11, 16)).toBe("14:23");
  });

  // The Moon by PyEphem 4.2 (full theory, 1010 hPa, 25 °C), local times: rising, setting, % lit at local noon.
  const EPHEM: [string, number, number, string, string, number][] = [
    ["2026-10-26", 55.4481, -20.8789, "18:49", "05:23", 99.81],
    ["2026-10-30", 55.4481, -20.8789, "23:12", "09:05", 77.6],
    ["2026-11-03", 55.4481, -20.8789, "01:36", "13:19", 33.91],
    ["2026-11-09", 55.4481, -20.8789, "05:11", "18:47", 0.19],
    ["2026-11-15", 55.4481, -20.8789, "10:08", "23:42", 30.18],
    ["2026-11-20", 55.4481, -20.8789, "14:31", "02:01", 77.42],
    ["2027-01-14", 55.4481, -20.8789, "11:06", "23:05", 34.55],
    ["2027-06-21", 55.4481, -20.8789, "19:50", "08:40", 95.21],
    ["2026-10-30", 55.4781, -21.3393, "23:13", "09:04", 77.6],
    ["2026-11-15", 55.4781, -21.3393, "10:07", "23:43", 30.18],
    ["2027-06-21", 55.4781, -21.3393, "19:49", "08:41", 95.21],
  ];
  const minutes = (d: Date) => (d.getTime() + 4 * 3600_000) / 60_000 % 1440;
  const hhmm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

  it("computes moonrise, moonset and how much is lit within two minutes and a point of an ephemeris", () => {
    for (const [day, lon, lat, lever, coucher, lit] of EPHEM) {
      const m = moon(day, lon, lat);
      expect(Math.abs(minutes(m.lever!) - hhmm(lever)), `${day} lever`).toBeLessThanOrEqual(2);
      expect(Math.abs(minutes(m.coucher!) - hhmm(coucher)), `${day} coucher`).toBeLessThanOrEqual(2);
      expect(Math.abs(moonLight(new Date(`${day}T12:00:00+04:00`)).fraction * 100 - lit)).toBeLessThan(1);
    }
  });

  it("says when the Moon does not rise or set that day", () => {
    expect(moon("2026-10-31", 55.4481, -20.8789).lever).toBeNull();
    expect(moon("2026-11-16", 55.4481, -20.8789).coucher).toBeNull();
  });

  it("finds the main phases of the Moon within five minutes of an ephemeris", () => {
    const ephem = [
      ["dernier quartier", "2026-10-03T13:24Z"], ["nouvelle lune", "2026-10-10T15:50Z"], ["premier quartier", "2026-10-18T16:12Z"],
      ["pleine lune", "2026-10-26T04:11Z"], ["dernier quartier", "2026-11-01T20:28Z"], ["nouvelle lune", "2026-11-09T07:02Z"],
      ["premier quartier", "2026-11-17T11:47Z"], ["pleine lune", "2026-11-24T14:53Z"], ["dernier quartier", "2026-12-01T06:08Z"],
      ["nouvelle lune", "2026-12-09T00:51Z"], ["premier quartier", "2026-12-17T05:42Z"], ["pleine lune", "2026-12-24T01:28Z"],
    ];
    const got = nextPhases(new Date("2026-10-01T00:00:00Z"), 12);
    got.forEach((p, i) => {
      expect(p.phase).toBe(ephem[i][0]);
      expect(Math.abs(p.at.getTime() - Date.parse(ephem[i][1])) / 60_000).toBeLessThanOrEqual(5);
    });
  });

  it("tells the Moon of the day, computed, with the next phases", async () => {
    const now = new Date("2026-10-26T14:10:00Z");
    const r = body(await calendrier(cacheAt(now), "Saint-Denis", now));
    // Saint-Denis at 34 m: its horizon a little lower than the sea level of the ephemeris above.
    expect(r.resume).toContain("Lune : pleine lune à 08:13, éclairée à 100 %, coucher à 05:24, lever à 18:48 (calcul astronomique).");
    expect(r.lune).toMatchObject({ lieu: "Saint-Denis", phase: "pleine lune à 08:13", eclairee_pct: 100, lever: "18:48", coucher: "05:24" });
    expect(r.lune.prochaines_phases[0]).toEqual({ phase: "dernier quartier", date: "lundi 2 novembre", heure: "00:30" });
    expect(r.lune.note).toMatch(/^Calculé, pas mesuré : .* elle s'y lève plus tard et s'y couche plus tôt\.$/);
    // No rising that day: said, and left out of the summary.
    const later = new Date("2026-10-31T08:00:00Z");
    const l = body(await calendrier(cacheAt(later), "Saint-Denis", later));
    expect(l.lune.lever).toBe("pas de lever de Lune aujourd'hui");
    expect(l.resume).toMatch(/Lune décroissante, éclairée à \d+ %, coucher à 10:1\d \(calcul astronomique\)\./);
    // Its phase names the Moon already: not twice.
    expect(l.resume).not.toContain("Lune : Lune");
    // The year of a next phase only when it is not the year of the day asked.
    const dec = moonOf("2026-12-28", new Date("2026-12-27T08:00:00Z"), 55.45, -20.88, 34).champs.prochaines_phases.map((x) => x.date);
    expect(dec.some((d) => d.endsWith(" janvier 2027"))).toBe(true);
    expect(dec.filter((d) => d.includes("décembre")).every((d) => d.endsWith(" décembre"))).toBe(true);
  });

  it("shows the Moon on the page, under the sun, computed at the hour of the view", async () => {
    const now = new Date("2026-10-26T14:10:00Z"); // 18:10, the day of a full moon
    const data = { value: await buildCalendrier(cacheAt(now), now), fetchedAt: now };
    const html = calendrierPage("https://rundata.re", data, now);
    const card = html.match(/<div class="pile">([\s\S]*?)<\/div><\/div><\/div>/)![1];
    expect(card.indexOf("<h3>Soleil à Saint-Denis</h3>")).toBeLessThan(card.indexOf("<h3>Lune à Saint-Denis</h3>"));
    expect(card).toContain("<h3>Lune à Saint-Denis</h3><p>Pleine lune à 08:13, éclairée à 100\u00a0%.</p><p>Coucher à 05:24, lever à 18:48.</p>");
    expect(card).toContain(`<ul class="plain"><li><b>Dernier quartier</b> : lundi 2 novembre à 00:30</li>`);
    expect(card).toContain(`<p class="note">Calculé, pas mesuré : position de la Lune`);
    // A day without rising: the setting first, then said.
    const later = new Date("2026-10-31T08:00:00Z");
    const l = calendrierPage("https://rundata.re", { value: await buildCalendrier(cacheAt(later), later), fetchedAt: later }, later);
    expect(l).toMatch(/<p>Lune décroissante, éclairée à \d+\u00a0%\.<\/p><p>Coucher à 10:1\d, pas de lever de Lune aujourd&#39;hui\.<\/p>/);
    // A copy of the morning read in the evening: the Moon of the evening, not of the copy.
    const evening = new Date("2026-10-31T15:00:00Z");
    const fromCopy = calendrierPage("https://rundata.re", { value: await buildCalendrier(cacheAt(later), later), fetchedAt: later }, evening);
    const lit = (h: string) => Number(h.match(/éclairée à (\d+)\u00a0%/)![1]);
    expect(lit(fromCopy)).toBe(Math.round(moonLight(evening).fraction * 100));
    expect(lit(fromCopy)).toBeLessThan(lit(l));
  });

  it("says holidays under way, the next public holiday and the sun", async () => {
    const now = new Date("2026-10-22T23:30:00Z");
    const r = body(await calendrier(cacheAt(now), "Maïdo", now));
    expect(r.resume).toContain("Nous sommes le vendredi 23 octobre 2026 à La Réunion.");
    expect(r.resume).toContain("Prochain jour férié : Toussaint, dimanche 1er novembre 2026 (dans 9 jours).");
    expect(r.resume).toContain("Vacances scolaires en cours (Vacances après 1re période) : reprise des cours le lundi 26 octobre 2026.");
    expect(r.soleil.lieu).toMatch(/Maïdo/);
    expect(r.jours_feries.prochains.map((x: { nom: string }) => x.nom)).toContain("Fête de l'abolition de l'esclavage");
  });

  it("names the 1st of January « Jour de l'an », in the tool and on the page, as the other holidays (24/11/2026)", async () => {
    const now = new Date("2026-12-26T08:00:00Z");
    const r = body(await calendrier(cacheAt(now), "Saint-Denis", now));
    expect(r.resume).toContain("Prochain jour férié : Jour de l'an, vendredi 1er janvier 2027 (dans 6 jours).");
    const html = calendrierPage("https://rundata.re", { value: await buildCalendrier(cacheAt(now), now), fetchedAt: now }, now);
    expect(html).toContain("<b>Jour de l&#39;an</b> : vendredi 1er janvier 2027");
    // Every holiday named, never by its date alone (wording validated on 24/11/2026).
    const names = Object.values(fixture("jours_feries.json") as Record<string, string>).map(nomFerie);
    expect(new Set(names)).toEqual(new Set(["Jour de l'an", "Lundi de Pâques", "Fête du Travail", "Victoire de 1945", "Ascension", "Lundi de Pentecôte",
      "Fête nationale", "Assomption", "Toussaint", "Armistice de 1918", "Fête de l'abolition de l'esclavage", "Jour de Noël"]));
  });

  it("says a holiday today once, as today's, and lists only the holidays after it", async () => {
    const now = new Date("2026-11-01T08:00:00Z");
    const r = body(await calendrier(cacheAt(now), "Saint-Denis", now));
    expect(r.resume).toContain("Aujourd'hui est férié : Toussaint.");
    expect(r.jours_feries.aujourd_hui).toBe("Toussaint");
    expect(r.jours_feries.prochains[0]).toMatchObject({ nom: "Armistice de 1918", dans_jours: 10 });
    expect(r.jours_feries.prochains.every((x: { dans_jours: number }) => x.dans_jours > 0)).toBe(true);
  });

  it("writes ordinals as the kit does, and a holiday named by its date once", async () => {
    expect(ordinaux("Vacances après 1ère période")).toBe("Vacances après 1re période");
    expect(ordinaux("Vacances après 3ème période")).toBe("Vacances après 3e période");
    expect(ordinaux("Vacances de Noël")).toBe("Vacances de Noël");
    expect(ferieDit("11 novembre", "mercredi 11 novembre 2026")).toBe("mercredi 11 novembre 2026");
    expect(ferieDit("Toussaint", "dimanche 1er novembre 2026")).toBe("Toussaint, dimanche 1er novembre 2026");
    // The day after the Toussaint, the next holiday is the 11 novembre, named as the others (wording validated on 24/11/2026).
    const now = new Date("2026-11-05T08:00:00Z");
    const r = body(await calendrier(cacheAt(now), "Saint-Denis", now));
    expect(r.resume).toContain("Prochain jour férié : Armistice de 1918, mercredi 11 novembre 2026 (dans 6 jours).");
    const html = calendrierPage("https://rundata.re", { value: await buildCalendrier(cacheAt(now), now), fetchedAt: now }, now);
    expect(html).toContain("Prochain jour férié : <b>Armistice de 1918</b>, mercredi 11 novembre 2026 (dans 6 jours).");
    expect(html).toContain("<li><b>Armistice de 1918</b> : mercredi 11 novembre 2026 <span");
    expect(html).not.toMatch(/\dème|\dère/);
    expect(html).toContain("Vacances après 3e période");
  });

  it("lists every break of the school year on the page, aimed at « vacances scolaires Réunion 2026-2027 »", async () => {
    const now = new Date("2026-10-22T23:30:00Z");
    const data = { value: await buildCalendrier(cacheAt(now), now), fetchedAt: now };
    expect(data.value.annees_scolaires?.map((a) => a.annee)).toEqual(["2026-2027"]);
    const html = calendrierPage("https://rundata.re", data, now);
    expect(html).toContain("<title>Vacances scolaires Réunion 2026-2027, jours fériés · 974</title>");
    expect(html).toContain("<h1>Vacances scolaires et jours fériés à La Réunion</h1>");
    expect(html).toContain(`<h2 id="h-vac-0">Vacances scolaires 2026-2027 (académie de La Réunion)</h2>`);
    expect(html).toContain(`content="Vacances scolaires 2026-2027 à La Réunion (974), calendrier austral\u00a0: vacances en cours du 10 octobre au 25 octobre. Jours fériés dont le 20 décembre.">`);
    expect(html).toMatch(/Vacances après 1re période <span class="badge m">en cours<\/span><\/th><td>samedi 10 octobre 2026<\/td><td>lundi 26 octobre 2026<\/td>/);
    expect(html).toContain("Vacances d&#39;Été austral");
    // The sun as the brand kit writes a time, « 06:12 », never « 6h12 »: in the lead, on its card and on the home page's tile.
    const s = data.value.soleil!;
    expect([s.lever, s.coucher]).toEqual(["05:40", "18:24"]);
    expect(html).toContain(`lever du soleil à <b>${s.lever}</b>, coucher à <b>${s.coucher}</b>.</p>`);
    expect(html).toContain(`<p>Lever ${s.lever}, coucher ${s.coucher} : `);
    // The home page's tile, three lines of about twenty characters at 390 px: the return without its weekday and year, the
    // number of days with its unit, and the sun left to the page when the return and a holiday are both said.
    expect(calendrierLive({ ...data, stale: false }, now)!.detail).toBe("reprise le 26 octobre · Toussaint dans 9\u00a0j");
    // Out of the school holidays, the next holiday on the tile, the sun under it.
    const nov = new Date("2026-11-04T23:30:00Z");
    const later = calendrierLive({ value: await buildCalendrier(cacheAt(nov), nov), fetchedAt: nov, stale: false }, nov)!;
    expect(later.valeur).toBe("Armistice de 1918 dans 6\u00a0j");
    expect(later.detail).toMatch(/^soleil \d\d:\d\d–\d\d:\d\d$/);
  });
});

describe("the calendar on a commune's « Soleil et calendrier » tile", () => {
  // Three lines at 390 px under the sun's hours: the holiday of the day or the school holidays, then the next holiday
  // while the line stays short enough.
  const court = async (iso: string) => {
    const now = new Date(iso);
    const value = await buildCalendrier(cacheAt(now), now);
    return { value, line: calendrierCourt({ value, fetchedAt: now, stale: false }, now)! };
  };
  it("says the holidays and their return, then the next holiday", async () => {
    expect((await court("2026-10-22T23:30:00Z")).line).toBe("Vacances, reprise le 26 octobre · Toussaint dans 9\u00a0j");
    expect((await court("2026-12-28T23:30:00Z")).line).toBe("Vacances, reprise le 1er février · Jour de l&#39;an dans 3\u00a0j");
    expect((await court("2027-01-03T23:30:00Z")).line).toBe("Vacances, reprise le 1er février · Lundi de Pâques dans 84\u00a0j");
    expect((await court("2027-01-01T08:00:00Z")).line).toBe("Férié : Jour de l&#39;an · vacances, reprise le 1er février");
    expect((await court("2026-10-31T23:30:00Z")).line).toBe("Férié : Toussaint · Armistice de 1918 dans 10\u00a0j");
    expect((await court("2026-11-04T23:30:00Z")).line).toBe("Armistice de 1918 dans 6\u00a0j");
    expect(calendrierCourt(null)).toBeUndefined();
  });
  it("says a return not yet published as such, on the home page's tile and on a commune's", async () => {
    const now = new Date("2026-12-28T23:30:00Z");
    const built = await buildCalendrier(cacheAt(now), now);
    const v = built.vacances_scolaires!;
    const value = { ...built, vacances_scolaires: { ...v, en_cours: { ...v.en_cours!, reprise_des_cours: UNPUBLISHED } } };
    const data = { value, fetchedAt: now, stale: false };
    expect(calendrierLive(data, now)!.detail).toBe("reprise pas encore publiée · Jour de l&#39;an dans 3\u00a0j");
    expect(calendrierCourt(data, now)).toBe("Vacances, reprise pas encore publiée · Jour de l&#39;an dans 3\u00a0j");
    for (const line of [calendrierLive(data, now)!.detail, calendrierCourt(data, now)!]) expect(line).not.toContain("reprise le pas encore");
  });
  it("names the school holidays on the home page's tile on a public holiday, whose name takes the figure's place", async () => {
    const tuile = async (iso: string, change?: (d: Awaited<ReturnType<typeof buildCalendrier>>) => typeof d) => {
      const now = new Date(iso);
      const built = await buildCalendrier(cacheAt(now), now);
      return calendrierLive({ value: change ? change(built) : built, fetchedAt: now, stale: false }, now)!;
    };
    // 01/01/2027 at 12:00, in the austral summer holidays: « reprise » alone did not say of what.
    const an = await tuile("2027-01-01T08:00:00Z");
    expect(an.valeur).toBe("Férié : Jour de l&#39;an");
    expect(an.detail).toBe("vacances, reprise le 1er février · Lundi de Pâques dans 87\u00a0j");
    const inconnue = await tuile("2027-01-01T08:00:00Z", (d) => ({
      ...d, vacances_scolaires: { ...d.vacances_scolaires!, en_cours: { ...d.vacances_scolaires!.en_cours!, reprise_des_cours: UNPUBLISHED } },
    }));
    expect(inconnue.detail).toBe("vacances, reprise pas encore publiée · Lundi de Pâques dans 87\u00a0j");
    // The day after, « Vacances scolaires » is the figure: not said twice.
    const lendemain = await tuile("2027-01-02T08:00:00Z");
    expect(lendemain.valeur).toBe("Vacances scolaires");
    expect(lendemain.detail).toBe("reprise le 1er février · Lundi de Pâques dans 86\u00a0j");
    // A public holiday out of the school holidays: no return to say.
    const toussaint = await tuile("2026-10-31T23:30:00Z");
    expect(toussaint.valeur).toBe("Férié : Toussaint");
    expect(toussaint.detail).toMatch(/^Armistice de 1918 dans 10\u00a0j · soleil /);
    // Said in full at 320 px, where three lines cut its end.
    for (const t of [an, inconnue, lendemain, toussaint]) expect(t.entier).toBe(true);
  });
  it("leaves out what would make the line too long for three lines", async () => {
    const { value, line } = await court("2026-12-19T23:30:00Z");
    expect(value.vacances_scolaires?.en_cours).toBeTruthy();
    expect(line).toBe("Férié : Fête de l&#39;abolition de l&#39;esclavage");
    for (const iso of ["2026-10-22T23:30:00Z", "2026-12-12T23:30:00Z", "2026-12-28T23:30:00Z", "2027-01-03T23:30:00Z"]) {
      expect((await court(iso)).line.replace(/&#39;/g, "'").length).toBeLessThanOrEqual(COURT_MAX);
    }
  });
});

describe("the day of the return on the home page's tile", () => {
  it("drops the weekday and the year, and keeps any other text", () => {
    expect(jourSeul("lundi 1er février 2027")).toBe("1er février");
    expect(jourSeul("lundi 26 octobre 2026")).toBe("26 octobre");
    expect(jourSeul("pas encore publiée")).toBe("pas encore publiée");
  });
});

describe("the horizon of a place", () => {
  const p = (q: string) => resolvePlace(q)!.lieu;
  const hm = (d: Date) => new Date(d.getTime() + 4 * 3600_000).toISOString().slice(11, 16);

  it("is the sea below on the coast and from a summit, the relief in the cirques: no day longer at Cilaos than at Saint-Pierre", async () => {
    expect(horizonDe(p("Saint-Denis"))).toBe(34);
    expect(horizonDe(p("Piton des Neiges"))).toBe(p("Piton des Neiges").altitude_m);
    expect(horizonDe(p("Cilaos"))).toBe(0);
    const len = (q: string) => {
      const s = sun("2026-11-04", p(q).lon, p(q).lat, horizonDe(p(q)));
      return s.coucher.getTime() - s.lever.getTime();
    };
    // Lowered for its 1 209 m, Cilaos had 05:28–18:35, 9 more minutes than Saint-Pierre.
    expect(len("Cilaos")).toBeLessThanOrEqual(len("Saint-Pierre") + 60_000);
    const c = sun("2026-11-04", p("Cilaos").lon, p("Cilaos").lat, horizonDe(p("Cilaos")));
    expect([hm(c.lever), hm(c.coucher)]).toEqual(["05:33", "18:29"]);
    // Said with the answer: the relief makes it rise later and set earlier there.
    const now = new Date("2026-11-04T08:00:00Z");
    const r = JSON.parse((await calendrier(new Cache(new MemoryStore(), () => now.getTime()), "Cilaos", now)).content[0].text);
    expect(r.soleil.note).toContain("il s'y lève plus tard et s'y couche plus tôt");
  });
});

describe("the dark night", () => {
  // The Maïdo (2 197 m), as resolvePlace gives it.
  const [lon, lat, alt] = [55.38757, -21.06885, 2197];
  const hm = (d: Date) => new Date(d.getTime() + 4 * 3600_000).toISOString().slice(11, 16);
  const gap = (a: string, b: string) => {
    const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    return Math.min(Math.abs(m(a) - m(b)), 1440 - Math.abs(m(a) - m(b)));
  };
  // PyEphem 4.2 (pressure 0, the Sun's centre at -18°, the Moon's upper limb under the horizon lowered by the altitude),
  // local times: the night's start and end, then the spans without the Moon.
  const EPHEM: [string, string, string, [string, string][]][] = [
    ["2026-11-04", "19:49", "04:14", [["19:49", "02:42"]]],
    ["2026-11-09", "19:52", "04:11", [["19:52", "04:11"]]],
    ["2026-11-14", "19:56", "04:08", [["23:11", "04:08"]]],
    ["2026-11-24", "20:04", "04:05", []],
    ["2027-04-23", "19:15", "05:18", [["19:15", "19:34"]]],
    ["2027-06-17", "19:04", "05:34", []],
  ];

  it("finds the astronomical night and its spans without the Moon within two minutes of an ephemeris", () => {
    for (const [day, debut, fin, spans] of EPHEM) {
      const n = darkNight(day, lon, lat, alt);
      expect(gap(hm(n.debut), debut), `${day} début`).toBeLessThanOrEqual(2);
      expect(gap(hm(n.fin), fin), `${day} fin`).toBeLessThanOrEqual(2);
      expect(n.noire.length, day).toBe(spans.length);
      n.noire.forEach((x, i) => {
        expect(gap(hm(x.de), spans[i][0]), `${day} de`).toBeLessThanOrEqual(2);
        expect(gap(hm(x.a), spans[i][1]), `${day} à`).toBeLessThanOrEqual(2);
      });
    }
    // The night starts the evening of its date and ends the next morning.
    const n = astronomicalNight("2026-11-04", lon, lat);
    expect(n.debut.toISOString().slice(0, 10)).toBe("2026-11-04");
    expect(n.fin.toISOString().slice(0, 10)).toBe("2026-11-05");
  });

  it("says the dark night and the Moon of the night, each as a calculation (the validated words of 04/11)", () => {
    // The Moon rises in the night.
    expect(nuitOf("2026-11-04", lon, lat, alt)).toEqual({
      nuit_noire: "Nuit noire de 19:48 à 02:42, sans Soleil ni Lune au-dessus de l'horizon (calcul astronomique).",
      lune: "Lune décroissante, éclairée à 20\u00a0% à minuit, lever à 02:42 (calcul astronomique).",
    });
    // It sets in the night.
    expect(nuitOf("2026-11-14", lon, lat, alt).nuit_noire).toBe("Nuit noire de 23:11 à 04:09, après le coucher de la Lune (calcul astronomique).");
    // Down all the night, set before it and risen after.
    expect(nuitOf("2026-11-09", lon, lat, alt)).toEqual({
      nuit_noire: "Nuit noire de 19:52 à 04:11, sans Soleil ni Lune au-dessus de l'horizon (calcul astronomique).",
      lune: "Lune croissante, éclairée à 0\u00a0% à minuit, coucher à 18:56, lever à 05:46 (calcul astronomique).",
    });
    // Up all the night, a full moon in it.
    expect(nuitOf("2026-11-24", lon, lat, alt)).toEqual({
      nuit_noire: "Pas de nuit noire cette nuit\u00a0: la Lune, éclairée à 100\u00a0%, reste au-dessus de l'horizon de 18:35 à 05:51 (calcul astronomique).",
      lune: "Pleine lune à 18:57, éclairée à 100\u00a0%, lever à 18:35, coucher à 05:51 (calcul astronomique).",
    });
    // Under an hour, said all the same with its hours.
    expect(nuitOf("2027-04-23", lon, lat, alt).nuit_noire).toBe("Nuit noire de 19:15 à 19:33, sans Soleil ni Lune au-dessus de l'horizon (calcul astronomique).");
  });
});
