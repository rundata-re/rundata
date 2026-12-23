import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import gazetteer from "../src/places/gazetteer.json" with { type: "json" };
import * as mf from "../src/providers/vigilance.js";
import { vigilanceMeteo, vigilanceWarnings } from "../src/tools/vigilance.js";
import { unzip } from "../src/zip.js";
import { meteoFrance } from "./contexte.js";

// The real flow of 22/10/2026 16:02, cut down to the Réunion files (and one other, to be skipped).
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
const NOW = new Date("2026-10-22T14:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

async function files() {
  const buf = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  return unzip(buf, (n) => n.endsWith("_FMEE_.txt") && n !== "CDPV87_FMEE_.txt");
}

async function sample(): Promise<mf.Vigilance> {
  const f = await files();
  return mf.parse(JSON.parse(f.get("CDPV95_FMEE_.txt")!), JSON.parse(f.get("CDPV96_FMEE_.txt")!));
}

function cacheWith(v: mf.Vigilance) {
  const store = new MemoryStore();
  void store.put("vigilance", { value: v, fetchedAt: NOW.getTime() });
  return new Cache(store, () => NOW.getTime());
}

/** The sample with orange heavy rain in the East from 18:00 UTC, and the island in orange cyclone alert now. */
async function storm(): Promise<mf.Vigilance> {
  const v = structuredClone(await sample());
  v.zones["VIGI974-12"][12] = [
    { couleur: 1, debut: "2026-10-22T12:02:24Z", fin: "2026-10-22T18:00:00Z" },
    { couleur: 3, debut: "2026-10-22T18:00:00Z", fin: "2026-10-23T06:00:00Z" },
    { couleur: 2, debut: "2026-10-23T06:00:00Z" },
  ];
  v.zones[mf.ISLAND][mf.CYCLONE] = [{ couleur: 3, debut: "2026-10-22T12:02:24Z" }];
  return v;
}

beforeAll(() => meteoFrance({ token: "test" }));
afterAll(() => meteoFrance({}));

describe("vigilance Météo-France", () => {
  it("reads the Réunion files out of the zip and skips the others", async () => {
    const f = await files();
    expect([...f.keys()].sort()).toEqual(["CDPV95_FMEE_.txt", "CDPV96_FMEE_.txt"]);
    expect(JSON.parse(f.get("CDPV96_FMEE_.txt")!).domain_id).toBe("VIGI974");
  });

  it("keeps only what is issued, hours of one colour run together", async () => {
    const v = await sample();
    expect(v.emise).toBe("2026-10-22T12:02:24Z");
    // That day: green for wind and rain on land, nothing issued on the coasts, no cyclone alert.
    expect(Object.keys(v.zones).sort()).toEqual([mf.ISLAND, "VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"]);
    expect(v.zones["VIGI974-11"][1]).toEqual([{ couleur: 1, debut: "2026-10-22T12:02:24Z", fin: undefined }]);
    expect(v.zones[mf.ISLAND][mf.CYCLONE]).toBeUndefined();
    expect(v.suivi.map((s) => s.titre)).toEqual(["Vagues-submersion", "Vents forts", "Fortes pluies/Orages"]);
  });

  it("puts every commune of the gazetteer in a land zone", () => {
    const communes = new Set((gazetteer as { places: { commune: string }[] }).places.map((p) => p.commune));
    for (const c of communes) expect(mf.ZONE_OF_COMMUNE[c], c).toBeDefined();
  });

  it("says when everything is green", async () => {
    const r = body(await vigilanceMeteo(cacheWith(await sample()), undefined, NOW));
    expect(r.resume).toContain("Pas d'alerte cyclonique");
    expect(r.resume).toContain("Aucune vigilance particulière");
    expect(r.emise).toBe("22/10 16:02 heure de La Réunion");
    expect(r.officiel).toBe("Consulter le site officiel de Météo-France : https://vigilance.meteofrance.fr/fr/la-reunion");
    expect(r.resume.endsWith(r.officiel)).toBe(true);
    expect(await vigilanceWarnings(cacheWith(await sample()), NOW)).toEqual({ lignes: [] });
  });

  it("gives the zone of a place, its colours to come and the cyclone alert", async () => {
    const cache = cacheWith(await storm());
    const est = body(await vigilanceMeteo(cache, "Saint-Benoît", NOW));
    expect(est.zone_vigilance).toMatch(/^Est/);
    expect(est.resume).toContain("ALERTE CYCLONIQUE orange, « je me prépare »");
    // The zone of Météo-France, its colour first, the commune only said to be in it.
    expect(est.resume).toContain("Vigilance Météo-France, zone Est (où se trouve Saint-Benoît) : vigilance orange. Fortes pluies / orages — Est\u00a0: orange du 22/10 22:00 au 23/10 10:00, jaune à partir du 23/10 10:00. Vents forts : pas de vigilance.");
    // In a cyclone alert, the alert comes first.
    expect(est.resume.startsWith("ALERTE CYCLONIQUE orange")).toBe(true);
    expect(est.resume).not.toMatch(/à Saint-Benoît|pour Saint-Benoît/);
    expect(est.resume.endsWith("Consulter le site officiel de Météo-France : https://vigilance.meteofrance.fr/fr/la-reunion")).toBe(true);
    const sud = body(await vigilanceMeteo(cache, "Cilaos", NOW));
    expect(sud.zone_vigilance).toMatch(/^Sud/);
    expect(sud.resume).toContain("Vigilance Météo-France, zone Sud (où se trouve Cilaos) : pas de vigilance.");
    const warnings = await vigilanceWarnings(cache, NOW);
    expect(warnings.lignes[0]).toContain("ALERTE CYCLONIQUE orange");
    expect(warnings.lignes[1]).toBe("Vigilance Météo-France en cours : orange fortes pluies / orages (Est). Détails avec vigilance_meteo.");
    // A cyclone alert among them: the link to Météo-France's cyclone page.
    expect(warnings.officiel).toBe("Consulter le site officiel de Météo-France : https://meteofrance.re/fr/cyclone");
  });

  it("gives a point given by its coordinates the zone of its commune, said as the nearest known place's (20/11/2026)", async () => {
    const cache = cacheWith(await storm());
    const sb = gazetteer.places.find((p) => p.type === "commune" && p.nom === "Saint-Benoît")!;
    const est = body(await vigilanceMeteo(cache, `${sb.lat}, ${sb.lon}`, NOW));
    expect(est.zone_vigilance).toMatch(/^Est/);
    expect(est.resume).toContain("Vigilance Météo-France, zone Est (où se trouve Saint-Benoît) : vigilance orange.");
    expect(est.lieu.commune).toBe("Saint-Benoît");
    expect(est.lieu.commune_d_apres).toMatch(/^Commune du lieu connu le plus proche, .+, à [\d,]+\u00a0km du point\u00a0: près d'une limite de commune, le point peut être dans la voisine\.$/);
    // The point of the audit, in the West: never « zone inconnue » nor « où se trouve ) ».
    const ouest = body(await vigilanceMeteo(cache, "-21.0545, 55.2270", NOW));
    expect(ouest.zone_vigilance).toMatch(/^Ouest/);
    expect(ouest.resume).not.toMatch(/zone inconnue|où se trouve \)/);
  });

  it("answers with the whole island for a place not known, saying so first, never « Lieu introuvable » alone", async () => {
    const cache = cacheWith(await storm());
    const r = await vigilanceMeteo(cache, "zzzzqqq", NOW);
    expect(r.isError).toBeFalsy();
    const b = body(r);
    expect(b.lieu_non_reconnu).toBe("Lieu «\u00a0zzzzqqq\u00a0» non reconnu\u00a0: voici la vigilance de toute l'île. Pour celle de sa zone, redemander avec sa commune.");
    expect(b.resume.startsWith(b.lieu_non_reconnu)).toBe(true);
    expect(b.resume).toContain("ALERTE CYCLONIQUE orange");
    expect(b.resume).toContain("Fortes pluies / orages — Est\u00a0: orange");
    expect(b.niveau_global).toBe("orange");
    expect(b.phenomenes[0]).toMatchObject({ phenomene: "Fortes pluies / orages", couleur: "orange", lignes: [{ zones: "Est" }] });
    expect(body(await vigilanceMeteo(cache, "Paris", NOW)).lieu_non_reconnu).toBe("«\u00a0Paris\u00a0» n'est pas à La Réunion\u00a0: voici la vigilance de toute l'île.");
    // Without a place, as before: nothing about one.
    expect(body(await vigilanceMeteo(cache, undefined, NOW))).not.toHaveProperty("lieu_non_reconnu");
  });

  it("says when Météo-France issued nothing for a zone, never green in its place", async () => {
    const v = structuredClone(await sample());
    delete v.zones["VIGI974-14"];
    const sud = body(await vigilanceMeteo(cacheWith(v), "Cilaos", NOW));
    expect(sud.resume).toContain("zone Sud (où se trouve Cilaos) : pas de vigilance émise.");
    expect(sud.niveaux.map((n: { maintenant: string }) => n.maintenant)).toEqual(["pas de vigilance émise", "pas de vigilance émise"]);
  });

  it("never says green for the island when Météo-France issued nothing on land", async () => {
    const v = structuredClone(await sample());
    for (const z of ["VIGI974-11", "VIGI974-12", "VIGI974-13", "VIGI974-14", "VIGI974-15"]) delete v.zones[z];
    const r = body(await vigilanceMeteo(cacheWith(v), undefined, NOW));
    expect(r.resume.startsWith("Pas de vigilance émise. Pas d'alerte cyclonique en cours.")).toBe(true);
    expect(r.resume).not.toMatch(/vert|particulière/);
  });
});
