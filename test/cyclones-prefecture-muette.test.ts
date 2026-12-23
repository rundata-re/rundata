import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { cyclones, prefectureMuette } from "../src/tools/cyclones.js";
import { buildCyclones } from "../src/web/data.js";
import { cyclonesPage } from "../src/web/cyclones.js";
import { meteoFrance } from "./contexte.js";

// The prefecture not answering and no decision of the cyclone alert kept: a decision of the day may be missing, said in
// the tool and on /cyclones with where the prefecture publishes them, never an answer that reads as « no decision ».
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// Météo-France's vigilance with the island in orange cyclone alert, GDACS's list of 24/10/2026.
const now = new Date("2026-10-24T06:00:00Z");

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  meteoFrance({});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function store(prefecture?: object) {
  meteoFrance({ token: "test" });
  vi.stubGlobal("fetch", async (url: string) =>
    url.includes("geteventlist") ? new Response(fixture(`cyclones/${url.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json"}`)) : new Response("", { status: 503 }));
  const s = new MemoryStore();
  await s.put("vigilance", { value: { emise: "2026-10-24T05:00:00Z", zones: { VIGI974: { 10: [{ couleur: 3, debut: "2026-10-23T12:00:00Z" }] } }, suivi: [] }, fetchedAt: now.getTime() });
  if (prefecture) await s.put("prefecture:communiques:rubrique", { value: prefecture, fetchedAt: now.getTime() });
  return new Cache(s, () => now.getTime());
}

describe("cyclones: the prefecture silent, no decision kept", () => {
  it("says right after the alert, with the day and hour of the attempt, that a decision published since may be missing, with the prefecture's site", async () => {
    const b = body(await cyclones(await store(), undefined, now));
    const said = "La préfecture n'a pas répondu le 24/10 à 10:00\u00a0: une décision publiée depuis peut manquer ici. Ses décisions sont publiées sur https://www.reunion.gouv.fr.";
    expect(prefectureMuette(now)).toBe(said);
    expect(b.injoignable).toBe(said);
    expect(b.resume.startsWith(`ALERTE CYCLONIQUE orange, « je me prépare » : danger dans les 24 heures. ${said} `)).toBe(true);
  });

  it("says nothing of the kind when the prefecture answers without a decision", async () => {
    const liste = [{ titre: "Fête de la musique : mesures de circulation", media: "Préfecture", lien: "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/fete", publie: "2026-10-23T20:00:00Z", heure: false, communes: [] }];
    const b = body(await cyclones(await store({ liste }), undefined, now));
    expect(b.injoignable).toBeUndefined();
    expect(b.resume).not.toContain("peut manquer ici");
  });

  it("says it on /cyclones too, the prefecture's address a link", async () => {
    const c = await store();
    const page = cyclonesPage("https://rundata.re", { value: await buildCyclones(c, now), fetchedAt: now, stale: false }, now);
    expect(page).toContain("La préfecture n&#39;a pas répondu le 24/10 à 10:00\u00a0: une décision publiée depuis peut manquer ici. Ses décisions sont publiées sur <a href=\"https://www.reunion.gouv.fr\" rel=\"noopener\" aria-label=\"reunion.gouv.fr\">");
  });
});
