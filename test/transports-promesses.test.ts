import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as rt from "../src/providers/gtfsrt.js";
import * as transit from "../src/providers/transit.js";
import { departures, findStops, linesNamed, stopPageDepartures, transports } from "../src/tools/transports.js";
import { stopPage } from "../src/web/arret.js";
import { bases } from "./contexte.js";

// What the transports tool and a stop's page say when things go wrong: the networks' live feed silent, too old, or
// speaking only of some lines; the evening, once the day's buses are gone; a day a line does not run, the public
// holidays unread; a place no line stops at.
const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/rows.json", import.meta.url), "utf8")) as Record<
  string,
  { passes?: { id: number }[]; patterns?: { id: number }[]; pattern_stops?: { id: number }[] }
>;
const fake: transit.TransitDb = {
  all: async <T>(sql: string, keys: unknown) =>
    (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
      (/FROM passes/.test(sql) ? rows[feed]?.passes : /FROM pattern_stops/.test(sql) ? rows[feed]?.pattern_stops : rows[feed]?.patterns)
        ?.filter((r) => r.id === id)
        .map((r) => ({ feed, ...r })) ?? [],
    ) as T[],
};
// The Car Jaune feed of 23/10/2026 at 20:55 (La Réunion): 40 trips, 2 buses sending their position, 3 alerts.
const FEED = rt.decode(new Uint8Array(readFileSync(new URL("./fixtures/gtfs_rt_carjaune.pb", import.meta.url))));
// Friday 23/10/2026, 7h30 in La Réunion.
const NOW = new Date("2026-10-23T03:30:00Z");
const T0 = NOW.getTime() / 1000;
const cj = transit.NETWORKS.carjaune;
const gtfsStop = (stop: number) => cj.temps_reel!.arrets[stop - cj.first_stop];
const gtfsLine = (name: string) => cj.temps_reel!.lignes[linesNamed(name, "carjaune")[0] - cj.first_route];
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

beforeEach(() => {
  bases({ transit: fake });
  // Every source down: the live feeds, the public holidays, the media.
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
});
afterEach(() => {
  bases({ transit: undefined });
  vi.unstubAllGlobals();
});

/** A cache holding nothing: the feed is asked for, and does not answer. */
const empty = (now = NOW) => new Cache(new MemoryStore(), () => now.getTime(), false);
/** A cache holding this Car Jaune feed, read at `readAt`. */
function withFeed(feed: rt.Realtime, now = NOW, readAt = now) {
  const store = new MemoryStore();
  store.put("rt:carjaune", { value: feed, fetchedAt: readAt.getTime() });
  return new Cache(store, () => now.getTime(), false);
}
const station = () => transit.pageOfStop(findStops("gare routière Saint-Pierre").groups.find((g) => g.reseau === "carjaune")!.ids[0])!;
const note = (html: string) => /<p class="note">(.*?)<\/p>/s.exec(html)![1];
const sources = (html: string) => /<p class="sources">(.*?)<\/p>/s.exec(html)![1];

describe("a stop's page when the network's live feed is silent or too old", () => {
  it("gives the timetables' departures and says they are only that, never « en direct »", async () => {
    const p = station();
    const d = await stopPageDepartures(p.groups, NOW, empty());
    expect(d.departs.length).toBeGreaterThan(0);
    expect(d.departs.every((r) => !("heure_annoncee" in r) && !("temps_reel" in r))).toBe(true);
    expect(d.direct).toEqual([]);
    expect(d.flux).toBeUndefined();
    expect(d.sources).toEqual([transit.SOURCE]);
    expect(d.alertes).toEqual([]);
    const html = stopPage("https://rundata.re", p, d, NOW);
    expect(note(html)).toMatch(/^Sinon, horaires théoriques publiés par chaque réseau, sans les retards ni les déviations\./);
    expect(html).not.toMatch(/annoncées en direct|Info trafic/);
  });

  it("leaves out a feed read more than 15 minutes ago that does not answer again: its delays and its alerts", async () => {
    const p = station();
    const [due] = (await departures(p.groups, NOW)).filter((x) => x.reseau === "carjaune" && x.in >= 5 * 60);
    const readAt = new Date((T0 - rt.MAX_AGE_SECONDS - 60) * 1000);
    const old = { ...FEED, at: readAt.getTime() / 1000, trips: { [due.trip]: { [gtfsStop(due.stop)]: T0 + due.in + 9 * 60 } } };
    const d = await stopPageDepartures(p.groups, NOW, withFeed(old, NOW, readAt));
    expect(d.departs.some((r) => r.retard_min !== undefined)).toBe(false);
    expect([d.direct, d.flux, d.alertes, d.sources]).toEqual([[], undefined, [], [transit.SOURCE]]);
    expect(stopPage("https://rundata.re", p, d, NOW)).not.toMatch(/annoncées en direct|Info trafic/);
  });
});

