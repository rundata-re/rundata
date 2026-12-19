import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { counted, scheduled, SCHEDULED_BUDGET } from "../src/budget.js";
import * as gdacs from "../src/providers/cyclones.js";
import * as carte from "../src/providers/cmrs-carte.js";
import * as trace from "../src/providers/cmrs-trace.js";
import type { Store } from "../src/providers/vigilance-carte.js";
import { activeRow, AVIS_ANCIEN, cyclones, memeSysteme } from "../src/tools/cyclones.js";
import { cyclonesLive, cyclonesPage } from "../src/web/cyclones.js";
import { buildCyclones, type CyclonesAnswer } from "../src/web/data.js";
import { cartes } from "./contexte.js";

// 08/12/2026: GDACS's list went unread from the Worker for an hour and more (its reads past their time), the page still
// at the RSMC's advisory of 04:00 while its bulletin of 10:00 was read. Bertrand here: GDACS's last advisory read is
// that of 00:00 UTC, the RSMC's bulletin n° 19 that of 06:00 UTC.
const NOW = new Date("2026-12-08T08:40:00Z");
const BERTRAND = 1001234;

const feature = (eventid: number, name: string, episode: number, todate: string, lon = 81.35, lat = -6.54) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { eventid, episodeid: episode, eventname: name, fromdate: "2026-11-30T00:00:00", todate, alertlevel: "Red", source: "RSMC", url: { report: `https://www.gdacs.org/report.aspx?eventid=${eventid}` } },
});

class FakeKv implements Store {
  data = new Map<string, string | ArrayBuffer>();
  async json(key: string) {
    const v = this.data.get(key);
    return typeof v === "string" ? JSON.parse(v) : null;
  }
  async bytes() {
    return null;
  }
  async put(key: string, value: string | ArrayBuffer) {
    this.data.set(key, value);
  }
}

const point = (numero: number, heure: string, stade: string) => ({ numero, heure, lon: 81.3, lat: -6.5, stade });
const etat = (traces: trace.Trace[]): trace.Etat => ({ traces, lu: "2026-12-08T08:35:00.000Z" });
const bertrand = (heure: string, stade: string): trace.Trace => ({ saison: "20262027", systeme: 4, nom: "Bertrand", points: [point(19, heure, stade)], emis: "2026-12-08T06:50:00.000Z" });

function stubGdacs(features: unknown[]) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string | Request) => {
    const u = typeof url === "string" ? url : url.url;
    calls.push(u);
    if (new URL(u).hostname === "www.gdacs.org" && u.includes("geteventlist")) return new Response(JSON.stringify({ features }));
    return new Response("", { status: 503 });
  });
  return calls;
}

let kv: FakeKv;
beforeEach(() => {
  kv = new FakeKv();
  trace.ouvrir(true);
  cartes(kv);
});
afterEach(() => {
  cartes();
  trace.ouvrir(trace.ACCORD !== null);
  vi.unstubAllGlobals();
});

async function answer(traces: trace.Trace[], features = [feature(BERTRAND, "BERTRAND-27", 23, "2026-12-08T00:00:00")], garde = { heure: "2026-12-08T00:00:00.000Z", stade: "cyclone tropical" }) {
  stubGdacs(features);
  await kv.put("cmrs:trace", JSON.stringify(etat(traces)));
  const cache = new Cache(new MemoryStore(), () => NOW.getTime());
  await cache.keep(`cyclones:avis-garde:${BERTRAND}`, { id: BERTRAND, episode: 23, avis: garde });
  const r = await cyclones(cache, undefined, NOW);
  return JSON.parse(r.content[0].text) as CyclonesAnswer;
}

