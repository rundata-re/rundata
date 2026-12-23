import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { resolvePlace } from "../src/places/resolve.js";
import * as openmeteo from "../src/providers/openmeteo.js";
import * as uvm from "../src/providers/uv-mesure.js";
import { previsionMeteo, previsionMeteoOutil } from "../src/tools/prevision.js";
import { meteoActuelle } from "../src/tools/meteo.js";
import { createServer } from "../src/server.js";
import { placePage } from "../src/web/lieu-page.js";
import { pageOf } from "../src/web/places.js";
import type { PlaceData } from "../src/web/data.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// The UV index measured at Moufia, from ENERGY-Lab's radiometer (SolarDB), under its agreement of 23/11/2026.
const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const NOW = new Date("2026-11-23T08:20:00Z"); // 12:20 in La Réunion
const SECRET = "jeton-de-test-0123";

/** SolarDB's minutes, `mv` each, the last at `fin`. */
const minutes = (fin: Date, n: number, mv: number) => {
  const dates = Array.from({ length: n }, (_, i) => new Date(fin.getTime() - (n - 1 - i) * 60_000).toISOString().replace(".000Z", "Z"));
  return { code: 200, message: "Success", data: { urmoufia: { UIO_pz04_Avg: { dates, values: dates.map(() => mv) } } } };
};
const OMI = [
  "20261118T104512123Z   9818.448   2026  322   38712  118880  20  -21.05   55.70   30.2   44.1   279.50   3.1  1013.25  643.29  0.10  20.1",
  "20261119T111705918Z   9819.470207  2026  323      40625  118895    20  -21.19   54.59   93.5    44.40   273.69      3.21   1013.25    643.29      0.545     36.2",
  "20261119T094000000Z   9819.400000  2026  323      35000  118894    20  -20.95   55.45   12.0    40.00   276.40      3.21   1013.25    643.29      0.100     20.0",
].join("\n");

function sources(opts: { login?: number; data?: object; omi?: string | number } = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(u), headers });
    const url = String(u);
    if (url.includes("/api/v1/login")) {
      return opts.login ? new Response("", { status: opts.login }) : new Response("{}", { headers: { "set-cookie": "solardb=SESSION42; Path=/; Max-Age=43200" } });
    }
    if (url.includes("/api/v1/data/json/urmoufia/UIO_pz04_Avg")) return new Response(JSON.stringify(opts.data ?? minutes(new Date("2026-11-23T08:17:00Z"), 18, 1250)));
    if (new URL(url).hostname === "avdc.gsfc.nasa.gov") return typeof opts.omi === "number" ? new Response("", { status: opts.omi }) : new Response(opts.omi ?? OMI, { status: 206 });
    throw new Error(`unexpected ${url}`);
  });
  return calls;
}

afterEach(() => {
  horsWorker();
  vi.unstubAllGlobals();
});

describe("the index from the radiometer's voltage", () => {
  it("is the certificate's, ozone and angle corrected: the values of the trial's script (uvi.py), to 0.01", () => {
    for (const [mv, t, o3, b] of [
      [1256, "2026-11-05T08:00:00Z", 280.81, 13.0748],
      [343, "2026-11-05T04:00:00Z", 280.81, 2.6244],
      [957, "2026-11-05T06:00:00Z", 250, 9.7969],
      [800, "2026-06-21T08:00:00Z", 253.7, 7.3387],
    ] as const) expect(uvm.indice(mv, new Date(t), o3)).toBeCloseTo(b, 2);
    expect(uvm.sza(new Date("2026-11-05T08:00:00Z"))).toBeCloseTo(5.2007, 2);
    expect(uvm.fn(40, 300)).toBe(1);
    expect(uvm.indice(-0.3, NOW, 280)).toBe(0);
  });

  it("takes the last overpass's column nearest the island, and the mean of the last 10 minutes, 8 of them at least", () => {
    expect(uvm.parseOzone(OMI)).toEqual({ jour: "2026-11-19", du: 276.4 });
    expect(uvm.parseOzone("Datetime MJD2000\nrien")).toBeUndefined();
    const m = uvm.dernieres10(minutes(new Date("2026-11-23T08:17:00Z"), 18, 1000))!;
    expect(m).toEqual({ t: Date.parse("2026-11-23T08:17:00Z"), mv: 1000 });
    expect(uvm.dernieres10(minutes(new Date("2026-11-23T08:17:00Z"), 7, 1000))).toBeUndefined();
  });

  it("reads every 10 minutes while the sun is up at Moufia, never at night", () => {
    expect(uvm.refreshDue(new Date("2026-11-23T08:02:00Z"))).toBe(true);
    expect(uvm.refreshDue(new Date("2026-11-23T08:07:00Z"))).toBe(false);
    expect(uvm.refreshDue(new Date("2026-11-23T18:02:00Z"))).toBe(false);
  });
});

