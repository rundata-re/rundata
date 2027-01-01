import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Cached } from "../src/cache.js";
import * as transit from "../src/providers/transit.js";
import { ENDED_NEAR_M, endedHere, findStops, SAME_STOP_M, stopPageDepartures, transports } from "../src/tools/transports.js";
import { distanceKm } from "../src/geo.js";
import { stopPage } from "../src/web/arret.js";
import { communePage } from "../src/web/commune.js";
import { buildBus, type BusData, type CommuneData } from "../src/web/data.js";
import { busPage } from "../src/web/domains.js";
import { pageOf } from "../src/web/places.js";
import { bases, horsWorker } from "./contexte.js";

// A stop Car Jaune shares with Estival, whose timetables of the bundle run to 31/12/2026: on 01/01/2027, the station of
// Saint-André gave Car Jaune's departures alone, and nothing said that Estival's were missing.
const FIN = "Les horaires publiés d'Estival s'arrêtent au jeudi 31 décembre 2026, et rundata.re n'a pas encore trouvé ceux d'après.";
const ESC = FIN.replace(/'/g, "&#39;");
const O = "https://rundata.re";
// Friday 01/01/2027 and the day before, 7h30 in La Réunion.
const NEW_YEAR = new Date("2027-01-01T03:30:00Z");
const EVE = new Date("2026-12-31T03:30:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cached = <T>(value: T): Cached<T> => ({ value, fetchedAt: NEW_YEAR, stale: false }) as Cached<T>;

// One Car Jaune pattern at every Car Jaune stop asked, one trip at 08:30.
const cj = transit.NETWORKS.carjaune;
const pattern = transit.ENDS.findIndex(([r]) => transit.ROUTES[r][0] === "carjaune");
// A public holiday has its own service: one that runs each day.
const service = (ymd: number, weekday: number) => Array.from({ length: 500 }, (_, i) => i).find((s) => {
  try {
    return transit.serviceRuns("carjaune", s, ymd, weekday);
  } catch {
    return false;
  }
})!;
const TRIPS = JSON.stringify([...new Set([service(20261231, 3), service(20270101, 4)])].map((s) => [s, 8.5 * 3600, "t"]));
const db = {
  all: async <T>(sql: string, keys: unknown) =>
    (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
      feed !== cj.feed ? []
        : /FROM passes/.test(sql) ? [{ feed, id, passes: JSON.stringify([[pattern - cj.first_pattern, 0]]) }]
          : /FROM patterns/.test(sql) ? [{ feed, id, route: 0, headsign: "St-Denis", trips: TRIPS }]
            : []) as T[],
} as transit.TransitDb;

beforeEach(() => bases({ transit: db }));
afterEach(() => horsWorker());
const stop = (q: string, net: string) => findStops(q).groups.find((g) => g.reseau === net)!;

describe("a network whose published timetables have ended, beside another's departures", () => {
  it("is said at a stop it shares, or has beside it, from the day after its last one", () => {
    const station = findStops("gare Saint-André").groups;
    expect(station.map((g) => g.reseau).sort()).toEqual(["carjaune", "estival"]);
    expect(endedHere(station, NEW_YEAR)).toBe(FIN);
    expect(endedHere(station, EVE)).toBeUndefined();
    // Car Jaune's stop alone, Estival's 20 m away; then a stop of Car Jaune far from any of Estival's.
    expect(endedHere([stop("gare Saint-André", "carjaune")], NEW_YEAR)).toBe(FIN);
    expect(endedHere([stop("gare Saint-Pierre", "carjaune")], NEW_YEAR)).toBeUndefined();
  });

  it("is said at the station of Saint-Benoît, Estival's stop farther than one place: tool, page and /bus", async () => {
    const g = stop("gare Saint-Benoît", "carjaune");
    const m = Math.min(...transit.GROUPS.filter((x) => x.reseau === "estival").map((x) => distanceKm(g.lon, g.lat, x.lon, x.lat) * 1000));
    expect(m).toBeGreaterThan(SAME_STOP_M);
    expect(m).toBeLessThan(ENDED_NEAR_M);
    expect(body(await transports("Gare routière, Saint-Benoît", undefined, NEW_YEAR)).resume).toContain(`. ${FIN}`);
    const p = transit.pageOfStop(g.ids[0])!;
    expect(stopPage(O, p, await stopPageDepartures(p.groups, NEW_YEAR), NEW_YEAR)).toContain(`<p>${ESC}</p>`);
    expect((await buildBus(NEW_YEAR)).gares.find((x) => x.commune === "Saint-Benoît")?.fin).toBe(FIN);
    expect(endedHere([g], EVE)).toBeUndefined();
  });

  it("is no longer said of Kar'Ouest, whose next timetables run to 15/02/2027, before the day after", async () => {
    const ouest = transit.GROUPS.filter((g) => g.reseau === "karouest");
    const paul = findStops("gare routière Saint-Paul").groups;
    expect(paul.map((g) => g.reseau)).toContain("karouest");
    for (const now of [NEW_YEAR, new Date("2027-01-02T03:30:00Z"), new Date("2027-02-15T19:30:00Z")]) {
      expect(ouest.filter((g) => endedHere([g], now))).toEqual([]);
      expect(body(await transports("gare routière Saint-Paul", undefined, now)).resume).not.toContain("s'arrêtent");
      const p = transit.pageOfStop(paul[0].ids[0])!;
      expect(stopPage(O, p, await stopPageDepartures(p.groups, now), now)).not.toContain("s&#39;arrêtent");
      // /bus: no station names Kar'Ouest; Estival's still do.
      const fins = (await buildBus(now)).gares.flatMap((g) => g.fin ?? []);
      expect(fins.length).toBeGreaterThan(0);
      expect(fins.join(" ")).not.toContain("Kar'Ouest");
    }
    expect(endedHere(paul, new Date("2027-02-16T03:30:00Z"))).toBe("Les horaires publiés de Kar'Ouest s'arrêtent au lundi 15 février 2027, et rundata.re n'a pas encore trouvé ceux d'après.");
  });

  it("is said by the tool after the departures", async () => {
    for (const q of ["Gare routière, Saint-André", "Mairie de Bras-Panon"]) {
      const r = body(await transports(q, undefined, NEW_YEAR));
      expect(r.departs[0]).toMatchObject({ heure: "08:30", reseau: "Car Jaune" });
      expect(r.resume).toMatch(/Prochains départs/);
      expect(r.resume).toContain(`. ${FIN}`);
      expect(body(await transports(q, undefined, EVE)).resume).not.toContain("s'arrêtent");
    }
    expect(body(await transports("gare Saint-Pierre car jaune", undefined, NEW_YEAR)).resume).not.toContain("s'arrêtent");
  });

  it("is said on the stop's page, and only once at a stop of its own", async () => {
    const page = async (q: string, net: string, now: Date) => {
      const p = transit.pageOfStop(stop(q, net).ids[0])!;
      return stopPage(O, p, await stopPageDepartures(p.groups, now), now);
    };
    for (const q of ["gare Saint-André", "Mairie de Bras-Panon"]) {
      const html = await page(q, "carjaune", NEW_YEAR);
      expect(html).toContain("08:30");
      expect(html).toContain(`<p>${ESC}</p>`);
      expect(await page(q, "carjaune", EVE)).not.toContain("s&#39;arrêtent");
    }
    expect(await page("gare Saint-Pierre", "carjaune", NEW_YEAR)).not.toContain("s&#39;arrêtent");
    // Estival's own stop, all its lines ended: « Aucun départ aujourd'hui… » says it, not a second time.
    const pats = transit.ENDS.flatMap(([r], i) => (transit.ROUTES[r][0] === "estival" ? [i] : [])).slice(0, 1);
    const est = transit.NETWORKS.estival;
    bases({ transit: { all: async <T>(sql: string, keys: unknown) => (/FROM passes/.test(sql) ? (JSON.parse(String(keys)) as [string, number][]).map(([feed, id]) => ({ feed, id, passes: JSON.stringify(pats.map((x) => [x - est.first_pattern, 0])) })) : []) as T[] } as transit.TransitDb });
    expect((await page("gare Saint-André", "estival", NEW_YEAR)).match(/s&#39;arrêtent/g)).toHaveLength(1);
  });

  it("is said on /bus in the station's card, and not in the others'", async () => {
    const d = await buildBus(NEW_YEAR);
    const html = busPage(O, cached<BusData>(d), NEW_YEAR);
    const card = (c: string) => html.match(new RegExp(`<h3>Gare ${c}</h3>(.*?)</li>`, "s"))![1];
    expect(card("de Saint-André")).toContain(`<p>${ESC}</p><ul class="rows departs">`);
    expect(card("de Saint-Pierre")).not.toContain("s&#39;arrêtent");
    expect((await buildBus(EVE)).gares.some((g) => g.fin)).toBe(false);
  });

  it("is said in a commune's bus tile, with departures or without", () => {
    const p = pageOf("saint-andre")!;
    const row = { heure: "08:30", dans_min: 60, ligne: "E2", direction: "St-Denis", reseau: "Car Jaune", arret: "Gare de St-André" };
    const arrets = [{ nom: "Gare de St-André", reseau: "Car Jaune" }];
    const tile = (bus: CommuneData["bus"]) => communePage(O, p, { place: null, commune: cached<CommuneData>({ bus, sources: [] }) }, NEW_YEAR);
    expect(tile({ gare: true, arrets, departs: [row], fin: FIN })).toContain(`</ul><p class="note">${ESC}</p>`);
    const none = tile({ gare: true, arrets, departs: [], fin: FIN });
    expect(none).toContain("Pas de départ");
    expect(none).toContain(`<p class="note">${ESC}</p>`);
    expect(tile({ gare: true, arrets, departs: [row] })).not.toContain("s&#39;arrêtent");
  });
});