describe("the RSMC's bulletin newer than GDACS's last advisory", () => {
  it("gives its stage and time, said as the bulletin's, in the tool and on /cyclones", async () => {
    const a = await answer([bertrand("2026-12-08T06:00:00.000Z", "cyclone tropical intense")]);
    const [r] = a.systemes_actifs!;
    expect(r.stade).toBe("cyclone tropical intense");
    expect(r.dernier_avis).toBe("08/12 à 10:00 (heure de La Réunion)");
    expect(r.d_apres).toBe("bulletin du CMRS de La Réunion (Météo-France), WTIO31 FMEE n° 19");
    expect(r.avis_a_lire).toBeUndefined();
    expect(a.resume).toContain("Bertrand : cyclone tropical intense, d'après le bulletin du CMRS du 08/12 à 10:00.");
    expect(JSON.stringify(a.sources)).toContain(trace.SOURCE.nom);
    expect(a.suivi_cmrs).toBeUndefined();

    const page = cyclonesPage("https://rundata.re", { value: a, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("Dernier bulletin du CMRS : 08/12 à 10:00 (heure de La Réunion).");
    expect(page).toContain("cyclone tropical intense, d&#39;après le bulletin du CMRS du 08/12 à 10:00");
  });

  it("leaves GDACS's advisory when the bulletin is the same advisory or an older one", async () => {
    for (const heure of ["2026-12-08T00:00:00.000Z", "2026-12-07T18:00:00.000Z"]) {
      const a = await answer([bertrand(heure, "forte tempête tropicale")]);
      const [r] = a.systemes_actifs!;
      expect(r.stade).toBe("cyclone tropical");
      expect(r.d_apres).toBeUndefined();
      expect(a.resume).toContain("Bertrand : cyclone tropical, d'après l'avis du CMRS du 08/12 à 04:00.");
    }
  });

  it("says a newer advisory is out when GDACS lists one past the bulletin", async () => {
    const s = gdacs.parseList({ features: [feature(BERTRAND, "BERTRAND-27", 25, "2026-12-08T12:00:00")] as never })[0];
    const r = activeRow(s, { heure: "2026-12-08T00:00:00.000Z", stade: "cyclone tropical" }, true, { systeme: 4, saison: "20262027", nom: "Bertrand", stade: "cyclone tropical intense", numero: 19, heure: "2026-12-08T06:00:00.000Z", emis: "2026-12-08T06:50:00.000Z" });
    expect(r.stade).toBe("cyclone tropical intense");
    expect(r.avis_a_lire).toBe(AVIS_ANCIEN);
  });
});

describe("a system the RSMC follows that GDACS does not list", () => {
  it("is said beside the systems GDACS lists, on the tool and on /cyclones", async () => {
    const celia: trace.Trace = { saison: "20262027", systeme: 5, nom: "système n° 5 (non baptisé)", points: [point(1, "2026-12-08T06:00:00.000Z", "zone perturbée")], emis: "2026-12-08T07:10:00.000Z" };
    const a = await answer([bertrand("2026-12-08T06:00:00.000Z", "cyclone tropical intense"), celia]);
    expect(a.systemes_actifs).toHaveLength(1);
    expect(a.suivi_cmrs?.map((s) => s.systeme)).toEqual(["zone perturbée n° 5"]);
    expect(a.suivi_cmrs?.[0].dernier_avis).toBe("08/12 à 10:00 (heure de La Réunion)");
    expect(a.resume).toContain("1 système suivi par le CMRS de La Réunion : zone perturbée n° 5");
    const page = cyclonesPage("https://rundata.re", { value: a, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("zone perturbée n° 5");
    expect(page).toContain(">Systèmes actifs</h2>");
  });

  it("is matched to GDACS's system by its name, or its number while GDACS has no name", () => {
    const [named, unnamed] = gdacs.parseList({ features: [feature(1, "BERTRAND-27", 1, "2026-12-08T06:00:00"), feature(2, "05-20262027-27", 1, "2026-12-08T06:00:00")] as never });
    const b = { systeme: 4, saison: "20262027", stade: "cyclone tropical", numero: 1, heure: "", emis: "" };
    expect(memeSysteme(named, { ...b, nom: "Bertrand" })).toBe(true);
    expect(memeSysteme(named, { ...b, nom: "Célia" })).toBe(false);
    expect(memeSysteme(unnamed, { ...b, systeme: 5 })).toBe(true);
    expect(memeSysteme(unnamed, { ...b, systeme: 5, nom: "Célia" })).toBe(true);
    expect(memeSysteme(unnamed, b)).toBe(false);
  });
});

describe("GDACS's list read in two", () => {
  it("reads the last 15 days on one page every 30 min, the two seasons apart, and keeps the recent one when the seasons fail", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      calls.push(u);
      if (u.includes("fromDate=2026-11-23")) return new Response(JSON.stringify({ features: [feature(BERTRAND, "BERTRAND-27", 24, "2026-12-08T06:00:00")] }));
      return new Response("", { status: 503 });
    });
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    const { value: l } = await counted(SCHEDULED_BUDGET, async () => {
      scheduled();
      return gdacs.systemesDeLaTache(cache, NOW, "test");
    });
    expect(l.map((s) => [s.nom, s.episode])).toEqual([["Bertrand", 24]]);
    const recent = calls.filter((u) => u.includes("fromDate=2026-11-23"));
    expect(recent).toHaveLength(1);
    expect(recent[0]).not.toContain("pagenumber");
    expect(calls.some((u) => u.includes("fromDate=2025-07-01"))).toBe(true);
  });

  it("leaves the seasons alone for the breaker's time after a failure without a copy, in every invocation", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      calls.push(u);
      if (u.includes("fromDate=2026-11-23")) return new Response(JSON.stringify({ features: [feature(BERTRAND, "BERTRAND-27", 24, "2026-12-08T06:00:00")] }));
      return new Response("", { status: 503 });
    });
    const store = new MemoryStore();
    const tache = async (at: Date) => {
      const cache = new Cache(store, () => at.getTime());
      await counted(SCHEDULED_BUDGET, async () => {
        scheduled();
        return gdacs.systemesDeLaTache(cache, at, "test");
      });
      const n = calls.filter((u) => u.includes("fromDate=2025-07-01")).length;
      calls.length = 0;
      return n;
    };
    expect(await tache(NOW)).toBeGreaterThan(0);
    expect(await tache(new Date(NOW.getTime() + 5 * 60_000))).toBe(0);
    expect(await tache(new Date(NOW.getTime() + gdacs.SEASON_RETRY_SECONDS * 1000 + 60_000))).toBeGreaterThan(0);
  });

  it("reads the list every 10 min while a system is active, and asks again at the next turn after a read past its time (09/12/2026)", async () => {
    const lus: string[] = [];
    let coupe = false;
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      if (!u.includes("fromDate=2026-11-23")) return new Response("", { status: 503 });
      lus.push(u);
      if (coupe) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      return new Response(JSON.stringify({ features: [feature(BERTRAND, "BERTRAND-27", 24, "2026-12-08T06:00:00")] }));
    });
    const store = new MemoryStore();
    const tache = async (min: number) => {
      const at = new Date(NOW.getTime() + min * 60_000);
      const cache = new Cache(store, () => at.getTime());
      await counted(SCHEDULED_BUDGET, async () => {
        scheduled();
        return gdacs.systemesDeLaTache(cache, at, "test");
      });
      const n = lus.length;
      lus.length = 0;
      return n;
    };
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await tache(0)).toBe(1);
    expect(lines).toContainEqual(expect.stringMatching(/^source gdacs_cyclones : liste depuis le 2026-11-23 lue en \d+\.\d s$/));
    expect(await tache(5)).toBe(0);
    coupe = true;
    expect(await tache(11)).toBe(1);
    // The next turn asks GDACS again (LIST_RETRY_SECONDS), still cut; the one after reads it.
    expect(await tache(16)).toBe(1);
    coupe = false;
    expect(await tache(21)).toBe(1);
    expect(await tache(26)).toBe(0);
  });

  it("reads the list every 30 min when no system is active", async () => {
    const lus: string[] = [];
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      if (!u.includes("fromDate=2026-11-23")) return new Response("", { status: 503 });
      lus.push(u);
      return new Response(JSON.stringify({ features: [feature(BERTRAND, "BERTRAND-27", 24, "2026-12-01T06:00:00")] }));
    });
    const store = new MemoryStore();
    const tache = async (min: number) => {
      const at = new Date(NOW.getTime() + min * 60_000);
      const cache = new Cache(store, () => at.getTime());
      await counted(SCHEDULED_BUDGET, async () => {
        scheduled();
        return gdacs.systemesDeLaTache(cache, at, "test");
      });
      const n = lus.length;
      lus.length = 0;
      return n;
    };
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await tache(0)).toBe(1);
    expect(await tache(11)).toBe(0);
    expect(await tache(25)).toBe(0);
    expect(await tache(31)).toBe(1);
  });

  // 10/12/2026: GDACS's last advisory of Bertrand more than ACTIVE_HOURS old, the RSMC still following it; the list read
  // only by the map's turn, every 30 min, and the copy of 04:21 served until 05:37. The scheduled event over 6 hours, as
  // worker.ts runs its turns every 5 minutes: GDACS's list read with no hour more than 10 min without a read.
  async function lectures(suivi: boolean, todate: string) {
    const lus: number[] = [];
    let at = new Date("2026-12-08T06:00:00Z");
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      if (!u.includes("geteventlist") || !u.includes("fromDate=2026-11-2")) return new Response("", { status: 503 });
      lus.push(at.getTime());
      return new Response(JSON.stringify({ features: [feature(BERTRAND, "BERTRAND-27", 24, todate)] }));
    });
    if (suivi) await kv.put("cmrs:trace", JSON.stringify({ traces: [bertrand("2026-12-08T06:00:00.000Z", "cyclone tropical intense")] }));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = new MemoryStore();
    for (let i = 0; i < 72; i++, at = new Date(at.getTime() + 5 * 60_000)) {
      const now = at;
      const cache = new Cache(store, () => now.getTime());
      const run = (f: () => Promise<string>) => counted(SCHEDULED_BUDGET, f).catch(() => undefined);
      if (carte.due(now)) await run(() => carte.passage(cache, now));
      if (trace.enLigne() && trace.due(now)) await run(() => trace.passage(cache, now));
      if (trace.dueListe(now) && !carte.due(now)) await run(() => trace.passageListe(cache, now));
    }
    const ecarts = lus.slice(1).map((t, i) => (t - lus[i]) / 60_000);
    return { n: lus.length, max: Math.max(...ecarts) };
  }

  it("leaves no hour more than 10 min without a read while the RSMC follows a system GDACS no longer says active (10/12/2026)", async () => {
    const r = await lectures(true, "2026-12-07T06:00:00");
    expect(r.max).toBeLessThanOrEqual(10);
    expect(r.n).toBeGreaterThanOrEqual(36);
  });

  it("leaves no hour more than 10 min without a read while GDACS's copy has an active system, in and out of the bulletin's minutes", async () => {
    const r = await lectures(false, "2026-12-08T06:00:00");
    expect(r.max).toBeLessThanOrEqual(10);
  });

  it("reads it every 30 min only, by the map's turn, when no system is active nor followed", async () => {
    const r = await lectures(false, "2026-12-01T06:00:00");
    expect(r.max).toBe(30);
    expect(r.n).toBeLessThanOrEqual(13);
  });

  it("merges each system once, its newest episode first", () => {
    const [a24, a20, x] = gdacs.parseList({ features: [feature(1, "BERTRAND-27", 24, "2026-12-08T06:00:00"), feature(1, "BERTRAND-27", 20, "2026-12-07T06:00:00"), feature(2, "AGUEDA-27", 9, "2026-11-20T06:00:00")] as never });
    expect(gdacs.fusionne([a24], [a20, x]).map((s) => [s.id, s.episode])).toEqual([[1, 24], [2, 9]]);
    expect(gdacs.fusionne([a20], [a24, x]).map((s) => [s.id, s.episode])).toEqual([[1, 24], [2, 9]]);
  });
});