describe("the scheduled read", () => {
  it("asks nothing, keeps nothing, without the token", async () => {
    const calls = sources();
    const write = vi.fn();
    expect(await uvm.refresh(null, write, NOW)).toBe("sans jeton");
    expect(calls).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });

  it("logs in, reads the last 20 minutes with the session, the ozone's 4 last kB once a day, and keeps the index and the day's highest", async () => {
    dansLeWorker({}, { solardb: SECRET });
    const calls = sources();
    let kept: uvm.Etat | undefined;
    const said = await uvm.refresh(null, async (e) => void (kept = e), NOW);
    expect(said).toMatch(/^indice 13\.\d à 08:17 UTC, ozone 276.4 DU \(2026-11-19\)$/);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/pub/data/satellite/Aura/OMI/V03/L2OVP/OMTO3/aura_omi_l2ovp_omto3_col4_v8.5_la.reunion_436.txt", "/api/v1/login", "/api/v1/data/json/urmoufia/UIO_pz04_Avg"]);
    expect(calls[0].headers.Range).toBe("bytes=-4000");
    expect(calls[2].headers.Cookie).toBe("solardb=SESSION42");
    expect(new URL(calls[2].url).searchParams.get("start")).toBe("-20m");
    expect(kept!.mesure).toEqual({ t: Date.parse("2026-11-23T08:17:00Z"), uv: kept!.max!.uv });
    expect(kept!.max!.jour).toBe("2026-11-23");
    // Ten minutes later: OMI not asked again, a lower index leaves the day's highest.
    const later = sources({ data: minutes(new Date("2026-11-23T08:27:00Z"), 18, 900) });
    await uvm.refresh(kept!, async (e) => void (kept = e), new Date("2026-11-23T08:30:00Z"));
    expect(later.some((c) => c.url.includes("avdc"))).toBe(false);
    expect(kept!.mesure!.uv).toBeLessThan(kept!.max!.uv);
  });

  it("uses the month's mean when OMI does not answer", async () => {
    dansLeWorker({}, { solardb: SECRET });
    sources({ omi: 503 });
    expect(await uvm.refresh(null, async () => {}, NOW)).toContain("ozone 283.2 DU (moyenne du mois)");
  });

  it("keeps a failure with its time, and never the token in what it keeps or throws", async () => {
    dansLeWorker({}, { solardb: SECRET });
    sources({ login: 401 });
    let kept: uvm.Etat | undefined;
    const err = await uvm.refresh(null, async (e) => void (kept = e), NOW).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(kept!.echec!.at).toBe(NOW.getTime());
    expect(JSON.stringify(kept)).not.toContain(SECRET);
    expect(String((err as Error).message)).not.toContain(SECRET);
  });
});

