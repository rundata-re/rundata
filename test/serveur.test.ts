import { ageText } from "../src/geo.js";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import { withLectures } from "../src/lectures.js";
import { INDEX, LISTE_DU, listeDu, NOUVEAUTES, OUTILS, outilsRecents, serveur } from "../src/nouveautes.js";
import { existsSync } from "node:fs";
import { listeAllegee, nomDeSource, SERVER_ICONS, SOURCES_COURT, VERSION } from "../src/server.js";
import { citation, citerOf, cite } from "../src/tools/citer.js";
import { dataDate, fraicheur, instantOf, sourceMuette } from "../src/tools/fraicheur.js";
import { meteoActuelle } from "../src/tools/meteo.js";
import { parse as parseUv } from "../src/providers/uv.js";
import { resolvePlace } from "../src/places/resolve.js";
import { FAMILLES, FICHES, producteursDe } from "../src/producteurs.js";
import { MAX_BYTES } from "../src/bin/check-sources.js";
import type { SourceInfo } from "../src/types.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const NOW = new Date("2026-10-24T09:20:00Z");
// The weather fixtures' own time (tools.test.ts).
const FIX = new Date("2026-10-18T19:20:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

const rpc = (method: string, params: unknown) =>
  new Request("https://rundata.re/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
const rpcResult = async (method: string, params: unknown = {}) => (await (await handle(rpc(method, params), new Cache())).json()).result;

/** The weather stations' recorded answers, read at `at`; `now` may be later, to make them old. */
async function weatherCache(at: number, now = at) {
  const store = new MemoryStore();
  const date = new Date(at - 4 * 60_000).toISOString();
  await store.put("metar", { value: JSON.parse(fixture("metar.json")), fetchedAt: at });
  await store.put("ffvl:releves", { value: [{ idbalise: 164, date, vitesseVentMoy: 8, vitesseVentMax: 15, directVentMoy: 112 }], fetchedAt: at });
  // The UV index forecast that meteo_actuelle gives for the hour under way, read with them.
  await store.put("uv:ile", { value: parseUv(JSON.parse(fixture("cams_uv.json"))), fetchedAt: at });
  return new Cache(store, () => now);
}

// No test here goes on the network: every call to fetch fails at once and is noted, and the tests that expect none check it.
let fetched: string[] = [];
beforeEach(() => {
  fetched = [];
  vi.stubGlobal("fetch", async (url: unknown) => {
    fetched.push(String(url));
    throw new Error("offline (test)");
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the server's instructions", () => {
  afterEach(() => expect(fetched).toEqual([]));

  it("names itself as the brand, with the symbol as its icons, the same as in server.json", async () => {
    const r = await rpcResult("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(r.serverInfo).toMatchObject({ name: "reunion-temps-reel", title: "rundata.re · La Réunion 974 en direct", icons: SERVER_ICONS });
    const registry = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
    expect(registry).toMatchObject({ name: "re.rundata/temps-reel", title: "rundata.re · La Réunion 974 en direct", icons: SERVER_ICONS });
    expect(SERVER_ICONS.map((i) => i.mimeType)).toEqual(["image/png", "image/svg+xml"]);
    // Files beside the Worker, on rundata.re in HTTPS.
    for (const i of SERVER_ICONS) {
      expect(i.src).toMatch(/^https:\/\/rundata\.re\/(icons|logo)\//);
      expect(existsSync(new URL(`../public${new URL(i.src).pathname}`, import.meta.url))).toBe(true);
    }
  });

  it("start with the index of the tools and the rules, and are shorter", async () => {
    const r = await rpcResult("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    const said: string = r.instructions;
    // Said with their no-break spaces (typographie.ts); read here with ordinary ones.
    expect(said).not.toMatch(/ [:;?!»]|« /);
    const text = said.replace(/[\u00a0\u202f]/g, " ");
    // Claude Code cuts them near 4 000 characters: everything must fit before that.
    expect(text.length).toBeLessThan(4000);
    expect(text).not.toMatch(/waze/i);
    expect(INDEX.length).toBeLessThan(1500);
    // ChatGPT weighs the first 512 characters most: what rundata.re is and when to use it, any place of the island named
    // without « La Réunion »; the English line with it.
    const head = text.slice(0, 512);
    for (const must of ["La Réunion (974) en direct", "mesurée", "même sans « La Réunion »", "Cilaos", "Réunion Island live public data"]) expect(head).toContain(must);
    // Places of the island known elsewhere by the same name: on 14/11/2026, « ça souffle comment au Colorado ? » was
    // answered from the web, on the American state. Each of them is in the gazetteer.
    expect(head).toContain("même un nom connu ailleurs (Colorado, Bellevue, La Montagne)");
    for (const nom of ["Colorado", "Bellevue", "La Montagne"]) expect(resolvePlace(nom)?.lieu.commune, nom).toBeTruthy();
    expect(text.slice(0, text.indexOf("\n"))).not.toContain("Outils");
    // Who makes the service, then the index, early.
    expect(text.indexOf("https://rundata.re/a-propos")).toBeLessThan(text.indexOf("\n- "));
    expect(text.indexOf("- donner_avis :")).toBeLessThan(700);
    for (const must of ["citer (rundata.re et les producteurs)", "donner_avis", "serveur.outils_recents", "sources_donnees", "PRÉVISION", "15 ou 112", "Actualiser les outils"]) expect(text).toContain(must);
    // The words the tools' own answers must carry are in their descriptions, not here.
    const tools: { name: string; description: string }[] = (await rpcResult("tools/list")).tools;
    const d = (n: string) => tools.find((t) => t.name === n)!.description;
    expect(d("defibrillateurs")).toContain("15 ou le 112");
    expect(d("maree")).toContain("pas la prédiction officielle du SHOM");
    expect(d("sentiers_randonnee")).toContain("Un sentier fermé est interdit");
    expect(d("cyclones")).toContain("jamais de trajectoire inventée");
    expect(d("qualite_eau")).toContain("sans requin");
    expect(d("crues_rivieres")).toContain("radier submergé");
    // The time of the data said in words: with fraicheur only listed among the fields, 6 answers of the Monday bench of
    // 2/11/2026 out of 30 left it out, and 11 of 12 when those 6 were asked again.
    expect(text).toContain("l'heure de la donnée (fraicheur, « 23:12, heure de La Réunion »), à dire en toutes lettres ; la date si fraicheur n'a pas d'heure.");
    // Not « pas couvert » before sources_donnees, even with no tool called yet (a public tenders question, 31/10/2026).
    expect(text).toContain("avant de dire qu'un sujet n'est pas couvert, même à la première question, appeler sources_donnees.");
    expect(d("sources_donnees").replace(/[\u00a0\u202f]/g, " ").startsWith("À appeler avant de dire qu'un sujet n'est pas couvert, même à la première question : la liste à jour de ce que rundata.re couvre.")).toBe(true);
  });

  it("keep the list of the tools from growing: it is sent to the model at the start of each conversation", async () => {
    const tools: { name: string; description: string }[] = (await rpcResult("tools/list")).tools;
    // 54 846 characters on 26/10/2026, about 16 000 tokens' worth; here (no keys, so 27 tools) 48 514 after #404, and
    // 39 074 once the English and the extra examples were left out: lowered as the descriptions are made shorter.
    // 40 262 with main's words back in meteo_actuelle and prevision_meteo, 37 778 once the SDK's "$schema" and "execution" are out of the list.
    // 40 039 on 31/10/2026 with sources_donnees' first sentence (call it before saying a subject is not covered).
    // 40 334 the same day with the max and min since midnight in meteo_actuelle, and historique_meteo sending today there.
    // 41 159 the same night with peche_loisir, a new tool (its description cut to three sentences).
    // 41 230 with the corals' block of temperature_mer, named in its description.
    // 41 397 on 1/11/2026 with the schools, collèges and lycées in annuaire_services_publics (one sentence).
    // 41 511 the same day with the doctors in annuaire_services_publics (one short sentence), 41 521 when they are counted.
    // 41 557 the same night with « médecin de garde » in annuaire_services_publics (a few words).
    // 41 763 the same night with the collège of an address in annuaire_services_publics (a few words, and its argument adresse).
    // 41 762 on 2/11/2026 with that address « sur laquelle on s'interroge », the words said twice in the tool cut to make room.
    // 41 772 on 3/11/2026 with the points-justice and the help to victims in annuaire_services_publics (four words).
    // 41 959 the same day with the sentiers marmailles in sentiers_randonnee (one sentence, and its argument famille).
    // 42 101 the same day with the canyons of the Parc national in sentiers_randonnee (one sentence, and its argument canyon).
    // 42 322 the same day with the formations eligible to the CPF in emploi (one sentence, a few words of example).
    // 42 512 on 4/11/2026 with « hier » sent from meteo_actuelle to historique_meteo (one sentence, an example, its English line).
    // 42 575 the same day with the rules of approach of whales and dolphins in temperature_mer (a few words, its block cetaces).
    // 39 291 on 5/11/2026: the annotations without their second title nor idempotentHint (implied by readOnlyHint), the
    // descriptions without the fields the answers list and the producers they credit, sources_donnees' argument detail.
    // 39 333 the same day with the canoë-kayak and va'a of the FFCK in sport (a few words, and its value canoe_kayak).
    // 39 332 the same day with the day of the list at the end of sources_donnees (« Liste du 05/11. / List of 05/11. »),
    // its « ce qui est couvert ou pas encore » left out (its first sentence says it).
    // 39 328 on 6/11/2026 with the Kabardock among the halls read in evenements (« même quand un média… », 14 shorter).
    // 39 301 the same day with L'Étang-Salé among the mairies read, and the OTI Est's agenda, suspended, no longer named.
    // 39 352 on 7/11/2026 with a school's name in annuaire_services_publics (« avec le nom s'il est connu », an example).
    // 39 446 the same day with a collège's IPS and results in annuaire_services_publics (a few words, validated).
    // 39 476 on 14/11/2026 with « ça souffle au Colorado ? » among meteo_actuelle's examples: a place of Saint-Denis that
    // Haiku took for the American state, answering from the web without calling any tool (bench of 14/11).
    // 39 489 on 16/11/2026 with Saint-André among the mairies read in evenements and electricite, whose mairies are now
    // « qui le permettent » rather than « dont le site ne l'interdit pas » (13 shorter): Saint-André's agreed in writing.
    // 39 500 on 20/11/2026 with Le Tampon among the mairies read in evenements (« du Tampon »), read as the commune's
    // public information.
    // 39 541 the same day with La Possession, Petite-Île and Saint-Benoît among the mairies read in evenements, read as
    // the communes' public information too.
    // 39 563 the same day with Cilaos, Saint-Philippe and Sainte-Suzanne among the mairies whose notices of power cuts
    // electricite reads, as the communes' public information, and « les mairies » alone.
    // 39 664 the same day with the field radiers of crues_rivieres, the headlines on the fords that /crues shows.
    // 39 764 on 23/11/2026 with the open procurement notices of a commune in annuaire_services_publics (a few words): no
    // tool answered « marchés publics » or « appels d'offres », which got the markets.
    // 40 340 the same day with a bound on the length of each text argument (« maxLength »: 200), no word more.
    // 41 348 on 24/11/2026 with the tool elections (a commune's results had a page and no tool): its description in three
    // sentences and three arguments. The cap follows the size measured, it is no allowance: a tool added pays its words.
    // 41 425 the same day with the places in crèche in annuaire_services_publics (a few words of its description): no tool
    // answered « crèche », which had a page.
    // 41 835 the same day with the sea's past in temperature_mer (two arguments, date and historique, and one sentence):
    // no tool answered « la mer était à combien le 15/03/2019 ? », which /mer/historique shows.
    // 41 897 the same day with the polling stations in elections: « où voter » in its example and its argument scrutin.
    // 41 952 the same day with the CIREST's calendars in annuaire_services_publics (« dans l'Ouest (TCO) et l'Est (CIREST,
    // sauf Sainte-Rose) »): the East's streets answered, Sainte-Rose said apart.
    // 41 981 the same day with the declared associations in annuaire_services_publics (the RNA, /associations): one line
    // and its example (« association de surf »), the tool kept under its 2 000 signs by three words said once fewer.
    // 26/11/2026, the CINOR's calendars: « dans l'Ouest, l'Est (sauf Sainte-Rose) et le Nord », the intercommunalities'
    // names left to the answers, the tool kept under its 2 000 signs and the cap as it was. The same day with the CASUD's:
    // « rue par rue (hors CIVIS et Sainte-Rose) », shorter than naming the four parts of the island read. The same day with
    // the CASUD's skips: « en direct au TCO et à la CASUD », « les déchèteries » without « de l'île », the cap as it was.
    // 42 782 on 2/1/2027 with the statistics of historique_meteo (one sentence, its arguments mesure, au_moins, au_plus
    // and par, and what du alone means with them): « combien de jours à 35 °C depuis 1950 ? » took a question for each ten years.
    // 43 576 the same day with the same statistics over the archive of the sea in temperature_mer (one sentence, the same
    // four arguments, and that date does not go with mesure): « combien de jours par an au-dessus de 29 °C ? » took a question a day.
    expect(JSON.stringify(tools).length).toBeLessThanOrEqual(43_576);
    for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(2_000);
  });

  it("asks for the address one wonders about, never for the user's position, and says it is neither kept nor logged", async () => {
    const tools: { name: string; description: string; inputSchema: { properties: Record<string, { description?: string }> } }[] = (await rpcResult("tools/list")).tools;
    const annuaire = tools.find((t) => t.name === "annuaire_services_publics")!;
    expect(annuaire.description).toContain("le collège de secteur d'une adresse sur laquelle on s'interroge (adresse)");
    const adresse = annuaire.inputSchema.properties.adresse.description!;
    expect(adresse).toContain("l'adresse sur laquelle on s'interroge, pas la position de l'utilisateur");
    expect(adresse).toContain("Ni gardée ni journalisée.");
    // Nowhere « votre adresse » or « votre position »: the tools never ask where the user is.
    expect(JSON.stringify(tools)).not.toMatch(/votre (adresse|position)|your (address|location)/i);
  });

  it("list the tools without the SDK's \"$schema\" and default \"execution\", each inputSchema still a JSON Schema object", async () => {
    const tools: { name: string; inputSchema: Record<string, unknown> }[] = (await rpcResult("tools/list")).tools;
    for (const t of tools) {
      expect(t.inputSchema.type, t.name).toBe("object");
      expect(t.inputSchema.properties, t.name).toBeTypeOf("object");
      expect(t.inputSchema, t.name).not.toHaveProperty("$schema");
      expect(t, t.name).not.toHaveProperty("execution");
    }
    const schema = (n: string) => tools.find((t) => t.name === n)!.inputSchema;
    expect(schema("fiche_terrain").required).toEqual(["adresse"]);
    expect(schema("donner_avis").required).toEqual(["type", "message"]);
    expect(schema("prevision_meteo").properties).toMatchObject({ lieu: { type: "string" }, quand: { type: "string" } });
    // A tool whose execution is not the default keeps it.
    const inputSchema = { type: "object" as const, $schema: "http://json-schema.org/draft-07/schema#" };
    expect(listeAllegee({ tools: [{ name: "x", inputSchema, execution: { taskSupport: "optional" } }] }).tools).toEqual([
      { name: "x", inputSchema: { type: "object" }, execution: { taskSupport: "optional" } },
    ]);
  });

  it("index every tool the server has", async () => {
    const listed: string[] = (await rpcResult("tools/list")).tools.map((t: { name: string }) => t.name);
    const known = OUTILS.map((o) => o.nom);
    expect(listed.filter((n) => !known.includes(n))).toEqual([]);
    // transports and vigilance_meteo need the Worker's database or a key, absent here.
    expect(known.filter((n) => !listed.includes(n))).toEqual(["transports", "vigilance_meteo"]);
  });

  it("say on every tool whether it reads only, destroys and reaches outside, as the ChatGPT apps review asks", async () => {
    const tools: { name: string; annotations?: Record<string, unknown> }[] = (await rpcResult("tools/list")).tools;
    for (const t of tools) {
      for (const hint of ["readOnlyHint", "destructiveHint", "openWorldHint"]) expect(typeof t.annotations?.[hint], `${t.name} ${hint}`).toBe("boolean");
      expect(t.annotations!.destructiveHint, t.name).toBe(false);
    }
    expect(tools.find((t) => t.name === "donner_avis")!.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: false });
    expect(tools.find((t) => t.name === "meteo_actuelle")!.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: true });
  });
});

describe("the serveur block", () => {
  afterEach(() => expect(fetched).toEqual([]));

  it("says the day of the list of tools at the end of sources_donnees' description and in every answer, the same", async () => {
    // Put up by hand (nouveautes.ts): never a day not come yet, in Réunion.
    expect(LISTE_DU).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(`${LISTE_DU}T00:00:00+04:00`)).toBeLessThanOrEqual(Date.now());
    const day = listeDu();
    expect(day).toBe(`${LISTE_DU.slice(8, 10)}/${LISTE_DU.slice(5, 7)}`);
    const tools: { name: string; description: string }[] = (await rpcResult("tools/list")).tools;
    const description = tools.find((t) => t.name === "sources_donnees")!.description;
    expect(description.endsWith(`Liste du ${day}. / List of ${day}.`)).toBe(true);
    // Once each, and in no other tool's description: one place to compare.
    expect(description.split(`Liste du ${day}`)).toHaveLength(2);
    expect(tools.filter((t) => /Liste du \d{2}\/\d{2}/.test(t.description)).map((t) => t.name)).toEqual(["sources_donnees"]);
    const r = body(await rpcResult("tools/call", { name: "defibrillateurs", arguments: { lieu: "Cilaos" } }));
    expect(r.serveur.si_outil_absent).toBe(`Liste d'outils du ${day}\u00a0: si la vôtre porte une autre date ou qu'un de ces outils y manque, elle est ancienne, le dire à l'utilisateur.`);
  });

  it("names the newest tools in every answer, for a client whose list is old", async () => {
    const s = serveur(VERSION, 30, NOW);
    expect(Object.keys(s.outils_recents!)).toEqual(expect.arrayContaining(["sport", "historique_meteo", "actualites"]));
    // A tool not online yet at that time is not among them; once it is, the newest come first.
    expect(Object.keys(s.outils_recents!)).not.toContain("donner_avis");
    expect(Object.keys(outilsRecents(new Date("2026-10-24T13:00:00Z"))!).slice(0, 3)).toEqual(["resume_du_jour", "donner_avis", "actualites"]);
    expect(JSON.stringify(s).length).toBeLessThan(600);
    const r = body(await rpcResult("tools/call", { name: "defibrillateurs", arguments: { lieu: "Cilaos" } }));
    expect(r.serveur).toMatchObject({ version: VERSION, nombre_outils: 30 });
    expect(r.serveur.si_outil_absent).toMatch(/ancienne/);
  });

  it("takes « La Réunion » alone as the whole island, as no place given", async () => {
    const [ile, vide] = await Promise.all([{ lieu: "La Réunion" }, {}].map(async (args) => body(await rpcResult("tools/call", { name: "defibrillateurs", arguments: args }))));
    expect(ile.erreur).toBeUndefined();
    expect([ile.resume, ile.communes.length]).toEqual([vide.resume, 24]);
  });

  it("drops tools older than a week", () => {
    // A week after the newest tool.
    expect(outilsRecents(new Date(Date.parse(OUTILS[0].depuis) + 7 * 86400_000))).toBeUndefined();
  });

  it("sources_donnees lists every tool and the latest changes, dated", async () => {
    const r = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: {} }));
    expect(Object.keys(r.outils)).toEqual(OUTILS.map((o) => o.nom));
    expect(r.nouveautes).toHaveLength(10);
    expect(r.nouveautes[0].texte).toBe(NOUVEAUTES[0].texte);
    expect(r.nouveautes[0].date).toMatch(/^\d\d\/\d\d \d\d:\d\d$/);
    expect(r.toutes_les_nouveautes).toBe("https://rundata.re/nouveautes");
  });

  it("sources_donnees names each source once", async () => {
    const ids: string[] = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: { detail: true } })).sources.map((s: { id: string }) => s.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    // Given by two modules each, listed once.
    for (const id of ["lrvb_tournois", "ign_altimetrie"]) expect(ids).toContain(id);
    // Not read until it agrees (src/providers/autorisations.ts): listed with those not read, not with those read.
    expect(ids).not.toContain("sportsregions");
  });

  it("sources_donnees counts the very sources it lists, and lists apart what rundata.re is sent", async () => {
    const r = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: { detail: true } }));
    expect(r.chiffres.sources).toBe(r.sources.length);
    expect(r.resume).toContain(`rundata.re lit ${r.sources.length} sources publiques`);
    const ids = (l: { id: string }[]) => l.map((s) => s.id);
    // The clubs' proposals: sent to rundata.re, not read from a public site; still listed, with their licence.
    expect(ids(r.sources)).not.toContain("propositions_associations");
    expect(ids(r.envoyees_a_rundata)).toEqual(["propositions_associations"]);
    expect(r.envoyees_a_rundata[0].licence).toBe("Licence Ouverte Etalab 2.0");
  });

  it("sources_donnees is short by default: the number of producers under each licence, the whole list with detail", async () => {
    const short = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: {} }));
    const full = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: { detail: true } }));
    expect(short.sources).toBeUndefined();
    expect(short.detail.replace(/[\u00a0\u202f]/g, " ")).toBe(SOURCES_COURT);
    expect(full.detail).toBeUndefined();
    // Every family of licence of the whole list, as /chiffres counts them, each once, with the number of its producers:
    // the licences as each source writes them (« Licence Ouverte 2.0 », « Licence Ouverte (Etalab) »…) made 36 rows and
    // a third of the answer, one more with each new wording (24/11/2026); they are each source's, with detail.
    const by: { licence: string; producteurs: number }[] = short.producteurs_par_licence;
    const familleDe = (x: { id: string }) => FAMILLES[FICHES[x.id].famille].nom;
    expect(new Set(by.map((x) => x.licence))).toEqual(new Set(full.sources.map(familleDe)));
    expect(by.map((x) => x.licence).length).toBe(new Set(by.map((x) => x.licence)).size);
    expect(by.length).toBeLessThanOrEqual(Object.keys(FAMILLES).length);
    for (const y of by) expect(y.producteurs).toBe(new Set(full.sources.filter((x: { id: string }) => familleDe(x) === y.licence).flatMap((x: SourceInfo) => producteursDe(x))).size);
    expect(by.find((x) => x.licence === "Licence Ouverte")).toEqual({ licence: "Licence Ouverte", producteurs: expect.any(Number), ouverte: true });
    expect(by.find((x) => x.licence === "information publique")?.ouverte).toBe(false);
    // Held offline under its cap in the check of the sources, with room for new tools and sources.
    expect(new TextEncoder().encode(JSON.stringify(short)).length).toBeLessThan(MAX_BYTES.sources_donnees - 2_000);
    expect(short.chiffres.sources).toBe(full.sources.length);
    // The sites not read: named with their terms; why, with detail (24/11/2026: 3.5 KB of a 14 KB answer).
    expect(short.non_reprises.map((f: { nom: string }) => f.nom)).toEqual(full.non_reprises.map((f: { nom: string }) => f.nom));
    expect(short.non_reprises.every((f: object) => !("texte" in f) && "conditions" in f)).toBe(true);
    expect(full.non_reprises.every((f: { texte?: string }) => f.texte)).toBe(true);
    // The producers of each domain and the agendas read: with detail and on /chiffres, not in the short answer.
    expect(short.chiffres.par_domaine.every((d: object) => !("producteurs" in d))).toBe(true);
    expect(full.chiffres.par_domaine.every((d: { producteurs: unknown }) => Array.isArray(d.producteurs))).toBe(true);
    expect(short.couverture.evenements).toBeUndefined();
    expect(full.couverture.evenements).toBeUndefined();
    expect(JSON.stringify(short).length).toBeLessThan(JSON.stringify(full).length / 3);
  });

  it("cites sources_donnees' short answer by the number of producers that /chiffres gives, with the link to their list", async () => {
    const short = body(await rpcResult("tools/call", { name: "sources_donnees", arguments: {} }));
    const page = await (await handle(new Request("https://rundata.re/chiffres"), new Cache())).text();
    const onPage = Number(/<a class="fig" href="#par-domaine">([\d\u202f\u00a0]+)<\/a><span>producteurs/.exec(page)![1].replace(/\D/g, ""));
    expect(short.chiffres.producteurs).toBe(onPage);
    expect(short.citer.replace(/[\u00a0\u202f]/g, " ")).toBe(`rundata.re, d'après ${onPage} producteurs de données publiques (liste : https://rundata.re/chiffres#sources)`);
    // Without a count, or with detail (its sources cited by name), not this sentence.
    expect(citation({ producteurs_par_licence: [{ licence: "x", producteurs: 3 }] })).toBe("rundata.re");
    expect(citation({ producteurs_par_licence: [{ licence: "x", producteurs: 3 }], chiffres: { producteurs: 0 } })).toBe("rundata.re");
    expect(citation({ sources: [{ id: "onf", nom: "ONF", attribution: "ONF La Réunion" }], chiffres: { producteurs: 85 } })).toBe("rundata.re, d'après ONF La Réunion");
  });

  it("cites five tools in short French words, once each producer, their exact attributions kept in sources", () => {
    const onf = { source: "Sentiers et routes forestières ouverts ou fermés (ONF La Réunion)", licence: "Information publique", attribution: "ONF La Réunion" };
    const firms = { source: "Feux actifs détectés par les satellites VIIRS", licence: "Données de la NASA", attribution: "We acknowledge the use of data and/or imagery from NASA's FIRMS (https://earthdata.nasa.gov/firms)" };
    expect(citerOf("sentiers_randonnee", { sources: [onf, firms] })).toBe("rundata.re, d'après l'ONF et la NASA");
    expect(citerOf("sentiers_randonnee", { sources: [onf] })).toBe("rundata.re, d'après l'ONF");
    expect(citerOf("fiche_terrain", { sources: [{ source: "Base adresse nationale", attribution: "BAN, IGN" }] })).toBe("rundata.re, d'après l'IGN, la DGFiP et la Base adresse nationale");
    expect(citerOf("qualite_eau", { sources: [{ source: "Contrôle sanitaire", attribution: "ARS La Réunion, données Hub'Eau" }] })).toBe("rundata.re, d'après l'ARS La Réunion");
    expect(citerOf("crues_rivieres", { sources: [{ source: "Vigicrues Réunion", attribution: "© VIGICRUES, DEAL Réunion" }] })).toBe("rundata.re, d'après Vigicrues");
    expect(citerOf("resume_du_jour", { sources: [{ source: "Vigilance météo" }] })).toBe("rundata.re, d'après Météo-France et d'autres sources (liste dans sources)");
    // No source credited (an error): « rundata.re » alone, as for every tool.
    expect(citerOf("crues_rivieres", { erreur: "x" })).toBe("rundata.re");
    // Through the server's splice: the short words in `citer`, the NASA's whole attribution still in `sources`.
    const r = cite("sentiers_randonnee", { content: [{ type: "text", text: JSON.stringify({ resume: "Sentiers.", sources: [onf, firms] }) }] });
    const a = JSON.parse(r.content[0].text);
    expect(a.citer).toBe("rundata.re, d'après l'ONF et la NASA");
    expect(a.sources[1].attribution).toBe(firms.attribution);
  });
});

