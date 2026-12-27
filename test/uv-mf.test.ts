import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as uvMf from "../src/providers/uv-mf.js";
import { UV_DEMAIN_ATTENDU, uvDits, uvWarnings } from "../src/tools/prevision.js";

// Météo-France's PHEALTH file of 25/12/2026 at 0 h UTC cut to the island (test/aec.test.ts): the UV index of 25/12 and
// 26/12, and the clear-sky one.
const FILE = readFileSync(new URL("./fixtures/phealth_uv_reunion.grib2", import.meta.url));
// 13:00 in La Réunion: the run of 0 h UTC is out (08:24 UTC that day).
const NOW = new Date("2026-12-25T09:00:00Z");
const RUN = "2026-12-25T00:00:00Z";
const SAINT_DENIS = { lon: 55.45, lat: -20.88 };
const CILAOS = { lon: 55.47, lat: -21.13 };

afterEach(() => {
  vi.unstubAllGlobals();
  uvMf.oublier();
});

const serve = (res: () => Response) => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (u: string | URL | Request) => (asked.push(String(u instanceof Request ? u.url : u)), res()));
  return asked;
};

describe("Météo-France's UV index (PHEALTH)", () => {
  it("reads the run of 0 h UTC once, and keeps today's and tomorrow's highest over the island", async () => {
    const asked = serve(() => new Response(FILE));
    let copie: uvMf.Copie | undefined;
    const said = await uvMf.collect(null, async (c) => void (copie = c), NOW);
    expect(asked).toEqual([uvMf.fileOf("2026-12-25")]);
    expect(asked[0]).toBe(`https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt/${RUN}/phealth/INDIEN0025/UVQ/phealth__INDIEN0025__UVQ__001H048H__${RUN}.grib2`);
    expect(copie).toMatchObject({ calcul: RUN, lu: NOW.toISOString(), lat1: -20.8, lon1: 55.15, pas: 0.025, ni: 31, nj: 27 });
    expect(Object.keys(copie!.jours)).toEqual(["2026-12-25", "2026-12-26"]);
    // libaec's values (8.98 and 11.38 at Saint-Denis, 10.3 and 9.15 at Cilaos), rounded as CAMS's.
    expect(uvMf.maxAt(copie, SAINT_DENIS.lon, SAINT_DENIS.lat, "2026-12-25")).toBe(9);
    expect(uvMf.maxAt(copie, SAINT_DENIS.lon, SAINT_DENIS.lat, "2026-12-26")).toBe(11);
    expect(uvMf.maxAt(copie, CILAOS.lon, CILAOS.lat, "2026-12-25")).toBe(10);
    expect(uvMf.maxAt(copie, CILAOS.lon, CILAOS.lat, "2026-12-26")).toBe(9);
    expect(said).toBe("calcul du 2026-12-25 à 0 h UTC lu : 2026-12-25 jusqu'à 15.1, 2026-12-26 jusqu'à 14.9");
    // Read again in the day: nothing asked, nothing written.
    let again = false;
    expect(await uvMf.collect(copie!, async () => void (again = true), new Date("2026-12-25T09:30:00Z"))).toBe("calcul du 2026-12-25 à 0 h UTC déjà lu");
    expect(again).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it("keeps today's from the run before (its tomorrow), and unpacks only tomorrow's", async () => {
    serve(() => new Response(FILE));
    const before: uvMf.Copie = { calcul: "2026-12-24T00:00:00Z", lu: "2026-12-24T08:50:00.000Z", lat1: -20.8, lon1: 55.15, pas: 0.025, ni: 31, nj: 27,
      jours: { "2026-12-24": new Array(31 * 27).fill(50), "2026-12-25": new Array(31 * 27).fill(70) } };
    let copie: uvMf.Copie | undefined;
    await uvMf.collect(before, async (c) => void (copie = c), NOW);
    // Yesterday dropped; today's that of the run before, not that of this run (9 at Saint-Denis).
    expect(Object.keys(copie!.jours)).toEqual(["2026-12-25", "2026-12-26"]);
    expect(uvMf.maxAt(copie, SAINT_DENIS.lon, SAINT_DENIS.lat, "2026-12-25")).toBe(7);
    expect(uvMf.maxAt(copie, SAINT_DENIS.lon, SAINT_DENIS.lat, "2026-12-26")).toBe(11);
  });

  it("writes nothing while the run is not out, and throws on a file it cannot read, the copy before kept", async () => {
    let wrote = false;
    serve(() => new Response("", { status: 404 }));
    expect(await uvMf.collect(null, async () => void (wrote = true), NOW)).toBe("calcul du 2026-12-25 à 0 h UTC pas encore publié");
    serve(() => new Response(FILE.subarray(0, FILE.length - 100)));
    await expect(uvMf.collect(null, async () => void (wrote = true), NOW)).rejects.toThrow(/GRIB/);
    serve(() => new Response("<html>maintenance</html>"));
    await expect(uvMf.collect(null, async () => void (wrote = true), NOW)).rejects.toThrow(/GRIB/);
    expect(wrote).toBe(false);
  });

  it("is read once a day from 08:20 UTC, every 30 minutes until the run is out, then not even its copy", async () => {
    const due = (t: string, day = "2026-12-25") => uvMf.refreshDue(new Date(`${day}T${t}:00Z`));
    expect(["08:20", "08:24", "08:50", "13:20", "23:50"].map((t) => due(t))).toEqual([true, true, true, true, true]);
    expect(["07:50", "08:15", "08:25", "08:45", "09:00", "00:20"].map((t) => due(t))).toEqual([false, false, false, false, false, false]);
    // The run found in the copy: no pass, so no read of the copy, until the next day's.
    const copie = { calcul: RUN, lu: NOW.toISOString(), lat1: -20.8, lon1: 55.15, pas: 0.025, ni: 31, nj: 27, jours: {} };
    await uvMf.collect(copie, async () => {}, NOW);
    expect(due("09:20")).toBe(false);
    expect(due("08:20", "2026-12-26")).toBe(true);
  });

  it("has no index off the island's window, or for a day it lacks", () => {
    const c: uvMf.Copie = { calcul: RUN, lu: NOW.toISOString(), lat1: -20.8, lon1: 55.15, pas: 0.025, ni: 31, nj: 27, jours: { "2026-12-25": new Array(31 * 27).fill(104) } };
    expect(uvMf.maxAt(c, 55.45, -20.88, "2026-12-25")).toBe(10);
    expect(uvMf.maxAt(c, 55.45, -20.88, "2026-12-26")).toBeUndefined();
    expect(uvMf.maxAt(c, 57.5, -20.2, "2026-12-25")).toBeUndefined();
    expect(uvMf.maxAt(null, 55.45, -20.88, "2026-12-25")).toBeUndefined();
  });

  it("says Météo-France's index as the day's highest, without an hour, and CAMS's for the rest", () => {
    const cams = { value: [], fetchedAt: NOW, stale: false };
    const both = uvWarnings(cams, uvDits([{ jour: "samedi 26/12", source_uv: "Météo-France" }, { jour: "dimanche 27/12", indice_uv_attendu: UV_DEMAIN_ATTENDU }, { jour: "lundi 28/12", source_uv: "Copernicus CAMS" }], [{ indice_uv: "9 (très élevé)" }]));
    expect(both).toHaveLength(2);
    expect(both[0]).toMatch(/^Indice UV maximal prévu samedi 26\/12 : PRÉVISION de Météo-France \(PHEALTH de Météo-France, maille d'environ 2,5 km\), nuages compris, le plus fort de la journée ; pas une mesure\. Les autres jours et chaque créneau de 3 h/);
    // Before Météo-France's run of the day is read, tomorrow's is to come, never CAMS's (27/12/2026): said apart.
    expect(both[1]).toBe("Indice UV de demain\u00a0: pas encore de chiffre. Celui de Météo-France pour le lendemain arrive chaque jour vers 13\u00a0h, heure de La Réunion.");
    expect(both[0]).toContain("PRÉVISION de Copernicus CAMS, maille d'environ 45\u00a0km qui voit peu les nuages de l'île\u00a0: proche de l'indice par ciel clair, plutôt un maximum possible que la valeur attendue.");
    const deux = uvWarnings(cams, uvDits([{ jour: "samedi 26/12", source_uv: "Météo-France" }, { jour: "dimanche 27/12", source_uv: "Météo-France" }, { jour: "lundi 28/12", source_uv: "Copernicus CAMS" }]));
    expect(deux[0]).toMatch(/^Indice UV maximal prévu samedi 26\/12 et dimanche 27\/12 : PRÉVISION de Météo-France/);
    expect(deux.join(" ")).not.toContain("lendemain arrive");
    expect(both[0]).toContain("Copernicus");
    expect(both[0].split("Les autres jours")[0]).not.toMatch(/midi|\d+ h/);
    const mf = uvWarnings(null, uvDits([{ source_uv: "Météo-France" }]));
    expect(mf[0]).not.toContain("Copernicus");
    expect(mf[0]).toContain("l'OMS, qui ne fixe pas d'heures");
    expect(uvWarnings(cams, uvDits([{ source_uv: "Copernicus CAMS" }]))[0]).toMatch(/^Indice UV, pour le plus fort de la journée \(vers midi\) et pour chaque créneau de 3\u00a0h \(le plus fort de ses heures\)\u00a0: PRÉVISION de Copernicus CAMS, maille d.environ 45\u00a0km/);
    expect(uvWarnings(cams, uvDits([{}]))).toEqual([]);
  });

  it("cites Météo-France and its licence among the sources", () => {
    expect(uvMf.SOURCE).toMatchObject({ organisme: "Météo-France", licence: "Licence Ouverte Etalab 2.0" });
  });
});
