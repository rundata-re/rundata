import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { coastText, vigilanceMeteo, vigilanceWarnings } from "../src/tools/vigilance.js";
import { alerteOf } from "../src/web/data.js";
import { homePage } from "../src/web/home.js";
import { vigilanceLive } from "../src/web/pages.js";
import { unzip } from "../src/zip.js";
import { meteoFrance } from "./contexte.js";

// What vigilance_meteo promises the person beyond the colours: the hour of the bulletin it shows when Météo-France did
// not answer, the official link when it has nothing, and the coasts said as Météo-France names them. The real flow of
// 22/10/2026 16:02 (heure de La Réunion), as in test/vigilance.test.ts.
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
const NOW = new Date("2026-10-22T14:00:00Z");
const MIN = 60_000;
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

async function sample(): Promise<mf.Vigilance> {
  const buf = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  const f = await unzip(buf, (n) => n === "CDPV95_FMEE_.txt" || n === "CDPV96_FMEE_.txt");
  return mf.parse(JSON.parse(f.get("CDPV95_FMEE_.txt")!), JSON.parse(f.get("CDPV96_FMEE_.txt")!));
}

/** The bulletin of that day with waves-submersion raised on three coasts: one orange, two yellow (a heavy swell from the south). */
async function swell(): Promise<mf.Vigilance> {
  const v = structuredClone(await sample());
  const p = (couleur: number) => [{ couleur, debut: "2026-10-22T12:02:24Z", fin: "2026-10-23T06:00:00Z" }];
  v.zones["VIGI974-55"] = { 9: p(3) };
  v.zones["VIGI974-54"] = { 9: p(2) };
  v.zones["VIGI974-56"] = { 9: p(2) };
  return v;
}

