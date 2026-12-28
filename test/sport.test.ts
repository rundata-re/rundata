import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_BUDGET, count, counted } from "../src/budget.js";
import { Cache, MemoryStore, type CacheEntry } from "../src/cache.js";
import { parseRss, type Info } from "../src/providers/actualites.js";
import { parseSportsregions } from "../src/providers/agenda.js";
import * as ffck from "../src/providers/ffck.js";
import { championnats, frenchDays, parisDay, lsarCalendrier, parseGolf, parseLsar, parseVolley } from "../src/providers/sport.js";
import { avisBeach, avisIn, avisOf, avisPresse, daysIn, parseLrvb } from "../src/providers/sport-avis.js";
import { clubOf, clubsNamed, zoneOf } from "../src/sport/clubs.js";
import { calendrierAutoAttendu, dateLigue, FFVB_RETOUR, joursDuTitre, liensCommuns, sets, sportTool, RESULTS_OUTIL, RESULTS_TOUS, UPCOMING_OUTIL, UPCOMING_TOUS, volleyIndisponible, window, type SportRow } from "../src/tools/sport.js";
import type { Public } from "../src/sans-reponse.js";
import { handle } from "../src/app.js";
import { ouvrir } from "../src/web/associations-drapeau.js";
import { libelleProchain, sportLive, sportPage } from "../src/web/sport.js";
import type { SportAnswer } from "../src/web/data.js";
import { withVide } from "../src/vide.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

// « 2026-10-24T12:05 » → « le 24/10 à 12:05 », the form of the reads.
const leLocal = (l: string) => `le ${l.slice(8, 10)}/${l.slice(5, 7)} à ${l.slice(11, 16)}`;

// The communes' sites read, as once they have agreed (test/autorisations.test.ts for what is said until then).
await vi.hoisted(async () => (await import("./autorisees.js")).chargeesToutesAccordees());

