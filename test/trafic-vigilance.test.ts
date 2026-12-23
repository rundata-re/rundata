import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as mf from "../src/providers/vigilance.js";
import { alerteVue, BANNER_WAIT_MS } from "../src/web/data.js";
import { traficPage } from "../src/web/trafic.js";
import { unzip } from "../src/zip.js";
import { meteoFrance } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const NOW = new Date("2026-10-26T00:10:00Z");
const O = "https://rundata.re";
const GREEN = "Pas de vigilance au-dessus du vert signalée en ce moment.";
const NOT_READ = `La vigilance de Météo-France n'a pas pu être lue à l'instant. Consultez <a href="https://vigilance.meteofrance.fr/fr/la-reunion"`;

/** Météo-France's bulletin with the island all green. */
async function green(): Promise<mf.Vigilance> {
  const zip = fixture("vigilance_om.zip");
  const files = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer, (n) => n.endsWith("_FMEE_.txt"));
  const v = mf.parse(JSON.parse(files.get("CDPV95_FMEE_.txt")!), JSON.parse(files.get("CDPV96_FMEE_.txt")!));
  for (const zone of Object.values(v.zones)) for (const p of Object.keys(zone)) zone[Number(p)] = [];
  return v;
}

const card = (page: string) => page.match(/<h3>Vigilance météo<\/h3>(.*?)<\/div>/s)![1];

describe("/trafic : la vigilance verte et la vigilance non lue", () => {
  it("dit le vert seulement quand la vigilance a été lue", () => {
    expect(card(traficPage(O, null, NOW, undefined, [], true))).toContain(GREEN);
  });

  it("dit que la lecture a manqué, avec le site de Météo-France, sans parler de vert", () => {
    const c = card(traficPage(O, null, NOW, undefined, [], false));
    expect(c).toContain(NOT_READ);
    expect(c).toContain("ou rechargez la page.");
    expect(c).not.toContain("vert");
  });

  it("garde la vigilance en cours quand il y en a une, lue ou non", () => {
    const orange = { couleur: 3, texte: "Vigilance orange fortes pluies", court: { couleur: "orange", phenomenes: ["fortes pluies"], zones: ["Est"] } };
    const c = card(traficPage(O, null, NOW, orange, [], true));
    expect(c).toContain('<span class="vg vg3">Vigilance orange fortes pluies</span>');
    expect(c).not.toContain(GREEN);
    expect(c).not.toContain("pas pu être lue");
  });
});

describe("alerteVue : lue ou non", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    meteoFrance({ applicationId: "test" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    meteoFrance({});
  });

  /** What a page gets while Météo-France answers later than it waits, with a green copy kept `ageMin` minutes ago or none. */
  async function late(ageMin?: number) {
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).includes("/token")) return Response.json({ access_token: "t", expires_in: 3600 });
      await new Promise((resolve) => setTimeout(resolve, BANNER_WAIT_MS + 300));
      return new Response("", { status: 503 });
    });
    const store = new MemoryStore();
    if (ageMin != null) await store.put(mf.KEY, { value: await green(), fetchedAt: NOW.getTime() - ageMin * 60_000 });
    const cache = new Cache(store, () => NOW.getTime(), false);
    const pending: Promise<unknown>[] = [];
    const vue = alerteVue(cache, (p) => void pending.push(p), NOW);
    await vi.advanceTimersByTimeAsync(BANNER_WAIT_MS + 1000);
    await Promise.allSettled(pending);
    return vue;
  }

  it("non lue quand Météo-France ne répond pas à temps et qu'aucune copie n'est gardée", async () => {
    expect(await late()).toEqual({ lue: false });
  });

  it("lue, sans bandeau, quand la copie gardée est verte", async () => {
    expect(await late(2)).toEqual({ alerte: undefined, lue: true });
  });

  it("non lue quand Météo-France n'est pas branché", async () => {
    meteoFrance({});
    const cache = new Cache(new MemoryStore(), () => NOW.getTime(), false);
    expect(await alerteVue(cache, () => {}, NOW)).toEqual({ alerte: undefined, lue: false });
  });
});