// Météo-France's API, as the tests make it answer: 503 to every read unless a test gives the zip.
let down = true;
beforeEach(() => {
  down = true;
  meteoFrance({ token: "test" });
  for (const m of ["log", "error", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (url: string | Request) => {
    const u = typeof url === "string" ? url : url.url;
    if (u.includes("vigilanceom") && !down) return new Response(zip);
    return new Response("", { status: 503 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  meteoFrance({});
});

describe("vigilance_meteo when Météo-France does not answer", () => {
  it("says the hour of the copy it shows, and that a newer bulletin may be out", async () => {
    const store = new MemoryStore();
    // The copy read at 17:30 (heure de La Réunion), 2 h before the question: past its 7 minutes.
    await store.put(mf.KEY, { value: await sample(), fetchedAt: Date.parse("2026-10-22T13:30:00Z") });
    const later = new Date(NOW.getTime() + 2 * 60 * MIN);
    const r = await vigilanceMeteo(new Cache(store, () => later.getTime()), undefined, later);
    expect(r.isError).toBeUndefined();
    expect(body(r).avertissements).toContain(
      "Vigilance de Météo-France lue le 22/10 à 17:30 (heure de La Réunion). Météo-France n'a pas répondu à notre dernière lecture : un bulletin plus récent est peut-être paru.",
    );
    // The bulletin's own hour of issue stays the one Météo-France gave it, not the hour of our read.
    expect(body(r).emise).toBe("22/10 16:02 heure de La Réunion");
  });

  it("says nothing of a kept copy when the read succeeded", async () => {
    down = false;
    const r = await vigilanceMeteo(new Cache(new MemoryStore(), () => NOW.getTime()), undefined, NOW);
    expect(body(r).avertissements.join(" ")).not.toContain("n'a pas répondu");
  });

  it("with no copy at all: an error that sends to Météo-France's own site, never an empty vigilance", async () => {
    const r = await vigilanceMeteo(new Cache(new MemoryStore(), () => NOW.getTime()), "Saint-Pierre", NOW);
    expect(r.isError).toBe(true);
    const b = body(r);
    expect(b.erreur).toBe("Météo-France ne répond pas pour le moment et aucune vigilance n'est en cache.");
    expect(b.officiel).toBe("Consulter le site officiel de Météo-France : https://vigilance.meteofrance.fr/fr/la-reunion");
    expect(b.consulter).toBe("https://vigilance.meteofrance.fr/fr/la-reunion");
    expect(b.resume).toBeUndefined();
  });

  it("the other tools go on without the vigilance: no line, no error", async () => {
    await expect(vigilanceWarnings(new Cache(new MemoryStore(), () => NOW.getTime()), NOW)).resolves.toEqual({ lignes: [] });
  });
});

describe("waves-submersion on several coasts", () => {
  it("is counted by colour, worst first, in the pages' and the day's line", async () => {
    expect(coastText(await swell())).toBe("Vagues-submersion : orange sur 1 zone côtière, jaune sur 2 zones côtières");
  });

  it("is said with each coast's own name for a commune, never as the commune's colour", async () => {
    const store = new MemoryStore();
    await store.put(mf.KEY, { value: await swell(), fetchedAt: NOW.getTime() });
    const b = body(await vigilanceMeteo(new Cache(store, () => NOW.getTime()), "Saint-Joseph", NOW));
    expect(b.zone_vigilance).toBe(mf.ZONES["VIGI974-13"]);
    expect(b.resume).toContain(
      "Vagues-submersion sur le littoral — côte de la Pointe au Sel au Cap Chevron (Saint-Joseph)\u00a0: orange du 22/10 16:02 au 23/10 10:00\u00a0; côte du Cap Chevron (Saint-Joseph) à la Pointe de la Table et côte de la Pointe des Aigrettes à la Pointe au Sel\u00a0: jaune du 22/10 16:02 au 23/10 10:00.",
    );
    // The land zone's levels never carry the sea's colour.
    expect(b.niveaux.map((n: { phenomene: string }) => n.phenomene)).not.toContain(mf.PHENOMENA[9]);
    expect(b.niveaux.every((n: { maintenant: string }) => n.maintenant !== "orange")).toBe(true);
    expect(b.vagues_submersion.map((c: { zone: string }) => c.zone)).toHaveLength(3);
  });

  it("in the other tools' warning: every zone named, each colour and phenomenon once, never cut", async () => {
    const v = await swell();
    v.zones["VIGI974-57"] = { 9: [{ couleur: 2, debut: "2026-10-22T12:02:24Z" }] };
    v.zones["VIGI974-58"] = { 9: [{ couleur: 2, debut: "2026-10-22T12:02:24Z" }] };
    const store = new MemoryStore();
    await store.put(mf.KEY, { value: v, fetchedAt: NOW.getTime() });
    const w = await vigilanceWarnings(new Cache(store, () => NOW.getTime()), NOW);
    expect(w.lignes).toEqual([
      "Vigilance Météo-France en cours : orange vagues - submersion (Zone côtière de la Pointe au Sel au Cap Chevron (Saint-Joseph)), jaune vagues - submersion (Zone côtière du Cap Chevron (Saint-Joseph) à la Pointe de la Table, Zone côtière de la Pointe des Aigrettes à la Pointe au Sel, Zone côtière de la Pointe des Galets à la Pointe des Aigrettes, Zone côtière du Cap Bernard à la Pointe des Galets). Détails avec vigilance_meteo.",
    ]);
    expect(w.officiel).toBe("Consulter le site officiel de Météo-France : https://vigilance.meteofrance.fr/fr/la-reunion");
    // The banner counts the coasts that are not all in it: no names in brackets within brackets.
    expect(alerteOf(v, NOW)?.texte).toBe("Vigilance Météo-France : orange vagues - submersion (1 zone côtière), jaune vagues - submersion (4 zones côtières).");
  });

  it("the banner with 3 phenomena on 7 coasts of 8: the coasts counted, the land zones named, short enough for 3 lines at 390 px", async () => {
    const v = await swell();
    for (const z of Object.keys(v.zones)) v.zones[z] = {};
    const p = (couleur: number) => [{ couleur, debut: "2026-10-22T03:00:00Z" }];
    const coasts = Object.keys(mf.ZONES).filter((k) => mf.ZONES[k].startsWith("Zone côtière"));
    for (const z of coasts.slice(1)) v.zones[z] = { 9: p(3), 1: p(2), 12: p(2) };
    for (const z of ["VIGI974-11", "VIGI974-12", "VIGI974-14"]) v.zones[z] = { 1: p(2), 12: p(2) };
    const texte = alerteOf(v, NOW)!.texte;
    expect(texte).toBe(
      "Vigilance Météo-France : orange vagues - submersion (7 zones côtières), jaune vents forts (Nord, Est, Sud, 7 zones côtières), jaune fortes pluies / orages (Nord, Est, Sud, 7 zones côtières).",
    );
    expect(texte.length).toBeLessThanOrEqual(200);
    expect(texte).not.toMatch(/\([^)]*\(/);
    // The home page's tile too: the coasts counted, the badge's colour (orange) said by the badge alone, the others in
    // the words; too long for half a phone's row, the whole row.
    const tile = vigilanceLive({ value: v, fetchedAt: NOW, stale: false }, NOW)!;
    expect(tile.valeur).toContain(">orange<");
    expect(tile.detail).toMatch(/^Vagues - submersion \(7 zones côtières\), jaune vents forts \(Nord, Est, Sud, 7 zones côtières\), jaune fortes pluies \/ orages \(Nord, Est, Sud, 7 zones côtières\)\. <a /);
    expect(tile.large).toBe(true);
    expect(phoneRow(homePage("https://rundata.re", { meteo: null, vigilance: { value: v, fetchedAt: NOW, stale: false } }, NOW, alerteOf(v, NOW)))).toEqual({ first: "vigilance large", slots: "even" });
    // The tools keep every coast's name.
    const store = new MemoryStore();
    await store.put(mf.KEY, { value: v, fetchedAt: NOW.getTime() });
    const [line] = (await vigilanceWarnings(new Cache(store, () => NOW.getTime()), NOW)).lignes;
    for (const z of coasts.slice(1)) expect(line).toContain(mf.ZONES[z]);
  });

  it("one phenomenon on the 5 land zones: « sur toute l'île », the same on the banner and in the other tools (bulletin of 24/12/2026 07:01)", async () => {
    const v = await swell();
    const heat = { 6: [{ couleur: 2, debut: "2026-10-22T03:00:00Z" }] };
    for (const z of Object.keys(v.zones)) v.zones[z] = {};
    for (const z of ["VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"]) v.zones[z] = structuredClone(heat);
    const warn = async () => {
      const store = new MemoryStore();
      await store.put(mf.KEY, { value: v, fetchedAt: NOW.getTime() });
      return (await vigilanceWarnings(new Cache(store, () => NOW.getTime()), NOW)).lignes;
    };
    expect(alerteOf(v, NOW)?.texte).toBe("Vigilance Météo-France : jaune fortes chaleurs sur toute l'île.");
    // The home page's tile says the banner's words, then Météo-France's link (25/12/2026 : « fortes chaleurs (Nord)…. »).
    const tile = () => vigilanceLive({ value: v, fetchedAt: NOW, stale: false }, NOW)!;
    // Its colour said once, by its badge (25/12/2026 : « jaune » then « jaune fortes chaleurs »), on half a phone's row.
    expect(tile().valeur).toContain(">jaune<");
    expect(tile().detail).toMatch(/^Fortes chaleurs sur toute l&#39;île\. <a /);
    expect(tile().detail).not.toMatch(/jaune/i);
    expect(tile().large).toBeUndefined();
    expect(phoneRow(homePage("https://rundata.re", { meteo: null, vigilance: { value: v, fetchedAt: NOW, stale: false } }, NOW, alerteOf(v, NOW)))).toEqual({ first: "vigilance", slots: "even" });
    expect(await warn()).toEqual(["Vigilance Météo-France en cours : jaune fortes chaleurs sur toute l'île. Détails avec vigilance_meteo."]);
    // Four land zones of five: named, none dropped, no « … ».
    v.zones["VIGI974-13"] = {};
    expect(alerteOf(v, NOW)?.texte).toBe("Vigilance Météo-France : jaune fortes chaleurs (Nord, Est, Sud, Ouest).");
    // Another phenomenon beside it, and every coast: each said once, worst first.
    v.zones["VIGI974-13"] = structuredClone(heat);
    for (const z of Object.keys(mf.ZONES).filter((k) => mf.ZONES[k].startsWith("Zone côtière"))) v.zones[z] = { 9: [{ couleur: 3, debut: "2026-10-22T03:00:00Z" }] };
    expect(alerteOf(v, NOW)?.texte).toBe("Vigilance Météo-France : orange vagues - submersion (toutes les côtes), jaune fortes chaleurs sur toute l'île.");
    expect(await warn()).toEqual(["Vigilance Météo-France en cours : orange vagues - submersion (toutes les côtes), jaune fortes chaleurs sur toute l'île. Détails avec vigilance_meteo."]);
    expect(alerteOf(v, NOW)?.texte).not.toContain("…");
    expect(tile().detail).toMatch(/^Vagues - submersion \(toutes les côtes\), jaune fortes chaleurs sur toute l&#39;île\. <a /);
    expect(tile().detail).not.toContain("…");
  });
});

/** The home page's tiles with a page on a phone's two columns: the first one's key and whether it is long, and whether
 * their places (two for a long one or the odd one out) fill whole rows. */
function phoneRow(home: string): { first: string; slots: "even" | "odd" } {
  const tiles = [...home.matchAll(/<li class="tile k-([a-z-]+)([^"]*)"/g)].filter((m) => !/\bwide\b/.test(m[2]));
  const slots = tiles.reduce((n, m) => n + (/\b(large|odd)\b/.test(m[2]) ? 2 : 1), 0);
  return { first: `${tiles[0][1]}${/\blarge\b/.test(tiles[0][2]) ? " large" : ""}`, slots: slots % 2 ? "odd" : "even" };
}