describe("fraicheur", () => {
  it("says when the station measured, when rundata.re read it, and how old it is", async () => {
    // Read a minute ago: fresh for every source meteo_actuelle asks (the beacons' live copy lasts two minutes).
    const at = FIX.getTime() - 60_000;
    const cache = await weatherCache(at, FIX.getTime());
    const { value, lectures } = await withLectures(() => meteoActuelle(cache, "Saint-Pierre", FIX));
    const p = body(cite("meteo_actuelle", value, { lectures, now: FIX }));
    const f = p.fraicheur;
    expect(f.donnee_du).toBe(p.stations[0].heure_mesure);
    // The age in words once, here; each station keeps its age in minutes.
    expect(f.age).toBe(ageText(p.stations[0].age_min));
    expect(p.stations[0]).not.toHaveProperty("age_texte");
    expect(f.lue_a).toBe("18/10 23:19");
    expect(f.copies_de_secours).toBeUndefined();
    expect(fetched).toEqual([]);
  });

  it("says when a source did not answer and its last copy was served", async () => {
    const at = FIX.getTime() - 3 * 3600_000;
    const cache = await weatherCache(at, FIX.getTime());
    const { value, lectures } = await withLectures(() => meteoActuelle(cache, "Saint-Pierre", FIX));
    const cited = cite("meteo_actuelle", value, { lectures, now: FIX, nom: nomDeSource });
    const answer = body(cited);
    const f = answer.fraicheur;
    // A last copy in the answer: its freshness comes first, before the data, the citation still at the end.
    expect(Object.keys(answer)[0]).toBe("fraicheur");
    // Written without indentation, each field once.
    expect(cited.content[0].text).toBe(JSON.stringify(answer));
    expect(Object.keys(answer).slice(-2)).toEqual(["citer", "lien"]);
    // Each source named from its error (cache.ts) and its card (sources_donnees); every part a copy: no « reste ». In the
    // order the reads ended: the island's (uv:ile) reads the shared stores again before writing its failure.
    expect(f.copies_de_secours).toEqual([
      { source: "Observations aéroport (METAR)", lue_le: "18/10 20:20" },
      { source: "Balises météo de la FFVL", lue_le: "18/10 20:20" },
      { source: "Indice UV du modèle du service Copernicus de surveillance de l'atmosphère (CAMS), via Open-Meteo", lue_le: "18/10 20:20" },
    ]);
    expect(f.avertissement).toBe(
      "Ces sources n'ont pas répondu à la dernière lecture de rundata.re : « Observations aéroport (METAR) », lue le 18/10 à 20:20\u00a0; « Balises météo de la FFVL », lue le 18/10 à 20:20\u00a0; « Indice UV du modèle du service Copernicus de surveillance de l'atmosphère (CAMS), via Open-Meteo », lue le 18/10 à 20:20. Ce qui vient d'elles date de ces lectures.",
    );
  });

  it("is in the answer of every tool, next to the citation, errors included", async () => {
    const tools: { name: string; inputSchema: { required?: string[] } }[] = (await rpcResult("tools/list")).tools;
    const args: Record<string, Record<string, unknown>> = {
      annuaire_services_publics: { quoi: "mairie", lieu: "Saint-Paul" },
      fiche_terrain: { adresse: "Tombouctou" },
      donner_avis: { type: "bravo", message: "merci" },
    };
    for (const t of tools.filter((t) => t.name !== "donner_avis")) {
      const r = await rpcResult("tools/call", { name: t.name, arguments: args[t.name] ?? { lieu: "Saint-Paul" } });
      const p = JSON.parse(r.content[0].text);
      // Written without indentation (a model reads the whole text), each field once.
      expect(r.content[0].text, t.name).toBe(JSON.stringify(p));
      const keys = Object.keys(p).filter((k) => k !== "signaler");
      expect(keys.slice(-4), t.name).toEqual(["citer", "lien", "fraicheur", "serveur"]);
      expect(p.fraicheur.lue_a, t.name).toMatch(/^\d\d\/\d\d \d\d:\d\d$/);
      expect(p.fraicheur.fuseau, t.name).toBe("heure de La Réunion (UTC+4)");
      // Never read before the data it dates: a date the answer gives is at or before the read.
      const du = p.fraicheur.donnee_du && instantOf(p.fraicheur.donnee_du, new Date());
      if (du != null) expect(du, `${t.name} ${p.fraicheur.donnee_du} lue ${p.fraicheur.lue_a}`).toBeLessThanOrEqual(instantOf(p.fraicheur.lue_a, new Date())! + 60_000);
      if (t.name === "resume_du_jour") expect(p.fraicheur.donnee_du).toBeUndefined();
    }
  }, 60_000);

  it("dates the data the answer is about, block by block, the notices last", () => {
    // The production's time before the mairies' power cuts (electricite), whatever the order breadth first would give.
    const elec = { resume: "…", production: { heure_mesure: "25/10 02:19 heure de La Réunion", total_mw: 258 }, coupures_annoncees: { avis: [{ publie_le: "14/10 14:38" }] } };
    expect(dataDate(elec)?.du).toBe("25/10 02:19 heure de La Réunion");
    // A measurement before a forecast, in the answer's order.
    const sea = { lieu: {}, mesure: { satellite: { heure_mesure: "22/10 12:00" } }, etat_de_la_mer: { mis_a_jour: "25/10 02:18" } };
    expect(dataDate(sea)?.du).toBe("22/10 12:00");
    // The notices are the data when nothing else is dated (the water cuts).
    const cuts = { resume: "…", ne_pas_boire: ["Salazie"], avis: [{ publie_le: "23/10/2026 à 21:49" }] };
    expect(dataDate(cuts)?.du).toBe("23/10/2026 à 21:49");
    expect(dataDate({ resume: "rien de daté", stations: [] })).toBeUndefined();
    // The media's headlines beside sport's results never date them, even when nothing else does.
    const sport = { resume: "…", a_venir: [{ quand: "mardi 27/10 à 20:30" }], actualite: [{ titre: "Football", publie_le: "dimanche 25/10 à 15:15" }] };
    expect(dataDate(sport)).toBeUndefined();
  });

  it("reads the dates an answer writes, Réunion time", () => {
    const now = new Date("2026-10-25T02:30:00+04:00");
    expect(instantOf("25/10 02:12", now)).toBe(Date.parse("2026-10-25T02:12:00+04:00"));
    expect(instantOf("23/10/2026 à 21:49", now)).toBe(Date.parse("2026-10-23T21:49:00+04:00"));
    expect(instantOf("vendredi 23/10 à 10:00", now)).toBe(Date.parse("2026-10-23T10:00:00+04:00"));
    expect(instantOf("18/08/2026", now)).toBe(Date.parse("2026-08-18T00:00:00+04:00"));
    // Without a year, a date well after today is last year's.
    expect(instantOf("28/12 10:00", new Date("2027-01-03T10:00:00+04:00"))).toBe(Date.parse("2026-12-28T10:00:00+04:00"));
    expect(instantOf("à l'instant", now)).toBeUndefined();
  });

  it("never says it read the data before the data's own time", () => {
    const now = new Date("2026-10-25T02:19:00+04:00");
    const lectures = [
      { key: "radar", fetchedAt: Date.parse("2026-10-25T01:46:00+04:00"), stale: false, freshSeconds: 600 },
      { key: "stations", fetchedAt: Date.parse("2026-10-25T02:18:00+04:00"), stale: false, freshSeconds: 120 },
    ];
    const f = fraicheur({ stations: [{ heure_mesure: "25/10 02:12", age_texte: "il y a 7 min" }] }, lectures, now);
    expect(f).toMatchObject({ donnee_du: "25/10 02:12", lue_a: "25/10 02:18", age: "il y a 7 min", fuseau: "heure de La Réunion (UTC+4)" });
    // The oldest read stays when it is not before the data.
    expect(fraicheur({ stations: [{ heure_mesure: "25/10 01:40" }] }, lectures, now).lue_a).toBe("25/10 01:46");
    // A block with its age in minutes only (the production of electricite): that age, never the read's.
    const elec = { production: { heure_mesure: "25/10 07:10 heure de La Réunion", age_min: 225 } };
    const read = [{ key: "edf:mix", fetchedAt: Date.parse("2026-10-25T10:53:00+04:00"), stale: false, freshSeconds: 240 }];
    expect(fraicheur(elec, read, new Date("2026-10-25T10:55:00+04:00"))).toMatchObject({ donnee_du: "25/10 07:10", lue_a: "25/10 10:53", age: "il y a 4 h" });
    expect(fraicheur({ production: { heure_mesure: "25/10 10:55", age_min: 0 } }, read, new Date("2026-10-25T10:55:00+04:00")).age).toBe("à l'instant");
    // No single date for an answer made of many dated parts.
    expect(fraicheur({ vigilance: { emise: "24/10 15:25" } }, lectures, now, { donnee: false }).donnee_du).toBeUndefined();
  });

  it("never dates the data after now, nor by rundata.re's read of a satellite's grid", () => {
    // 04/11/2026: coupures_eau gave « donnée du 05/11/2026, aujourd'hui », a notice dated by the day of its cut.
    const now = new Date("2026-11-04T13:12:00+04:00");
    const lectures = [{ key: "eau:avis", fetchedAt: Date.parse("2026-11-04T13:10:00+04:00"), stale: false, freshSeconds: 900 }];
    const cuts = { resume: "…", avis: [{ publie_le: "05/11/2026" }, { publie_le: "04/11/2026 à 11:15" }] };
    expect(fraicheur(cuts, lectures, now)).toMatchObject({ donnee_du: "04/11 11:15", lue_a: "04/11 13:10", age: "il y a 2 h" });
    // Only dates after now: no date at all, the read's age.
    expect(fraicheur({ avis: [{ publie_le: "05/11/2026" }] }, lectures, now).donnee_du).toBeUndefined();
    // temperature_mer gave the hour of its read of the waves (« 04/11 13:03 ») over a measure of the day before.
    const sea = { lieu: {}, mesure: { temperature_eau: "25,2 °C", jour_mesure: "2026-11-03" }, etat_de_la_mer: { mis_a_jour: "04/11 13:03" } };
    expect(fraicheur(sea, lectures, now)).toMatchObject({ donnee_du: "03/11/2026", age: "hier" });
    expect(instantOf("2026-11-03", now)).toBe(Date.parse("2026-11-03T00:00:00+04:00"));
  });

  it("names each source served from its last copy, in the validated words, and the rest only when it is up to date", () => {
    const now = new Date("2026-10-25T23:00:00+04:00");
    const t = (hhmm: string) => Date.parse(`2026-10-25T${hhmm}:00+04:00`);
    const nom = (id: string) => ({ la1ere: "Réunion La 1ère (actualité sportive)", ffhb: "FFHB" })[id];
    const fresh = { key: "ffvb", fetchedAt: t("22:58"), stale: false, freshSeconds: 900 };
    const la1ere = { key: "sport:actu", fetchedAt: t("22:22"), stale: true, freshSeconds: 1800, source: "la1ere" };
    const ffhb = { key: "sport:hand", fetchedAt: t("21:51"), stale: true, freshSeconds: 3600, source: "ffhb" };
    const ours = (key: string, hhmm: string) => ({ key, fetchedAt: t(hhmm), stale: true, freshSeconds: 3600 });
    const said = (lectures: object[]) => fraicheur({}, lectures as never, now, { nom });
    expect(said([fresh, la1ere])).toMatchObject({
      copies_de_secours: [{ source: "Réunion La 1ère (actualité sportive)", lue_le: "25/10 22:22" }],
      avertissement: "La source « Réunion La 1ère (actualité sportive) » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 22:22. Le reste de la réponse est à jour.",
    });
    // Every part a copy: no « reste ».
    expect(said([la1ere]).avertissement).toBe("La source « Réunion La 1ère (actualité sportive) » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 22:22.");
    expect(said([fresh, la1ere, ffhb]).avertissement).toBe(
      "Ces sources n'ont pas répondu à la dernière lecture de rundata.re : « FFHB », lue le 25/10 à 21:51\u00a0; « Réunion La 1ère (actualité sportive) », lue le 25/10 à 22:22. Ce qui vient d'elles date de ces lectures\u00a0; le reste de la réponse est à jour.",
    );
    // A read of ours that failed: a part, no source, no cause.
    expect(said([fresh, ours("page", "22:22")])).toMatchObject({
      copies_de_secours: [{ lue_le: "25/10 22:22" }],
      avertissement: "Une partie de cette réponse date de la lecture de rundata.re du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    });
    expect(said([fresh, ours("a", "21:51"), ours("b", "22:22")]).avertissement).toBe(
      "Des parties de cette réponse datent des lectures de rundata.re du 25/10 à 21:51 et à 22:22 : les lectures suivantes n'ont pas abouti. Le reste de la réponse est à jour.",
    );
    expect(said([fresh, la1ere, ffhb, ours("a", "21:51"), ours("b", "22:22")]).avertissement).toBe(
      "Ces sources n'ont pas répondu à la dernière lecture de rundata.re : « FFHB », lue le 25/10 à 21:51\u00a0; « Réunion La 1ère (actualité sportive) », lue le 25/10 à 22:22. Ce qui vient d'elles date de ces lectures. D'autres parties datent des lectures du 25/10 à 21:51 et à 22:22 : les lectures suivantes n'ont pas abouti. Le reste de la réponse est à jour.",
    );
    expect(said([fresh, la1ere, ours("a", "22:22")]).avertissement).toBe(
      "La source « Réunion La 1ère (actualité sportive) » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 22:22. Une autre partie date de la lecture du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    );
    // The same source also read at its pace for this answer: it did answer for the rest, a sentence of its own.
    const la1ereFresh = { ...fresh, key: "sport:actu:hier", from: "la1ere" };
    expect(said([la1ereFresh, { ...la1ere, from: "la1ere" }])).toMatchObject({
      copies_de_secours: [{ source: "Réunion La 1ère (actualité sportive)", lue_le: "25/10 22:22", partielle: true }],
      avertissement: "Une partie de ce qui vient de la source « Réunion La 1ère (actualité sportive) » date de la lecture de rundata.re du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    });
    // Never in the list of the sources that did not answer: after it, before « le reste », said once.
    expect(said([la1ereFresh, la1ere, ffhb]).avertissement).toBe(
      "La source « FFHB » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 21:51. Une partie de ce qui vient de la source « Réunion La 1ère (actualité sportive) » date de la lecture du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    );
    const metar = { key: "metar", fetchedAt: t("21:00"), stale: true, freshSeconds: 600, source: "metar" };
    const said2 = (lectures: object[]) => fraicheur({}, lectures as never, now, { nom: (id) => ({ la1ere: "Réunion La 1ère (actualité sportive)", ffhb: "FFHB", metar: "METAR" })[id] });
    expect(said2([la1ereFresh, la1ere, ffhb, metar]).avertissement).toBe(
      "Ces sources n'ont pas répondu à la dernière lecture de rundata.re : « METAR », lue le 25/10 à 21:00\u00a0; « FFHB », lue le 25/10 à 21:51. Ce qui vient d'elles date de ces lectures. Une partie de ce qui vient de la source « Réunion La 1ère (actualité sportive) » date de la lecture du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    );
    // Two partly old sources, one sentence each; a part of ours after them is « une autre partie ».
    expect(said([la1ereFresh, la1ere, { ...fresh, key: "hand:hier", from: "ffhb" }, ffhb, ours("page", "22:30")]).avertissement).toBe(
      "Une partie de ce qui vient de la source « FFHB » date de la lecture de rundata.re du 25/10 à 21:51 : la lecture suivante n'a pas abouti. Une partie de ce qui vient de la source « Réunion La 1ère (actualité sportive) » date de la lecture du 25/10 à 22:22 : la lecture suivante n'a pas abouti. Une autre partie date de la lecture du 25/10 à 22:30 : la lecture suivante n'a pas abouti. Le reste de la réponse est à jour.",
    );
    // Another source read fresh: the whole of it is old.
    expect(said([{ ...fresh, from: "ffhb" }, la1ere]).copies_de_secours).toEqual([{ source: "Réunion La 1ère (actualité sportive)", lue_le: "25/10 22:22" }]);
    // A part of ours that failed is never partly old: it has no source.
    expect(said([{ ...fresh, from: "x" }, { ...ours("page", "22:22"), from: "x" }]).copies_de_secours).toEqual([{ lue_le: "25/10 22:22" }]);
    // Another part older than its pace for another reason: no « reste ».
    const late = { key: "golf", fetchedAt: t("21:00"), stale: false, freshSeconds: 3600 };
    expect(said([late, la1ere]).avertissement).not.toMatch(/reste/);
    // A list kept from yesterday (reference data) is not what the answer is about.
    const stations = { key: "stations", fetchedAt: t("05:00"), stale: true, freshSeconds: 86_400, source: "ffhb" };
    expect(said([fresh, stations]).copies_de_secours).toBeUndefined();
    expect(said([fresh]).avertissement).toBeUndefined();
  });

  it("says a collector's copy not read again in time in its own words, never as a slow source (06/11/2026, the prefecture's)", () => {
    const now = new Date("2026-11-06T17:06:00+04:00");
    const t = (hhmm: string) => Date.parse(`2026-11-06T${hhmm}:00+04:00`);
    const fresh = { key: "gdacs", fetchedAt: t("17:05"), stale: false, freshSeconds: 900 };
    const copy = { key: "prefecture:communiques:copie", fetchedAt: t("16:18"), stale: true, freshSeconds: 300, source: "prefecture_communiques", tardive: true as const, from: "prefecture_communiques", copie: true as const };
    const said = (lectures: object[]) => fraicheur({}, lectures as never, now, { nom: nomDeSource });
    // The mark stays out of the answer: only the sentence changes.
    expect(said([fresh, copy])).toEqual(expect.objectContaining({
      copies_de_secours: [{ source: "Communiqués de presse de la préfecture de La Réunion", lue_le: "06/11 16:18" }],
      avertissement: "Ce qui vient de la source « Communiqués de presse de la préfecture de La Réunion » date de la lecture de rundata.re du 06/11 à 16:18 : la copie plus récente n'a pas pu être relue à temps. Le reste de la réponse est à jour.",
    }));
    // A source read live and slow keeps its words, after it or not.
    const slow = { key: "sport:actu", fetchedAt: t("16:40"), stale: true, freshSeconds: 1800, source: "prefecture_raa", tardive: true as const };
    expect(said([copy, slow]).avertissement).toBe(
      "Ce qui vient de la source « Communiqués de presse de la préfecture de La Réunion » date de la lecture de rundata.re du 06/11 à 16:18 : la copie plus récente n'a pas pu être relue à temps. La source « Recueil des actes administratifs de la préfecture de La Réunion » a tardé à répondre : ce qui vient d'elle date de la lecture du 06/11 à 16:40.",
    );
    // The same source also silent for another part: it did not answer, said as such.
    expect(said([copy, { ...copy, key: "autre", fetchedAt: t("16:30"), tardive: undefined, copie: undefined }]).avertissement).toMatch(/^La source « Communiqués de presse de la préfecture de La Réunion » n'a pas répondu à la dernière lecture de rundata.re/);
    // A copy is the whole of what comes from its source: never « une partie ».
    expect(said([{ ...fresh, from: "prefecture_communiques" }, copy]).avertissement).toMatch(/^Ce qui vient de la source « Communiqués de presse de la préfecture de La Réunion » date de la lecture de rundata.re du 06\/11 à 16:18 : la copie plus récente/);
  });

  it("names a known producer for each collector's copy read from KV", async () => {
    for (const m of ["air-mesures", "carburants", "cpf", "emploi", "irve", "marches-publics", "prefecture", "raa", "sites-hs"]) {
      const { SOURCE } = (await import(`../src/providers/${m}.ts`)) as { SOURCE: { id: string; nom: string } };
      expect(nomDeSource(SOURCE.id), m).toBe(SOURCE.nom);
    }
  });

  it("says a source too slow for the answer as late, not as silent, in the user's words", () => {
    const now = new Date("2026-10-25T23:00:00+04:00");
    const t = (hhmm: string) => Date.parse(`2026-10-25T${hhmm}:00+04:00`);
    const nom = (id: string) => ({ la1ere: "Réunion La 1ère (actualité sportive)", ffhb: "FFHB", metar: "METAR" })[id];
    const fresh = { key: "ffvb", fetchedAt: t("22:58"), stale: false, freshSeconds: 900 };
    const slow = { key: "sport:actu", fetchedAt: t("22:22"), stale: true, freshSeconds: 1800, source: "la1ere", tardive: true };
    const ffhb = { key: "sport:hand", fetchedAt: t("21:51"), stale: true, freshSeconds: 3600, source: "ffhb" };
    const metar = { key: "metar", fetchedAt: t("21:00"), stale: true, freshSeconds: 600, source: "metar" };
    const said = (lectures: object[]) => fraicheur({}, lectures as never, now, { nom });
    // The mark stays out of the answer: only the sentence changes.
    expect(said([fresh, slow])).toEqual(expect.objectContaining({
      copies_de_secours: [{ source: "Réunion La 1ère (actualité sportive)", lue_le: "25/10 22:22" }],
      avertissement: "La source « Réunion La 1ère (actualité sportive) » a tardé à répondre : ce qui vient d'elle date de la lecture de rundata.re du 25/10 à 22:22. Le reste de la réponse est à jour.",
    }));
    expect(said([slow]).avertissement).toBe("La source « Réunion La 1ère (actualité sportive) » a tardé à répondre : ce qui vient d'elle date de la lecture de rundata.re du 25/10 à 22:22.");
    // After those that did not answer, one sentence each; « le reste » after them all.
    expect(said([fresh, slow, ffhb]).avertissement).toBe(
      "La source « FFHB » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 21:51. La source « Réunion La 1ère (actualité sportive) » a tardé à répondre : ce qui vient d'elle date de la lecture du 25/10 à 22:22. Le reste de la réponse est à jour.",
    );
    expect(said([fresh, slow, ffhb, metar]).avertissement).toBe(
      "Ces sources n'ont pas répondu à la dernière lecture de rundata.re : « METAR », lue le 25/10 à 21:00\u00a0; « FFHB », lue le 25/10 à 21:51. Ce qui vient d'elles date de ces lectures. La source « Réunion La 1ère (actualité sportive) » a tardé à répondre : ce qui vient d'elle date de la lecture du 25/10 à 22:22. Le reste de la réponse est à jour.",
    );
    // Slow for one part, silent for another: it did not answer.
    expect(said([fresh, slow, { ...slow, key: "sport:actu:2", fetchedAt: t("22:40"), tardive: undefined }]).avertissement).toMatch(/^La source « Réunion La 1ère \(actualité sportive\) » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25\/10 à 22:22\./);
    // A page's copy (volcan.ts) says it too.
    expect(sourceMuette("FFHB", new Date(t("21:51")), true)).toBe("La source « FFHB » a tardé à répondre : ce qui vient d'elle date de la lecture de rundata.re du 25/10 à 21:51.");
    expect(sourceMuette("FFHB", new Date(t("21:51")))).toMatch(/n'a pas répondu/);
    // Partly fresh, partly too slow: the user's words, for that part only.
    const slowPart = { ...slow, from: "la1ere" };
    expect(said([{ ...fresh, key: "sport:actu:hier", from: "la1ere" }, slowPart]).avertissement).toBe(
      "La source « Réunion La 1ère (actualité sportive) » a tardé à répondre pour une partie de ce qui vient d'elle : cette partie date de la lecture de rundata.re du 25/10 à 22:22. Le reste de la réponse est à jour.",
    );
    // Parts without a source too slow: « a tardé », one sentence; after a failed one, « une autre partie ».
    const ours = (key: string, hhmm: string, tardive?: true) => ({ key, fetchedAt: t(hhmm), stale: true, freshSeconds: 3600, ...(tardive && { tardive }) });
    expect(said([fresh, ours("a", "22:22", true)]).avertissement).toBe("Une partie de cette réponse date de la lecture de rundata.re du 25/10 à 22:22 : la lecture suivante a tardé. Le reste de la réponse est à jour.");
    expect(said([fresh, ours("a", "21:51", true), ours("b", "22:22", true)]).avertissement).toBe(
      "Des parties de cette réponse datent des lectures de rundata.re du 25/10 à 21:51 et à 22:22 : les lectures suivantes ont tardé. Le reste de la réponse est à jour.",
    );
    expect(said([fresh, ours("a", "21:51"), ours("b", "22:22", true)]).avertissement).toBe(
      "Une partie de cette réponse date de la lecture de rundata.re du 25/10 à 21:51 : la lecture suivante n'a pas abouti. Une autre partie date de la lecture du 25/10 à 22:22 : la lecture suivante a tardé. Le reste de la réponse est à jour.",
    );
    expect(said([fresh, ffhb, ours("b", "22:22", true)]).avertissement).toBe(
      "La source « FFHB » n'a pas répondu à la dernière lecture de rundata.re : ce qui vient d'elle date de la lecture du 25/10 à 21:51. Une autre partie date de la lecture du 25/10 à 22:22 : la lecture suivante a tardé. Le reste de la réponse est à jour.",
    );
  });

  it("gives the age of the data from its own date when the block states none, whatever the read", () => {
    const now = new Date("2026-10-25T14:10:00+04:00");
    // Read a minute ago: the age is the data's, never the read's.
    const read = [{ key: "copie", fetchedAt: Date.parse("2026-10-25T14:09:00+04:00"), stale: false, freshSeconds: 300 }];
    const age = (p: Record<string, unknown>) => fraicheur(p, read, now).age;
    // A bulletin (vigilance), a sea forecast's update, a notice: each its own age.
    expect(age({ emise: "25/10 06:25 heure de La Réunion" })).toBe("il y a 8 h");
    expect(age({ etat_de_la_mer: { mis_a_jour: "25/10 13:40" } })).toBe("il y a 30 min");
    expect(age({ avis: [{ publie_le: "23/10/2026 à 21:49" }] })).toBe("il y a 40 h");
    // A notice dated by its day only: in days, never hours counted from midnight.
    expect(age({ avis: [{ publie_le: "25/10/2026" }] })).toBe("aujourd'hui");
    expect(age({ avis: [{ publie_le: "24/10/2026" }] })).toBe("hier");
    expect(age({ avis: [{ publie_le: "18/08/2026" }] })).toBe("il y a 68 jours");
    // A model run: the age of the computation, said as such, not of the forecast, which is about the hours to come.
    const run = age({ modele: { nom: "AROME", run_du_modele: "25/10 10:00" }, jours: [] });
    expect(run).toBe("modèle calculé il y a 4 h : l'âge du calcul, pas de la prévision, qui porte sur les heures à venir");
    expect(run).not.toMatch(/^il y a/);
    // Nothing dated: the read's age, as before.
    expect(age({ resume: "rien de daté" })).toBe("il y a 1 min");
  });
});