describe("what a page and an answer say", () => {
  const etat = (e: Partial<uvm.Etat>): uvm.Etat => ({ essai: NOW.getTime(), lu: NOW.getTime(), ...e });
  const at = (iso: string) => Date.parse(iso);

  it("the measurement of now with its time, station and distance, the day's highest, the error possible and ENERGY-Lab's citation", () => {
    const b = uvm.bloc(etat({ mesure: { t: at("2026-11-23T08:17:00Z"), uv: 12.6 }, max: { t: at("2026-11-23T07:57:00Z"), uv: 13.4, jour: "2026-11-23" } }), 3.6, NOW)!;
    expect(b.resume).toBe(`Indice UV MESURÉ au Moufia (Saint-Denis), à 4 km : 13 (extrême) à 12:17, moyenne des 10 minutes précédentes. Le plus haut aujourd'hui : 13 (extrême) à 11:57. ${uvm.PORTEE}`);
    expect(b).toMatchObject({ nature: "mesure", indice: "13 (extrême)", mesure_a: "12:17", distance_km: 3.6 });
    expect(b.incertitude).toContain("Erreur possible\u00a0: jusqu'à 15\u00a0% (estimation provisoire)");
    expect(b.incertitude).toContain("certificat d'étalonnage de 2022, le dernier connu");
    expect(b.incertitude).toContain("C'est une mesure, pas la prévision CAMS.");
    // The data set's title and DOI not given yet: left out, never invented nor shown empty.
    expect(b.citation).toBe("ENERGY-Lab, Université de La Réunion, SolarDB (https://solardb.univ-reunion.fr/), licence CC BY 4.0.");
    expect(b.citation).not.toMatch(/\[|\]|DOI|undefined/);
    Object.assign(uvm.JEU_DE_DONNEES, { titre: "Titre du jeu", doi: "10.1234/x" });
    try {
      expect(uvm.bloc(etat({ mesure: { t: at("2026-11-23T08:17:00Z"), uv: 12.6 } }), 3.6, NOW)!.citation).toBe("ENERGY-Lab. (2026). Titre du jeu [Data set]. https://doi.org/10.1234/x.");
    } finally {
      Object.assign(uvm.JEU_DE_DONNEES, { titre: undefined, doi: undefined });
    }
  });

  it("a failed read with its time; the day's highest once the measurement is old; nothing at night before the day's first", () => {
    const old = etat({ lu: at("2026-11-23T06:00:00Z"), mesure: { t: at("2026-11-23T05:57:00Z"), uv: 6 }, max: { t: at("2026-11-23T05:57:00Z"), uv: 6, jour: "2026-11-23" }, echec: { at: at("2026-11-23T08:12:00Z"), message: "HTTP 503" } });
    const b = uvm.bloc(old, 2, NOW)!;
    expect(b.indice).toBeUndefined();
    expect(b.resume).toBe(`Indice UV MESURÉ au Moufia (Saint-Denis), à 2 km : pas de mesure depuis 09:57. Le plus haut aujourd'hui : 6 (élevé) à 09:57. La lecture de SolarDB a échoué à 12:12. ${uvm.PORTEE}`);
    expect(b.lecture_en_echec_a).toBe("12:12");
    const yesterday = etat({ mesure: { t: at("2026-11-22T14:00:00Z"), uv: 0.2 }, max: { t: at("2026-11-22T08:00:00Z"), uv: 13, jour: "2026-11-22" } });
    expect(uvm.bloc(yesterday, 2, new Date("2026-11-23T01:30:00Z"))).toBeUndefined();
    expect(uvm.bloc(null, 2, NOW)).toBeUndefined();
  });
});

