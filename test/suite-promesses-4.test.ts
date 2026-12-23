import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as airMesures from "../src/providers/air-mesures.js";
import { parse as parseAtmo } from "../src/providers/atmo.js";
import { qualiteAir } from "../src/tools/air.js";
import { temperatureMer, SATELLITES } from "../src/tools/mer.js";
import { restrictionsEau } from "../src/tools/secheresse.js";
import { parseAscii } from "./sst.js";
import { bases, dansLeWorker, horsWorker } from "./contexte.js";

// What restrictions_eau, qualite_air and temperature_mer promise the person on paths no test ran yet: a commune whose
// wells and rivers are restricted and not its tap water, a place with no station of Atmo Réunion known in the copy,
// the sea's past unavailable or without a buoy near. The recordings already in test/fixtures.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  horsWorker();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("restrictions_eau: the wells and rivers restricted, the tap water not", () => {
  // VigiEau on 24/10/2026, serving an order later than the one written by hand: its own levels are given.
  const raw = JSON.parse(String(fixture("vigieau/zones_974.json")));
  const later = (zones: Record<string, any>[]) => zones.map((z) => ({ ...z, arrete: z.arrete && { ...z.arrete, dateDebutValidite: "2026-12-05T00:00:00.000Z" } }));
  const served = (zones: Record<string, any>[]) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(zones), { headers: { "content-type": "application/json" } }));

  it("says no restriction on the tap water, then the wells' and rivers' levels and rules", async () => {
    // Saint-Leu (97413) without its tap water zone.
    served(later(raw).filter((z) => !(z.code === "04_974_13" && z.type === "AEP")));
    const b = body(await restrictionsEau(new Cache(new MemoryStore()), "Saint-Leu"));
    expect(b.resume).toMatch(/^Restrictions d'eau à Saint-Leu : pas de restriction sur l'eau du robinet\u00a0; vigilance pour les /);
    expect(b.niveaux.eau_du_robinet).toBeUndefined();
    expect(b.restrictions_eau_du_robinet).toBeUndefined();
    expect(Object.keys(b.restrictions_puits_forages_rivieres).sort()).toEqual(["nappes souterraines", "rivières et sources"]);
  });
});

describe("qualite_air: no station of Atmo Réunion known in the copy", () => {
  const NOW = new Date("2026-10-29T06:00:00Z");
  const atmo = parseAtmo(JSON.parse(String(fixture("atmo_974.json")).replaceAll("2026-10-22", "2026-10-28").replaceAll("2026-10-23", "2026-10-29")));
  function cache() {
    const store = new MemoryStore();
    void store.put("atmo:974", { value: atmo, fetchedAt: NOW.getTime() });
    return new Cache(store, () => NOW.getTime());
  }

  it("gives the day's index with no measure at a station, never one taken from an unknown station", async () => {
    // A measure of a station the code does not place: no commune, no distance to say.
    const copie: airMesures.Copie = {
      lu: "2026-10-29T05:40:00Z",
      derniere_heure: "2026-10-29T08:00:00+04:00",
      mesures: [{ station: "FR38999", nom_fichier: "INCONNUE", type: "fond", polluant: "O3", debut: "2026-10-29T07:00:00+04:00", fin: "2026-10-29T08:00:00+04:00", valeur: 30, unite: "µg-m3" }],
    };
    dansLeWorker({ [airMesures.KV_KEY]: () => copie });
    const b = body(await qualiteAir(cache(), "Cilaos", NOW));
    expect(b.resume).toMatch(/^Qualité de l'air prévue aujourd'hui à Cilaos/);
    expect(b).not.toHaveProperty("mesures_aux_stations");
    expect(b.sources.map((s: { source: string }) => s.source)).not.toContain(airMesures.SOURCE.nom);
  });
});

describe("temperature_mer: the sea's past asked for", () => {
  // NOAA's grid of 06/11/2026 read on the 8th, as test/suite-promesses-2.test.ts keeps it: Saint-Pierre measured.
  const now = new Date("2026-11-08T20:30:00Z");
  async function asked() {
    const store = new MemoryStore();
    await store.put(SATELLITES, { value: [{ source: "acspo", jours: [parseAscii(String(fixture("acspo.ascii")), "2026-11-06")], lu: now.getTime() }], fetchedAt: now.getTime() });
    return body(await temperatureMer(new Cache(store, () => now.getTime()), "Saint-Pierre", now, true, { historique: true }));
  }
  beforeEach(() => vi.stubGlobal("fetch", async () => { throw new Error("offline"); }));
  afterEach(() => bases({ climat: undefined }));

  it("says it unavailable, with its page, and still gives the day's measure", async () => {
    bases({ climat: { all: async () => { throw new Error("base injoignable"); } } as never });
    const r = await asked();
    expect(r.historique).toEqual({ etat: "Historique de la mer momentanément indisponible.", page: "https://rundata.re/mer/historique" });
    expect(r.erreur).toBeUndefined();
    expect(r.resume).toMatch(/^Eau de mer près de Saint-Pierre/);
    expect(JSON.stringify(r.sources)).not.toMatch(/Candhis \(Cerema\), archive|CoralTemp/);
  });

  it("says no buoy measured near the place, the satellite's series alone", async () => {
    // The satellite off Saint-Gilles from 2003, a buoy at Rivière des Galets in 1997 only: more than 25 km from Saint-Pierre.
    const SCHEMA = readFileSync(new URL("../scripts/mer.sql", import.meta.url), "utf8");
    const db = new DatabaseSync(":memory:");
    db.exec(SCHEMA);
    const ins = db.prepare("INSERT INTO mer_jour VALUES (?, ?, ?, ?)");
    for (let y = 2003; y <= 2025; y++) ins.run("crw", "saint-gilles", y, JSON.stringify({ sst: Array.from({ length: 366 }, () => 26), ecart: Array.from({ length: 366 }, () => 0.5) }));
    ins.run("candhis", "97403", 1997, JSON.stringify({ hs_moy: Array(365).fill(1), hs_max: Array(365).fill(1.5), hmax: Array(365).fill(2), per_moy: Array(365).fill(8), n: Array(365).fill(48) }));
    const pt = db.prepare("INSERT INTO mer_points VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    pt.run("crw", "saint-gilles", "Saint-Gilles", -21.075, 55.225, 2003, 2025, "sst,ecart", "NOAA Coral Reef Watch, CoralTemp (domaine public)");
    pt.run("candhis", "97403", "Rivière des Galets", -20.94572, 55.27732, 1997, 1997, "hs_moy,hs_max,hmax,per_moy,n", "Candhis (Cerema), campagne 97403");
    bases({ climat: { all: async <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as (string | number)[])) as T[] } as never });
    const r = await asked();
    expect(r.historique.bouees).toEqual([]);
    expect(r.historique.bouees_absentes).toBe("Aucune bouée Candhis n'a mesuré à moins de 25 km de ce lieu.");
    expect(r.historique.satellite).toHaveLength(1);
    expect(r.historique.satellite[0]).toMatchObject({ au_large_de: "Saint-Gilles" });
  });
});
