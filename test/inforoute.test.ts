import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import * as inforoute from "../src/inforoute.js";
import * as actuSource from "../src/providers/actualites.js";
import { actualites } from "../src/tools/actualites.js";
import { resume } from "../src/tools/resume.js";
import { INSEE } from "../src/places/insee.js";
import { pageOf } from "../src/web/places.js";
import { INFOROUTE_OUVERTES as inforouteOuvertes, INFOROUTE_PREMIERS, INFOROUTE_TERMINES, inforouteSection, traficPage } from "../src/web/trafic.js";
import { donnerPropositions } from "./portes-avis.js";
import { cles } from "./contexte.js";

// The seven « COMMUNIQUÉ INFOROUTE » the Région sent from 02/12 to 04/12/2026, as the team's script reads them in the
// e-mails (its own tests read the e-mails themselves): what it sends to POST /trafic/inforoute.
const SEPT: inforoute.Communique[] = JSON.parse(readFileSync(new URL("./fixtures/inforoute/communiques.json", import.meta.url), "utf8"));
const parTitre = (debut: string) => SEPT.find((c) => c.titre.startsWith(debut))!;
const ENROBE = parTitre("RN2 Saint André");
const RALLYE = parTitre("Trois Bassins/Le Tampon");
// Friday 4 December 2026, 12:00 at La Réunion: the closures of the RD4 (03/12), the RN1A (02/12) and the night of the
// RN6 (until 04/12 06:00) are over; the RN1A on 04/12, the marché de nuit, the rallye and the RN2 are in force.
const NOW = new Date("2026-12-04T08:00:00Z");
const SECRET = "jeton-equipe-de-test";
let db: DatabaseSync;
const rows = <T = Record<string, unknown>>(sql: string) => db.prepare(sql).all() as T[];
const cache = (t = NOW) => new Cache(new MemoryStore(), () => t.getTime());
const send = (body: unknown, headers: Record<string, string> = { "rundata-jeton": SECRET }, method = "POST") =>
  handle(new Request("https://rundata.re/trafic/inforoute", { method, headers: { "content-type": "application/json", ...headers }, ...(method === "POST" ? { body: JSON.stringify(body) } : {}) }), new Cache());

/** The real table (scripts/inforoute.sql), in memory, behind the door the Worker gives. */
function plug() {
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../scripts/inforoute.sql", import.meta.url), "utf8"));
  donnerPropositions(
    async (sql, ...params) => Number(db.prepare(sql).run(...(params as (string | number | null)[])).changes),
    undefined,
    async <T>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as (string | number | null)[])) as T[],
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  plug();
  cles({ equipe: SECRET });
});
afterEach(() => {
  cles({ equipe: undefined });
  donnerPropositions(undefined);
  vi.useRealTimers();
});

describe("POST /trafic/inforoute", () => {
  it("answers 401 without the team's secret, 405 to a GET, and writes nothing", async () => {
    expect((await send(ENROBE, {})).status).toBe(401);
    expect((await send(ENROBE, { "rundata-jeton": "jeton-equipe-de-tesT" })).status).toBe(401);
    expect((await send(ENROBE, {}, "GET")).status).toBe(405);
    expect(rows("SELECT id FROM inforoute")).toEqual([]);
  });

  it("publishes the seven communiqués of 02-04/12 at once, each once", async () => {
    for (const c of SEPT) expect((await send(c)).status).toBe(201);
    expect(rows("SELECT COUNT(*) AS n FROM inforoute")).toEqual([{ n: 7 }]);
    // Sent again (the script's next run before it noted it): not written twice.
    const r = await send(ENROBE);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, deja: true });
    expect(rows("SELECT COUNT(*) AS n FROM inforoute")).toEqual([{ n: 7 }]);
    expect(rows("SELECT routes, communes, fin FROM inforoute WHERE titre LIKE 'Trois Bassins%'")).toEqual([{ routes: '["RD9","RD14","RD36"]', communes: '["Le Tampon","Les Trois-Bassins"]', fin: "2026-12-06T23:59" }]);
  });

  it("refuses a link in the text, a commune or a road it does not know, an end before the communiqué or a communiqué of the future", async () => {
    const refus = async (c: unknown) => {
      const r = await send(c);
      expect(r.status).toBe(422);
      return ((await r.json()) as { erreurs: string[] }).erreurs;
    };
    expect(await refus({ ...ENROBE, texte: `${ENROBE.texte}\nhttps://mailing.infotrafic.re/t.htm?u=/e/3/1/2` })).toEqual(["texte"]);
    expect(await refus({ ...ENROBE, communes: ["Saint André"] })).toEqual(["communes"]);
    expect(await refus({ ...ENROBE, routes: ["route du Littoral"] })).toEqual(["routes"]);
    expect(await refus({ ...ENROBE, fin: "2026-12-03T23:59" })).toEqual(["fin"]);
    expect(await refus({ ...ENROBE, emis: "2026-12-05T08:00", fin: "2026-12-11T06:00" })).toEqual(["emis"]);
    expect(await refus({ ...ENROBE, titre: "" })).toEqual(["titre"]);
    expect(await refus([ENROBE])).toEqual(["corps"]);
    // A site named in words stays: the Région writes « infotrafic.re » in some of its texts.
    expect((await send({ ...ENROBE, cle: "autre", texte: `${ENROBE.texte}\nPlus d'informations sur www.infotrafic.re.` })).status).toBe(201);
    expect(rows("SELECT COUNT(*) AS n FROM inforoute")).toEqual([{ n: 1 }]);
  });

  it("corrects the end or the text of a row still shown, sent again from the same issue; never a row over or ended by another", async () => {
    for (const c of SEPT) expect((await send(c)).status).toBe(201);
    const fin = (cle: string) => rows<{ fin: string }>(`SELECT fin FROM inforoute WHERE cle = '${cle}'`)[0]?.fin;
    // The script read the end wrong (« la nuit jeudi 10 », 10/12/2026), then again from the e-mail: corrected.
    const r = await send({ ...RALLYE, fin: "2026-12-07T05:00" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, corrige: true });
    expect(fin(RALLYE.cle)).toBe("2026-12-07T05:00");
    expect(rows("SELECT COUNT(*) AS n FROM inforoute")).toEqual([{ n: 7 }]);
    // The same again: nothing to correct.
    expect(await (await send({ ...RALLYE, fin: "2026-12-07T05:00" })).json()).toEqual({ ok: true, deja: true });
    // The text too.
    expect(await (await send({ ...ENROBE, texte: `${ENROBE.texte} Une déviation sera mise en place.` })).json()).toEqual({ ok: true, corrige: true });
    // Over (the RN6, until 04/12 06:00): never shown again.
    const rn6 = parTitre("RN6");
    expect(await (await send({ ...rn6, fin: "2026-12-05T06:00" })).json()).toEqual({ ok: true, deja: true });
    expect(fin(rn6.cle)).toBe("2026-12-04T06:00");
    // Ended by another (`remplace`): never shown again either.
    const fini = { ...ENROBE, cle: "fin-enrobe", emis: "2026-12-04T11:45", titre: "RN2 Saint André - Fin travaux d'enrobé" };
    expect((await send({ ...fini, remplace: ENROBE.cle })).status).toBe(201);
    expect(fin(ENROBE.cle)).toBe("2026-12-04T11:45");
    expect(await (await send({ ...ENROBE, fin: "2026-12-12T06:00" })).json()).toEqual({ ok: true, deja: true });
    expect(fin(ENROBE.cle)).toBe("2026-12-04T11:45");
    // The end's limits still hold.
    expect((await send({ ...RALLYE, fin: "2026-12-03T23:59" })).status).toBe(422);
    expect((await send({ ...RALLYE, fin: "2027-06-01T23:59" })).status).toBe(422);
    expect(fin(RALLYE.cle)).toBe("2026-12-07T05:00");
  });

  it("stops at the day's cap", async () => {
    for (let i = 0; i < inforoute.PAR_JOUR; i++) expect((await send({ ...ENROBE, cle: `cle-${i}` })).status).toBe(201);
    expect((await send({ ...ENROBE, cle: "une de trop" })).status).toBe(429);
  });
});