describe("prevision_meteo and the place's page", () => {
  const state: uvm.Etat = { essai: NOW.getTime(), lu: NOW.getTime(), mesure: { t: Date.parse("2026-11-23T08:17:00Z"), uv: 12.6 }, max: { t: Date.parse("2026-11-23T08:17:00Z"), uv: 12.6, jour: "2026-11-23" } };
  async function cache() {
    const store = new MemoryStore();
    const at = NOW.getTime();
    for (const p of ["Saint-Denis", "Cilaos"]) await store.put(openmeteo.cacheKey(resolvePlace(p)!.lieu), { value: fixture("openmeteo_cilaos.json"), fetchedAt: at });
    await store.put("openmeteo:meta", { value: fixture("openmeteo_meta.json"), fetchedAt: at });
    return new Cache(store, () => at);
  }
  beforeEach(() =>
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests");
    }),
  );

  it("say the same measurement near Moufia, with its source, and nothing of it farther away", async () => {
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    const sd = body(await previsionMeteo(await cache(), "Saint-Denis", undefined, NOW));
    expect(sd.indice_uv_mesure.resume).toMatch(/^Indice UV MESURÉ au Moufia \(Saint-Denis\), à \d+ km : 13 \(extrême\) à 12:17/);
    expect(sd.resume).toContain(sd.indice_uv_mesure.resume);
    // The error possible said once, in the block, never copied into the warnings (the answer's size).
    expect(sd.indice_uv_mesure.incertitude).toBe(uvm.INCERTITUDE);
    expect(sd.avertissements.join(" ")).not.toContain(uvm.INCERTITUDE);
    expect(sd.sources.map((s: { source: string }) => s.source)).toContain(uvm.SOURCE.nom);
    const html = placePage("https://rundata.re", pageOf("saint-denis")!, { value: { prevision: sd } as PlaceData, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<h2 id="h-uv">L'indice UV mesuré au Moufia</h2><span class="badge m">Mesure</span>`);
    // « mesuré » in small letters on the page, its label saying it is a measurement; else the tool's words.
    expect(html).toContain(sd.indice_uv_mesure.resume.replace(uvm.PORTEE, "").trim().replace("UV MESURÉ", "UV mesuré").replaceAll("'", "&#39;"));
    expect(html).not.toContain("UV MESURÉ");
    expect(html).toContain('<a href="https://solardb.univ-reunion.fr/" rel="noopener">');
    const far = body(await previsionMeteo(await cache(), "Cilaos", undefined, NOW));
    expect(far.indice_uv_mesure).toBeUndefined();
    expect(JSON.stringify(far)).not.toContain("MESURÉ au Moufia");
  });

  it("name the measurement in prevision_meteo's description only once the token is set", () => {
    const description = () => (createServer(new Cache(new MemoryStore())) as unknown as { _registeredTools: Record<string, { description?: string }> })._registeredTools.prevision_meteo.description ?? "";
    expect(description()).not.toContain("MESURÉ au Moufia");
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    expect(description()).toContain("donne aussi l'indice UV MESURÉ au Moufia (bloc indice_uv_mesure), avec son heure et son erreur possible");
    expect(description()).toMatch(/le dire comme une mesure, distincte de la prévision\./);
  });

  it("stay silent without the token: no block, no source, no error said", async () => {
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: undefined });
    const sd = body(await previsionMeteo(await cache(), "Saint-Denis", undefined, NOW));
    expect(sd.indice_uv_mesure).toBeUndefined();
    expect(JSON.stringify(sd)).not.toMatch(/Moufia|SolarDB|ENERGY-Lab/);
    const html = placePage("https://rundata.re", pageOf("saint-denis")!, { value: { prevision: sd } as PlaceData, fetchedAt: NOW, stale: false }, NOW);
    expect(html).not.toMatch(/h-uv|SolarDB|ENERGY-Lab/);
  });
});