describe("GDACS's list never read", () => {
  it("builds /cyclones from the RSMC's bulletin, as the tool says it", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await kv.put("cmrs:trace", JSON.stringify(etat([{ ...bertrand("2026-12-08T12:00:00.000Z", "cyclone tropical intense"), emis: "2026-12-08T12:40:00.000Z" }])));
    const later = new Date("2026-12-08T12:50:00Z");
    const cache = new Cache(new MemoryStore(), () => later.getTime());
    const tool = await cyclones(cache, undefined, later);
    expect(tool.isError).toBe(true);
    expect(JSON.parse(tool.content[0].text).resume).toContain("cyclone tropical intense Bertrand, d'après son avis du 08/12 à 16:00");

    const a = await buildCyclones(cache, later);
    expect(a.suivi_cmrs?.map((s) => s.systeme)).toEqual(["cyclone tropical intense Bertrand"]);
    const page = cyclonesPage("https://rundata.re", { value: a, fetchedAt: later, stale: false }, later);
    expect(page).toContain(">Systèmes suivis</h2>");
    expect(page).toContain("cyclone tropical intense Bertrand, d&#39;après son avis du 08/12 à 16:00");
    expect(page).toContain("la pré-alerte cyclonique (menace dans les jours à venir");
    const actifs = page.slice(page.indexOf('id="h-actifs"'), page.indexOf('id="h-alerte"'));
    expect(actifs).toContain("Bertrand");
    expect(actifs).not.toContain("undefined");
    expect(JSON.stringify(a.suivi_cmrs)).not.toContain("undefined");
    expect(cyclonesLive({ value: a, fetchedAt: later, stale: false })?.valeur).toBe("1 système suivi");
  });

  it("still fails the page when the RSMC follows nothing either", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const cache = new Cache(new MemoryStore(), () => NOW.getTime());
    await expect(buildCyclones(cache, NOW)).rejects.toThrow("aucune donnée pour la page cyclones");
  });
});
