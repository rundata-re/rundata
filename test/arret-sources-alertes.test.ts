import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as rt from "../src/providers/gtfsrt.js";
import * as transit from "../src/providers/transit.js";
import { findStops, linesNamed, stopPageDepartures, transports } from "../src/tools/transports.js";
import { stopPage } from "../src/web/arret.js";
import { bases } from "./contexte.js";

// A stop's page showed the alerts of a network's live feed under « Info trafic » while its sources named only the
// timetables, when the feed gave no time of the departures shown; the transports tool cited the feed.
const rows = JSON.parse(readFileSync(new URL("./fixtures/transit/rows.json", import.meta.url), "utf8")) as Record<
  string,
  { passes?: { id: number }[]; patterns?: { id: number }[] }
>;
const fake: transit.TransitDb = {
  all: async <T>(sql: string, keys: unknown) =>
    (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
      (/FROM passes/.test(sql) ? rows[feed]?.passes : rows[feed]?.patterns)?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? [],
    ) as T[],
};
// Friday 23/10/2026, 7h30 in La Réunion.
const NOW = new Date("2026-10-23T03:30:00Z");
const T0 = NOW.getTime() / 1000;
const cj = transit.NETWORKS.carjaune;
const RT = "Bus en direct de La Réunion (GTFS-RT)";

beforeEach(() => {
  bases({ transit: fake });
  vi.stubGlobal("fetch", async () => new Response("down", { status: 503 }));
});
afterEach(() => {
  bases({ transit: undefined });
  vi.unstubAllGlobals();
});

function withFeed(feed: rt.Realtime) {
  const store = new MemoryStore();
  store.put("rt:carjaune", { value: feed, fetchedAt: NOW.getTime() });
  return new Cache(store, () => NOW.getTime(), false);
}
const station = () => transit.pageOfStop(findStops("gare routière Saint-Pierre").groups.find((g) => g.reseau === "carjaune")!.ids[0])!;
const sources = (html: string) => /<p class="sources">(.*?)<\/p>/s.exec(html)![1];

describe("a stop's page whose network's live feed gives alerts and no time", () => {
  const alert: rt.Alert = {
    titre: "Gare de Saint-Pierre : quais déplacés",
    lignes: [cj.temps_reel!.lignes[linesNamed("S2", "carjaune")[0] - cj.first_route]],
    arrets: [],
    periodes: [[T0 - 3600, T0 + 3600]],
  };
  const feed: rt.Realtime = { at: T0 - 30, trips: {}, cancelled: [], alerts: [alert] };

  it("cites the live feed beside the timetables, as the tool does", async () => {
    const p = station();
    const d = await stopPageDepartures(p.groups, NOW, withFeed(feed));
    expect(d.alertes.map((a) => a.titre)).toEqual([alert.titre]);
    // No time of the feed shown: no network said live.
    expect(d.direct).toEqual([]);
    expect(d.sources).toEqual([transit.SOURCE, rt.SOURCE]);
    const html = stopPage("https://rundata.re", p, d, NOW);
    expect(html).toContain("Info trafic");
    expect(sources(html)).toContain(RT);
    const tool = JSON.parse((await transports("gare routière Saint-Pierre", undefined, NOW, withFeed(feed))).content[0].text);
    expect(tool.sources.map((s: { source: string }) => s.source)).toContain(RT);
  });

  it("without the feed, cites the timetables alone", async () => {
    const p = station();
    const d = await stopPageDepartures(p.groups, NOW, new Cache(new MemoryStore(), () => NOW.getTime(), false));
    expect(d.alertes).toEqual([]);
    expect(d.sources).toEqual([transit.SOURCE]);
    expect(sources(stopPage("https://rundata.re", p, d, NOW))).not.toContain(RT);
  });
});