// The sources on Saturday 24/10/2026 in the morning: the Grand Raid over since the 18th, the 6th round of handball on
// the 30th (the 5th played on the 9th to 11th), volley R1 played on Friday night and again tonight, a rally this
// weekend, a regatta at Saint-Paul next weekend. Volley: the five pools of the league (R1M, R1F, R2F, 2MA, 2MB); the
// league's home page with its notice of the 23rd (« toutes les rencontres … prévues ce samedi 24 octobre 2026 sont
// annulées » because of a strike; Friday and Sunday kept), which the FFVB's pages do not show.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/sport/${f}`, import.meta.url));
const NOW = new Date("2026-10-24T04:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
const cache = () => new Cache(new MemoryStore(), () => NOW.getTime());
const latin1 = (f: string) => new TextDecoder("latin1").decode(fixture(f));
/** A cache holding a copy of the news, as the `actualites` tool leaves it. */
async function withNews(infos: Info[]) {
  const store = new MemoryStore();
  await store.put("actualites:fil", { value: { infos, prefecture: [], indisponible: [] }, fetchedAt: NOW.getTime() });
  return new Cache(store, () => NOW.getTime());
}
/** A cache holding the agendas' copy as `evenements` leaves it, with the sports programmes of three communes and an event. */
function withAgendas() {
  const store = new MemoryStore();
  const at = NOW.getTime() - 3600_000;
  const evt = (id: string, titre: string, debut: string, fin: string, commune: string, publie_par: string, lien: string) =>
    ({ id, titre, seances: [{ debut, fin }], commune, categories: [], lien, publie_par });
  void store.put("agendas", {
    value: {
      "agenda:la_possession": { value: [evt("p:1", "Agenda sportif du 22 au 24 octobre", "2026-10-22", "2026-10-24", "La Possession", "Ville de La Possession", "https://www.lapossession.re/agenda/890500")], fetchedAt: at },
      "agenda:saint_benoit": { value: [
        evt("b:1", "Agenda sportif", "2026-10-23", "2026-10-25", "Saint-Benoît", "Ville de Saint-Benoît", "https://www.saint-benoit.re/evenements/articles/9592-agenda-sportif"),
        evt("b:2", "Agenda sportif", "2026-10-16", "2026-10-18", "Saint-Benoît", "Ville de Saint-Benoît", "https://www.saint-benoit.re/evenements/articles/9500-agenda-sportif"),
      ], fetchedAt: at },
      "agenda:bras_panon": { value: [evt("r:1", "1er Rally National Grand Est", "2026-10-24", "2026-10-25", "Bras-Panon", "Ville de Bras-Panon", "https://www.braspanon.re/rally")], fetchedAt: at },
    },
    fetchedAt: at,
  });
  // L'Étang-Salé's, read by the scheduled event only: in its copy.
  void store.put("agendas:planifies", {
    value: {
      "agenda:etang_sale": { value: [evt("e:1", "Planning des compétitions sportives du 23 au 25 octobre 2026", "2026-10-23", "2026-10-25", "L'Étang-Salé", "Ville de L'Étang-Salé", "https://www.letangsale.fr/planning")], fetchedAt: at },
    },
    fetchedAt: at,
  });
  return new Cache(store, () => NOW.getTime());
}
const info = (titre: string, publie: string, extra: Partial<Info> = {}): Info =>
  ({ titre, media: "Clicanoo", lien: `https://www.clicanoo.re/article/sport/${publie.slice(0, 10)}/x`, publie, heure: true, communes: [], lieux: [], sujets: ["sport"], ...extra });

function file(url: string): string | undefined {
  if (url.includes("livetrail")) return url.endsWith("global-event") ? "livetrail_event.json" : url.endsWith("summaries") ? "livetrail_summaries.json" : "livetrail_lives.json";
  if (url.includes("ffhandball")) return `ffhb_d1${url.includes("masculin") ? "sm" : "sf"}${url.includes("journee-5") ? "_j5" : ""}.html`;
  if (url.includes("ffvbbeach")) return `ffvb_${url.split("poule=")[1].toLowerCase()}.html`;
  if (url.includes("lrvb.re/wp-json")) return "lrvb_resultats.json";
  if (url.includes("lrvb.re")) return "lrvb_home.html";
  if (url.includes("ffvoile")) return "ffvoile.json";
  if (url.includes("ffgolf")) return "ffgolf.json";
  if (url.includes("lsar")) return "lsar.json";
}

describe("sport", () => {
  let down: RegExp | undefined;
  beforeEach(() => {
    down = undefined;
    // The FFCK's calendar comes from the state the Worker's scheduled event keeps (test/ffck.test.ts): read, with no
    // event of the island this fortnight.
    dansLeWorker({ [ffck.KEY]: () => ({ listes: {}, candidates: [], fiches: {}, essai: NOW.getTime(), lu: NOW.getTime() - 3_600_000 }) });
    vi.stubGlobal("fetch", async (url: string) => {
      const f = file(url);
      return f && !down?.test(url) ? new Response(fixture(f)) : new Response("", { status: 503 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    horsWorker();
  });

  it("reads the dates of each source in local time", () => {
    expect(parisDay("2026-10-24T22:00:00Z")).toBe("2026-10-25");
    expect(parisDay("2026-10-25T21:59:59Z", true)).toBe("2026-10-25");
    expect(frenchDays("24/25/26 juillet 2026")).toEqual({ debut: "2026-07-24", fin: "2026-07-26" });
    expect(frenchDays("28 février/1er mars 2026")).toEqual({ debut: "2026-02-28", fin: "2026-03-01" });
    expect(frenchDays("28 décembre/3 janvier 2027")).toEqual({ debut: "2026-12-28", fin: "2027-01-03" });
    expect(window("ce_week_end", NOW)).toEqual({ du: "2026-10-24", au: "2026-10-25" });
    expect(window("ce_week_end", new Date("2026-10-21T04:00:00Z"))).toEqual({ du: "2026-10-23", au: "2026-10-25" });
  });

  it("reads the LSAR's calendar of the year in La Réunion, else the year before's, and says so on the tool and /sport", async () => {
    // 01/01/2027 at 00:30 in La Réunion, still the 31st in UTC: the calendar of 2027, not published, then 2026's.
    const t = new Date("2026-12-31T20:30:00Z");
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      if (!url.includes("lsar")) return new Response("", { status: 503 });
      asked.push(url);
      return new Response(url.includes("slug=calendrier2026") ? fixture("lsar.json") : "[]");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const c = new Cache(new MemoryStore(), () => t.getTime());
    const b = body(await sportTool(c, "sport_auto", undefined, undefined, t));
    expect(asked).toEqual([lsarCalendrier(2027), lsarCalendrier(2026)]);
    const dit = "Sport automobile\u00a0: rundata.re n'a pas encore trouvé le calendrier 2027 de la Ligue du sport automobile de La Réunion (LSAR)\u00a0; il lit encore celui de 2026.";
    expect(b.calendrier_auto).toBe(dit);
    const html = sportPage("https://rundata.re", { value: { ...body(await sportTool(c, undefined, undefined, undefined, t)), classements: [] } as SportAnswer, fetchedAt: t, stale: false }, t);
    expect(html).toContain(`<p class="card note">${dit.replace(/'/g, "&#39;")}</p>`);
    // The year's own calendar read: nothing said.
    expect(calendrierAutoAttendu([{ sport: "sport-auto", nom: "Rallye", debut: "2027-03-06", fin: "2027-03-07" } as never], t)).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("parses a volley results page, its sets, halls and standings", () => {
    const v = parseVolley(new TextDecoder("latin1").decode(fixture("ffvb_r1m.html")));
    expect(v.matchs).toHaveLength(90);
    expect(v.matchs.find((m) => m.domicile === "VBC ST LEU" && m.date === "2026-10-23T20:30")).toMatchObject({ exterieur: "VBSP", score: "0-3", detail: "21:25, 20:25, 22:25" });
    expect(v.matchs.find((m) => m.date === "2026-10-24T20:00" && m.domicile === "VB2CO")).toMatchObject({ salle: "PLATEAU CAILLOU", score: undefined });
    expect(v.classement[0]).toEqual({ place: 1, equipe: "VBSP", points: 9, joues: 3 });
  });

  it("writes a volley match's sets as its score, never as a time", async () => {
    // The FFVB writes « 21:25 »: the copy keeps it, the answer says « 21-25 ».
    expect(sets("26:28, 25:18, 17:25, 25:22, 7:15")).toBe("26-28, 25-18, 17-25, 25-22, 7-15");
    expect(sets(undefined)).toBeUndefined();
    const b = body(await sportTool(cache(), "volley", undefined, "resultats", NOW, false, 20, 1000));
    const details = b.resultats.map((r: { detail?: string }) => r.detail).filter(Boolean);
    expect(details.length).toBeGreaterThan(10);
    expect(details.every((d: string) => /^\d{1,2}-\d{1,2}(, \d{1,2}-\d{1,2})*$/.test(d))).toBe(true);
  });

  it("reads the R2 pools, without the teams that rest", () => {
    const r2f = parseVolley(latin1("ffvb_r2f.html"), "R2F");
    expect(r2f.matchs.some((m) => /x{3}/i.test(m.domicile + m.exterieur))).toBe(false);
    expect(r2f.matchs.find((m) => m.date === "2026-10-25T17:00")).toMatchObject({ domicile: "SDOVB 2", exterieur: "TGV 2A", salle: "SAINT-FRANCOIS", poule: "R2F" });
    const ma = parseVolley(latin1("ffvb_2ma.html"), "2MA");
    expect(ma.matchs.filter((m) => m.date.startsWith("2026-10-25")).map((m) => `${m.domicile} – ${m.exterieur}`)).toEqual(["USAB 3 – TGV 2", "PAC – ALN BP VB"]);
    expect(parseVolley(latin1("ffvb_2mb.html"), "2MB").matchs.length).toBeGreaterThan(20);
  });

  it("knows the clubs behind the acronyms, and the parts of the island", () => {
    expect(clubOf("volley", "VBSP 2")).toMatchObject({ nom: "Volley-Ball de Saint-Pierre", commune: "Saint-Pierre" });
    expect(clubOf("volley", "TGV 2A")?.commune).toBe("Le Tampon");
    expect(clubOf("volley", "VBC ST LEU 2")?.commune).toBe("Saint-Leu");
    expect(clubOf("handball", "Saint Pierre Handball Club 1")?.commune).toBe("Saint-Pierre");
    expect(clubsNamed("vbsp").map((c) => c.club.sigle)).toEqual(["VBSP"]);
    expect(clubsNamed("Tampon Gecko Volley").map((c) => c.club.sigle)).toEqual(["TGV"]);
    expect(clubsNamed("le TGV").map((c) => c.club.sigle)).toEqual(["TGV"]);
    // A town names no club: « Saint-Denis » is the town of two volley clubs and four handball ones.
    expect(clubsNamed("Saint-Denis")).toEqual([]);
    expect(zoneOf("dans le sud")?.communes).toContain("Le Tampon");
    expect(zoneOf("l'Ouest")?.nom).toBe("Ouest");
    expect(zoneOf("Saint-Pierre")).toBeUndefined();
  });

  it("reads the days a notice names, and only what it calls off", () => {
    expect(daysIn("prévues ce samedi 24 octobre 2026 sont annulées", "2026-10-23", false)).toEqual(["2026-10-24"]);
    expect(daysIn("les rencontres du vendredi 23 et du dimanche 25 octobre", "2026-10-23", false)).toEqual(["2026-10-23", "2026-10-25"]);
    expect(daysIn("match du 31/10/26 à 20:30", "2026-10-23", false)).toEqual(["2026-10-31"]);
    expect(daysIn("les compétitions ce samedi", "2026-10-24", true)).toEqual(["2026-10-24"]);
    expect(daysIn("les compétitions ce samedi", "2026-10-24", false)).toEqual([]);
    const meta = { source: "LRVB", lien: "https://lrvb.re/", ref: "2026-10-23", relative: false, sport: "volley" as const };
    expect(avisIn("✅ Sont maintenues :les rencontres indoor du vendredi 23 et du dimanche 25 octobre", meta)).toEqual([]);
    // On the sand: of the beach volley's events, never of a hall's matches that day.
    const sand = avisIn("Les tournois de beach-volley du samedi 24 octobre sont annulés.", meta);
    expect(sand).toEqual([expect.objectContaining({ statut: "annulé", jours: ["2026-10-24"], beach: true })]);
    expect(avisOf(sand, "volley", { date: "2026-10-24T20:00", domicile: "VBSP", exterieur: "TGV" })).toBeUndefined();
    expect(avisBeach(sand, { debut: "2026-10-24", fin: "2026-10-24" })).toBe(sand[0]);
    expect(avisBeach(sand, { debut: "2026-10-25", fin: "2026-10-25" })).toBeUndefined();
    // A youth event on the sand too: the beach championships are of the U13 to U18.
    expect(avisIn("Le championnat beach U13 U15 et U18 du samedi 24 octobre est reporté.", meta)).toEqual([expect.objectContaining({ statut: "reporté", beach: true })]);
    expect(avisIn("Le match R1M TGV / RCO du samedi 31 octobre est reporté au dimanche 1er novembre.", meta)[0]).toMatchObject({
      statut: "reporté", jours: ["2026-10-31"], reporte_au: "2026-11-01", tous: false, equipes: ["TGV", "RCO"], poules: ["R1M"],
    });
    const lrvb = parseLrvb(fixture("lrvb_home.html").toString(), NOW);
    expect(lrvb).toHaveLength(1);
    expect(lrvb[0]).toMatchObject({ statut: "annulé", jours: ["2026-10-24"], tous: true, a_rejouer: true, lien: "https://www.facebook.com/655290129938154/posts/1770758655057957" });
  });

  it("finds the clubs of Saint-Pierre, and the matches of the south played away", async () => {
    const b = body(await sportTool(cache(), "volley", "Saint-Pierre", "a_venir", NOW));
    const vbsp = b.a_venir.filter((r: { epreuve: string }) => /VBSP/.test(r.epreuve));
    expect(vbsp.length).toBe(b.a_venir.length);
    expect(b.a_venir.find((r: { epreuve: string }) => r.epreuve === "VBSP 2 – TGV 2B")).toMatchObject({
      equipes: "Volley-Ball de Saint-Pierre (2) – Tampon Gecko Volley (2B)",
      lieu: "Gymnase Axel Ablancourt, Saint-Pierre",
      commune: "Saint-Pierre",
    });
    expect(b.a_venir.find((r: { epreuve: string }) => r.epreuve === "TGV – VBSP")).toMatchObject({ commune: "Le Tampon", deplacement: "club de Saint-Pierre en déplacement au Tampon" });
    // « volley dimanche dans le sud »: none is played in the south; the Tampon plays at Saint-Paul and Saint-Denis.
    const away = await withVide("sport", () => sportTool(cache(), "volley", "le sud", "dimanche", NOW));
    const s = body(away.value);
    // Its clubs playing away are an answer: not counted as a question left without one (vide.ts).
    expect(away.vide).toBe(false);
    expect(s.resume).toBe("Aucun rendez-vous de volley-ball trouvé dans le Sud dimanche 25/10\u00a0; 2 matchs de clubs du Sud à l'extérieur.");
    expect(s.a_venir.map((r: { epreuve: string; commune: string }) => `${r.epreuve} (${r.commune})`)).toEqual(["USAB 3 – TGV 2 (Saint-Paul)", "SDOVB 2 – TGV 2A (Saint-Denis)"]);
    const club = body(await sportTool(cache(), undefined, "VBSP", "a_venir", NOW));
    expect(club.a_venir.every((r: { epreuve: string }) => /VBSP/.test(r.epreuve))).toBe(true);
    expect(club.lieu).toMatchObject({ trouve: "du VBSP (Volley-Ball de Saint-Pierre)" });
  });

  it("gives every match of a Sunday, R2 included, and says when the data was read", async () => {
    const b = body(await sportTool(cache(), "volley", undefined, "dimanche", NOW));
    expect(b.resume).toBe("3 rendez-vous de volley-ball à La Réunion dimanche 25/10.");
    expect(b.a_venir.map((r: { epreuve: string; competition: string; quand: string }) => `${r.quand} ${r.epreuve} (${r.competition})`)).toEqual([
      "dimanche 25/10 à 15:00 PAC – ALN BP VB (R2 masculine, poule A)",
      "dimanche 25/10 à 16:00 USAB 3 – TGV 2 (R2 masculine, poule A)",
      "dimanche 25/10 à 17:00 SDOVB 2 – TGV 2A (R2 féminine)",
    ]);
    expect(b.a_venir.some((r: { etat?: string }) => r.etat)).toBe(false);
    expect(b.mise_a_jour[0]).toEqual({ source: "Volley-ball : championnats régionaux de la Ligue de La Réunion (FFVB)", lu: "samedi 24/10 à 08:00", dernier_resultat: "vendredi 23/10 à 21:00" });
    expect(b.classements.map((c: { competition: string }) => c.competition)).toHaveLength(5);
  });

  it("lists the first matches only when asked for fewer, every called-off one past them kept and counted", async () => {
    // The tool asks for 20 (UPCOMING_OUTIL), the page /sport for 40: here 2, on a week-end of 10 called off and 3 played.
    const b = body(await sportTool(cache(), "volley", undefined, "ce_week_end", NOW, false, 2));
    expect(b.a_venir).toHaveLength(10);
    expect(b.a_venir.every((r: { etat?: string }) => r.etat === "annulée")).toBe(true);
    expect(b.resume).toContain("(les 2 premiers ci-dessous, et 8 annulés ou reportés plus loin)");
  });

  it("gives the tool 20 matches to come and the page 40, through the MCP endpoint too", async () => {
    expect(UPCOMING_OUTIL).toBe(20);
    const c = cache();
    const page = body(await sportTool(c, undefined, undefined, "a_venir", NOW));
    const played = (l: { etat?: string }[]) => l.filter((r) => !r.etat);
    expect(played(page.a_venir).length).toBeGreaterThan(20);
    expect(played(page.a_venir).length).toBeLessThanOrEqual(40);
    const short = body(await sportTool(c, undefined, undefined, "a_venir", NOW, false, UPCOMING_OUTIL));
    expect(short.a_venir.slice(0, 20)).toEqual(page.a_venir.slice(0, 20));
    expect(played(short.a_venir).length).toBeLessThanOrEqual(20);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const call = async (args: object) => JSON.parse((await (await handle(new Request("https://rundata.re/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sport", arguments: args } }) }), c)).json()).result.content[0].text);
      // Without a sport asked, 10 (UPCOMING_TOUS), with how many there are; with one, 20.
      expect(UPCOMING_TOUS).toBe(10);
      const tous = await call({ quand: "a_venir" });
      const names = (l: { epreuve: string }[]) => l.map((r) => r.epreuve);
      expect(names(tous.a_venir.slice(0, 10))).toEqual(names(page.a_venir.slice(0, 10)));
      expect(played(tous.a_venir).length).toBeLessThanOrEqual(10);
      expect(tous.a_venir_en_tout).toBe(page.a_venir_en_tout ?? page.a_venir.length);
      const volley = await call({ sport: "volley", quand: "a_venir" });
      const pageVolley = body(await sportTool(c, "volley", undefined, "a_venir", NOW));
      expect(volley.a_venir).toHaveLength(Math.min(20, pageVolley.a_venir.length));
      expect(volley.liens_competitions).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the links that matches of one competition share once, without a sport asked, each match still to its own page", async () => {
    const c = cache();
    const page = body(await sportTool(c, undefined, undefined, undefined, NOW, false, UPCOMING_TOUS, RESULTS_TOUS));
    const tool = body(await sportTool(c, undefined, undefined, undefined, NOW, false, UPCOMING_TOUS, RESULTS_TOUS, true));
    expect(RESULTS_TOUS).toBe(10);
    const rows = (b: { a_venir?: SportRow[]; resultats?: SportRow[] }) => [...(b.a_venir ?? []), ...(b.resultats ?? [])];
    expect(tool.liens_competitions.length).toBeGreaterThan(0);
    expect(rows(tool).filter((r) => !r.lien).length).toBeGreaterThan(tool.liens_competitions.length);
    // Each match without its link finds it, one only, under its sport and competition: the same as the page's.
    rows(tool).forEach((r, i) => {
      const found = tool.liens_competitions.filter((l: { sport: string; competition: string }) => l.sport === r.sport && l.competition === r.competition);
      expect(found.length, r.epreuve).toBe(r.lien ? 0 : 1);
      expect(r.lien ?? found[0].lien).toBe(rows(page)[i].lien);
    });
    expect(JSON.stringify(tool).length).toBeLessThan(JSON.stringify(page).length);
    // A competition whose matches link to two pages keeps each link; a match alone or without a competition, its own.
    const m = (competition: string | undefined, lien: string) => ({ sport: "volley-ball", ...(competition ? { competition } : {}), quand: "x", epreuve: "A – B", lien }) as SportRow;
    const r = liensCommuns([[m("R1 masculine", "u1"), m("R1 masculine", "u1"), m("R2 féminine", "u2"), m("R2 féminine", "u3")], [m("R3 masculine", "u4"), m(undefined, "u5"), m(undefined, "u5")]]);
    expect(r.liens).toEqual([{ sport: "volley-ball", competition: "R1 masculine", lien: "u1" }]);
    expect(r.lists.flat().map((x) => x.lien)).toEqual([undefined, undefined, "u2", "u3", "u4", "u5", "u5"]);
    // The same competition in another sport is another key.
    expect(liensCommuns([[m("D1", "u1"), { ...m("D1", "u2"), sport: "handball" }]]).liens).toEqual([]);
  });

  it("gives the tool the 15 most recent results and the page 30, counting them all, through the MCP endpoint too", async () => {
    expect(RESULTS_OUTIL).toBe(15);
    const c = cache();
    // Volley-ball over 30 days: more results than the page lists.
    const all = body(await sportTool(c, "volley", undefined, "resultats", NOW, false, 20, 1000));
    const n = all.resultats.length;
    expect(n).toBeGreaterThan(30);
    expect(all.resultats_en_tout).toBeUndefined();
    expect(all.resume).toMatch(new RegExp(`^${n} résultats depuis le [^(]+\\.`));
    // The page: the 30 most recent, and the count of all (5/11/2026: « 30 résultats » said for more).
    const page = body(await sportTool(c, "volley", undefined, "resultats", NOW));
    expect(page.resultats).toEqual(all.resultats.slice(0, 30));
    expect(page.resultats_en_tout).toBe(n);
    expect(page.resume).toMatch(new RegExp(`^${n} résultats depuis le .+ \\(les 30 plus récents ci-dessous\\)\\.`));
    // The page says it too, above its 30 (20/11/2026: the tool said 32, the page showed 30 without a total).
    const html = sportPage("https://rundata.re", { value: { ...page, classements: [] } as SportAnswer, fetchedAt: NOW, stale: false }, NOW).replace(/\u00a0/g, " ");
    expect(html).toContain(`<p>${n} résultats depuis le ${page.periode.du} : les 30 plus récents ci\u2011dessous.</p>`);
    const whole = sportPage("https://rundata.re", { value: { ...all, classements: [] } as SportAnswer, fetchedAt: NOW, stale: false }, NOW);
    expect(whole).not.toContain("plus récents ci\u2011dessous");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const rpc = new Request("https://rundata.re/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sport", arguments: { sport: "volley", quand: "resultats" } } }) });
      const tool = JSON.parse((await (await handle(rpc, c)).json()).result.content[0].text);
      // The server's typography puts non-breaking spaces in the hours: the same rows otherwise.
      const plain = (v: unknown) => JSON.stringify(v).replace(/[\u00a0\u202f]/g, " ");
      expect(plain(tool.resultats)).toBe(plain(all.resultats.slice(0, 15)));
      expect(tool.resultats_en_tout).toBe(n);
      expect(tool.resume.replace(/[\u00a0\u202f]/g, " ")).toMatch(new RegExp(`^${n} résultats depuis le .+ \\(les 15 plus récents ci-dessous\\)\\.`));
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks the matches the league called off, with its notice", async () => {
    const b = body(await sportTool(cache(), "volley", undefined, "samedi", NOW));
    expect(b.a_venir).toHaveLength(10);
    expect(b.a_venir.every((r: { etat: string; selon: string; lien_avis: string }) =>
      r.etat === "annulée" && r.selon === "la Ligue réunionnaise de volley-ball (LRVB), à rejouer à une date à fixer" && r.lien_avis.includes("1770758655057957"))).toBe(true);
    expect(b.resume).toBe("10 rendez-vous de volley-ball à La Réunion samedi 24/10\u00a0; tous annulés ou reportés d'après la Ligue réunionnaise de volley-ball (LRVB).");
    expect(b.avis).toEqual([expect.objectContaining({ jours: ["samedi 24/10"], extrait: expect.stringMatching(/toutes les rencontres indoor et outdoor prévues ce samedi 24 octobre 2026 sont annulées\.$/) })]);
    // Sunday's matches are not touched.
    const w = body(await sportTool(cache(), "volley", undefined, "ce_week_end", NOW));
    expect(w.a_venir.filter((r: { etat?: string }) => !r.etat).map((r: { quand: string }) => r.quand.slice(0, 14))).toEqual(Array(3).fill("dimanche 25/10"));
    // No FFVB match is lost: every match of the pools is there, called off or not.
    const all = ["ffvb_r1m.html", "ffvb_r1f.html", "ffvb_r2f.html", "ffvb_2ma.html", "ffvb_2mb.html"].flatMap((f) => parseVolley(latin1(f)).matchs);
    expect(w.a_venir.length + (w.resultats?.length ?? 0)).toBe(all.filter((m) => m.date >= "2026-10-24" && m.date < "2026-10-26").length);
  });

  it("says when the volley league's weekend text gives a match another date than the FFVB's", async () => {
    // FFVB R1F: TGV // VBC SD on Friday 06/11 at 20:30, not played yet.
    const tgv = parseVolley(latin1("ffvb_r1f.html"), "R1F").matchs.find((m) => m.domicile === "TGV" && m.exterieur === "VBC SD" && m.date.startsWith("2026-11-06"))!;
    expect(tgv).toMatchObject({ date: "2026-11-06T20:30", poule: "R1F" });
    expect(tgv.score).toBeUndefined();
    const moved = { poule: "R1F", date: "2026-11-07T16:00", domicile: "TGV", exterieur: "VBC SD", gymnase: "12 ÈME KM" };
    expect(dateLigue(tgv, [moved])).toBe(moved);
    // The same date, a match played, another pool or other teams: nothing to say.
    expect(dateLigue(tgv, [{ ...moved, date: tgv.date }])).toBeUndefined();
    expect(dateLigue({ ...tgv, score: "3-1" }, [moved])).toBeUndefined();
    expect(dateLigue(tgv, [{ ...moved, poule: "R1M" }])).toBeUndefined();
    expect(dateLigue(tgv, [{ ...moved, exterieur: "RCO" }])).toBeUndefined();
    // Through the tool: the league's weekend, in the agendas' scheduled copy.
    const store = new MemoryStore();
    const eve = new Date("2026-11-05T04:00:00Z");
    const at = eve.getTime() - 3600_000;
    const weekend = { id: "Ligue réunionnaise de volley-ball:9001", titre: "Saison 2026-2027 Championnats Senior 06-07 novembre", seances: [{ debut: "2026-11-06" }], lieu: "lieu à venir (voir la page de la Ligue)", categories: ["CHAMPIONNATS"], lien: "https://lrvb.re/calendrier2/", publie_par: "Ligue réunionnaise de volley-ball", matchs: [moved] };
    await store.put("agendas:planifies", { value: { "agenda:lrvb": { value: [weekend], fetchedAt: at } }, fetchedAt: at });
    // On Thursday 05/11, the eve of the match.
    const b = body(await sportTool(new Cache(store, () => eve.getTime()), "volley", undefined, "a_venir", eve));
    const row = b.a_venir.find((r: { epreuve?: string; quand?: string }) => r.epreuve === "TGV – VBC SD" && r.quand?.startsWith("vendredi 06/11"));
    expect(row.autre_date).toBe("La Ligue réunionnaise de volley-ball annonce ce match le samedi 07/11 à 16:00 : vérifier auprès du club.");
    expect(b.a_venir.filter((r: { autre_date?: string }) => r.autre_date)).toHaveLength(1);
    // And on the page, under the match.
    const page = sportPage("https://rundata.re", { value: { ...b, a_venir: [row], classements: [] } as SportAnswer, fetchedAt: eve, stale: false }, eve);
    expect(page).toMatch(/TGV – VBC SD <small>[^<]*La Ligue réunionnaise de volley-ball annonce ce match le samedi 07\/11 à 16:00 : vérifier auprès du club\.<\/small>/);
    // Without the league's text, no such line.
    const none = body(await sportTool(new Cache(new MemoryStore(), () => eve.getTime()), "volley", undefined, "a_venir", eve));
    expect(none.a_venir.find((r: { epreuve?: string; quand?: string }) => r.epreuve === "TGV – VBC SD" && r.quand?.startsWith("vendredi 06/11"))).toBeDefined();
    expect(none.a_venir.some((r: { autre_date?: string }) => r.autre_date)).toBe(false);
  });

  it("says the days of the league's tournament as its title gives them, else the span as the league's", async () => {
    // « 06-07 novembre », « 6 et 7 novembre », « 7 novembre »: within the span posted, else nothing.
    expect(joursDuTitre("Saison 2026-2027 Championnats Senior 06-07 novembre", "2026-11-04", "2026-11-07")).toEqual({ debut: "2026-11-06", fin: "2026-11-07" });
    expect(joursDuTitre("Coupe 6 et 7 Novembre", "2026-11-04", "2026-11-07")).toEqual({ debut: "2026-11-06", fin: "2026-11-07" });
    expect(joursDuTitre("Tournoi du 7 novembre", "2026-11-04", "2026-11-07")).toEqual({ debut: "2026-11-07", fin: "2026-11-07" });
    expect(joursDuTitre("Tournoi du 12 novembre", "2026-11-04", "2026-11-07")).toBeUndefined();
    expect(joursDuTitre("Saison 2026-2027", "2026-11-04", "2026-11-07")).toBeUndefined();
    expect(joursDuTitre("Open 30 décembre au 2 janvier", "2026-12-28", "2027-01-03")).toBeUndefined();
    const eve = new Date("2026-11-03T04:00:00Z");
    const at = eve.getTime() - 3600_000;
    const posted = (titre: string) => ({ id: `Ligue réunionnaise de volley-ball:${titre.length}`, titre, seances: [{ debut: "2026-11-04", fin: "2026-11-07" }], lieu: "lieu à venir (voir la page de la Ligue)", categories: ["CHAMPIONNATS"], lien: "https://lrvb.re/calendrier2/", publie_par: "Ligue réunionnaise de volley-ball" });
    const run = async (titre: string) => {
      const store = new MemoryStore();
      await store.put("agendas:planifies", { value: { "agenda:lrvb": { value: [posted(titre)], fetchedAt: at } }, fetchedAt: at });
      const b = body(await sportTool(new Cache(store, () => eve.getTime()), "volley", undefined, "a_venir", eve));
      const row = b.a_venir.find((r: { epreuve?: string }) => r.epreuve === titre);
      return { row, page: sportPage("https://rundata.re", { value: { ...b, a_venir: [row], classements: [] } as SportAnswer, fetchedAt: eve, stale: false }, eve) };
    };
    // The title keeps the league's words; the date is the matches' days.
    const days = await run("Saison 2026-2027 Championnats Senior 06-07 novembre");
    expect(days.row.quand).toBe("vendredi 06/11 et samedi 07/11");
    expect(days.page).toContain(`<span class="q-none">06/11 et 07/11</span>`);
    // No day in the title: the span posted, said as the league's.
    const span = await run("Saison 2026-2027 Championnats Senior");
    expect(span.row.quand).toBe("du mercredi 04/11 au samedi 07/11 (dates données par la Ligue)");
    expect(span.page).toContain(`<span class="q-none">04/11 → 07/11 (dates données par la Ligue)</span>`);
  });

  it("crosses the news: a match it calls off, or a day to check with the club", async () => {
    down = /lrvb/;
    // Clicanoo on Saturday morning: « les ligues sportives préfèrent reporter les compétitions ce samedi », no sport named.
    const clicanoo = parseRss(fixture("../actualites/clicanoo.xml").toString(), "Clicanoo");
    const vague = body(await sportTool(await withNews(clicanoo), "volley", undefined, "samedi", NOW));
    expect(vague.a_venir.some((r: { etat?: string }) => r.etat)).toBe(false);
    expect(vague.a_verifier).toEqual([expect.objectContaining({ jour: "samedi 24/10", titre: "Face aux tensions sociales, les ligues sportives préfèrent reporter les compétitions ce samedi", selon: "Clicanoo, samedi 24/10 à 10:50" })]);
    expect(vague.resume).toMatch(/vérifier auprès du club\.$/);
    // A sentence that names the sport, the teams and the day marks those matches only.
    const precise = [info("Volley-ball : le match entre le TGV et le RCO de ce samedi est reporté", "2026-10-24T02:00:00Z")];
    const b = body(await sportTool(await withNews(precise), "volley", undefined, "samedi", NOW));
    expect(b.a_venir.filter((r: { etat?: string }) => r.etat).map((r: { epreuve: string; etat: string; selon: string }) => `${r.epreuve} ${r.etat} ${r.selon}`)).toEqual([
      "TGV – RCO reportée Clicanoo",
      "TGV – RCO reportée Clicanoo",
    ]);
    // Old news, or another sport, marks nothing.
    expect(avisPresse([info("Volley : tous les matchs de samedi sont annulés", "2026-10-17T02:00:00Z")], NOW).avis).toEqual([]);
    expect(avisPresse([info("Football : tous les matchs de samedi sont annulés", "2026-10-24T02:00:00Z")], NOW).avis).toEqual([]);
  });

  it("parses the golf and motor sport sources", () => {
    const g = parseGolf(JSON.parse(fixture("ffgolf.json").toString()));
    expect(g[1]).toMatchObject({ nom: "TROPHEES ROSES 2026 - ODYSSEA", debut: "2026-10-25", fin: "2026-10-25", commune: "L'Étang-Salé" });
    const [l] = JSON.parse(fixture("lsar.json").toString());
    const auto = parseLsar(l.content.rendered, l.link);
    expect(auto.find((e) => e.nom.startsWith("Rallye National Ronde"))).toMatchObject({ debut: "2026-09-05", fin: "2026-09-06", etat: "annulée", detail: "Rallyes" });
    expect(auto.find((e) => /1000 KM/.test(e.nom))).toMatchObject({ debut: "2026-12-05", fin: "2026-12-06" });
  });

  it("gives what is on and the latest results across the island, and the Grand Raid in its season", async () => {
    const b = body(await sportTool(cache(), undefined, undefined, undefined, NOW));
    expect(b.a_venir.some((r: { epreuve: string; quand: string }) => r.epreuve === "VB2CO – SVB" && r.quand === "samedi 24/10 à 20:00")).toBe(true);
    expect(b.a_venir.some((r: { sport: string; quand: string }) => r.sport === "sport auto" && r.quand === "du samedi 24/10 au dimanche 25/10")).toBe(true);
    expect(b.resultats.map((r: { score: string }) => r.score)).toContain("3-0");
    expect(b.grand_raid.courses[0]).toMatchObject({ course: "Diagonale des fous (180\u00a0km, 10\u202f200\u00a0m D+)", partants: 2766, arrives: 2126, abandons: 640 });
    expect(b.grand_raid.courses[0].podium[0]).toBe("1. Hugo DECK (FR) 22 h 54 min");
    expect(b.indisponible).toBeUndefined();
    expect(b.a_venir.find((r: { epreuve: string; quand: string }) => r.epreuve === "VB2CO – SVB" && r.quand === "samedi 24/10 à 20:00")).toMatchObject({ etat: "annulée" });
  });

  it("links to the communes' sports programmes from the agendas' copy, without reading them", async () => {
    const b = body(await sportTool(withAgendas(), undefined, undefined, undefined, NOW));
    expect(b.programmes_communes).toEqual([
      { type: "programme sportif de la commune", commune: "La Possession", titre: "Agenda sportif du 22 au 24 octobre", dates: "du jeudi 22/10 au samedi 24/10", lien: "https://www.lapossession.re/agenda/890500", source: "site de la commune de La Possession, lu le samedi 24/10 à 07:00", publie_par: "Ville de La Possession", lu_le: "samedi 24/10 à 07:00" },
      { type: "programme sportif de la commune", commune: "L'Étang-Salé", titre: "Planning des compétitions sportives du 23 au 25 octobre 2026", dates: "du vendredi 23/10 au dimanche 25/10", lien: "https://www.letangsale.fr/planning", source: "site de la commune de L'Étang-Salé, lu le samedi 24/10 à 07:00", publie_par: "Ville de L'Étang-Salé", lu_le: "samedi 24/10 à 07:00" },
      // Saint-Benoît's since 20/11/2026, its site read as the commune's public information and linked (src/liens.ts).
      { type: "programme sportif de la commune", commune: "Saint-Benoît", titre: "Agenda sportif", dates: "du vendredi 23/10 au dimanche 25/10", lien: "https://www.saint-benoit.re/evenements/articles/9592-agenda-sportif", source: "site de la commune de Saint-Benoît, lu le samedi 24/10 à 07:00", publie_par: "Ville de Saint-Benoît", lu_le: "samedi 24/10 à 07:00" },
    ]);
    expect(b.programmes_a_savoir).toMatch(/ne lit pas ce document, il en donne seulement le lien/);
    expect(b.resume).toContain("3 programmes sportifs de commune (La Possession, L'Étang-Salé, Saint-Benoît), en lien seulement");
    expect(b.sources.map((s: { source: string }) => s.source)).toEqual(expect.arrayContaining(["Agenda de la Ville de La Possession", "Agenda de la Ville de L'Étang-Salé"]));
    const page = sportPage("https://rundata.re", { value: { ...b, classements: [] }, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain("Programmes sportifs des communes");
    expect(page).toContain("https://www.saint-benoit.re/evenements/articles/9592-agenda-sportif");
    // A commune's own; none for one sport, a club, or the results.
    expect(body(await sportTool(withAgendas(), undefined, "La Possession", "ce_week_end", NOW)).programmes_communes.map((p: { commune: string }) => p.commune)).toEqual(["La Possession"]);
    expect(body(await sportTool(withAgendas(), "volley", undefined, undefined, NOW)).programmes_communes).toBeUndefined();
    expect(body(await sportTool(withAgendas(), undefined, "VBSP", "a_venir", NOW)).programmes_communes).toBeUndefined();
    expect(body(await sportTool(withAgendas(), undefined, undefined, "resultats", NOW)).programmes_communes).toBeUndefined();
    // Without the agendas' copy, nothing is read for them.
    expect(body(await sportTool(cache(), undefined, undefined, undefined, NOW)).programmes_communes).toBeUndefined();
  });

  it("gives the beach volley apart: the league's events filed under « beach », never its grass or its outdoor ones", async () => {
    const store = new MemoryStore();
    const at = NOW.getTime() - 3600_000;
    const ev = (titre: string, debut: string, categories: string[], fin?: string) => ({ id: `lrvb:${titre}`, titre, seances: [{ debut, ...(fin && { fin }) }], lieu: "lieu à venir (voir la page de la Ligue)", categories, lien: `https://lrvb.re/calendrier2/${titre.toLowerCase().replace(/\W+/g, "-")}/`, publie_par: "Ligue réunionnaise de volley-ball" });
    // lrvb.re's calendar on 31/10/2026: the sand under « beach »; the Green 3X3 on grass and the King, « OUTDOOR » alone.
    const events = [
      ev("FINALES RÉGIONALES BEACH-VOLLEY 2026", "2026-09-19", ["beach", "OUTDOOR"], "2026-09-20"),
      ev("Championnat de La Réunion Beach U13 U15 et U18", "2026-10-24T08:00", ["beach", "Jeunes"]),
      ev("King Saison 6 Solo étape 2", "2026-11-01", ["OUTDOOR"]),
      ev("Green 3X3 Etape 4", "2026-10-31", ["OUTDOOR"]),
    ];
    await store.put("agendas:planifies", { value: { "agenda:lrvb": { value: events, fetchedAt: at } }, fetchedAt: at });
    const ligue = (now = NOW) => new Cache(store, () => now.getTime());
    const names = (b: { a_venir?: { epreuve: string }[] }) => (b.a_venir ?? []).map((r) => r.epreuve);
    const beach = body(await sportTool(ligue(), "beach_volley", undefined, "a_venir", NOW));
    expect(beach.a_venir).toEqual([expect.objectContaining({ sport: "beach-volley", epreuve: "Championnat de La Réunion Beach U13 U15 et U18", quand: "samedi 24/10" })]);
    expect(beach.calendrier).toEqual({ texte: "Le calendrier du beach-volley est celui de la Ligue réunionnaise de volley-ball (ses épreuves « beach »). Ses résultats sont dans ses articles, pas dans un tableau que rundata.re lit.", lien: "https://lrvb.re/" });
    const volley = body(await sportTool(ligue(), "volley", undefined, "a_venir", NOW));
    expect(names(volley)).toEqual(expect.arrayContaining(["King Saison 6 Solo étape 2", "Green 3X3 Etape 4"]));
    expect(names(volley)).not.toContain("Championnat de La Réunion Beach U13 U15 et U18");
    // Every sport: both, the sand in its own group of /sport.
    const all = body(await sportTool(ligue(), undefined, undefined, "a_venir", NOW));
    expect(all.a_venir).toEqual(expect.arrayContaining([expect.objectContaining({ sport: "beach-volley", epreuve: "Championnat de La Réunion Beach U13 U15 et U18" })]));
    const page = sportPage("https://rundata.re", { value: { ...all, classements: [] } as SportAnswer, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toMatch(/<h3>Beach-volley <span class="note">1\u00a0rendez-vous<\/span><\/h3>/);
    // None in the fortnight: the next one, said so, beyond it.
    const sept = new Date("2026-09-01T04:00:00Z");
    const early = body(await sportTool(ligue(sept), "beach_volley", undefined, undefined, sept));
    expect(early.a_venir).toBeUndefined();
    expect(early.prochain).toMatchObject({ epreuve: "FINALES RÉGIONALES BEACH-VOLLEY 2026", quand: "du samedi 19/09 au dimanche 20/09 (dates données par la Ligue)" });
    expect(early.resume).toContain("Prochain rendez-vous de beach-volley : FINALES RÉGIONALES BEACH-VOLLEY 2026, du samedi 19/09 au dimanche 20/09 (dates données par la Ligue)");
    // After the last one: the league's calendar is read from today on and has no results, so the period starts today,
    // where the volley's goes back 30 days for its results.
    const late = new Date("2026-10-30T23:00:00Z");
    const after = body(await sportTool(ligue(late), "beach_volley", undefined, undefined, late));
    expect(after.periode?.du).toBe("samedi 31/10");
    expect(after.a_venir).toBeUndefined();
    expect(body(await sportTool(ligue(late), "volley", undefined, undefined, late)).periode?.du).toBe("jeudi 01/10");
  });

  it("gives the volley league's tournaments from the agendas' copy, their place as the league says", async () => {
    const store = new MemoryStore();
    const at = NOW.getTime() - 3600_000;
    const tournoi = { id: "Ligue réunionnaise de volley-ball:8790", titre: "King Saison 6 Solo étape 2", seances: [{ debut: "2026-11-01" }], lieu: "lieu à venir (voir la page de la Ligue)", categories: ["OUTDOOR"], lien: "https://lrvb.re/calendrier2/king-saison-6-solo-etape-2/", publie_par: "Ligue réunionnaise de volley-ball" };
    // The scheduled event's copy, in KV.
    await store.put("agendas:planifies", { value: { "agenda:lrvb": { value: [tournoi], fetchedAt: at } }, fetchedAt: at });
    const ligue = () => new Cache(store, () => NOW.getTime());
    const b = body(await sportTool(ligue(), "volley", undefined, "a_venir", NOW));
    expect(b.a_venir.find((r: { epreuve: string }) => r.epreuve === "King Saison 6 Solo étape 2")).toEqual({
      sport: "volley-ball", quand: "dimanche 01/11", epreuve: "King Saison 6 Solo étape 2", detail: "Ligue réunionnaise de volley-ball",
      lieu: "lieu à venir (voir la page de la Ligue)", lien: "https://lrvb.re/calendrier2/king-saison-6-solo-etape-2/",
    });
    expect(b.sources.map((s: { source: string }) => s.source)).toContain("Volley-ball et beach-volley : tournois ouverts de la Ligue réunionnaise (King, Green 3X3, beach)");
    // Not for another sport, nor for a commune (its place is not known yet).
    expect(body(await sportTool(ligue(), "handball", undefined, "a_venir", NOW)).a_venir?.map((r: { epreuve: string }) => r.epreuve) ?? []).not.toContain("King Saison 6 Solo étape 2");
    expect(body(await sportTool(ligue(), "volley", "Saint-Pierre", "a_venir", NOW)).a_venir?.map((r: { epreuve: string }) => r.epreuve) ?? []).not.toContain("King Saison 6 Solo étape 2");
  });

  it("says the tournaments and the clubs' events it has no young copy of, with why", async () => {
    const store = new MemoryStore();
    const at = NOW.getTime() - 49 * 3600_000;
    const tournoi = { id: "Ligue réunionnaise de volley-ball:8790", titre: "King Saison 6 Solo étape 2", seances: [{ debut: "2026-11-01" }], lieu: "lieu à venir (voir la page de la Ligue)", categories: ["OUTDOOR"], lien: "https://lrvb.re/calendrier2/king-saison-6-solo-etape-2/", publie_par: "Ligue réunionnaise de volley-ball" };
    // The league's copy read 49 hours ago, the clubs' calendar never read and its reading failed.
    await store.put("agendas:planifies", { value: { "agenda:lrvb": { value: [tournoi], fetchedAt: at }, "echec:sportsregions": { value: true, fetchedAt: NOW.getTime() } }, fetchedAt: NOW.getTime() });
    const b = body(await sportTool(new Cache(store, () => NOW.getTime()), "volley", undefined, "a_venir", NOW));
    expect(b.a_venir?.map((r: { epreuve: string }) => r.epreuve) ?? []).not.toContain("King Saison 6 Solo étape 2");
    const since = `dernière lecture ${leLocal(new Date(at + 4 * 3600_000).toISOString().slice(0, 16))}`;
    const tried = `dernière lecture sans succès (${leLocal(new Date(NOW.getTime() + 4 * 3600_000).toISOString().slice(0, 16))})`;
    expect(b.non_lus).toEqual([`Ligue réunionnaise de volley-ball : ${since}`, `Clubs sportifs (Sportsregions) : ${tried}`]);
    // Handball: the clubs' calendar only. The Grand Raid: neither.
    expect(body(await sportTool(new Cache(store, () => NOW.getTime()), "handball", undefined, "a_venir", NOW)).non_lus).toEqual([`Clubs sportifs (Sportsregions) : ${tried}`]);
    expect(body(await sportTool(new Cache(store, () => NOW.getTime()), "grand_raid", undefined, undefined, NOW)).non_lus).toBeUndefined();
  });

  it("reads the scheduled event's copies from KV once, cold, within the budget", async () => {
    // Every read or write of a store counts, as in the Worker.
    class Counted extends MemoryStore {
      reads = 0;
      async get(key: string, freshAfter?: number) {
        count(1, "read");
        this.reads++;
        return super.get(key, freshAfter);
      }
      async put(key: string, e: CacheEntry) {
        count(1, true);
        return super.put(key, e);
      }
    }
    const kv = new Counted();
    const at = NOW.getTime() - 3600_000;
    const tournoi = { id: "Ligue réunionnaise de volley-ball:8790", titre: "King Saison 6 Solo étape 2", seances: [{ debut: "2026-11-01" }], lieu: "lieu à venir (voir la page de la Ligue)", categories: ["OUTDOOR"], lien: "https://lrvb.re/calendrier2/king-saison-6-solo-etape-2/", publie_par: "Ligue réunionnaise de volley-ball" };
    await kv.put("agendas:planifies", { value: { "agenda:lrvb": { value: [tournoi], fetchedAt: at } }, fetchedAt: at });
    kv.reads = 0;
    const c = new Cache(new Counted(), () => NOW.getTime(), true, kv);
    const cold = await counted(PAGE_BUDGET, () => sportTool(c, "volley", undefined, "a_venir", NOW));
    expect(body(cold.value).a_venir.map((r: { epreuve: string }) => r.epreuve)).toContain("King Saison 6 Solo étape 2");
    expect(cold.used).toBeLessThanOrEqual(PAGE_BUDGET);
    expect((await cold.settled()).refused).toBe(0);
    expect(kv.reads).toBe(1);
  });

  it("gives the clubs' events from the agendas' copy, their place only when the club gave one, of the sport asked", async () => {
    const store = new MemoryStore();
    const at = NOW.getTime() - 3600_000;
    const pages = [1, 2, 3, 4].map((n) => readFileSync(new URL(`./fixtures/agenda/sportsregions_${n}.html`, import.meta.url), "utf8"));
    // The scheduled event's copy, in KV.
    await store.put("agendas:planifies", { value: { "agenda:sportsregions": { value: parseSportsregions(pages).evenements, fetchedAt: at } }, fetchedAt: at });
    const clubs = () => new Cache(store, () => NOW.getTime());
    const epreuves = (b: { a_venir?: { epreuve: string }[] }) => (b.a_venir ?? []).map((r) => r.epreuve);
    const golf = body(await sportTool(clubs(), "golf", undefined, "a_venir", NOW));
    expect(golf.a_venir.find((r: { epreuve: string }) => r.epreuve === "GRAND PRIX LRGR DE BOURBON")).toEqual({
      sport: "golf", quand: "du samedi 31/10 au dimanche 01/11", epreuve: "GRAND PRIX LRGR DE BOURBON", detail: "Organisé par Ligue Régionale de Golf de La Réunion (Le Tampon)",
      lieu: "non précisé (voir la page de l'événement)", lien: expect.stringMatching(/^https:\/\/[\w.-]+\/evenements\/2026\/10\/31\//),
    });
    expect(golf.sources.map((s: { source: string }) => s.source)).toContain("Sportsregions (calendrier des clubs), publié par chaque club");
    expect(epreuves(golf)).not.toContain("Triathlon TRI SALAZES");
    // Every sport when none is asked; none of another sport.
    expect(epreuves(body(await sportTool(clubs(), undefined, undefined, "a_venir", NOW)))).toEqual(expect.arrayContaining(["Triathlon TRI SALAZES", "Tir en salle du Port"]));
    const hand = body(await sportTool(clubs(), "handball", undefined, "a_venir", NOW));
    expect(epreuves(hand).filter((e) => /TRI SALAZES|BOURBON|Tir en salle/.test(e))).toEqual([]);
    expect(hand.sources.map((s: { source: string }) => s.source)).not.toContain("Sportsregions (calendrier des clubs), publié par chaque club");
    // In a commune: those its title names only, never by the club's address (the golf league's, at Le Tampon, plays
    // its Grand Prix at the Golf de Bourbon).
    expect(epreuves(body(await sportTool(clubs(), undefined, "Le Port", "a_venir", NOW)))).toEqual(expect.arrayContaining(["Tir en salle du Port", "Compétition au Port (18m)"]));
    expect(epreuves(body(await sportTool(clubs(), "golf", "Le Tampon", "a_venir", NOW)))).not.toContain("GRAND PRIX LRGR DE BOURBON");
    expect(epreuves(body(await sportTool(clubs(), undefined, "Saint-André", "a_venir", NOW)))).not.toContain("Triathlon TRI SALAZES");
    expect(epreuves(body(await sportTool(clubs(), undefined, "Saint-Denis", "a_venir", NOW)))).not.toContain("Tir en salle du Port");
    // The event's own place when the club gave one, and its commune with it.
    expect(body(await sportTool(clubs(), undefined, "Cilaos", "a_venir", NOW)).a_venir.find((r: { epreuve: string }) => r.epreuve === "Week-end PREPA 0-3000")).toMatchObject({ lieu: "Gîte Bec a li, 4 chemin des Framboises", detail: "Organisé par Leu Triathlon" });
    // The members' sessions: not told by default; to a member, said reserved, with the club's site.
    const libre = (b: { a_venir?: { epreuve: string }[] }) => (b.a_venir ?? []).filter((r) => r.epreuve.startsWith("Jeu libre"));
    expect(libre(body(await sportTool(clubs(), undefined, undefined, "a_venir", NOW)))).toEqual([]);
    expect(libre(body(await sportTool(clubs(), undefined, undefined, "a_venir", NOW, false)))).toEqual([]);
    const member = libre(body(await sportTool(clubs(), undefined, undefined, "a_venir", NOW, true)));
    expect(member.length).toBeGreaterThan(0);
    expect(member[0]).toMatchObject({ sport: "badminton", acces: "réservé aux adhérents de Badminton Club de Saint-Pierre", site_du_club: "https://www.bcspi.re", lieu: "non précisé (voir la page de l'événement)" });
    expect(body(await sportTool(clubs(), "golf", undefined, "a_venir", NOW, true)).a_venir.every((r: { acces?: string }) => !r.acces)).toBe(true);
  });

  it("gives the last handball round and the standings", async () => {
    const b = body(await sportTool(cache(), "handball", undefined, "resultats", NOW));
    expect(b.a_venir).toBeUndefined();
    expect(b.resultats.find((r: { epreuve: string }) => r.epreuve === "Saint Pierre Handball Club – Case Cressonniere")).toMatchObject({ score: "31-27", quand: "vendredi 09/10 à 20:30", competition: "D1 masculine" });
    expect(b.classements[0].classement[0]).toBe("1. Saint Pierre Handball Club 14 pts (5 j)");
    expect(b.grand_raid).toBeUndefined();
  });

  it("keeps the events of a commune", async () => {
    const b = body(await sportTool(cache(), undefined, "Saint-Paul", "a_venir", NOW));
    const names = b.a_venir.map((r: { epreuve: string }) => r.epreuve);
    expect(names).toContain("Coupe regional de la réunion");
    const here = b.a_venir.filter((r: { deplacement?: string }) => !r.deplacement);
    expect(here.every((r: { lieu: string; commune: string }) => /Bassin Bleu|SAINT PAUL/i.test(r.lieu) || r.commune === "Saint-Paul")).toBe(true);
    expect(here.some((r: { epreuve: string }) => r.epreuve === "VB2CO – SVB")).toBe(true);
  });

  it("says basket has no official source", async () => {
    const b = body(await sportTool(cache(), "basket", undefined, undefined, NOW));
    expect(b.resume).toMatch(/^Le calendrier et les résultats officiels du basket \(FFBB\) ne sont pas encore lus/);
    expect(b.periode).toBeUndefined();
  });

  it("says football has no official source", async () => {
    const b = body(await sportTool(cache(), "football", undefined, undefined, NOW));
    expect(b.resume).toMatch(/^Les résultats officiels du football \(FFF, Ligue réunionnaise\) ne sont pas lisibles par ce service\./);
    expect(b.a_venir).toBeUndefined();
  });

  it("gives football's headlines of Le Quotidien and Imaz Press, from the news' copy, until the league's results are read", async () => {
    const info = (media: string, titre: string, publie: string, heure = true): Info =>
      ({ titre, media, lien: `https://exemple.re/${encodeURIComponent(titre)}`, publie, heure, communes: [], lieux: [], sujets: ["sport"] });
    const c = await withNews([
      info("Imaz Press", "Saint-Denis : le club de futsal remporte la Coupe de France", "2026-10-22T22:00:00Z"),
      info("Le Quotidien", "Football : la finale de la coupe régionale dimanche", "2026-10-24T02:00:00Z"),
      info("Le Quotidien", "Football : le calendrier de la Régionale 1", "2026-10-22T08:00:00Z", false),
      // Another medium, another sport, a game in a bar: not football's headlines of these two.
      info("Clicanoo", "Football : un derby à Saint-Pierre", "2026-10-24T01:00:00Z"),
      info("Imaz Press", "Handball : la D1 reprend", "2026-10-24T01:00:00Z"),
      info("Imaz Press", "Saint-Paul : un tournoi de baby-foot au front de mer", "2026-10-24T01:00:00Z"),
    ]);
    const b = body(await sportTool(c, "football", undefined, undefined, NOW));
    expect(b.titres_football).toEqual([
      { titre: "Football : la finale de la coupe régionale dimanche", media: "Le Quotidien", publie: "samedi 24/10 à 06:00", lien: expect.any(String) },
      { titre: "Saint-Denis : le club de futsal remporte la Coupe de France", media: "Imaz Press", publie: "vendredi 23/10 à 02:00", lien: expect.any(String) },
      { titre: "Football : le calendrier de la Régionale 1", media: "Le Quotidien", publie: "jeudi 22/10", lien: expect.any(String) },
    ]);
    expect(b.resume).toBe(
      "Les résultats officiels du football (FFF, Ligue réunionnaise) ne sont pas lisibles par ce service. 3 titres football du Quotidien et d'Imaz Press depuis trois jours (voir titres_football) : le titre, l'heure et le lien seulement, l'article est sur le site du média.",
    );
    expect(b.titres_football_lus).toBe("samedi 24/10 à 08:00");
    expect(b.sources).toContainEqual(expect.objectContaining({ source: "Titres football de la presse de La Réunion : Le Quotidien et Imaz Press", attribution: "Le Quotidien de La Réunion, Imaz Press Réunion" }));
    // None in the copy, or no copy: said, never an empty list.
    const none = body(await sportTool(await withNews([info("Imaz Press", "Handball : la D1 reprend", "2026-10-24T01:00:00Z")]), "football", undefined, undefined, NOW));
    expect(none.resume).toMatch(/ Aucun titre football du Quotidien et d'Imaz Press depuis trois jours\.$/);
    expect(none.titres_football).toBeUndefined();
    expect(body(await sportTool(cache(), "football", undefined, undefined, NOW)).resume).toMatch(/ Les titres de la presse ne sont pas disponibles pour le moment\.$/);
  });

  it("keeps a championship whose page did not answer, said with the hour it was read, never left out", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await sportTool(c, "handball", undefined, undefined, NOW);
    // Past its three hours the women's D1 does not answer: its standings of 08:00 stay, said.
    t += 3 * 3600_000 + 60_000;
    down = /feminin/;
    const b = body(await sportTool(c, "handball", undefined, undefined, new Date(t)));
    expect(b.injoignable).toEqual([{ competition: "handball, D1 féminine", texte: "Lu le 24/10 à 08:00 : le site de la Fédération française de handball n'a pas répondu depuis. Ce qui suit peut avoir changé : voir son site.", site: expect.stringContaining("feminin") }]);
    expect(b.resume).toContain("Championnat de handball D1 féminine : lu le 24/10 à 08:00, sans réponse depuis (voir injoignable).");
    // Nothing read before: its read said failed.
    const b2 = body(await sportTool(cache(), "handball", undefined, undefined, NOW));
    expect(b2.injoignable[0].texte).toBe("Le site de la Fédération française de handball n'a pas répondu à la dernière lecture (le 24/10 à 08:00) : rundata.re ne sait pas ce qu'il annonce en ce moment.");
  });

  it("says a championship or the Grand Raid answering and not read apart from one that does not answer (01/12/2026)", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await sportTool(c, "handball", undefined, undefined, NOW);
    t += 3 * 3600_000 + 60_000;
    // The women's D1 page and the Grand Raid's follow-up answer 404: their read failed, not their site.
    vi.stubGlobal("fetch", async (url: string) => {
      const f = file(url);
      const u = new URL(url);
      return f && !u.hostname.endsWith(".livetrail.net") && !u.pathname.includes("feminin") ? new Response(fixture(f)) : new Response("", { status: 404 });
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const b = body(await sportTool(c, "handball", undefined, undefined, new Date(t)));
    expect(b.injoignable).toEqual([{ competition: "handball, D1 féminine", texte: "Lu le 24/10 à 08:00\u00a0: depuis, le site de la Fédération française de handball répond, mais rundata.re n'arrive pas à lire ce qu'il publie. Ce qui suit peut avoir changé\u00a0: voir son site.", site: expect.stringContaining("feminin") }]);
    expect(b.resume).toContain("Championnat de handball D1 féminine : lu le 24/10 à 08:00, rundata.re n'arrive plus à le lire (voir injoignable).");
    // Nothing else asked: the error, in the same words.
    expect(body(await sportTool(cache(), "grand_raid", undefined, undefined, NOW)).erreur).toBe("Les sources du sport répondent, mais rundata.re n'arrive pas à les lire pour le moment.");
    vi.restoreAllMocks();
  });

  it("keeps a championship refused for the budget as silent only past twice its freshness: before, the copy before is served", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    const asked: string[] = [];
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (asked.push(String(url)), base(url, init)));
    await championnats(c, "handball");
    const pages = asked.length;
    // Past its three hours, a visit whose budget is spent (06/11/2026, a cold home page): no page of the FFHB read.
    t += 3 * 3600_000 + 60_000;
    const before = asked.length;
    const { value: got } = await counted(0, () => championnats(c, "handball"));
    expect(asked.length).toBe(before);
    expect([got.fetchedAt.getTime(), got.stale, got.value.some((x) => x.muet)]).toEqual([NOW.getTime(), true, false]);
    // Not stored as read now with its competitions silent: the next visit, with its own budget, reads them.
    expect((await c.peek<unknown>("sport:handball"))?.fetchedAt.getTime()).toBe(NOW.getTime());
    const next = await championnats(c, "handball");
    expect(asked.length).toBe(before + pages);
    expect([next.fetchedAt.getTime(), next.value.some((x) => x.muet)]).toEqual([t, false]);
    // A copy more than twice its freshness old (six hours): the reading short of budget is kept as it is, its
    // competitions said silent with the hour they were read, so that a reading always short at the same place still
    // replaces its copy.
    const read = t;
    t += 6 * 3600_000 + 60_000;
    const { value: late } = await counted(0, () => championnats(c, "handball"));
    expect([late.fetchedAt.getTime(), late.stale, late.value.every((x) => x.muet)]).toEqual([t, false, true]);
    expect((await c.peek<unknown>("sport:handball"))?.fetchedAt.getTime()).toBe(t);
    expect(late.value[0].lu_a).toBe(`24/10 ${new Date(read + 4 * 3600_000).toISOString().slice(11, 16)}`);
  });

  it("says the volley championships unavailable when the FFVB's pages are not read, never « no match » (26/12/2026)", async () => {
    let t = NOW.getTime();
    const c = new Cache(new MemoryStore(), () => t);
    await sportTool(c, "volley", undefined, undefined, NOW);
    expect(body(await sportTool(c, "volley", undefined, undefined, NOW)).volley_indisponible).toBeUndefined();
    // Past its hour the FFVB's five pages do not answer: one sentence for them, with the last read that worked.
    t += 3600_000 + 60_000;
    down = /ffvbbeach/;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const b = body(await sportTool(c, "volley", undefined, undefined, new Date(t)));
    const dit = "Calendrier et classements des championnats de volley (R1, R2) indisponibles\u00a0: le site de la Fédération française de volley n'a pas répondu à la dernière lecture de rundata.re. Dernière lecture réussie\u00a0: le 24/10 à 08:00.";
    expect(b.volley_indisponible.startsWith(dit)).toBe(true);
    expect(b.resume).toContain(dit.slice(0, -1));
    expect(b.resume).not.toContain("Championnat de volley-ball");
    // The whole island too: the page's answer.
    expect(body(await sportTool(c, undefined, undefined, undefined, new Date(t))).volley_indisponible).toBe(b.volley_indisponible);
    // Nothing read before: no last read to give.
    const none = body(await sportTool(cache(), "volley", undefined, undefined, NOW)).volley_indisponible;
    expect(none).toMatch(/^Calendrier et classements des championnats de volley \(R1, R2\) indisponibles\u00a0: le site de la Fédération française de volley n'a pas répondu à la dernière lecture de rundata\.re\.( Les résultats|$)/);
    expect(none).not.toContain("Dernière lecture");
    // Handball alone: nothing said of the volley.
    expect(body(await sportTool(cache(), "handball", undefined, undefined, NOW)).volley_indisponible).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("says why, from the list of silent sites, and the FFVB's announced return only while its maintenance page is seen", () => {
    const champ = { sport: "volley" as const, nom: "R1 masculine", matchs: [], classement: [], lien: "https://www.ffvbbeach.org/", muet: true as const, lu_a: "15/12 14:12" };
    const champs = [champ, { ...champ, nom: "R2 masculine, poule A", lu_a: "16/12 14:12" }];
    // 24/12/2026 at 10:00 in La Réunion.
    const row = (statut: Public["statut"], constat: string) => ({ statut, constat, premier_echec: Date.parse("2026-12-24T06:00:00Z") / 1000 }) as Public;
    expect(volleyIndisponible(champs, false, row("injoignable", "maintenance"), true)).toBe(
      "Calendrier et classements des championnats de volley (R1, R2) indisponibles\u00a0: le site de la Fédération française de volley est en maintenance depuis le 24/12\u00a0; " +
        `le ${FFVB_RETOUR.lu}, il annonçait son retour «\u00a0début 2027 au plus tard\u00a0». Dernière lecture réussie\u00a0: le 16/12 à 14:12. Les résultats de la semaine viennent des articles de la Ligue réunionnaise de volley-ball.`,
    );
    expect(volleyIndisponible(champs, false, row("injoignable", "http_503"), false)).toBe(
      "Calendrier et classements des championnats de volley (R1, R2) indisponibles\u00a0: le site de la Fédération française de volley ne répond pas depuis le 24/12. Dernière lecture réussie\u00a0: le 16/12 à 14:12.",
    );
    expect(volleyIndisponible(champs, false, row("bloque", "http_403"), false)).toContain("répond, mais pas aux lectures de rundata.re, depuis le 24/12.");
    // Back in the list (« revenu ») while our read still fails, or its pages answering and not read: not said silent.
    expect(volleyIndisponible(champs, false, row("revenu", "http_503"), false)).toContain("n'a pas répondu à la dernière lecture de rundata.re.");
    expect(volleyIndisponible(champs, true, undefined, false)).toContain("répond, mais rundata.re n'arrive pas à le lire.");
    // One of its pages read: nothing to say.
    expect(volleyIndisponible([...champs, { ...champ, muet: undefined, lu_a: undefined }], false, undefined, false)).toBeUndefined();
    // Reads on both sides of the 1st of January: the latest is the one of January, the season running to June.
    const autour = [{ ...champ, lu_a: "04/01 09:00" }, { ...champ, nom: "R2 masculine, poule A", lu_a: "30/12 14:12" }];
    expect(volleyIndisponible(autour, false, row("injoignable", "http_503"), false)).toContain("Dernière lecture réussie\u00a0: le 04/01 à 09:00.");
  });

  it("shows the volley's sentence on /sport, under « À venir », as the tool says it", async () => {
    down = /ffvbbeach/;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const b = body(await sportTool(cache(), undefined, undefined, undefined, NOW));
    expect(b.volley_indisponible).toBeDefined();
    const html = sportPage("https://rundata.re", { value: { ...b, classements: [] } as SportAnswer, fetchedAt: NOW, stale: false }, NOW);
    const venir = html.slice(html.indexOf('id="h-venir"'), html.indexOf("</section>", html.indexOf('id="h-venir"')));
    expect(venir).toContain(`<p class="card note">${b.volley_indisponible.replace(/'/g, "&#39;")}</p>`);
    down = undefined;
    const ok = body(await sportTool(cache(), undefined, undefined, undefined, NOW));
    expect(sportPage("https://rundata.re", { value: { ...ok, classements: [] } as SportAnswer, fetchedAt: NOW, stale: false }, NOW)).not.toContain("championnats de volley (R1, R2) indisponibles");
    vi.restoreAllMocks();
  });

  it("answers without a source that is down, and names it", async () => {
    down = /ffhandball/;
    const b = body(await sportTool(cache(), undefined, undefined, undefined, NOW));
    expect(b.indisponible).toEqual(["Handball : championnats régionaux de la Ligue de La Réunion (FFHB)"]);
    down = /lrvb/;
    const v = body(await sportTool(cache(), "volley", undefined, "samedi", NOW));
    // The league's site down: its articles of results and its notices.
    expect(v.indisponible).toEqual(["Volley-ball : résultats seniors de la Ligue réunionnaise (articles de la semaine)", "Volley-ball : avis de la Ligue réunionnaise (annulations, reports)"]);
    expect(v.a_venir).toHaveLength(10);
    expect(b.a_venir.some((r: { sport: string }) => r.sport === "volley-ball")).toBe(true);
  });
});

describe("the count of /sport", () => {
  // 26/10/2026: « 39 » on the page for the 77 the tool counted, the triathlon left out and the motor sport named without any.
  const row = (sport: string, epreuve: string) => ({ sport, epreuve, quand: "samedi 31/10 à 18:00", competition: "Championnat" });
  const answer = {
    resume: "", non_couvert: "", sources: [], classements: [],
    a_venir: [row("volley-ball", "Match A"), { ...row("handball", "Match B"), etat: "annulée" }, row("triathlon", "Triathlon de Saint-Paul")],
    a_venir_en_tout: 77,
  } as unknown as SportAnswer;

  it("is the tool's, with the sports there are, and says the list keeps the first", () => {
    const page = sportPage("https://rundata.re", { value: answer, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toContain(`<span class="big">77</span><p>rendez-vous officiels dans les quinze prochains jours : handball, volley et triathlon ; les 3 premiers ci\u2011dessous.</p>`);
    expect(page).toContain("Triathlon de Saint-Paul");
    // All of them listed: the count alone.
    // A sport only beyond the first: named too.
    const beyond = sportPage("https://rundata.re", { value: { ...answer, sports_a_venir: ["volley-ball", "handball", "triathlon", "golf"] }, fetchedAt: NOW, stale: false }, NOW);
    expect(beyond).toContain("quinze prochains jours\u00a0: handball, volley, golf et triathlon\u00a0; les 3 premiers ci\u2011dessous.");
    const few = sportPage("https://rundata.re", { value: { ...answer, a_venir_en_tout: undefined }, fetchedAt: NOW, stale: false }, NOW);
    expect(few).toContain(`<span class="big">3</span><p>rendez-vous officiels dans les quinze prochains jours : handball, volley et triathlon.</p>`);
  });

  it("says one meeting in the singular, on the page and on the home page tile", () => {
    const one = { ...answer, a_venir: [answer.a_venir![2]], a_venir_en_tout: undefined } as SportAnswer;
    expect(sportPage("https://rundata.re", { value: one, fetchedAt: NOW, stale: false }, NOW)).toContain(`<span class="big">1</span><p>rendez-vous officiel dans les quinze prochains jours\u00a0: triathlon.</p>`);
    expect(sportLive({ value: one, fetchedAt: NOW, stale: false })!.detail).toBe("officiel d'ici quinze jours ; prochain : Triathlon de Saint-Paul (triathlon), samedi 31/10 à 18:00");
    const firstOnly = { ...answer, a_venir: [answer.a_venir![0]], a_venir_en_tout: 5 } as SportAnswer;
    expect(sportPage("https://rundata.re", { value: firstOnly, fetchedAt: NOW, stale: false }, NOW)).toContain("\u00a0; le premier ci\u2011dessous.</p>");
  });

  it("titles the next meetings' card in the singular when there is only one", () => {
    const title = (a: SportAnswer) => sportPage("https://rundata.re", { value: a, fetchedAt: NOW, stale: false }, NOW).match(/<figure class="card mapcard"><h2[^>]*>([^<]+)<\/h2>/)?.[1];
    expect(title({ ...answer, a_venir: [answer.a_venir![2]], a_venir_en_tout: undefined } as SportAnswer)).toBe("Le prochain rendez-vous");
    expect(title(answer)).toBe("Les prochains rendez-vous");
  });

  it("says « ci-dessous » with a no-break hyphen, never cut at a phone's line end", () => {
    const page = sportPage("https://rundata.re", { value: answer, fetchedAt: NOW, stale: false }, NOW);
    // The count's sentence; the assistants' buttons common to every page are not this page's words.
    const now = page.match(/<div class="now">.*?<\/div>/s)?.[0] ?? "";
    expect(now).toContain("premiers ci\u2011dessous");
    expect(now).not.toContain("ci-dessous");
  });

  it("is the home page tile's too, the same word for the same number", () => {
    // 06/11/2026: « 40 rendez-vous » on the home page, 68 on /sport.
    expect(sportLive({ value: answer, fetchedAt: NOW, stale: false })).toEqual({
      valeur: "77 rendez-vous",
      detail: "officiels d'ici quinze jours ; prochain : Match A (volley-ball), samedi 31/10 à 18:00",
      entier: true,
    });
    // All of them listed: their number, the cancelled one counted as on the page; the next one not cancelled.
    const few = { ...answer, a_venir: [answer.a_venir![1], answer.a_venir![2]], a_venir_en_tout: undefined } as SportAnswer;
    expect(sportLive({ value: few, fetchedAt: NOW, stale: false })!.valeur).toBe("2 rendez-vous");
    expect(sportLive({ value: few, fetchedAt: NOW, stale: false })!.detail).toContain("prochain : Triathlon de Saint-Paul (triathlon)");
  });

  it("gives the source's name of the next event without a leading season nor a date its « quand » already says", () => {
    // The Ligue de volley's calendar, read on 06/11/2026.
    expect(libelleProchain("Saison 2026-2027 Championnats Senior 06-07 novembre", "vendredi 06/11 et samedi 07/11")).toBe("Championnats Senior");
    const live = sportLive({ value: { ...answer, a_venir: [{ ...answer.a_venir![0], epreuve: "Saison 2026-2027 Championnats Senior 06-07 novembre", quand: "vendredi 06/11 et samedi 07/11" }] }, fetchedAt: NOW, stale: false });
    expect(live!.detail).toBe("officiels d'ici quinze jours ; prochain : Championnats Senior (volley-ball), vendredi 06/11 et samedi 07/11");
    // Not a season in that form: untouched, its double space kept.
    expect(libelleProchain("King Saison 6  Duo étape 2", "dimanche 06/12")).toBe("King Saison 6  Duo étape 2");
    // A closing date not in its « quand », or only one of its days: kept.
    expect(libelleProchain("Championnats Senior 13-14 novembre", "vendredi 06/11 et samedi 07/11")).toBe("Championnats Senior 13-14 novembre");
    expect(libelleProchain("Championnats Senior 06-08 novembre", "vendredi 06/11 et samedi 07/11")).toBe("Championnats Senior 06-08 novembre");
    expect(libelleProchain("Tournoi 8 novembre", "dimanche 08/11")).toBe("Tournoi");
    // Nothing else rewritten.
    for (const s of ["Green 3X3 Etape 4", "Hand Ball Club Est Dionysien – Jeunesse Sportive Benedictine Handball", "SDOVB – VBC SD", "Epreuve d'accélération RUN 200 - Finale", "Course pédagogique – FFSA/EFK"])
      expect(libelleProchain(s, "dimanche 08/11")).toBe(s);
    expect(libelleProchain("Saison 2026-2027", "dimanche 08/11")).toBe("Saison 2026-2027");
  });
});

describe("the clubs' box of /sport", () => {
  const match = { sport: "volley-ball", epreuve: "Match A", quand: "samedi 31/10 à 18:00", competition: "Championnat" };
  const answer = { resume: "", non_couvert: "", sources: [], classements: [], a_venir: [match] } as unknown as SportAnswer;
  afterEach(() => ouvrir(true));

  it("comes after what the page gives, before what it does not cover, with the form as its button, and keeps the line under the matches", () => {
    const page = sportPage("https://rundata.re", { value: answer, fetchedAt: NOW, stale: false }, NOW);
    const box = page.indexOf(`<aside class="card clubs" aria-labelledby="h-clubs">`);
    // The review of the pages of 23/12/2026: the call came before the content; now after the matches, the results, the standings and the Grand Raid.
    expect(box).toBeGreaterThan(page.indexOf(`<section aria-labelledby="h-venir">`));
    for (const h of ["h-res", "h-class", "h-raid"]) if (page.includes(`aria-labelledby="${h}"`)) expect(box).toBeGreaterThan(page.indexOf(`aria-labelledby="${h}"`));
    expect(box).toBeLessThan(page.indexOf(`<section aria-labelledby="h-src">`));
    expect(page).toContain(`<h2 id="h-clubs">Votre club ou votre association organise un match, un tournoi, une course\u00a0?</h2>`);
    expect(page).toContain(`<p>Proposez-le en 2\u00a0minutes, sans compte\u00a0: après relecture, il s'affiche avec le nom de votre club.</p>`);
    expect(page).toContain(`<a class="btn sun" href="/associations/proposer?ref=sport">Proposer un événement</a> <a href="/associations?ref=sport">Votre club a déjà un agenda en ligne\u00a0?</a>`);
    // No call left in the introduction.
    expect(page).not.toContain("clubs-top");
    expect(page).toContain(`<a href="/associations?ref=site">Votre club ou votre association n'y est pas\u00a0? Faites connaître vos événements</a>`);
  });

  it("is not there while the clubs' space is closed", () => {
    ouvrir(false);
    const page = sportPage("https://rundata.re", { value: answer, fetchedAt: NOW, stale: false }, NOW);
    expect(page).not.toContain("h-clubs");
    expect(page).not.toContain("clubs-top");
    expect(page).not.toContain("/associations");
  });
});