describe("the communiqués in force", () => {
  beforeEach(async () => {
    for (const c of SEPT) await inforoute.enregistrer(c, NOW);
  });

  it("are those not ended, newest first; one ended no longer shows", async () => {
    const titres = (await inforoute.enVigueur(cache(), NOW)).map((c) => c.titre);
    expect(titres).toEqual(["RN2 Saint André - Travaux", "Trois Bassins/Le Tampon - Manifestation", "RN1/RN2 Saint Denis - Manifestation", "RN1A Saint Paul - Travaux"]);
    // Saturday 5 December, 00:30: the RN1A of 04/12 is over, the list read again.
    const samedi = new Date("2026-12-04T20:30:00Z");
    expect((await inforoute.enVigueur(cache(samedi), samedi)).map((c) => c.titre)).toEqual(["RN2 Saint André - Travaux", "Trois Bassins/Le Tampon - Manifestation", "RN1/RN2 Saint Denis - Manifestation"]);
    // The RN2's last night: shown until Friday 11 December at 06:00, not after.
    const vendredi = (h: string) => new Date(`2026-12-11T${h}:00Z`);
    expect((await inforoute.enVigueur(cache(vendredi("01:59")), vendredi("01:59"))).map((c) => c.titre)).toEqual(["RN2 Saint André - Travaux"]);
    expect(await inforoute.enVigueur(cache(vendredi("02:01")), vendredi("02:01"))).toEqual([]);
  });

  it("finds a road by its number, never another that starts the same", () => {
    expect(inforoute.deLaRoute(SEPT, "RN2").map((c) => c.titre)).toEqual(["RN1/RN2 Saint Denis - Manifestation", "RN2 Saint André - Travaux"]);
    expect(inforoute.deLaRoute(SEPT, "n 1").map((c) => c.titre)).toEqual(["RN1/RN2 Saint Denis - Manifestation"]);
    expect(inforoute.deLaRoute(SEPT, "RD14").map((c) => c.titre)).toEqual(["Trois Bassins/Le Tampon - Manifestation"]);
  });

  it("are on /trafic: the Région's text as written, its credit, the link to infotrafic.re and never to the mailing", () => {
    const h = inforouteSection(inforoute.enCours(SEPT, NOW));
    expect(h).toContain("Routes fermées et travaux annoncés par la Région");
    expect(h).toContain("<h3>RN2 Saint André - Travaux</h3>");
    expect(h).toContain("<p>Une déviation sera mise en place par l&#39;échangeur de la Balance.</p>");
    expect(h).toContain("D&#39;après le communiqué Inforoute de la Région Réunion du 04/12 à 11:15, sur <a href=\"https://www.infotrafic.re/\"");
    expect(h).toContain("Affiché ici jusqu'au 11/12.");
    expect(h).toContain("D&#39;après le communiqué Inforoute de la Région Réunion du 03/12 à 12:00,");
    expect(h).not.toContain("RD4 Saint Paul");
    expect(h).not.toMatch(/mailing|t\.htm|Sendethic/);
    expect(inforouteSection([])).toBe("");
  });

  it("are in actualites when the roads are asked: the island's, the commune's or the road's, first in the summary", async () => {
    const c = cache();
    const fil: actuSource.Fil = { infos: [], prefecture: [], indisponible: [] };
    await c.get(actuSource.KEY, 3600, async () => fil);
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    try {
      const body = async (lieu?: string, sujet?: string) => JSON.parse((await actualites(c, lieu, sujet, undefined, NOW)).content[0].text);
      const ile = await body(undefined, "route");
      expect(ile.communiques_region.map((x: { titre: string }) => x.titre)).toHaveLength(4);
      expect(ile.resume).toMatch(/^4 annonces Inforoute de la Région en vigueur, la plus récente du 04\/12 à 11:15 : « RN2 Saint André - Travaux »\./);
      expect(ile.sources.map((s: { source: string }) => s.source)).toContain(inforoute.SOURCE.nom);
      const andre = await body("Saint-André", "route");
      expect(andre.communiques_region).toEqual([{
        titre: "RN2 Saint André - Travaux", routes: ["RN2"], communes: ["Saint-André"], texte: ENROBE.texte, emis: "2026-12-04T11:15",
        affiche_jusqu_au: "11/12", credit: "D'après le communiqué Inforoute de la Région Réunion du 04/12 à 11:15", lien: "https://www.infotrafic.re/",
      }]);
      expect(andre.resume).toMatch(/^1 annonce Inforoute de la Région en vigueur à Saint-André/);
      const rn2 = await body("RN2");
      expect(rn2.communiques_region.map((x: { titre: string }) => x.titre)).toEqual(["RN2 Saint André - Travaux", "RN1/RN2 Saint Denis - Manifestation"]);
      // Not asked about the roads: not given.
      expect((await body("Saint-André")).communiques_region).toBeUndefined();
      expect((await body("Cilaos", "route")).communiques_region).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("are in resume_du_jour of each commune they name, under circulation and in the summary", () => {
    const tampon = resume(pageOf("le-tampon")!, { inforoute: inforoute.deLaCommune(SEPT, "Le Tampon") } as never, NOW);
    expect(tampon.resume).toContain("1 annonce de la Région sur les routes : « Trois Bassins/Le Tampon - Manifestation »");
    expect(tampon.circulation.communiques_region).toEqual([inforoute.pourOutil(RALLYE)]);
    expect(tampon.sources.map((s) => s.source)).toContain(inforoute.SOURCE.nom);
    // Ended ones are left out, even in the copy given.
    const paul = resume(pageOf("saint-paul")!, { inforoute: inforoute.deLaCommune(SEPT, "Saint-Paul") } as never, NOW);
    expect(paul.circulation.communiques_region?.map((c) => c.emis)).toEqual(["2026-12-03T12:00"]);
    const cilaos = resume(pageOf("cilaos")!, { inforoute: [] } as never, NOW);
    expect(cilaos.circulation.communiques_region).toBeUndefined();
    expect(cilaos.resume).not.toContain("communiqué");
  });
});

// The Région's « Bulletin inforoute » of Friday 4 December 2026 at 13:15, its 18 entries as the team's script reads them
// (its own tests read the e-mail): what it sends to POST /trafic/inforoute, one by one.
const BULLETIN: inforoute.Communique[] = JSON.parse(readFileSync(new URL("./fixtures/inforoute/bulletin.json", import.meta.url), "utf8"));
const entree = (debut: string) => BULLETIN.find((c) => c.titre.startsWith(debut))!;
// Friday 4 December 2026, 14:00 at La Réunion, after the bulletin.
const APRES = new Date("2026-12-04T10:00:00Z");

describe("the daily bulletin", () => {
  beforeEach(() => vi.setSystemTime(APRES));

  it("publishes its entries, each its key; the entry that says a communiqué again ends it, the most recent shown", async () => {
    for (const c of SEPT) expect((await send(c)).status).toBe(201);
    const enrobe = entree("RN2 - St André - Travaux d'enrobé");
    for (const c of BULLETIN) expect((await send(c === enrobe ? { ...c, remplace: ENROBE.cle } : c)).status).toBe(201);
    const titres = (await inforoute.enVigueur(cache(APRES), APRES)).map((c) => c.titre);
    expect(titres).toContain(enrobe.titre);
    expect(titres).not.toContain(ENROBE.titre);
    expect(titres).toHaveLength(4 - 1 + 18);
    expect(rows("SELECT COUNT(*) AS n FROM inforoute")).toEqual([{ n: 7 + 18 }]);
    // Its own key to replace: refused.
    expect((await send({ ...enrobe, remplace: enrobe.cle })).status).toBe(422);
  });

  it("updates an entry's row from the next day's bulletin, never from an older one, and shows a moved entry once", async () => {
    const cabane = entree("RN2002");
    expect((await send(cabane)).status).toBe(201);
    // The same issue again: nothing written.
    expect(await (await send(cabane)).json()).toEqual({ ok: true, deja: true });
    const samedi = new Date("2026-12-05T10:00:00Z");
    vi.setSystemTime(samedi);
    const texte = cabane.texte.replace("jeudi 17 décembre", "vendredi 18 décembre");
    expect((await send({ ...cabane, emis: "2026-12-05T13:15", texte })).status).toBe(201);
    expect(rows("SELECT emis, texte FROM inforoute")).toEqual([{ emis: "2026-12-05T13:15", texte }]);
    expect(await (await send(cabane)).json()).toEqual({ ok: true, deja: true });
    expect(rows("SELECT emis FROM inforoute")).toEqual([{ emis: "2026-12-05T13:15" }]);
    // From « travaux à venir » to « chantiers en cours »: a key of its own, the newest only shown.
    const boissy = entree("RN2 - St Pierre");
    expect(inforoute.section(boissy)).toBe(1);
    expect((await send(boissy)).status).toBe(201);
    expect((await send({ ...boissy, cle: boissy.cle.replace("bulletin|1|", "bulletin|0|"), emis: "2026-12-05T13:15" })).status).toBe(201);
    const lus = (await inforoute.enVigueur(cache(samedi), samedi)).filter((c) => c.titre === boissy.titre);
    expect(lus.map((c) => [inforoute.section(c), c.emis])).toEqual([[0, "2026-12-05T13:15"]]);
  });

  it("is credited as the bulletin, the communiqués as communiqués", () => {
    expect(inforoute.credit(entree("RN2002"))).toBe("D'après le bulletin Inforoute de la Région Réunion du 04/12 à 13:15");
    expect(inforoute.credit(ENROBE)).toBe("D'après le communiqué Inforoute de la Région Réunion du 04/12 à 11:15");
    expect(inforoute.pourOutil(entree("RN2002"))).toMatchObject({ section: "Restrictions permanentes", credit: "D'après le bulletin Inforoute de la Région Réunion du 04/12 à 13:15" });
    expect(inforoute.pourOutil(ENROBE)).not.toHaveProperty("section");
  });

  it("orders them: communiqués, works in progress and what ends within 48 hours first, then works to come, permanent restrictions, events", () => {
    const rangs = inforoute.ordre(inforoute.enCours([...SEPT, ...BULLETIN], APRES), APRES);
    const groupes = rangs.map((x) => x.groupe ?? -1);
    expect(groupes).toEqual([...groupes].sort((a, b) => a - b));
    const premiers = rangs.filter((x) => x.groupe === undefined).map((x) => x.c.titre);
    expect(premiers).toContain(ENROBE.titre);
    expect(premiers).toContain("RN2 - St Benoît - Travaux d'aménagement urbain");
    // The weekend's events end within 48 hours: first.
    expect(premiers).toContain("Toute l'île - Télétour");
    expect(premiers).toContain('Manifestation sportive "Diagonale de Am"');
    expect(rangs.filter((x) => x.groupe === 1).map((x) => x.c.titre)).toEqual(["RN2 - St Pierre - Travaux de réparation d'ouvrage d'art", "RN2 - Ste Suzanne - Travaux d'entretien d'espaces vert"]);
    expect(rangs.filter((x) => x.groupe === 2).map((x) => x.c.titre.slice(0, 6))).toEqual(["RN2002", "RD5 - "]);
    expect(rangs.filter((x) => x.groupe === 3)).toEqual([]);
  });

  it("puts first the communiqués of the last 24 hours, then what ends first, and last the communiqué that says a closure is over", () => {
    // 04/12 14:00: the weekend's events of the bulletin were folded under works lasting until 11/12, in arrival order.
    // The accident elsewhere on the RD27: its « Fin accident » at Saint-Pierre would replace it (`remplacePar`).
    const [accident, finAccident] = [{ ...ACCIDENT, titre: "RD27 Ravine des Cabris - Accident" }, FIN_ACCIDENT].map((c) => ({ ...c, emis: c.emis.replace("12-05", "12-04") }));
    const list = inforoute.enCours([finAccident, ...BULLETIN, accident, ...SEPT], APRES);
    const rangs = inforoute.ordre(list, APRES);
    const premiers = rangs.filter((x) => x.groupe === undefined).map((x) => x.c);
    const recents = premiers.filter((c) => inforoute.genre(c) === "communique" && !inforoute.ditLaFin(c) && c.emis >= "2026-12-03T14:00");
    expect(premiers.slice(0, recents.length)).toEqual(recents);
    expect(recents.map((c) => c.titre)).toContain(accident.titre);
    const suite = premiers.slice(recents.length);
    expect(suite.map((c) => c.fin)).toEqual(suite.map((c) => c.fin).sort());
    expect(suite.map((c) => c.titre)).toContain("RN1A Saint Paul - Travaux");
    // The communiqué that says a closure is over: apart, in the last group.
    expect(rangs.at(-1)).toMatchObject({ groupe: inforoute.TERMINES, c: { titre: "RD27 Saint Pierre - Fin accident" } });
    expect(premiers.map((c) => c.titre)).not.toContain("RD27 Saint Pierre - Fin accident");
    expect(inforoute.ditLaFin(finAccident)).toBe(true);
    expect(inforoute.ditLaFin(accident)).toBe(false);
    expect(inforoute.ditLaFin(entree("Toute l'île"))).toBe(false);
    // On /trafic: the weekend's events now open, the works until 11/12 folded.
    const ouverts = inforouteSection(list, APRES).split('<details class="pli">')[0];
    expect(ouverts).not.toContain("Travaux d&#39;enrobé, de création de GBA");
  });

  it("reads a communiqué whose text says the accident is over as a fin: last, « terminé », never a road closed until a date", () => {
    // 08/12/2026: « RD6 Route de Plateau Caillou - Accident » at 06:35 (route coupée), then the same title at 07:20.
    const base = { routes: ["RD6"], communes: ["Saint-Paul"], titre: "RD6 Route de Plateau Caillou - Accident" };
    const coupee: inforoute.Communique = { ...base, cle: "2026-12-08T06:35|rd6 route de plateau caillou accident", emis: "2026-12-08T06:35", fin: "2026-12-11T06:35",
      texte: "Le Conseil Départemental informe que sur la RD6 Route de Plateau Caillou à Saint Paul, suite à un accident qui s’est produit dans le sens montant de la pente 11%, la route est coupée à la circulation." };
    const terminee: inforoute.Communique = { ...base, cle: "2026-12-08T07:20|rd6 route de plateau caillou accident", emis: "2026-12-08T07:20", fin: "2026-12-08T23:59",
      texte: "Le Conseil Départemental informe que sur la RD6 Route de Plateau Caillou à Saint Paul, l’accident qui s’est produit dans le sens montant de la pente 11% est terminé, la circulation est rétablie dans le secteur." };
    expect(inforoute.ditLaFin(terminee)).toBe(true);
    expect(inforoute.ditLaFin(coupee)).toBe(false);
    expect(inforoute.ditLaFin({ ...coupee, texte: "Les travaux seront terminés le jeudi 10 décembre, la circulation sera rétablie à 5h." })).toBe(false);
    const now = new Date("2026-12-08T04:00:00Z");
    expect(inforoute.ordre([terminee, ...SEPT.map((c) => ({ ...c, fin: "2026-12-09T23:59" }))], now).at(-1)!.c).toBe(terminee);
    expect(inforoute.pourOutil(terminee)).toMatchObject({ termine: true, affiche_jusqu_au: "08/12" });
    expect(inforoute.pourOutil(coupee)).not.toHaveProperty("termine");
    expect(inforouteSection([terminee], now)).toContain("Terminé, d'après ce communiqué\u00a0; affiché ici jusqu'au 08/12.");
    const plie = inforouteSection([...Array.from({ length: inforouteOuvertes }, () => coupee), terminee], now);
    expect(plie).toContain("<strong>RD6 Route de Plateau Caillou - Accident</strong> · terminé</summary>");
    expect(plie).not.toContain("· jusqu'au 08/12");
  });

  it("reads « la circulation est totalement rétablie » and « la route est rouverte » as a fin, never their future or negation", () => {
    // 08/12/2026 at 18:30: « RN6 Boulevard U2 - Circulation rétablie » stayed « Affiché ici jusqu'au 11/12 ».
    const retablie: inforoute.Communique = { cle: "2026-12-08T18:30|rn6 bd u2 fin evenement vehicule en panne", emis: "2026-12-08T18:30", fin: "2026-12-09T00:30",
      routes: ["RN6"], communes: ["Saint-Denis"], titre: "RN6 Boulevard U2 - Circulation rétablie",
      texte: "Sur la RN6 à Saint Denis au niveau de la montée U2, le véhicule en panne a pu quitter les lieux. La circulation est totalement rétablie dans le secteur." };
    expect(inforoute.ditLaFin(retablie)).toBe(true);
    expect(inforouteSection([retablie], new Date("2026-12-08T15:00:00Z"))).toContain("Terminé, d'après ce communiqué");
    for (const texte of ["La route est rouverte à la circulation.", "La bretelle est de nouveau ouverte.", "Les voies sont rouvertes.", "La circulation est entièrement rétablie.", "Les travaux sont désormais terminés."])
      expect(inforoute.ditLaFin({ ...retablie, texte }), texte).toBe(true);
    for (const texte of ["La route sera rouverte à 18h.", "La circulation n'est pas encore rétablie.", "La circulation sera totalement rétablie demain.", "Les travaux ne sont pas terminés.", "Route fermée de 9h à 16h, route rouverte à 16h.", "La route est ouverte aux seuls riverains."])
      expect(inforoute.ditLaFin({ ...retablie, texte }), texte).toBe(false);
  });

  it("gives the tools « toute l'île » for an entry that names every commune, never the list of 24", () => {
    const tele = { ...entree("Toute l'île"), communes: Object.keys(INSEE) };
    expect(inforoute.pourOutil(tele)).toMatchObject({ zone: "toute l'île" });
    expect(inforoute.pourOutil(tele)).not.toHaveProperty("communes");
    expect(inforoute.deLaCommune([tele], "Saint-Denis")).toEqual([tele]);
    expect(inforoute.pourOutil(RALLYE)).toMatchObject({ communes: ["Le Tampon", "Les Trois-Bassins"] });
    expect(inforoute.pourOutil(RALLYE)).not.toHaveProperty("zone");
  });

  it("are on /trafic: four open under their heading, each other one folded on its own, its heading and last day first", () => {
    const list = inforoute.enCours([...SEPT, ...BULLETIN], APRES);
    const h = inforouteSection(list, APRES);
    const [ouvert, plie] = h.split('<details class="pli">');
    expect(inforouteOuvertes).toBe(4);
    expect(ouvert.match(/<article class="card">/g)).toHaveLength(4);
    expect(ouvert).toContain('<p class="eyebrow inforoute-groupe">En cours ou dans les 48 heures</p>');
    const n = list.length - 4;
    expect(plie).toContain(`<summary>Les ${n} autres annonces de la Région</summary>`);
    // No card nested in the fold: one « details » each, its text the whole width.
    expect(plie).not.toContain('class="card"');
    expect(plie.match(/<details class="inforoute-pli">/g)).toHaveLength(n);
    // The first group goes on in the fold: its heading again, then the bulletin's sections.
    const groupes = [...plie.matchAll(/<p class="eyebrow inforoute-groupe">([^<]+)<\/p>/g)].map((m) => m[1]);
    expect(groupes).toEqual(["En cours ou dans les 48 heures", "Travaux à venir", "Restrictions permanentes"]);
    expect(plie).toContain("<summary><strong>RN2002 - St Benoit/La Cabane - Travaux de reconstruction de l&#39;ouvrage de franchissement de la Ravine Harmonie</strong> · jusqu'au 18/03</summary>");
    expect(h).toContain("D&#39;après le bulletin Inforoute de la Région Réunion du 04/12 à 13:15, sur <a href=\"https://www.infotrafic.re/\"");
    expect(h).not.toMatch(/mailing|t\.htm|Sendethic|Bonne route/);
    // Four or fewer: none folded.
    expect(inforouteSection(SEPT.slice(0, 3), NOW)).not.toContain("<details");
  });

  it("are in actualites as on the page, ten at most, the others said", async () => {
    for (const c of [...SEPT, ...BULLETIN]) await inforoute.enregistrer(c, APRES);
    const c = cache(APRES);
    await c.get(actuSource.KEY, 3600, async () => ({ infos: [], prefecture: [], indisponible: [] }) as actuSource.Fil);
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    try {
      const ile = JSON.parse((await actualites(c, undefined, "route", undefined, APRES)).content[0].text);
      // The page's list: the same read, the same order (web/trafic.ts).
      const page = inforoute.ordre(await inforoute.enVigueur(c, APRES), APRES).map((x) => x.c.titre);
      expect(ile.communiques_region.map((x: { titre: string }) => x.titre)).toEqual(page.slice(0, inforoute.OUTIL_MAX));
      expect(ile.communiques_region_suite).toBe(`${page.length - inforoute.OUTIL_MAX} autres sur https://rundata.re/trafic`);
      expect(ile.resume.startsWith(`${page.length} annonces Inforoute de la Région en vigueur, la plus récente du 04/12 à 13:15`)).toBe(true);
      const benoit = JSON.parse((await actualites(c, "Saint-Benoît", "route", undefined, APRES)).content[0].text);
      expect(benoit.communiques_region.map((x: { titre: string }) => x.titre).sort()).toEqual([
        "RN2 - St Benoît - Travaux d'aménagement urbain", "RN2 - St Denis/St Benoit - Travaux de balayage mécanique",
        "RN2002 - St Benoit/La Cabane - Travaux de reconstruction de l'ouvrage de franchissement de la Ravine Harmonie",
      ]);
      expect(benoit.communiques_region_suite).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("are counted first on /trafic, before the official map and its one line, as the tools count them", async () => {
    for (const c of [...SEPT, ...BULLETIN]) await inforoute.enregistrer(c, APRES);
    const c = cache(APRES);
    await c.get(actuSource.KEY, 3600, async () => ({ infos: [], prefecture: [], indisponible: [] }) as actuSource.Fil);
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    try {
      const list = await inforoute.enVigueur(c, APRES);
      const n = inforoute.enCoursOuProches(list, APRES).length;
      // In progress or within 48 hours: the works to come and the permanent restrictions are not counted.
      expect(n).toBeGreaterThan(1);
      expect(n).toBeLessThan(list.length);
      expect(JSON.parse((await actualites(c, undefined, "route", undefined, APRES)).content[0].text).communiques_region_en_cours).toBe(n);
      const page = traficPage("https://rundata.re", null, APRES, undefined, list);
      const big = page.indexOf(`<div class="now"><span class="big">${n}</span><p>annonces de la Région en cours ou dans les 48 heures`);
      const carte = page.indexOf('<a class="btn sun" href="https://www.infotrafic.re/">');
      expect(big).toBeGreaterThan(page.indexOf("<h1>"));
      expect(big).toBeLessThan(carte);
      expect(carte).toBeLessThan(page.indexOf('<p class="lead">Les bouchons et les accidents en direct'));
      expect(carte).toBeLessThan(page.indexOf('id="h-inforoute"'));
      expect(page).toContain('<a href="#h-inforoute">Les voir</a>');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never count on /trafic the communiqué that says a closure is over, and say nothing when there is none", () => {
    // The same road and place: the end replaces the accident, and nothing is counted.
    expect(inforoute.enCours([ACCIDENT, FIN_ACCIDENT], MIDI)).toEqual([FIN_ACCIDENT]);
    expect(inforoute.enCoursOuProches(inforoute.enCours([ACCIDENT, FIN_ACCIDENT], MIDI), MIDI)).toEqual([]);
    // An accident elsewhere on the road stays, and is counted alone.
    const ailleurs = { ...ACCIDENT, titre: "RD27 Ravine des Cabris - Accident" };
    const deux = inforoute.enCours([ailleurs, FIN_ACCIDENT], MIDI);
    expect(deux).toHaveLength(2);
    expect(inforoute.enCoursOuProches(deux, MIDI)).toEqual([ailleurs]);
    const page = traficPage("https://rundata.re", null, MIDI, undefined, deux);
    expect(page).toContain('<div class="now"><span class="big">1</span><p>annonce de la Région en cours ou dans les 48 heures');
    expect(page).toContain('<a href="#h-inforoute">La voir</a>');
    expect(traficPage("https://rundata.re", null, MIDI, undefined, [])).not.toContain('<div class="now">');
  });
});

// « RD27 Saint Pierre - Accident » (05/12 09:20, « fermée jusqu'à nouvel ordre », shown three days) and « … - Fin
// accident » (10:30, « la route est rouverte »), as the script read them: on 05/12 the second was written without
// `remplace`, and both were shown until 08/12.
const [ACCIDENT, FIN_ACCIDENT]: inforoute.Communique[] = JSON.parse(readFileSync(new URL("./fixtures/inforoute/fin-accident.json", import.meta.url), "utf8"));
const MIDI = new Date("2026-12-05T08:00:00Z");

describe("the communiqué that says a closure is over", () => {
  beforeEach(() => vi.setSystemTime(MIDI));

  it("ends it at its own time, also when sent again with remplace after it was written without", async () => {
    expect((await send(ACCIDENT)).status).toBe(201);
    expect((await send(FIN_ACCIDENT)).status).toBe(201);
    const titres = async () => (await inforoute.enVigueur(cache(MIDI), MIDI)).map((c) => c.titre);
    // Written without `remplace`: the newer communiqué of the same road and place replaces it all the same (`remplacePar`).
    expect(await titres()).toEqual(["RD27 Saint Pierre - Fin accident"]);
    // Sent again with `remplace`: the row is already there (« deja »), the accident ends at 10:30.
    const r = await send({ ...FIN_ACCIDENT, remplace: ACCIDENT.cle });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, deja: true });
    expect(rows("SELECT titre, fin FROM inforoute ORDER BY emis")).toEqual([
      { titre: "RD27 Saint Pierre - Accident", fin: "2026-12-05T10:30" },
      { titre: "RD27 Saint Pierre - Fin accident", fin: "2026-12-08T10:30" },
    ]);
    expect(await titres()).toEqual(["RD27 Saint Pierre - Fin accident"]);
    // The tool says what the page says: the road reopened, never closed.
    const c = cache(MIDI);
    await c.get(actuSource.KEY, 3600, async () => ({ infos: [], prefecture: [], indisponible: [] }) as actuSource.Fil);
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    try {
      const outil = JSON.parse((await actualites(c, "Saint-Pierre", "route", undefined, MIDI)).content[0].text);
      expect(outil.communiques_region.map((x: { titre: string }) => x.titre)).toEqual(["RD27 Saint Pierre - Fin accident"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never ends a row issued as late or later, nor lengthens one", async () => {
    expect((await send(ACCIDENT)).status).toBe(201);
    expect((await send(FIN_ACCIDENT)).status).toBe(201);
    // The older one naming the newer: nothing ends, whether written now or sent again.
    expect((await send({ ...ACCIDENT, remplace: FIN_ACCIDENT.cle })).status).toBe(200);
    const autre = { ...ACCIDENT, cle: "2026-12-05T09:20|autre" };
    expect((await send({ ...autre, remplace: FIN_ACCIDENT.cle })).status).toBe(201);
    expect(rows(`SELECT fin FROM inforoute WHERE cle = '${FIN_ACCIDENT.cle}'`)).toEqual([{ fin: "2026-12-08T10:30" }]);
    // Ended already earlier than this issue: kept as it is.
    expect((await send({ ...FIN_ACCIDENT, remplace: ACCIDENT.cle })).status).toBe(200);
    expect((await send({ ...FIN_ACCIDENT, cle: "2026-12-05T10:30|encore", remplace: ACCIDENT.cle, emis: "2026-12-05T11:00", fin: "2026-12-08T11:00" })).status).toBe(201);
    expect(rows(`SELECT fin FROM inforoute WHERE cle = '${ACCIDENT.cle}'`)).toEqual([{ fin: "2026-12-05T10:30" }]);
  });
});

// « RN2 Sainte Marie – Accident » (23/12 12:30), its « RECTIFICATIF » (12:35, its heading in its first line) and « RN2
// Sainte Suzanne – Accident terminé » (13:55), as /trafic showed them: the end was sent without `remplace`, as the
// headings differ, and the slip road read « fermée » until 26/12, on the page and in the tools.
const FRANCHE_TERRE: inforoute.Communique[] = JSON.parse(readFileSync(new URL("./fixtures/inforoute/franche-terre.json", import.meta.url), "utf8"));
const [SAINTE_MARIE, RECTIFICATIF, TERMINE] = FRANCHE_TERRE;
const APRES_MIDI = new Date("2026-12-23T11:00:00Z");

describe("the end of a closure said under another heading", () => {
  it("ends the announcements of the same road and place, on /trafic and in the tools", () => {
    expect(inforoute.lieux(SAINTE_MARIE.texte)).toEqual(["franche terre"]);
    expect(inforoute.enCours(FRANCHE_TERRE, APRES_MIDI)).toEqual([TERMINE]);
    // Before the end was issued: both closures are in force.
    expect(inforoute.enCours(FRANCHE_TERRE.slice(0, 2), APRES_MIDI)).toEqual([SAINTE_MARIE, RECTIFICATIF]);
    const page = traficPage("https://rundata.re", null, APRES_MIDI, undefined, FRANCHE_TERRE);
    expect(page).toContain("RN2 Sainte Suzanne – Accident terminé");
    expect(page).not.toContain("RN2 Sainte Marie – Accident");
    expect(page).not.toContain("RECTIFICATIF");
    expect(page).not.toContain('<div class="now">');
    const outil = inforoute.pourOutils(inforoute.enCours(FRANCHE_TERRE, APRES_MIDI), APRES_MIDI);
    expect(outil.communiques_region?.map((x) => [x.titre, x.termine])).toEqual([["RN2 Sainte Suzanne – Accident terminé", true]]);
    expect(outil.communiques_region_en_cours).toBeUndefined();
  });

  it("never ends one of another place, road or kind, issued after the end or more than 24 hours before it", () => {
    const fin = (o: Partial<inforoute.Communique>) => inforoute.finiPar(SAINTE_MARIE, { ...TERMINE, ...o });
    expect(fin({})).toBe(true);
    expect(fin({ texte: TERMINE.texte.replace("Franche Terre", "Sainte Marie") })).toBe(false);
    expect(fin({ texte: TERMINE.texte.replace("de l’échangeur de Franche Terre", "du secteur de Franche Terre") })).toBe(false);
    expect(fin({ routes: ["RN6"] })).toBe(false);
    expect(fin({ titre: "RN2 Sainte Suzanne – Fin de travaux" })).toBe(false);
    expect(fin({ emis: "2026-12-23T12:30" })).toBe(false);
    expect(fin({ emis: "2026-12-24T12:31" })).toBe(false);
    expect(fin({ emis: "2026-12-24T12:30" })).toBe(true);
    // Nor by a communiqué that does not say the end, nor one of the bulletin.
    expect(fin({ titre: "RN2 Sainte Suzanne – Accident", texte: RECTIFICATIF.texte })).toBe(false);
    expect(fin({ cle: "bulletin|0|RN2 - Sainte Suzanne - Accident terminé" })).toBe(false);
    // The places as the Région writes them, without their article.
    expect(inforoute.lieux("entre le giratoire de la Caserne Lambert et le carrefour Labourdonnais")).toEqual(["caserne lambert", "labourdonnais"]);
    expect(inforoute.lieux("entre les échangeurs La Balance et Petit Bazar, par l'échangeur de la Balance")).toEqual(["balance"]);
    expect(inforoute.lieux("dans le secteur de Petit Bazar, la Route de Bois de Nèfles")).toEqual([]);
  });
});

// The Région's communiqués in force on 27/12/2026 at 08:14, as /trafic and actualites gave them: « RN5 Route de Cilaos -
// Fermeture par mesure de sécurité » (25/12 at 17:35, « jusqu'à nouvel ordre ») came before its « Réouverture » (26/12 at
// 07:30), as the list put first the one shown until the earliest day; and three older communiqués of the RN1 route du Littoral
// before the one that says it is open again on 4 lanes.
const CILAOS_LITTORAL: inforoute.Communique[] = JSON.parse(readFileSync(new URL("./fixtures/inforoute/cilaos-littoral.json", import.meta.url), "utf8"));
const MATIN_2712 = new Date("2026-12-27T04:14:00Z");
const deCilaos = (fin: string) => CILAOS_LITTORAL.find((c) => c.titre === `RN5 Route de Cilaos - ${fin}`)!;

describe("a newer communiqué of the same road and place replaces the older one", () => {
  it("shows the reopening of the RN5 route de Cilaos, never its closure before it, on /trafic and in the tools", () => {
    const fermeture = deCilaos("Fermeture par mesure de sécurité"), reouverture = deCilaos("Réouverture");
    expect(inforoute.remplacePar(fermeture, reouverture)).toBe(true);
    expect(inforoute.remplacePar(reouverture, fermeture)).toBe(false);
    const titres = inforoute.enCours(CILAOS_LITTORAL, MATIN_2712).map((c) => c.titre);
    expect(titres).toEqual([
      "RN1 Route du Littoral - Réouverture sur 4 voies effective",
      "RN5 Route de Cilaos - Réouverture",
      "RN2 Sainte Suzanne – Accident terminé",
      "RD48 Route de Salazie – Réouverture par alternat",
    ]);
    const page = traficPage("https://rundata.re", null, MATIN_2712, undefined, CILAOS_LITTORAL);
    expect(page).toContain("RN5 Route de Cilaos - Réouverture");
    expect(page).not.toContain("Fermeture par mesure de sécurité");
    expect(page).not.toContain("prévision de basculement");
    const outil = inforoute.pourOutils(inforoute.enCours(CILAOS_LITTORAL, MATIN_2712), MATIN_2712);
    const dit = outil.communiques_region!.map((x) => x.titre);
    expect(dit).toContain("RN5 Route de Cilaos - Réouverture");
    expect(dit).not.toContain("RN5 Route de Cilaos - Fermeture par mesure de sécurité");
    expect(outil.communiques_region_en_cours).toBe(2);
  });

  it("replaces only a communiqué of the same place, issued earlier, never an entry of the bulletin", () => {
    const fermeture = deCilaos("Fermeture par mesure de sécurité");
    const plus = (o: Partial<inforoute.Communique>) => inforoute.remplacePar(fermeture, { ...fermeture, cle: "autre", emis: "2026-12-26T09:00", ...o });
    expect(plus({ titre: "RN5 Route de Cilaos - Travaux de nettoyage" })).toBe(true);
    // « Rte », « St »: the Région's abbreviations, the same place.
    expect(plus({ titre: "RN5 Rte de Cilaos - Réouverture" })).toBe(true);
    // Another place of the same road, or the road alone: not the same closure.
    expect(plus({ titre: "RN5 Saint Louis - Accident" })).toBe(false);
    expect(plus({ titre: "RN5 - Réouverture" })).toBe(false);
    expect(inforoute.remplacePar({ ...fermeture, titre: "RN5 - Fermeture" }, { ...fermeture, cle: "autre", emis: "2026-12-26T09:00", titre: "RN5 - Réouverture" })).toBe(false);
    expect(plus({ titre: "RN5 Route de Cilaos - Réouverture", routes: ["RN3"] })).toBe(false);
    expect(plus({ titre: "RN5 Route de Cilaos - Réouverture", emis: fermeture.emis })).toBe(false);
    expect(plus({ titre: "RN5 Route de Cilaos - Réouverture", cle: "bulletin|0|rn5" })).toBe(false);
    expect(plus({ titre: "RECTIFICATIF" })).toBe(false);
  });
});

describe("the communiqués that say a closure is over, apart", () => {
  it("folds them under their own heading, last, never open under « En cours ou dans les 48 heures »", () => {
    // 27/12/2026 08:14: four communiqués, two of them « terminé », all four open under the first heading.
    const list = inforoute.enCours(CILAOS_LITTORAL, MATIN_2712);
    const rangs = inforoute.ordre(list, MATIN_2712);
    expect(rangs.map((r) => r.groupe)).toEqual([undefined, undefined, inforoute.TERMINES, inforoute.TERMINES]);
    const h = inforouteSection(list, MATIN_2712);
    const [ouverts, plie] = h.split('<details class="pli">');
    expect(ouverts).toContain(INFOROUTE_PREMIERS);
    expect(ouverts).toContain("RN5 Route de Cilaos - Réouverture");
    expect(ouverts).not.toContain("terminé");
    expect(ouverts).not.toContain("Réouverture par alternat");
    expect(plie).toContain("Les 2 autres annonces de la Région");
    expect(plie).toContain(`<p class="eyebrow inforoute-groupe">${INFOROUTE_TERMINES}</p>`);
    expect(plie.indexOf(INFOROUTE_TERMINES)).toBeLessThan(plie.indexOf("RN2 Sainte Suzanne – Accident terminé"));
    // The tools in the page's order: the ended ones last.
    const outil = inforoute.pourOutils(list, MATIN_2712);
    expect(outil.communiques_region!.map((x) => x.termine ?? false)).toEqual([false, false, true, true]);
  });

  it("shows them open, under « Terminées », when there is nothing else", () => {
    const fins = inforoute.enCours(CILAOS_LITTORAL, MATIN_2712).filter((c) => inforoute.ditLaFin(c));
    const h = inforouteSection(fins, MATIN_2712);
    expect(h).not.toContain('<details class="pli">');
    expect(h).toContain(`<p class="eyebrow inforoute-groupe">${INFOROUTE_TERMINES}</p>`);
    expect(h).not.toContain(INFOROUTE_PREMIERS);
  });
});