describe("a stop's page with the network's live feed", () => {
  it("says which network's times are live and when the feed was read, beside a late bus and a cancelled one", async () => {
    const p = station();
    const [late, cancelled] = (await departures(p.groups, NOW)).filter((x) => x.reseau === "carjaune" && x.in >= 5 * 60);
    const feed: rt.Realtime = { at: T0 - 30, trips: { [late.trip]: { [gtfsStop(late.stop)]: T0 + late.in + 7 * 60 } }, cancelled: [cancelled.trip], alerts: [] };
    const d = await stopPageDepartures(p.groups, NOW, withFeed(feed));
    expect(d.departs.find((r) => r.retard_min === 7)?.heure_annoncee).toBeDefined();
    expect(d.departs.some((r) => r.temps_reel === "ne passe pas à cet arrêt")).toBe(true);
    expect(d.direct).toEqual(["Car Jaune"]);
    expect(d.flux).toBe(T0 - 30);
    expect(d.sources).toEqual([transit.SOURCE, rt.SOURCE]);
    const html = stopPage("https://rundata.re", p, d, NOW);
    expect(note(html)).toMatch(/^Car Jaune : heures annoncées en direct par le réseau quand le bus y figure \(données du réseau lues le 23\/10 à 07:29\)\. Sinon, horaires théoriques/);
    expect(sources(html)).toContain("Bus en direct de La Réunion (GTFS-RT)");
  });

  it("lists an alert the feed repeats once, under « Info trafic », as the network wrote it", async () => {
    const p = station();
    const a: rt.Alert = { titre: "Gare de Saint-Pierre : quais déplacés", texte: "Les quais 1 à 4 sont déplacés rue Luc Lorion.", lignes: [gtfsLine("S2")], arrets: [], periodes: [[T0 - 3600, T0 + 3600]] };
    const d = await stopPageDepartures(p.groups, NOW, withFeed({ at: T0 - 30, trips: {}, cancelled: [], alerts: [a, { ...a, lignes: [gtfsLine("S3")] }] }));
    // No time of the feed shown: no network said live.
    expect(d.direct).toEqual([]);
    expect(d.alertes).toEqual([{ reseau: "Car Jaune", lignes: ["S2"], titre: a.titre, detail: a.texte }]);
    const html = stopPage("https://rundata.re", p, d, NOW);
    expect(html.match(/quais déplacés/g)).toHaveLength(1);
    expect(html).toContain("Publié par les réseaux dans leur flux en direct, repris tel quel.");
  });
});

describe("a stop's page in the evening, the day's buses gone", () => {
  it("gives the next morning's first departures, each said « demain », not an empty list", async () => {
    // 22:40 in La Réunion.
    const late = new Date("2026-10-23T18:40:00Z");
    const d = await stopPageDepartures(station().groups, late, empty(late));
    expect(d.departs.length).toBeGreaterThanOrEqual(3);
    expect(d.departs.every((r) => r.heure.startsWith("demain "))).toBe(true);
    expect(d.departs[0].heure).toBe("demain 04:10");
    expect(d.aucun).toBeUndefined();
  });
});

describe("a stop's page on a day none of its lines runs, the feed in force", () => {
  // Tuesday 3/8/2027, 7h30 in La Réunion: the stop's only line, S1, has no service that week in the published
  // timetables, and runs on the other weeks; the public holidays unread.
  const aout = new Date("2027-08-03T03:30:00Z");
  const t = aout.getTime() / 1000;
  const a: rt.Alert = { titre: "Ligne S1 : arrêt déplacé", texte: "L'arrêt est déplacé de 50 m.", lignes: [gtfsLine("S1")], arrets: [], periodes: [[t - 3600, t + 3600]] };

  it("says no departure today, quotes the network's alert in that sentence and lists it once under « Info trafic »", async () => {
    const p = transit.pageOfStop(92)!;
    const d = await stopPageDepartures(p.groups, aout, withFeed({ at: t - 60, trips: {}, cancelled: [], alerts: [a] }, aout));
    expect(d.departs).toEqual([]);
    expect(d.aucun).toBe(`Aucun départ aujourd'hui, mardi 3 août, d'après les horaires publiés. Info trafic de Car Jaune (flux de 07:29)\u00a0: «\u00a0Ligne S1 : arrêt déplacé\u00a0».`);
    // The alert the sentence quotes and the one the stop's lines have are the same: given once.
    expect(d.alertes).toEqual([{ reseau: "Car Jaune", lignes: ["S1"], titre: a.titre, detail: a.texte }]);
    expect(d.direct).toEqual([]);
    expect(d.flux).toBeUndefined();
    expect(d.sources).toEqual([transit.SOURCE, rt.SOURCE]);
    const html = stopPage("https://rundata.re", p, d, aout);
    expect(html).toContain("Info trafic");
    expect(html.match(/déplacé de 50 m/g)).toHaveLength(1);
  });
});

