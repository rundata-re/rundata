import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { counted, SCHEDULED_BUDGET, scheduled } from "../src/budget.js";
import { advisoryTime, parseList, parseTimeline, seasonOf, systemesDeLaTache, systemName } from "../src/providers/cyclones.js";
import { AVIS_ANCIEN, AVIS_NON_LU, cyclones, kitAvantOrange, RADIO, SE_PREPARER } from "../src/tools/cyclones.js";
import { SECTIONS } from "../src/web/kit-cyclone.js";
import { alertePage } from "../src/web/alerte-cyclone.js";
import { basinMap } from "../src/web/cyclones-bassin.js";
import type { CyclonesAnswer } from "../src/web/data.js";
import { cyclonesPage } from "../src/web/cyclones.js";
import { CYCLONE_SCALE } from "../src/web/pages.js";
import { vigilancePage } from "../src/web/vigilance-page.js";
import { ecolesPage } from "../src/web/ecoles.js";
import { meteoFrance } from "./contexte.js";

// GDACS on 24/10/2026: no system in the basin since the end of the 2025-2026 season (Indusa, April). The timeline is
// FYTIA's as of the RSMC's advisory 20 (3 February 2026, 06:00 UTC): a moderate tropical storm.
// Only the names, the dates and the stages are kept: no track, position, distance, wind or forecast of ours, which
// Météo-France's official site gives.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/cyclones/${f}`, import.meta.url));
const OCTOBER = new Date("2026-10-24T06:00:00Z");
const FYTIA = new Date("2026-02-03T08:00:00Z");
const OFFICIEL = "Consulter le site officiel de Météo-France : https://meteofrance.re/fr/cyclone";
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = (now: Date) => new Cache(new MemoryStore(), () => now.getTime());
/** The scheduled event's turn (providers/cmrs-carte.ts, cmrs-trace.ts): the list and the active systems' advisories read and kept. */
async function prepared(now: Date, c = cache(now)): Promise<Cache> {
  await counted(SCHEDULED_BUDGET, async () => {
    scheduled();
    await systemesDeLaTache(c, now, "test");
  });
  return c;
}

function file(url: string): string | undefined {
  if (url.includes("geteventlist")) return url.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json";
  if (url.includes("getepisodedata") && url.includes("eventid=1001254")) return "episode_fytia.json";
  if (url.includes("gettimeline?id=732239")) return "timeline_fytia.json";
}

