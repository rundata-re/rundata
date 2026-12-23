import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { raised, vigilanceMeteo, zoneText } from "../src/tools/vigilance.js";
import { alerteLue } from "../src/web/data.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import { unzip } from "../src/zip.js";
import { meteoFrance } from "./contexte.js";

// The real flow of 22/10/2026, with the yellow « Fortes chaleurs » (code 6) of the bulletin of 23/12/2026 at 15:44 in
// the West, and a code Météo-France might add one day (77) in the South.
const zip = readFileSync(new URL("./fixtures/vigilance_om.zip", import.meta.url));
const NOW = new Date("2026-10-22T14:00:00Z");
const CODE = /phénomène \d|ph[ée]nom[eè]ne \d/i;

async function chaud(): Promise<mf.Vigilance> {
  const buf = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  const f = await unzip(buf, (n) => n.endsWith("_FMEE_.txt") && n !== "CDPV87_FMEE_.txt");
  const v = mf.parse(JSON.parse(f.get("CDPV95_FMEE_.txt")!), JSON.parse(f.get("CDPV96_FMEE_.txt")!));
  v.zones["VIGI974-15"][6] = [{ couleur: 2, debut: "2026-10-22T12:00:00Z", fin: "2026-10-22T20:00:00Z" }];
  v.zones["VIGI974-14"][77] = [{ couleur: 2, debut: "2026-10-22T12:00:00Z" }];
  return v;
}

beforeAll(() => meteoFrance({ token: "test" }));
afterAll(() => meteoFrance({}));

describe("vigilance : le nom de chaque phénomène, jamais son code", () => {
  it("le code 6 est « Fortes chaleurs », un code inconnu « Autre phénomène »", async () => {
    expect(mf.nomPhenomene(6)).toBe("Fortes chaleurs");
    expect(mf.nomPhenomene("12")).toBe("Fortes pluies / orages");
    expect(mf.nomPhenomene(77)).toBe("Autre phénomène");
    const r = raised(await chaud());
    expect(r.map((x) => x.phenomene).sort()).toEqual(["Autre phénomène", "Fortes chaleurs"]);
  });

  it("ni l'outil, ni la page, ni le bandeau ne disent un code", async () => {
    const v = await chaud();
    const store = new MemoryStore();
    void store.put("vigilance", { value: v, fetchedAt: NOW.getTime() });
    const cache = new Cache(store, () => NOW.getTime());
    for (const lieu of [undefined, "Saint-Paul", "Saint-Pierre"]) {
      const r = await vigilanceMeteo(cache, lieu, NOW);
      const texte = r.content[0].text;
      expect(texte, lieu).not.toMatch(CODE);
      // The heat is the West's, the unknown code the South's: each said where Météo-France issued it.
      expect(texte, lieu).toContain(lieu === "Saint-Pierre" ? "autre phénomène" : "ortes chaleurs");
    }
    const lue = { value: v, fetchedAt: NOW };
    const a = alerteLue(lue, NOW);
    expect(a?.texte).toContain("fortes chaleurs");
    expect(a?.texte).not.toMatch(CODE);
    const page = vigilancePage("https://rundata.re", lue, NOW, a);
    expect(page).toMatch(/fortes chaleurs/i);
    expect(page).toMatch(/autre phénomène/i);
    expect(page).not.toMatch(CODE);
  });
  it("pour un lieu, la zone dit chaque phénomène émis chez elle, jamais « vert » à la place d'un code hors liste", async () => {
    const v = await chaud();
    const store = new MemoryStore();
    void store.put("vigilance", { value: v, fetchedAt: NOW.getTime() });
    const cache = new Cache(store, () => NOW.getTime());
    const sud = JSON.parse((await vigilanceMeteo(cache, "Saint-Pierre", NOW)).content[0].text);
    expect(sud.resume).toContain("zone Sud (où se trouve Saint-Pierre) : jaune autre phénomène");
    expect(sud.resume).not.toContain("Saint-Pierre) : vert");
    expect(sud.niveaux).toContainEqual(expect.objectContaining({ phenomene: "Autre phénomène", maintenant: "jaune" }));
    const ouest = JSON.parse((await vigilanceMeteo(cache, "Saint-Paul", NOW)).content[0].text);
    expect(ouest.resume).toContain("zone Ouest (où se trouve Saint-Paul) : jaune fortes chaleurs");
    // A zone where Météo-France issued no heat: not listed there.
    const nord = JSON.parse((await vigilanceMeteo(cache, "Saint-Denis", NOW)).content[0].text);
    expect(nord.niveaux.map((n: { phenomene: string }) => n.phenomene)).toEqual(["Fortes pluies / orages", "Vents forts"]);
    // The commune's tile and the day's summary read the same levels.
    expect(zoneText(v, "VIGI974-14", NOW)).toContain("jaune autre phénomène");
    expect(zoneText(v, "VIGI974-15", NOW)).toContain("jaune fortes chaleurs");
  });

  it("sur la page, chaque zone montre après la pluie et le vent tout autre phénomène émis", async () => {
    const v = await chaud();
    const page = vigilancePage("https://rundata.re", { value: v, fetchedAt: NOW }, NOW);
    const card = (id: string) => page.slice(page.indexOf(`id="${id}"`), page.indexOf("</li></ul></li>", page.indexOf(`id="${id}"`)));
    expect(card("z-ouest")).toMatch(/<b>Fortes pluies \/ orages<\/b>[\s\S]*<b>Vents forts<\/b>[\s\S]*<b>Fortes chaleurs<\/b> : <span class="vg vg2"/);
    expect(card("z-sud")).toContain("<b>Autre phénomène</b>");
    expect(card("z-nord")).not.toContain("Fortes chaleurs");
  });
});