describe("a line's buses that send their position (transports, ligne)", () => {
  // A minute after the feed was read.
  const at = new Date(FEED.at * 1000 + 60_000);

  it("says where each one is and at what time it said so", async () => {
    const r = body(await transports(undefined, "S4 Car Jaune", at, withFeed(FEED, at)));
    expect(r.resume).toContain("En ce moment, 1 bus de la ligne donne sa position : vers Gare de St-Paul, en route vers St-Gilles les Bains (Saint-Paul) à 20:55.");
  });

  it("with none of the line's buses in the feed, says that this does not mean none runs", async () => {
    const r = body(await transports(undefined, "O2 Car Jaune", at, withFeed(FEED, at)));
    expect(r.resume).toContain("Aucun bus de la ligne ne donne sa position en ce moment, ce qui ne veut pas dire qu'aucun ne circule.");
    expect(r.resume).not.toContain("En ce moment");
  });

  it("with a feed too old to read again, says nothing of the buses' positions, neither where they are nor that none is seen", async () => {
    const later = new Date(at.getTime() + rt.MAX_AGE_SECONDS * 1000);
    const r = body(await transports(undefined, "S4 Car Jaune", later, withFeed(FEED, later, at)));
    expect(r.resume).toMatch(/^Ligne S4 /);
    expect(r.resume).not.toMatch(/position/);
  });
});

describe("a day a line does not run (transports, ligne)", () => {
  // Christmas, a Friday: Car Jaune's E1 runs on Fridays, not that one.
  const xmas = new Date("2026-12-25T03:30:00Z");
  const head = "Ligne E1 (St-Denis / St-Benoît, Car Jaune)\u00a0: aucun départ aujourd'hui, vendredi 25 décembre, d'après les horaires publiés, alors qu'elle circule le vendredi les autres semaines.";

  it("the public holidays unread: says what the timetables say, sends to the network's traffic news, never guesses a holiday", async () => {
    const r = body(await transports(undefined, "E1 Car Jaune", xmas, empty(xmas)));
    const start = `${head} Les horaires ne disent pas pourquoi\u00a0: voir l'info trafic du réseau. Prochaine journée de service, samedi 26 décembre`;
    expect(r.resume.slice(0, start.length)).toBe(start);
    expect(r.resume).not.toMatch(/férié/);
  });

  it("with the network's live alert about the line, quotes it instead, with the feed's time", async () => {
    const t = xmas.getTime() / 1000;
    const a: rt.Alert = { titre: "Grève : lignes E1 et E2 non assurées.", lignes: [gtfsLine("E1")], arrets: [], periodes: [[t - 3600, t + 12 * 3600]] };
    const other: rt.Alert = { titre: "Ligne S2 déviée", lignes: [gtfsLine("S2")], arrets: [], periodes: [[t - 3600, t + 3600]] };
    const r = body(await transports(undefined, "E1 Car Jaune", xmas, withFeed({ at: t - 60, trips: {}, cancelled: [], alerts: [other, a] }, xmas)));
    expect(r.resume).toContain(`${head} Info trafic de Car Jaune (flux de 07:29)\u00a0: «\u00a0Grève : lignes E1 et E2 non assurées\u00a0».`);
    expect(r.resume).not.toMatch(/ne disent pas pourquoi|déviée/);
  });

  it("with an alert about other lines only, keeps the sentence that the timetables do not say why", async () => {
    const t = xmas.getTime() / 1000;
    const other: rt.Alert = { titre: "Ligne S2 déviée", lignes: [gtfsLine("S2")], arrets: [], periodes: [[t - 3600, t + 3600]] };
    const r = body(await transports(undefined, "E1 Car Jaune", xmas, withFeed({ at: t - 60, trips: {}, cancelled: [], alerts: [other] }, xmas)));
    expect(r.resume).toContain(`${head} Les horaires ne disent pas pourquoi\u00a0: voir l'info trafic du réseau.`);
    expect(r.resume).not.toMatch(/déviée/);
  });
});

describe("a line asked with a place it does not stop at (transports, ligne + lieu)", () => {
  it("says it does not stop there, and gives its nearest stop with the distance", async () => {
    const r = body(await transports("Grand Bassin", "S2 Car Jaune", NOW));
    expect(r.resume).toContain("Elle ne passe pas à « Grand Bassin » : son arrêt le plus proche est Gare de la Plaine des Cafres (Le Tampon), à 3,1 km.");
  });
});
