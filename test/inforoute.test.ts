import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../src/app.js";
import { Cache, MemoryStore } from "../src/cache.js";
import * as inforoute from "../src/inforoute.js";
import * as actuSource from "../src/providers/actualites.js";
import { actualites } from "../src/tools/actualites.js";
import { resume } from "../src/tools/resume.js";
import { pageOf } from "../src/web/places.js";
import { inforouteSection } from "../src/web/trafic.js";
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
      expect(ile.resume).toMatch(/^4 communiqués Inforoute de la Région en vigueur, le plus récent du 04\/12 à 11:15 : « RN2 Saint André - Travaux »\./);
      expect(ile.sources.map((s: { source: string }) => s.source)).toContain(inforoute.SOURCE.nom);
      const andre = await body("Saint-André", "route");
      expect(andre.communiques_region).toEqual([{
        titre: "RN2 Saint André - Travaux", routes: ["RN2"], communes: ["Saint-André"], texte: ENROBE.texte, emis: "2026-12-04T11:15",
        affiche_jusqu_au: "11/12", credit: "D'après le communiqué Inforoute de la Région Réunion du 04/12 à 11:15", lien: "https://www.infotrafic.re/",
      }]);
      expect(andre.resume).toMatch(/^1 communiqué Inforoute de la Région en vigueur à Saint-André/);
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
    expect(tampon.resume).toContain("1 communiqué de la Région sur les routes : « Trois Bassins/Le Tampon - Manifestation »");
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
