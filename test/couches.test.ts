import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { counted, PAGE_BUDGET } from "../src/budget.js";
import { Cache, MemoryStore } from "../src/cache.js";
import * as dae from "../src/providers/dae.js";
import * as irve from "../src/providers/irve.js";
import { REGISTRY } from "../src/registre.js";
import * as enfants from "../src/vie/enfants.js";
import * as canyons from "../src/vie/canyons.js";
import { MARGE } from "../src/web/pluie-radar.js";
import * as marmailles from "../src/vie/marmailles.js";
import * as monuments from "../src/vie/monuments.js";
import * as velo from "../src/vie/velo.js";
import * as geovelo from "../src/vie/velo-geovelo.js";
import * as vitesses from "../src/vie/vitesses.js";
import * as seismes from "../src/providers/seismes.js";
import * as vigicrues from "../src/providers/vigicrues.js";
import * as mfStations from "../src/providers/meteofrance-stations.js";
import * as onf from "../src/providers/sentiers.js";
import { bornesCouche, COUCHES, couchePath, type CoucheJson, MAX_GZIP, precisionDe, RESUME_PATH, type Resume, sentiersObjets } from "../src/web/couches.js";

const NOW = new Date("2026-10-31T18:00:00Z");

beforeEach(() => {
  // A layer reads nothing: any fetch fails the test.
  vi.stubGlobal("fetch", vi.fn(async (url: unknown) => { throw new Error(`lu : ${String(url)}`); }));
  // The route takes its time from the clock, the cache from NOW: the same, or a copy's age depends on when the test runs.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** As the Worker serves it, its subrequests counted, the work after the response included. */
async function serve(path: string, store = new MemoryStore()) {
  const { value, settled } = await counted(PAGE_BUDGET, () => handle(new Request(`https://rundata.re${path}`), new Cache(store, () => NOW.getTime())));
  const total = await settled();
  return { r: value, text: await value.text(), used: total.used, reads: total.reads };
}

const FIXES = COUCHES.filter((c) => c.donnees);
const DIRECTES = COUCHES.filter((c) => c.lire);

describe("the layers of /carte", () => {
  it("are the weather, nature, the fixed lists, the places for children one layer for each of their sources", () => {
    expect(COUCHES.map((c) => c.id)).toEqual(["stations", "pluie", "rivieres", "seismes", "sentiers", "defibrillateurs", "bornes", "velo", "velo-osm", "vitesses", "enfants-osm", "enfants-data-es", "enfants-basilic", "marmailles", "canyons", "monuments"]);
    expect(new Set(COUCHES.map((c) => c.id)).size).toBe(COUCHES.length);
    // The walks for families, the canyons, the bike lanes and the speeds are lines, as the closed trails.
    for (const c of FIXES) expect([c.nature, c.forme], c.id).toEqual(["fixe", ["marmailles", "canyons", "velo", "velo-osm", "vitesses"].includes(c.id) ? "traces" : "points"]);
    // Each a file of its own, read from a page's copy or built from the bundle; the radar's rain is /meteo's file.
    for (const c of COUCHES) expect([!!c.donnees, !!c.lire, !!c.fichier].filter(Boolean).length, c.id).toBe(1);
    // With its grid asked after the address, as /meteo asks it (GRILLE): never a file of another grid kept in the browser.
    expect(COUCHES.find((c) => c.id === "pluie")!.fichier).toBe(`/meteo/pluie-radar.json?g=${MARGE}`);
  });

  it("send each fixed one its file, cached, with nothing read", async () => {
    for (const c of FIXES) {
      const { r, text, used, reads } = await serve(couchePath(c.id));
      expect(r.status, c.id).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
      expect(r.headers.get("access-control-allow-origin")).toBe("*");
      expect([used, reads.size], c.id).toEqual([0, 0]);
      const j = JSON.parse(text) as CoucheJson;
      expect([j.id, j.nom, j.nature, j.precision], c.id).toEqual([c.id, c.long, c.nature, c.precision]);
      expect(j.source, c.id).toEqual(c.source);
    }
  });

  it("give every object its nature, its precision and the time of its source", async () => {
    const heures: Record<string, string> = { defibrillateurs: dae.BUILT, bornes: irve.BUILT, "enfants-osm": enfants.BUILT, "enfants-data-es": enfants.BUILT, "enfants-basilic": enfants.BUILT, marmailles: marmailles.LU_LE, canyons: canyons.LU_LE, monuments: monuments.FICHIER_DU, velo: velo.LU_LE, "velo-osm": geovelo.LU_LE, vitesses: vitesses.LU_LE };
    for (const c of FIXES) {
      const j = c.donnees!();
      expect(j.heure, c.id).toBe(heures[c.id]);
      expect(j.heure).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(j.objets.length, c.id).toBeGreaterThan(0);
      for (const o of j.objets) {
        expect([o.nature, o.precision, o.heure], `${c.id} ${o.nom}`).toEqual([j.nature, j.precision, j.heure]);
        expect(o.lon).toBeGreaterThan(55.2);
        expect(o.lon).toBeLessThan(55.9);
        expect(o.lat).toBeGreaterThan(-21.4);
        expect(o.lat).toBeLessThan(-20.8);
        expect(o.nom, c.id).not.toBe("");
      }
    }
  });

  it("hold every object of their list, and one source a file", () => {
    const n = (id: string) => COUCHES.find((c) => c.id === id)!.donnees!().objets.length;
    expect(n("defibrillateurs")).toBe(dae.DAES.length);
    expect(n("enfants-osm") + n("enfants-data-es") + n("enfants-basilic")).toBe(enfants.LIEUX.length);
    expect(COUCHES.find((c) => c.id === "enfants-osm")!.source.licence).toBe("ODbL 1.0");
    // Only OpenStreetMap's places link to OpenStreetMap.
    for (const id of ["enfants-data-es", "enfants-basilic"]) {
      for (const o of COUCHES.find((c) => c.id === id)!.donnees!().objets) expect(o.lien ?? "").not.toContain("openstreetmap.org");
    }
  });

  it("weigh at most 30 Ko compressed each", () => {
    for (const c of FIXES) expect(gzipSync(JSON.stringify(c.donnees!())).length, c.id).toBeLessThan(MAX_GZIP);
  });

  it("leave a path that names no layer to the page not found", async () => {
    for (const p of ["/carte/couche/inconnue.json", "/carte/couche/bornes", "/carte/couche/../bornes.json", "/carte/couche/pluie.json"]) {
      const { r, used } = await serve(p);
      expect(r.status, p).toBe(404);
      expect(used, p).toBeLessThanOrEqual(REGISTRY.find((e) => e.id === "*")!.run.subrequests);
    }
  });

  it("are in the budget's registry: a copy read at most, never a source nor a write", () => {
    const e = REGISTRY.find((x) => x.id === "/carte/couche/*.json")!;
    expect([e.run.subrequests, e.run.kvReads ?? 0, e.run.kvWrites ?? 0, e.run.d1Calls ?? 0]).toEqual([3, 1, 0, 0]);
  });

  it("say when their page has no copy, never an empty layer that reads as « nothing there »", async () => {
    for (const c of DIRECTES) {
      const { r, text, used } = await serve(couchePath(c.id));
      expect([r.status, used], c.id).toEqual([200, 0]);
      expect(r.headers.get("cache-control"), c.id).toBe("public, max-age=120");
      const j = JSON.parse(text) as CoucheJson;
      expect([j.id, j.nom, j.copie], c.id).toEqual([c.id, c.long, "absente"]);
      // The charging stations keep their bundled list, their state said not read.
      expect(j.objets.length, c.id).toBe(c.id === "bornes" ? irve.STATIONS.length : 0);
    }
  });

  it("read their page's last copy, its objects at their time, an old one said with its time", async () => {
    const store = new MemoryStore();
    const old = NOW.getTime() - 3 * 3600_000;
    const q = { id: "q1", time: "2026-10-30T00:12:00.000Z", lon: 55.7137, lat: -21.2443, profondeur_km: -1.2, magnitude: 1.4, type_magnitude: "ml" };
    const gone = { ...q, id: "q0", time: "2026-10-20T00:12:00.000Z" };
    await store.put(seismes.KEY, { value: [q, gone], fetchedAt: old });
    const g = vigicrues.STATIONS[0];
    await store.put("web:crues", { value: { resume: "", stations: [{ station: g.nom, riviere: g.riviere, commune: g.commune, hauteur_m: 1.24, tendance_30_min: "en hausse", heure_mesure: "21:45" }], sources: [] }, fetchedAt: NOW.getTime() - 60_000 });
    const s = irve.STATIONS[3];
    await store.put("web:bornes", { value: { stations: [{ id: s.id, station: s.nom, lon: s.lon, lat: s.lat, libres: 2, total: 4 }] }, fetchedAt: NOW.getTime() - 60_000 });
    const sq = JSON.parse((await serve(couchePath("seismes"), store)).text) as CoucheJson;
    expect([sq.copie, sq.heure]).toEqual(["ancienne", new Date(old).toISOString()]);
    // The last 7 days only, each at its own time, where the OVPF located it.
    expect(sq.objets.map((o) => [o.heure, o.nom, o.infos!.magnitude])).toEqual([[q.time, seismes.SOMMET, 1.4]]);
    const cr = JSON.parse((await serve(couchePath("rivieres"), store)).text) as CoucheJson;
    expect(cr.copie).toBeUndefined();
    expect(cr.objets).toMatchObject([{ nom: g.nom, lon: g.lon, lat: g.lat, nature: "mesure", infos: { hauteur_m: 1.24, tendance: "en hausse", heure_mesure: "21:45" } }]);
    const bo = JSON.parse((await serve(couchePath("bornes"), store)).text) as CoucheJson;
    expect(bo.objets).toMatchObject([{ lien: `/bornes#s-${s.id}`, infos: { libres: 2, total: 4 } }]);
  });

  it("give a station's wind its direction, which the bubble says in words, and none it did not measure", async () => {
    const store = new MemoryStore();
    const at = { source: mfStations.SOURCE.id, lon: 55.65, lat: -21.0, altitude_m: 500, time: "2026-10-31T17:48:00.000Z", stale: false };
    const stations = [{ ...at, nom: "Bellevue", vent: 12, direction: 95 }, { ...at, nom: "Plaine des Palmistes", vent: 4 }];
    await store.put("web:meteo", { value: { stations }, fetchedAt: NOW.getTime() - 60_000 });
    const j = JSON.parse((await serve(couchePath("stations"), store)).text) as CoucheJson;
    expect(j.objets.map((o) => o.infos)).toMatchObject([{ vent: 12, direction: 95 }, { vent: 4 }]);
    expect(j.objets[1].infos).not.toHaveProperty("direction");
  });
});

describe("the figures of /carte's « En direct » band", () => {
  it("are none without their layers' copies, never a count that is not of now", async () => {
    const { r, text, used } = await serve(RESUME_PATH);
    expect([r.status, used]).toEqual([200, 0]);
    expect(r.headers.get("cache-control")).toBe("public, max-age=120");
    expect(Object.keys(JSON.parse(text))).toEqual(["heure"]);
  });

  it("count from the copies the stations that measured rain, the rivers that rise, the trails closed, the earthquakes; an old copy none", async () => {
    const store = new MemoryStore();
    const st = (nom: string, pluie_1h: number, stale = false) => ({ nom, id: nom, lon: 55.5, lat: -21.1, time: "2026-10-31T17:48:00.000Z", source: mfStations.SOURCE.id, altitude_m: 100, pluie_1h, ...(stale && { stale }) });
    await store.put("web:meteo", { value: { stations: [st("a", 0.4), st("b", 0), st("c", 2, true), st("d", 1.2)] }, fetchedAt: NOW.getTime() - 60_000 });
    const [g, h] = vigicrues.STATIONS;
    await store.put("web:crues", { value: { resume: "", stations: [{ station: g.nom, riviere: g.riviere, commune: g.commune, hauteur_m: 1.2, tendance_30_min: "en hausse" }, { station: h.nom, riviere: h.riviere, commune: h.commune, hauteur_m: 0.5, tendance_30_min: "stable" }], sources: [] }, fetchedAt: NOW.getTime() - 60_000 });
    await store.put(onf.KEY, { value: { sentiers: [{ nom: "x", statut: "fermé", points: [[55.5, -21.1], [55.51, -21.11]], longueur_km: 2 }, { nom: "y", statut: "ouvert", points: [[55.5, -21.1]], longueur_km: 1 }], routes: [] }, fetchedAt: NOW.getTime() - 60_000 });
    await store.put(seismes.KEY, { value: [{ id: "q1", time: "2026-10-30T00:12:00.000Z", lon: 55.71, lat: -21.24, profondeur_km: 1, magnitude: 1.4, type_magnitude: "ml" }], fetchedAt: NOW.getTime() - 3 * 3600_000 });
    const { text, used } = await serve(RESUME_PATH, store);
    expect(used).toBeLessThanOrEqual(REGISTRY.find((e) => e.id === "/carte/resume.json")!.run.subrequests);
    const j = JSON.parse(text) as Resume;
    // A station late is not counted; the earthquakes' copy, 3 hours old, gives no figure.
    expect(j.stations).toEqual({ pluie: 2, total: 3, heure: "2026-10-31T17:48:00.000Z" });
    expect([j.rivieres?.hausse, j.rivieres?.total]).toEqual([1, 2]);
    expect(j.sentiers?.fermes).toBe(1);
    expect(j.seismes).toBeUndefined();
  });

  it("leave out a station's empty or unreadable time, never a 500", async () => {
    const store = new MemoryStore();
    const st = (nom: string, time: string) => ({ nom, id: nom, lon: 55.5, lat: -21.1, time, source: mfStations.SOURCE.id, altitude_m: 100, pluie_1h: 0.2 });
    await store.put("web:meteo", { value: { stations: [st("a", ""), st("b", "pas une heure"), st("c", "2026-10-31T17:42:00.000Z")] }, fetchedAt: NOW.getTime() - 60_000 });
    const { r, text } = await serve(RESUME_PATH, store);
    expect(r.status).toBe(200);
    expect((JSON.parse(text) as Resume).stations?.heure).toBe("2026-10-31T17:42:00.000Z");
    await store.put("web:meteo", { value: { stations: [st("a", ""), st("b", "pas une heure")] }, fetchedAt: NOW.getTime() - 60_000 });
    const sans = await serve(RESUME_PATH, store);
    expect(sans.r.status).toBe(200);
    expect(Number.isFinite(Date.parse((JSON.parse(sans.text) as Resume).stations!.heure))).toBe(true);
  });

  it("give a closed trail its length only when the ONF's map has one, never « 0 km »", () => {
    const ferme = (nom: string, longueur_km: number): onf.Sentier => ({ nom, statut: "fermé", cause: "Sentier dégradé", longueur_km, points: [[55.5, -21.1], [55.51, -21.11]] });
    const objets = sentiersObjets({ sentiers: [ferme("Sans longueur", 0), ferme("Avec longueur", 2.4)], routes: [] }, NOW.toISOString());
    expect(objets.map((o) => [o.nom, o.infos])).toEqual([
      ["Sans longueur", { cause: "Sentier dégradé" }],
      ["Avec longueur", { cause: "Sentier dégradé", longueur_km: 2.4 }],
    ]);
  });

  it("gives a point given with few decimals the precision it has", () => {
    // EZDrive, Saint-Louis: 0.9 km from its address, said « à quelques mètres près » before.
    expect(precisionDe(55.39, -21.29)).toBe("commune");
    expect(precisionDe(55.446, -21.321)).toBe("lieu");
    expect(precisionDe(55.39855, -21.29014)).toBe("adresse");
    // Both coordinates are asked: one may end on a zero by chance (Freshmile, Saint-Pierre, given to 4 decimals; a
    // point to 5 decimals on 55.45000).
    expect(precisionDe(55.446, -21.3213)).toBe("adresse");
    expect(precisionDe(55.45, -21.29014)).toBe("adresse");
    const ez = irve.STATIONS.find((s) => s.adresse.startsWith("2 Rue Benoite Boulard"))!;
    expect(precisionDe(ez.lon, ez.lat)).toBe("commune");
    // The layer the map reads gives each station its own precision: this one the commune, another its address.
    const objets = bornesCouche(irve.STATIONS, NOW.toISOString()).objets;
    expect(objets.find((o) => o.infos?.adresse === ez.adresse)!.precision).toBe("commune");
    expect(objets.some((o) => o.precision === "adresse")).toBe(true);
  });
});