describe("cyclones", () => {
  let calls: string[];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", async (url: string | Request) => {
      const u = typeof url === "string" ? url : url.url;
      calls.push(u);
      const f = file(u);
      return f ? new Response(fixture(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads GDACS's names and times as the RSMC gives them", () => {
    expect(systemName("FYTIA-26")).toBe("Fytia");
    expect(systemName("12-20252026-26")).toBe("système n° 12 (non baptisé)");
    expect(advisoryTime("03 Feb 2026 06:00")).toBe("2026-02-03T06:00:00.000Z");
    expect(seasonOf(OCTOBER)).toEqual({ nom: "2026-2027", debut: "2026-07-01T00:00:00.000Z" });
    expect(seasonOf(FYTIA).nom).toBe("2025-2026");
  });

  it("keeps the systems of the south-west Indian Ocean only, with no wind", () => {
    const list = parseList(JSON.parse(fixture("liste_page1.json").toString()));
    expect(list.map((s) => s.nom)).toEqual(expect.arrayContaining(["Fytia", "Gezani", "Indusa", "Horacio", "Dudzai"]));
    expect(list.find((s) => s.nom === "Champi")).toBeUndefined();
    const fytia = list.find((s) => s.nom === "Fytia")!;
    expect(fytia).toMatchObject({ centre: "CMRS de La Réunion", fin: "2026-02-04T06:00:00.000Z" });
    expect(fytia).not.toHaveProperty("vent_max_kmh");
  });

  it("keeps of a timeline only the last advisory issued and its stage, never the forecast", () => {
    expect(parseTimeline(JSON.parse(fixture("timeline_fytia.json").toString()))).toEqual({ heure: "2026-02-03T06:00:00.000Z", stade: "tempête tropicale modérée" });
    expect(parseTimeline({ channel: { item: [] } })).toBeUndefined();
  });

  it("names an active system and its stage as the RSMC's last advisory gives them, and nothing computed", async () => {
    const c = await prepared(FYTIA);
    const r = body(await cyclones(c, undefined, FYTIA));
    expect(r.systemes_actifs).toEqual([{
      nom: "Fytia",
      stade: "tempête tropicale modérée",
      dernier_avis: "03/02 à 10:00 (heure de La Réunion)",
      centre: "CMRS de La Réunion",
      rapport: expect.stringContaining("gdacs.org"),
    }]);
    expect(r.resume).toContain("1 système tropical actif dans le sud-ouest de l'océan Indien. Fytia : tempête tropicale modérée, d'après l'avis du CMRS du 03/02 à 10:00.");
    // Météo-France's words last, with its address and no full stop after it.
    expect(r.resume.endsWith(OFFICIEL)).toBe(true);
    expect(r.officiel).toBe(OFFICIEL);
    const text = JSON.stringify(r);
    for (const gone of ["km/h", "distance", "situation", "deplacement", "prevision", "au_plus_pres", "s_eloigne", "pression", "trajectoire", "lat", "lon"]) expect(text, gone).not.toContain(`"${gone}`);
    expect(r.resume).not.toMatch(/\bkm\b|éloigne|plus près/);
    expect(r.a_savoir).toBe("Nom, stade et heure du dernier avis de chaque système, d'après le CMRS de La Réunion (Météo-France), le centre chargé des cyclones du sud-ouest de l'océan Indien, repris par GDACS toutes les 6 heures : ils peuvent avoir quelques heures de retard. Trajectoire et bulletins officiels : consulter le site officiel de Météo-France. Pour savoir quoi faire, seules comptent l'alerte cyclonique de la préfecture et les bulletins de Météo-France.");
    expect(r.saison_precedente).toBeUndefined();
    // The scheduled event's turn: the last 15 days (one page) and the two seasons (two pages towards July 2024), then the
    // episode and its timeline, 5 requests; the question none.
    expect(calls.filter((u) => u.includes("geteventlist"))).toHaveLength(3);
    expect(calls).toHaveLength(5);
    expect(r.systemes_actifs[0]).not.toHaveProperty("avis_a_lire");
  });

  describe("the advisory, read by the scheduled event and never while someone waits", () => {
    // Fytia is GDACS's event 1001254, episode 24 in the list; Gezani, 1001256.
    const garde = (store: MemoryStore, id: number, episode: number, stade: string, heure: string) =>
      store.put(`cyclones:avis-garde:${id}`, { value: { id, episode, avis: { heure, stade } }, fetchedAt: FYTIA.getTime() });

    it("serves the previous advisory of the same system, with its own time, while the new one is not read, and says so", async () => {
      const read = new MemoryStore();
      await prepared(FYTIA, new Cache(read, () => FYTIA.getTime()));
      // The list says episode 24, whose advisory is in no copy; the copy kept is episode 23's, 6 hours before.
      const store = new MemoryStore();
      await store.put("cyclones:liste", (await read.get("cyclones:liste"))!);
      await garde(store, 1001254, 23, "dépression tropicale", "2026-02-03T00:00:00.000Z");
      // Another system's advisory, newer, never served for Fytia.
      await garde(store, 1001256, 47, "cyclone tropical intense", "2026-02-03T06:00:00.000Z");
      calls = [];
      const c = new Cache(store, () => FYTIA.getTime());
      const r = body(await cyclones(c, undefined, FYTIA));
      expect(calls.filter((u) => u.includes("getepisodedata") || u.includes("gettimeline"))).toEqual([]);
      expect(r.systemes_actifs).toEqual([expect.objectContaining({ nom: "Fytia", stade: "dépression tropicale", dernier_avis: "03/02 à 04:00 (heure de La Réunion)", avis_a_lire: AVIS_ANCIEN })]);
      expect(r.resume).toContain(`Fytia : dépression tropicale, d'après l'avis du CMRS du 03/02 à 04:00. ${AVIS_ANCIEN}`);
      const page = cyclonesPage("https://rundata.re", { value: r, fetchedAt: FYTIA, stale: false }, FYTIA).replace(/&#39;/g, "'");
      expect(page).toContain(`<p>Dernier avis du CMRS : 03/02 à 04:00 (heure de La Réunion). ${AVIS_ANCIEN}</p>`);
    });

    it("shows a new system without any advisory read with no stage, says so, and does not wait for GDACS", async () => {
      const read = new MemoryStore();
      await prepared(FYTIA, new Cache(read, () => FYTIA.getTime()));
      // Only the list kept: no advisory of Fytia's in any copy (a system new in it), Gezani's only.
      const store = new MemoryStore();
      await store.put("cyclones:liste", (await read.get("cyclones:liste"))!);
      await garde(store, 1001256, 47, "cyclone tropical intense", "2026-02-03T06:00:00.000Z");
      calls = [];
      const r = body(await cyclones(new Cache(store, () => FYTIA.getTime()), undefined, FYTIA));
      expect(calls).toEqual([]);
      expect(r.systemes_actifs).toEqual([expect.objectContaining({ nom: "Fytia", avis_a_lire: AVIS_NON_LU })]);
      expect(r.systemes_actifs[0]).not.toHaveProperty("stade");
      expect(r.resume).toContain(`Fytia : dernier avis du CMRS le 04/02 à 10:00. ${AVIS_NON_LU}`);
      expect(JSON.stringify(r)).not.toContain("cyclone tropical intense");
    });

    it("logs the list read in this turn as « relue », even dated a little after the turn's time", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      // The cache's clock 40 s after the turn's `now`: the copy is dated after it.
      await prepared(FYTIA, new Cache(new MemoryStore(), () => FYTIA.getTime() + 40_000));
      const lines = log.mock.calls.map((c) => String(c[0]));
      log.mockRestore();
      expect(lines.find((l) => l.startsWith("test : liste de GDACS"))).toMatch(/^test : liste de GDACS relue, \d+ systèmes$/);
      expect(lines).toContain("test : avis 24 de Fytia lu (tempête tropicale modérée)");
    });

    it("reads in the scheduled event the advisory of a new episode once, then keeps it", async () => {
      const store = new MemoryStore();
      await prepared(FYTIA, new Cache(store, () => FYTIA.getTime()));
      expect(calls.filter((u) => u.includes("getepisodedata"))).toHaveLength(1);
      calls = [];
      await prepared(FYTIA, new Cache(store, () => FYTIA.getTime()));
      expect(calls.filter((u) => u.includes("getepisodedata") || u.includes("gettimeline"))).toEqual([]);
    });
  });

  it("gives the same answer with a place, still accepted from the clients that send one", async () => {
    const without = body(await cyclones(cache(FYTIA), undefined, FYTIA));
    const withPlace = body(await cyclones(cache(FYTIA), "Saint-Philippe", FYTIA));
    expect(withPlace).toEqual(without);
    expect(body(await cyclones(cache(FYTIA), "nulle part ailleurs", FYTIA)).systemes_actifs).toHaveLength(1);
  });

  it("answers over MCP a call that still sends `lieu`, which the tool no longer lists", async () => {
    const rpc = (body: unknown) => handle(new Request("https://rundata.re/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(body) }), new Cache());
    const tools = (await (await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })).json()).result.tools;
    const tool = tools.find((t: { name: string }) => t.name === "cyclones");
    expect(Object.keys(tool.inputSchema.properties)).toEqual(["nom"]);
    expect(tool.description).toContain("Ni trajectoire, ni position, ni distance, ni prévision");
    const r = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "cyclones", arguments: { lieu: "Saint-Philippe" } } })).json();
    expect(r.error).toBeUndefined();
    expect(r.result.content[0].text).toContain("meteofrance.re/fr/cyclone");
  });

  it("says plainly that nothing is active out of season, with the last system and the season before, by name and dates only", async () => {
    // The two seasons read by the scheduled event (a question reads only the last 15 days).
    const r = body(await cyclones(await prepared(OCTOBER, cache(OCTOBER)), undefined, OCTOBER));
    expect(r.systemes_actifs).toBeUndefined();
    expect(r.resume).toMatch(/^Aucun système tropical actif dans le sud-ouest de l'océan Indien\. Saison 2026-2027 : aucun système pour le moment\. Dernier système : Indusa, du 01\/04\/2026 au 05\/04\/2026\. Consulter le site officiel de Météo-France : https:\/\/meteofrance\.re\/fr\/cyclone$/);
    expect(r.saison_precedente.nom).toBe("2025-2026");
    expect(r.saison_precedente.systemes.map((s: { nom: string }) => s.nom)).toEqual(expect.arrayContaining(["Fytia", "Gezani", "Chenge", "Blossom", "Awo"]));
    expect(Object.keys(r.saison_precedente.systemes.find((s: { nom: string }) => s.nom === "Gezani"))).toEqual(["nom", "du", "au", "centre", "rapport"]);
    expect(r.consulter.meteo_france).toBe("https://meteofrance.re/fr/cyclone");
    expect(r.phases_alerte).toContain("alerte violette");
    // No colour for the pré-alerte: the prefecture dropped its yellow (release of 26/11/2024).
    expect(r.phases_alerte).toContain("la pré-alerte cyclonique (menace dans les jours à venir, s'informer)");
    expect(r.phases_alerte).not.toMatch(/jaune/);
    // A full first page that stops in October 2025: the second one reaches July 2025.
    expect(calls.filter((u) => u.includes("pagenumber=2"))).toHaveLength(1);
    expect(calls.some((u) => u.includes("getepisodedata"))).toBe(false);
  });

  it("gives a question in another data center the seasons the scheduled event kept in the durable store", async () => {
    // The scheduled event in one data center writes the seasons there and in KV; a question elsewhere finds them in KV.
    const kv = new MemoryStore();
    await prepared(OCTOBER, new Cache(new MemoryStore(), () => OCTOBER.getTime(), true, kv));
    calls = [];
    const r = body(await cyclones(new Cache(new MemoryStore(), () => OCTOBER.getTime(), true, kv), undefined, OCTOBER));
    expect(r.saison_precedente.nom).toBe("2025-2026");
    expect(r.saison_precedente.systemes.map((s: { nom: string }) => s.nom)).toEqual(expect.arrayContaining(["Fytia", "Gezani", "Chenge", "Blossom", "Awo"]));
    expect(calls.filter((u) => u.includes("fromDate=2025-07-01"))).toEqual([]);
  });

  it("never says a past season empty when its seasons were not read, and says an empty one over without « pour le moment »", async () => {
    // No scheduled event yet: only the last days are read, and the season before is not said at all.
    const r = body(await cyclones(cache(OCTOBER), undefined, OCTOBER));
    expect(r.saison_precedente).toBeUndefined();
    expect(cyclonesPage("https://rundata.re", { value: r, fetchedAt: OCTOBER, stale: false }, OCTOBER)).not.toContain("Saison passée");
    const vide = { ...r, saison_precedente: { nom: "2025-2026", systemes: [] } } as CyclonesAnswer;
    const page = cyclonesPage("https://rundata.re", { value: vide, fetchedAt: OCTOBER, stale: false }, OCTOBER);
    const passee = page.slice(page.indexOf('id="h-saison-prec"'));
    expect(passee).toContain('<p class="card">Aucun système dans le bassin cette saison.</p>');
    expect(passee).not.toContain("pour le moment");
  });

  it("leads to the kit as /cyclones does, with the plan's own line on the radio and the batteries, until the orange alert", async () => {
    const r = body(await cyclones(cache(OCTOBER), undefined, OCTOBER));
    expect(r.se_preparer).toEqual({
      conseil: "Vérifiez vos réserves (conserves, eau, piles pour radio et lampes, médicaments,…) au sein de votre kit d'urgence",
      d_apres: "dispositif ORSEC Cyclones (arrêté 2026-182), p. 17",
      page: "https://rundata.re/kit-cyclone",
    });
    // The same words as /kit-cyclone, at the same page of the plan.
    expect(SECTIONS.flatMap((x) => x.lignes).some((l) => JSON.stringify(l).includes(SE_PREPARER.conseil) && JSON.stringify(l).includes("17"))).toBe(true);
    // One rule for the page and the tool: none from the orange alert (niveau 3) on.
    expect([undefined, { niveau: -1 }, { niveau: 2 }].map(kitAvantOrange)).toEqual([true, true, true]);
    expect([{ niveau: 3 }, { niveau: 4 }].map(kitAvantOrange)).toEqual([false, false]);
  });

  it("gives no « se préparer » once the orange alert is on, in the tool as on the page (23/11/2026)", async () => {
    // Météo-France's vigilance with the island in orange cyclone alert since the day before.
    meteoFrance({ token: "test" });
    try {
      const store = new MemoryStore();
      const orange = { emise: "2026-10-24T05:00:00Z", zones: { VIGI974: { 10: [{ couleur: 3, debut: "2026-10-23T12:00:00Z" }] } }, suivi: [] };
      await store.put("vigilance", { value: orange, fetchedAt: OCTOBER.getTime() });
      const r = body(await cyclones(new Cache(store, () => OCTOBER.getTime()), undefined, OCTOBER));
      expect(r.alerte_cyclonique).toMatch(/^ALERTE CYCLONIQUE orange/);
      expect(r.ecoles.niveau).toBe(3);
      expect(r).not.toHaveProperty("se_preparer");
      // The radio, still.
      expect(r.radio).toBe(RADIO);
    } finally {
      meteoFrance({});
    }
  });

  it("says the radio as /cyclones does, at all times: the mobile network can fall", async () => {
    const quiet = body(await cyclones(cache(OCTOBER), undefined, OCTOBER));
    expect(quiet.radio).toBe("Écoutez la radio en cas de cyclone\u00a0: le réseau mobile peut tomber.");
    expect(RADIO).toBe(quiet.radio);
    const out: CyclonesAnswer = quiet;
    expect(cyclonesPage("https://rundata.re", { value: out, fetchedAt: OCTOBER, stale: false }, OCTOBER)).toContain(`préfecture de La Réunion</a>. ${RADIO}</p>`);
  });

  it("says so when GDACS does not answer, with Météo-France's link", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const r = await cyclones(cache(OCTOBER), undefined, OCTOBER);
    expect(r).toMatchObject({ isError: true });
    expect(body(r).consulter.meteo_france).toBe("https://meteofrance.re/fr/cyclone");
    expect(body(r).officiel).toBe(OFFICIEL);
  });

  it("shows on /cyclones no system on a map of ours and no figure of ours, and leads to Météo-France's site for the track", async () => {
    const value = body(await cyclones(await prepared(FYTIA), undefined, FYTIA)) as CyclonesAnswer;
    const page = cyclonesPage("https://rundata.re", { value, fetchedAt: FYTIA, stale: false }, FYTIA).replace(/&#39;/g, "'");
    expect(page).toContain('<p class="lead">Trajectoire et bulletins officiels : <a href="https://meteofrance.re/fr/cyclone" rel="noopener">consulter le site officiel de Météo-France</a>.</p>');
    // The map of the basin, the same without a system.
    expect(page.match(/<svg class="map ocean".*?<\/svg>/s)![0]).toBe(basinMap().replace(/&#39;/g, "'"));
    // The top of the page and the active systems; the past cyclones below keep the gusts their stations measured.
    const live = page.slice(0, page.indexOf('id="h-alerte"'));
    expect(live).not.toMatch(/Au plus près|Déplacement|Vent moyen|Cercles à 500|km au |rafales|hPa|Pression/);
    expect(page).toContain("<h3>Fytia <span class=\"note\">tempête tropicale modérée</span></h3><p>Dernier avis du CMRS : 03/02 à 10:00 (heure de La Réunion).</p>");
    expect(page).toContain("<title>Cyclone en ce moment : trajectoire, alerte · 974</title>");
    expect(page).toContain("Néna in siklone pa loin La Rényon ? Gèt si <span class=\"adrweb\">https://<wbr>rundata.<wbr>re/<wbr>cyclones</span> é di amwin sak Météo-France é la préfektir i di.");
    expect(page).toContain("Y a-t-il un cyclone près de La Réunion ? Lis <span class=\"adrweb\">https://<wbr>rundata.<wbr>re/<wbr>cyclones</span> et dis-moi ce qu'en disent Météo-France et la préfecture.");
    const out = body(await cyclones(await prepared(OCTOBER), undefined, OCTOBER)) as CyclonesAnswer;
    const quiet = cyclonesPage("https://rundata.re", { value: out, fetchedAt: OCTOBER, stale: false }, OCTOBER);
    expect(quiet).toContain("<thead><tr><th>Système</th><th>Dates</th></tr></thead>");
    expect(quiet).not.toMatch(/Au plus fort|Vent moyen max|vent moyen sur 10 minutes/);
    // The phases of the prefect's alert and the radio are said here, and no more on /vigilance.
    expect(quiet).toContain(`<h3>Alerte cyclonique</h3>${CYCLONE_SCALE}`);
    expect(quiet).toContain("Écoutez la radio en cas de cyclone");
    const vigilance = vigilancePage("https://rundata.re", null, OCTOBER);
    expect(vigilance).not.toContain("Écoutez la radio");
    // /vigilance is the weather's: its name no longer says the cyclone alert, which is /cyclones's.
    expect(vigilance).toContain("<title>Vigilance météo à La Réunion (974) en direct</title>");
    expect(vigilance).toContain('<h1>Vigilance météo à La Réunion</h1>');
    expect(vigilance).toContain('"position":2,"name":"Vigilance météo"');
    // The fixed description, while the copy is not there yet.
    expect(cyclonesPage("https://rundata.re", null, OCTOBER)).toContain('<meta name="description" content="Cyclones autour de La Réunion (974)\u00a0: systèmes actifs et leur stade selon le CMRS de Météo-France, alerte cyclonique, saisons passées, lien officiel.">');
  });

  it("puts Météo-France's link on /alerte-cyclone and /ecoles-cyclone, even when the alert cannot be read", () => {
    const link = '<p class="lead"><a href="https://meteofrance.re/fr/cyclone" rel="noopener">Consulter le site officiel de Météo-France</a></p>';
    expect(alertePage("https://rundata.re", null)).toContain(link);
    expect(ecolesPage("https://rundata.re", null)).toContain(link);
  });
});