describe("the measurement's scope, and CAMS's forecast for the place beside it", () => {
  const state: uvm.Etat = { essai: NOW.getTime(), lu: NOW.getTime(), mesure: { t: Date.parse("2026-11-23T08:17:00Z"), uv: 1 } };
  const SD = resolvePlace("Saint-Denis")!.lieu;
  async function cache() {
    const store = new MemoryStore();
    const at = NOW.getTime();
    await store.put(openmeteo.cacheKey(SD), { value: fixture("openmeteo_cilaos.json"), fetchedAt: at });
    await store.put("openmeteo:meta", { value: fixture("openmeteo_meta.json"), fetchedAt: at });
    // CAMS over Saint-Denis: 9 for the hour under way, 12\u00a0h in La Réunion.
    await store.put("uv:ile", { value: [{ lat: SD.lat, lon: SD.lon, max: { "2026-11-23": 11 }, heures: { "2026-11-23T12": 9 } }], fetchedAt: at });
    return new Cache(store, () => at);
  }
  beforeEach(() =>
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests");
    }),
  );

  it("says the measurement one point under its own sky, never the island's", () => {
    const b = uvm.bloc(state, 3, NOW)!;
    expect(b.portee).toBe(uvm.PORTEE);
    expect(b.resume.endsWith(uvm.PORTEE)).toBe(true);
    expect(uvm.PORTEE).toContain("Mesure en un seul point, au Moufia (Saint-Denis)");
    expect(uvm.PORTEE).toContain("ni pour toute l'île");
    const p = uvm.avecPrevision(b, { nature: "prevision", lieu: "Saint-Denis", heure: "12\u00a0h", valeur: "9 (très élevé)", source: "Copernicus CAMS" });
    expect(p.prevision_lieu).toMatchObject({ nature: "prevision", lieu: "Saint-Denis", valeur: "9 (très élevé)" });
    expect(p.resume).toBe(`${b.resume} PRÉVISION Copernicus CAMS pour Saint-Denis à 12\u00a0h\u00a0: 9 (très élevé).`);
    expect(uvm.avecPrevision(b, undefined)).toBe(b);
  });

  it("prevision_meteo and the place's page give CAMS's forecast for the place beside the measurement", async () => {
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    const sd = body(await previsionMeteo(await cache(), "Saint-Denis", undefined, NOW));
    expect(sd.indice_uv_mesure.portee).toBe(uvm.PORTEE);
    expect(sd.indice_uv_mesure.prevision_lieu).toMatchObject({ nature: "prevision", lieu: "Saint-Denis", heure: "12\u00a0h", valeur: "9 (très élevé)" });
    expect(sd.indice_uv_mesure.resume).toContain("à 12\u00a0h\u00a0: 9 (très élevé).");
    const html = placePage("https://rundata.re", pageOf("saint-denis")!, { value: { prevision: sd } as PlaceData, fetchedAt: NOW, stale: false }, NOW);
    // Three paragraphs: the measurement alone, its scope, CAMS's forecast under its own badge.
    const mesure = sd.indice_uv_mesure.resume.slice(0, sd.indice_uv_mesure.resume.indexOf(uvm.PORTEE)).trim().replace("UV MESURÉ", "UV mesuré").replaceAll("'", "&#39;");
    expect(html).toContain(`<p>${mesure}</p><p>${uvm.PORTEE.replaceAll("'", "&#39;")}</p><p><span class="badge p">Prévision</span> Copernicus CAMS pour Saint-Denis à 12\u00a0h\u00a0: 9 (très élevé).</p>`);
    expect(html).not.toContain("PRÉVISION");
  });

  it("prevision_meteo's tool says the block once, as meteo_actuelle; the place's copy keeps it whole for the page", async () => {
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    const entier = body(await previsionMeteo(await cache(), "Saint-Denis", undefined, NOW));
    const outil = body(await previsionMeteoOutil(await cache(), "Saint-Denis", undefined, NOW));
    for (const k of ["resume", "prevision_lieu", "citation", "lien"]) {
      expect(entier.indice_uv_mesure).toHaveProperty(k);
      expect(outil.indice_uv_mesure).not.toHaveProperty(k);
    }
    // What it leaves is said elsewhere in the answer: the measurement and CAMS's forecast in `resume`, the citation in `sources`.
    expect(outil.resume).toContain(entier.indice_uv_mesure.resume);
    expect(outil.resume).toContain("PRÉVISION Copernicus CAMS pour Saint-Denis à 12\u00a0h\u00a0: 9 (très élevé).");
    expect(JSON.stringify(outil.sources)).toContain(entier.indice_uv_mesure.citation);
    expect(outil.indice_uv_mesure).toMatchObject({ nature: "mesure", mesure_a: "12:17", portee: uvm.PORTEE, incertitude: uvm.INCERTITUDE });
    expect({ ...outil, indice_uv_mesure: undefined }).toEqual({ ...entier, indice_uv_mesure: undefined });
    const octets = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
    expect(octets(entier) - octets(outil)).toBeGreaterThan(500);
    const far = await previsionMeteoOutil(await cache(), "Cilaos", undefined, NOW);
    expect(far).toEqual(await previsionMeteo(await cache(), "Cilaos", undefined, NOW));
  });

  it("meteo_actuelle gives the measurement now, with its scope and CAMS's forecast for the place, said once", async () => {
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    const a = body(await meteoActuelle(await cache(), "Saint-Denis", NOW));
    expect(a.indice_uv_mesure).toMatchObject({ nature: "mesure", indice: "1 (faible)", mesure_a: "12:17" });
    expect(a.indice_uv_mesure.incertitude).toBe(uvm.INCERTITUDE);
    expect(a.indice_uv_prevu).toMatchObject({ nature: "prevision", valeur: "9 (très élevé)" });
    // Said once: the summary in `resume`, the forecast in `indice_uv_prevu`, the citation in `sources`.
    expect(a.resume).toMatch(/Indice UV MESURÉ au Moufia \(Saint-Denis\), à \d+\s*km\s*:\s*1\s*\(faible\)\s*à\s*12:17/);
    expect(a.resume).toContain(`${uvm.PORTEE} PRÉVISION Copernicus CAMS pour Saint-Denis à 12\u00a0h\u00a0: 9 (très élevé).`);
    // Its reach too, said word for word in `resume` (above).
    for (const k of ["resume", "prevision_lieu", "citation", "lien", "portee"]) expect(a.indice_uv_mesure).not.toHaveProperty(k);
    expect(a.sources).toContainEqual(expect.objectContaining({ source: uvm.SOURCE.nom, attribution: uvm.citation(2026) }));
    expect(a.resume).not.toContain("aucune de ces stations ne le mesure");
    expect(a.sources.map((s: { source: string }) => s.source)).toContain(uvm.SOURCE.nom);
    // Far from Moufia: CAMS's forecast alone, as before.
    const far = body(await meteoActuelle(await cache(), "Cilaos", NOW));
    expect(far.indice_uv_mesure).toBeUndefined();
  });

  it("is named in meteo_actuelle's description once the token is set", () => {
    const description = () => (createServer(new Cache(new MemoryStore())) as unknown as { _registeredTools: Record<string, { description?: string }> })._registeredTools.meteo_actuelle.description ?? "";
    expect(description()).not.toContain("MESURÉ au Moufia");
    dansLeWorker({ [uvm.KEY]: async () => state }, { solardb: SECRET });
    expect(description()).toContain("l'indice UV MESURÉ au Moufia (indice_uv_mesure), mesure en un seul point, avec la prévision CAMS du lieu");
  });
});

