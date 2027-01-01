import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as rt from "../src/providers/gtfsrt.js";
import * as transit from "../src/providers/transit.js";
import { alertsFor, findStops, linesNamed, stopPageDepartures, transports } from "../src/tools/transports.js";
import { stopPage } from "../src/web/arret.js";
import { buildBus } from "../src/web/data.js";
import { bases } from "./contexte.js";

// Two alerts of one title and two texts (a stop closed on two different days): both given, by the tool and the pages.
// The same one repeated by the feed: once.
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
// Friday 23/10/2026, 7h30 in La Réunion; Christmas, a Friday E1 does not run.
const NOW = new Date("2026-10-23T03:30:00Z");
const XMAS = new Date("2026-12-25T03:30:00Z");
const cj = transit.NETWORKS.carjaune;
const gtfsLine = (name: string) => cj.temps_reel!.lignes[linesNamed(name, "carjaune")[0] - cj.first_route];
const TITRE = 'Arrêt "Barachois" non desservi';
const texte = (quand: string) => `${TITRE} le ${quand} de 14h00 à 19h00.`;
const [UN, DEUX] = [texte("dimanche 3 janvier 2027"), texte("dimanche 17 janvier 2027")];
const alert = (line: string, t: string | undefined, now: Date): rt.Alert => {
  const s = now.getTime() / 1000;
  return { titre: TITRE, ...(t ? { texte: t } : {}), lignes: [gtfsLine(line)], arrets: [], periodes: [[s - 3600, s + 3600]] };
};
const feedOf = (line: string, textes: (string | undefined)[], now = NOW): rt.Realtime => ({ at: now.getTime() / 1000 - 30, trips: {}, cancelled: [], alerts: textes.map((t) => alert(line, t, now)) });
function withFeed(feed: rt.Realtime, now = NOW) {
  const store = new MemoryStore();
  store.put("rt:carjaune", { value: feed, fetchedAt: now.getTime() });
  return new Cache(store, () => now.getTime(), false);
}
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const details = (list?: { detail?: string }[]) => list?.map((a) => a.detail);
const times = (s: string, words: string) => s.split(words).length - 1;
const groups = () => findStops("gare routière Saint-Pierre").groups.filter((g) => g.reseau === "carjaune");

beforeEach(() => {
  bases({ transit: fake });
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
});
afterEach(() => {
  bases({ transit: undefined });
  vi.unstubAllGlobals();
});

describe("two alerts of one title and two texts, the first repeated by the feed", () => {
  const feed = feedOf("S2", [UN, DEUX, UN]);

  it("are both given on the stop's page, each once", async () => {
    const p = transit.pageOfStop(groups()[0].ids[0])!;
    const d = await stopPageDepartures(p.groups, NOW, withFeed(feed));
    expect(details(d.alertes)).toEqual([UN, DEUX]);
    const html = stopPage("https://rundata.re", p, d, NOW);
    expect([times(html, "3 janvier 2027"), times(html, "17 janvier 2027")]).toEqual([1, 1]);
  });

  it("are both given for the commune's tile", async () => {
    const read = await transit.passes(groups().flatMap((g) => g.ids));
    expect(details(alertsFor(groups(), [], new Map([["carjaune", feed]]), NOW, read))).toEqual([UN, DEUX]);
  });

  it("are both given on /bus, whose copy /trafic reads", async () => {
    expect(details((await buildBus(NOW, withFeed(feed))).alertes)).toEqual([UN, DEUX]);
  });

  it("are both given by the tool for the stop, in its summary and its list", async () => {
    const r = body(await transports("gare routière Saint-Pierre", undefined, NOW, withFeed(feed)));
    expect([times(r.resume, "3 janvier 2027"), times(r.resume, "17 janvier 2027")]).toEqual([1, 1]);
    expect(details(r.info_trafic)).toEqual([UN, DEUX]);
  });

  it("are both given by the tool for a line that does not run today", async () => {
    const r = body(await transports(undefined, "E1 Car Jaune", XMAS, withFeed(feedOf("E1", [UN, DEUX, UN], XMAS), XMAS)));
    expect([times(r.resume, "3 janvier 2027"), times(r.resume, "17 janvier 2027")]).toEqual([1, 1]);
  });
});

describe("two alerts of one title whose texts say no date", () => {
  const textes = ["Arrêt reporté rue de Nice.", "Arrêt reporté rue de Paris."];

  it("have their title said once in the tool's summary, and both their texts in its list", async () => {
    const r = body(await transports("gare routière Saint-Pierre", undefined, NOW, withFeed(feedOf("S2", textes))));
    expect(times(r.resume, TITRE)).toBe(1);
    expect(details(r.info_trafic)).toEqual(textes);
  });

  it("have their title said once for a line that does not run today", async () => {
    const r = body(await transports(undefined, "E1 Car Jaune", XMAS, withFeed(feedOf("E1", textes, XMAS), XMAS)));
    expect(times(r.resume, TITRE)).toBe(1);
  });
});

describe("one alert with no text, repeated by the feed", () => {
  it("is given once", async () => {
    expect((await buildBus(NOW, withFeed(feedOf("S2", [undefined, undefined])))).alertes).toHaveLength(1);
  });
});