describe("the highest of each hour, kept for the days gone", () => {
  const T = (iso: string) => Date.parse(iso);
  it("keeps each local hour's highest, the series' first day, and the last 31 days only, failures included", async () => {
    dansLeWorker({}, { solardb: SECRET });
    sources();
    const before: uvm.Etat = { essai: 1, heures: { "2026-10-01": Array(24).fill(null), "2026-10-24": [...Array(12).fill(null), 9.1, ...Array(11).fill(null)] }, debut: "2026-10-01" };
    let kept: uvm.Etat | undefined;
    await uvm.refresh(before, async (e) => void (kept = e), NOW);
    // 08:17 UTC is 12:17 in La Réunion: the hour from 12:00 to 12:59. A day of 31 back (24/10) stays, 01/10 goes.
    expect(Object.keys(kept!.heures!)).toEqual(["2026-10-24", "2026-11-23"]);
    expect(kept!.heures!["2026-11-23"]).toHaveLength(24);
    expect(kept!.heures!["2026-11-23"][12]).toBe(kept!.mesure!.uv);
    expect(kept!.heures!["2026-11-23"].filter((v) => v != null)).toHaveLength(1);
    expect(kept!.debut).toBe("2026-10-01");
    // Ten minutes later, lower: the hour keeps its highest. A failure keeps the hours as they were.
    sources({ data: minutes(new Date("2026-11-23T08:27:00Z"), 18, 900) });
    const high = kept!.heures!["2026-11-23"][12];
    await uvm.refresh(kept!, async (e) => void (kept = e), new Date("2026-11-23T08:30:00Z"));
    expect(kept!.heures!["2026-11-23"][12]).toBe(high);
    sources({ login: 401 });
    const avant = kept!.heures;
    await uvm.refresh(kept!, async (e) => void (kept = e), new Date("2026-11-23T08:40:00Z")).catch(() => undefined);
    expect(kept!.heures).toEqual(avant);
    expect(kept!.echec).toBeDefined();
  });

  it("starts the series on the first day measured, never earlier", async () => {
    dansLeWorker({}, { solardb: SECRET });
    sources();
    let kept: uvm.Etat | undefined;
    await uvm.refresh(null, async (e) => void (kept = e), NOW);
    expect(kept!.debut).toBe("2026-11-23");
    expect(uvm.garderHeure(undefined, { t: T("2026-11-23T02:05:00Z"), uv: 2.4 }, NOW.getTime())["2026-11-23"][6]).toBe(2.4);
  });

  const row = (vals: Record<number, number>) => Array.from({ length: 24 }, (_, h) => vals[h] ?? null);
  const etat: uvm.Etat = {
    essai: NOW.getTime(),
    lu: NOW.getTime(),
    debut: "2026-11-19",
    heures: { "2026-11-19": row({ 9: 4.2, 12: 11.4, 13: 10.2 }), "2026-11-20": row({ 11: 12.6, 12: 12.4 }), "2026-11-22": row({}), "2026-11-23": row({ 12: 13.9 }) },
  };
  const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2026-11-${String(from + i).padStart(2, "0")}`);

  it("gives each day gone its highest and its hours, says when the series starts, and leaves today out", () => {
    const r = uvm.passe(etat, 3.2, days(16, 23), NOW)!;
    expect(r.phrase).toBe("Indice UV MESURÉ au Moufia (Saint-Denis), à 3 km : jusqu'à 13 (extrême) le 20/11/2026, entre 11 h et 12 h. Mesures gardées depuis le 19/11/2026 seulement : rien avant.");
    expect(r.bloc).toEqual({
      nature: "mesure",
      station: "Moufia (Saint-Denis)",
      distance_km: 3.2,
      debut_de_la_serie: "19/11/2026",
      jours: [
        { jour: "19/11/2026", indice_uv_max: "11 (extrême)", heure_du_max: "entre 12 h et 13 h", heures: { "10 h": 4.2, "13 h": 11.4, "14 h": 10.2 } },
        { jour: "20/11/2026", indice_uv_max: "13 (extrême)", heure_du_max: "entre 11 h et 12 h", heures: { "12 h": 12.6, "13 h": 12.4 } },
      ],
      jours_sans_mesure: ["21/11/2026", "22/11/2026"],
      a_savoir: "Le plus haut indice de chaque heure (moyenne de 10 minutes), gardé par rundata.re depuis le 19/11/2026, jour où il a commencé à le garder : aucune mesure avant ce jour. Seuls les 31 derniers jours sont gardés.",
      definition: "Heure de La Réunion. La valeur de « 12 h » est le plus haut indice mesuré entre 11 h et 12 h.",
      portee: uvm.PORTEE,
      incertitude: uvm.INCERTITUDE,
      citation: uvm.citation(2026),
      lien: uvm.lienCite(),
    });
  });

  it("never fills the days before the series, says one day alone without « jusqu'à », and nothing without a series", () => {
    // Days all before the series: no phrase, the block alone says why.
    const old = uvm.passe(etat, 3.2, days(10, 12), NOW)!;
    expect(old.bloc.jours).toEqual([]);
    expect(old.phrase).toBe("");
    expect(old.bloc.debut_de_la_serie).toBe("19/11/2026");
    expect(old.bloc.a_savoir).toMatch(/aucune mesure avant ce jour\. Seuls les 31 derniers jours sont gardés\.$/);
    // Across the start: the phrase and its note.
    expect(uvm.passe(etat, 3.2, days(17, 19), NOW)!.phrase).toBe("Indice UV MESURÉ au Moufia (Saint-Denis), à 3 km : 11 (extrême) le 19/11/2026, entre 12 h et 13 h. Mesures gardées depuis le 19/11/2026 seulement : rien avant.");
    expect(uvm.passe(etat, 3.2, ["2026-11-19"], NOW)!.phrase).toBe("Indice UV MESURÉ au Moufia (Saint-Denis), à 3 km : 11 (extrême) le 19/11/2026, entre 12 h et 13 h.");
    expect(uvm.passe(etat, 3.2, ["2026-11-23"], NOW)).toBeUndefined();
    expect(uvm.passe({ essai: 1 }, 3.2, days(16, 22), NOW)).toBeUndefined();
    // Past the 31 days kept: no phrase, the block kept; across that limit, the phrase says it.
    const late = new Date("2026-12-25T08:00:00Z");
    const gone = uvm.passe(etat, 3.2, ["2026-11-20"], late)!;
    expect(gone.phrase).toBe("");
    expect(gone.bloc.jours).toEqual([]);
    expect(uvm.passe({ ...etat, heures: { ...etat.heures, "2026-11-26": row({ 12: 8.1 }) } }, 3.2, ["2026-11-20", "2026-11-26"], late)!.phrase).toBe(
      "Indice UV MESURÉ au Moufia (Saint-Denis), à 3 km : 8 (très élevé) le 26/11/2026, entre 12 h et 13 h. Seuls les 31 derniers jours sont gardés.",
    );
  });

  it("is named in historique_meteo's description once the token is set", () => {
    const description = () => (createServer(new Cache(new MemoryStore())) as unknown as { _registeredTools: Record<string, { description?: string }> })._registeredTools.historique_meteo.description ?? "";
    expect(description()).not.toContain("MESURÉ au Moufia");
    dansLeWorker({ [uvm.KEY]: async () => etat }, { solardb: SECRET });
    expect(description()).toContain("l'indice UV MESURÉ au Moufia les jours passés, heure par heure (indice_uv_mesure), depuis le début de sa série");
  });
});
