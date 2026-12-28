import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { ORGANISMES, premierMot } from "../src/articles.js";
import { HOTES_MEDIAS } from "../src/providers/actualites.js";
import { HOTES_AGENDAS } from "../src/providers/agenda.js";
import { AUTORISATIONS } from "../src/providers/autorisations.js";
import { HOTES_EAU } from "../src/providers/avis-eau.js";
import { HOTES_COURANT } from "../src/providers/coupures-courant.js";
import * as sr from "../src/sans-reponse.js";
import { toutesLesSources } from "../src/server.js";
import { matches, sitesSansReponse } from "../src/tools/sans-reponse.js";
import { sansReponsePage } from "../src/web/sans-reponse.js";
import { typo } from "../src/web/typo.js";
import { donnerSansReponse } from "./portes-avis.js";

const SQL = readFileSync(new URL("../scripts/sans-reponse.sql", import.meta.url), "utf8");
// 26/10/2026 06:01 in La Réunion: the morning's recheck.
const MORNING = new Date("2026-10-26T02:01:00Z");
const T = Math.floor(MORNING.getTime() / 1000);

/** The table of scripts/sans-reponse.sql in SQLite, behind the calls the Worker gives (worker.ts). */
function database(withTable = true) {
  const db = new DatabaseSync(":memory:");
  if (withTable) db.exec(SQL);
  // A database of its own: the states and the reads an earlier test left in the module's memory are not its.
  sr.oublierIsolat();
  const writes: string[] = [];
  donnerSansReponse(
    async (sql, ...params) => (writes.push(sql), Number(db.prepare(sql).run(...(params as never[])).changes)),
    async <R>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as never[])) as R[],
    async (statements) => {
      db.exec("BEGIN");
      for (const s of statements) {
        writes.push(s.sql);
        db.prepare(s.sql).run(...(s.params as never[]));
      }
      db.exec("COMMIT");
    },
  );
  const row = (hote: string) => db.prepare("SELECT * FROM sans_reponse WHERE hote = ?").get(hote) as Record<string, unknown> | undefined;
  return { db, writes, row };
}

/** A fetch that answers each host as told. */
const answers = (by: Record<string, () => Response | Promise<Response>>): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const host = new URL(String(input)).hostname.replace(/^www\./, "");
    const a = by[host];
    if (!a) throw new Error(`unexpected ${host}`);
    return a();
  }) as typeof fetch;
const timeout = () => {
  throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
};

afterEach(() => donnerSansReponse());

describe("what a failed read says", () => {
  it("is the site's silence only for a server error, a timeout, a refused connection or an unknown address", () => {
    expect(sr.constatDe({ status: 503 })).toBe("http_503");
    expect(sr.constatDe({ status: 530 })).toBe("http_530");
    expect(sr.constatDe({ status: 403 })).toBe("http_403");
    expect(sr.constatDe({ message: "x: The operation was aborted due to timeout" })).toBe("delai");
    expect(sr.constatDe({ message: "x: Network connection lost." })).toBe("connexion");
    // A moved address is most often ours to fix: not written down.
    expect(sr.constatDe({ status: 404 })).toBeUndefined();
    expect(sr.constatDe({ status: 400 })).toBeUndefined();
    expect(sr.constatDe({ message: "x: Unexpected token < in JSON" })).toBeUndefined();
  });
});

describe("a failed read", () => {
  it("enters an unknown host « a_verifier » once, and writes nothing more while it is listed", async () => {
    const { writes, row } = database();
    await sr.noter("salles_spectacle", "https://www.lesechoir.com/agenda", "delai", MORNING);
    await sr.noter("salles_spectacle", "https://www.lesechoir.com/autre", "delai", MORNING);
    await sr.noter("salles_spectacle", "https://lesechoir.com/", "http_503", MORNING);
    expect(writes.filter((w) => w.startsWith("INSERT"))).toHaveLength(1);
    expect(row("lesechoir.com")).toMatchObject({ statut: "a_verifier", constat: "delai", sources: '["salles_spectacle"]' });
    // A host already listed, whatever its state but « revenu », writes nothing.
    await sr.noter("ovpf_pdf", "https://www.ipgp.fr/x.pdf", "delai", MORNING);
    expect(row("ipgp.fr")).toMatchObject({ statut: "injoignable", premier_echec: 1792526400 });
    expect(writes.filter((w) => w.startsWith("INSERT"))).toHaveLength(1);
  });

  it("dates a silent site's last try by the day's failed reads too, a write per half hour at most (24/11/2026)", async () => {
    // Saint-Joseph's site answered 522 to the reads of 03:06, 04:11 and 05:15 while the page said « dernier essai le
    // 23/11 à 06:00 », the morning's recheck.
    const { db, writes, row } = database();
    db.prepare("DELETE FROM sans_reponse").run();
    const recheck = T - 86_400;
    db.prepare("INSERT INTO sans_reponse (hote, url, statut, premier_echec, dernier_essai, constat) VALUES ('saintjoseph.re', 'https://www.saintjoseph.re/', 'injoignable', ?, ?, 'delai')").run(recheck - 86_400, recheck);
    db.prepare("INSERT INTO sans_reponse (hote, url, statut, premier_echec, dernier_essai, constat, n403) VALUES ('reunion.gouv.fr', 'https://www.reunion.gouv.fr/', 'bloque', ?, ?, 'http_403', 2)").run(recheck, recheck);
    const at = (h: string) => new Date(`2026-10-26T${h}:00Z`);
    const essai = (h: string) => Math.floor(at(h).getTime() / 1000);
    const updates = () => writes.filter((w) => w.startsWith("UPDATE")).length;
    await sr.noter("agenda_mairies", "https://www.saintjoseph.re/agenda", "http_522", at("23:06"));
    expect(row("saintjoseph.re")).toMatchObject({ statut: "injoignable", dernier_essai: essai("23:06"), constat: "http_522", premier_echec: recheck - 86_400 });
    // The next read's failure, 20 minutes later: nothing written; an hour later: its time.
    await sr.noter("agenda_mairies", "https://www.saintjoseph.re/agenda", "http_522", at("23:26"));
    expect(row("saintjoseph.re")).toMatchObject({ dernier_essai: essai("23:06") });
    await sr.noter("agenda_mairies", "https://www.saintjoseph.re/agenda", "delai", at("23:59"));
    expect(row("saintjoseph.re")).toMatchObject({ dernier_essai: essai("23:59"), constat: "delai" });
    expect(updates()).toBe(2);
    // A 403 or a 429 of the day is our reads turned away, not the site's silence: the row stays as the recheck left it.
    await sr.noter("agenda_mairies", "https://www.saintjoseph.re/agenda", "http_429", new Date("2026-10-27T01:00:00Z"));
    expect(row("saintjoseph.re")).toMatchObject({ dernier_essai: essai("23:59"), constat: "delai" });
    // A site that turns our reads away keeps the morning's state, whatever the day's reads saw.
    await sr.noter("prefecture_communiques", "https://www.reunion.gouv.fr/Actualites", "delai", at("23:06"));
    expect(row("reunion.gouv.fr")).toMatchObject({ statut: "bloque", dernier_essai: recheck, constat: "http_403" });
    // What the tool and the page say.
    expect(typo(sansReponsePage("https://rundata.re", await sr.lignes(), T))).toContain(typo("dernier essai le 27/10 à 03:59"));
    const tool = JSON.parse((await sitesSansReponse(new Cache(), undefined, new Date("2026-10-27T01:00:00Z"))).content[0].text);
    // Found by its host's name as the module says it at this moment: « saintjoseph.re » alone, the commune's site once
    // the sources are registered (worker.ts, at each request of a test before this one, in this file or another in
    // the same modules).
    const nom = sr.publiques(await sr.lignes()).find((l) => l.hote === "saintjoseph.re")!.nom;
    expect(tool.sites.find((x: { site: string }) => x.site === sr.siteDe(nom))).toMatchObject({ dernier_essai: "27/10 à 03:59", constat: "pas de réponse dans le délai" });
  });

  it("brings a host that had come back to « a_verifier » again, with this failure's address", async () => {
    const { row } = database();
    await sr.noter("acspo", "https://coastwatch.noaa.gov/thredds/dodsC/x.ascii", "http_500", MORNING);
    expect(row("coastwatch.noaa.gov")).toMatchObject({ statut: "a_verifier", constat: "http_500", revenu_le: null, url: "https://coastwatch.noaa.gov/", premier_echec: T });
  });

  it("keeps only the site's root of a failed read: never what a person asked, nor a key in the path", async () => {
    const { row } = database();
    await sr.noter("ban_geocodage", "https://data.geopf.fr/geocodage/search?q=12%20rue%20des%20Lilas%20Saint-Paul%20La%20R%C3%A9union&limit=5", "delai", MORNING);
    expect(row("data.geopf.fr")?.url).toBe("https://data.geopf.fr/");
    await sr.noter("firms", "https://firms.modaps.eosdis.nasa.gov/api/area/csv/0123456789abcdef0123456789abcdef/VIIRS_NOAA20_NRT/55.2,-21.4,55.9,-20.8/1", "http_503", MORNING);
    expect(row("firms.modaps.eosdis.nasa.gov")?.url).toBe("https://firms.modaps.eosdis.nasa.gov/");
    expect(sr.origineDe("pas une adresse")).toBeUndefined();
  });

  it("does nothing without the table, nor without the database", async () => {
    database(false);
    await expect(sr.noter("x", "https://exemple.re/", "delai", MORNING)).resolves.toBeUndefined();
    expect(await sr.lignes()).toEqual([]);
    expect(await sr.reverifier(MORNING, answers({}))).toBeNull();
    donnerSansReponse();
    await expect(sr.noter("x", "https://exemple.re/", "delai", MORNING)).resolves.toBeUndefined();
  });
});

describe("the page's and the tool's copy", () => {
  it("does not keep a missing table: the rows show a minute after it is created, not 15", async () => {
    const { db } = database(false);
    let t = MORNING.getTime();
    const cache = new Cache(undefined, () => t);
    expect((await sr.etat(cache)).lignes).toEqual([]);
    db.exec(SQL);
    t += 30_000;
    expect((await sr.etat(cache)).lignes).toEqual([]);
    t += 31_000;
    expect((await sr.etat(cache)).lignes.map((l) => l.hote)).toContain("ipgp.fr");
  });
});

describe("the morning's recheck", () => {
  const row = (statut: sr.Statut, extra: Partial<sr.Ligne> = {}): sr.Ligne => ({
    hote: "exemple.re", url: "https://exemple.re/", nom: null, theme: null, manque: null, page: null, sources: [], statut,
    premier_echec: T - 86_400, dernier_essai: null, constat: "delai", revenu_le: null, n403: 0, verifier: null, ...extra,
  });

  it("makes a row public only after two failures, the day's and the morning's", () => {
    expect(sr.suite(row("a_verifier"), { issue: "echec", constat: "http_503" }, T)).toMatchObject({ statut: "injoignable", constat: "http_503" });
    // Never shown, it is deleted when it answers.
    expect(sr.suite(row("a_verifier"), { issue: "repond" }, T)).toBeNull();
    expect(sr.suite(row("injoignable"), { issue: "repond" }, T)).toEqual({ statut: "revenu", revenu_le: T, n403: 0, dernier_essai: T });
  });

  it("says a site « bloque » only after two 403 in a row: one at night is not enough", () => {
    const once = sr.suite(row("a_verifier"), { issue: "bloque", constat: "http_403" }, T)!;
    expect(once).toEqual({ n403: 1, dernier_essai: T });
    expect(sr.suite(row("a_verifier", { n403: 1 }), { issue: "bloque", constat: "http_403" }, T)).toMatchObject({ statut: "bloque", n403: 2 });
    // Another failure in between starts the count again.
    expect(sr.suite(row("injoignable", { n403: 1 }), { issue: "echec", constat: "delai" }, T)).toMatchObject({ statut: "injoignable", n403: 0 });
  });

  it("keeps a « bloque » site so on a timeout, and makes it « injoignable » on a server error", () => {
    expect(sr.suite(row("bloque", { constat: "http_403" }), { issue: "echec", constat: "delai" }, T)).toEqual({ statut: "bloque", n403: 0, dernier_essai: T });
    expect(sr.suite(row("bloque"), { issue: "echec", constat: "maintenance" }, T)).toMatchObject({ statut: "injoignable", constat: "maintenance" });
  });

  it("reads a maintenance page answered 200 as a failure, and checks the latest datum of an empty feed", async () => {
    const html = (s: string) => () => new Response(s, { status: 200 });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": html("<title>Site en maintenance | Les Services de l'État</title>") }))).toEqual({ issue: "echec", constat: "maintenance" });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": html("<title>Accueil</title>") }))).toEqual({ issue: "repond" });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": () => new Response("", { status: 403 }) }))).toEqual({ issue: "bloque", constat: "http_403" });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": timeout }))).toEqual({ issue: "echec", constat: "delai" });
    // At a site's root, a 404 is a site that answers; deeper, the page is gone; a 5xx fails anywhere.
    const status = (n: number) => () => new Response("", { status: n });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": status(404) }))).toEqual({ issue: "repond" });
    expect(await sr.essayer({ url: "https://a.re/", verifier: null }, MORNING, answers({ "a.re": status(502) }))).toEqual({ issue: "echec", constat: "http_502" });
    expect(await sr.essayer({ url: "https://a.re/x.pdf", verifier: null }, MORNING, answers({ "a.re": status(404) }))).toEqual({ issue: "echec", constat: "http_404" });
    const verifier = { date: '"date_obs":"([^"]+)"', age_max_h: 48 };
    const feed = (d: string) => html(`{"data":[{"date_obs":"${d}"}]}`);
    expect(await sr.essayer({ url: "https://hubeau.eaufrance.fr/x", verifier }, MORNING, answers({ "hubeau.eaufrance.fr": feed("2026-10-01T00:00:00Z") }))).toEqual({ issue: "echec", constat: "flux_vide" });
    expect(await sr.essayer({ url: "https://hubeau.eaufrance.fr/x", verifier }, MORNING, answers({ "hubeau.eaufrance.fr": feed("2026-10-25T20:00:00Z") }))).toEqual({ issue: "repond" });
  });

  it("reads a maintenance page answered 503 as a maintenance, a bare 503 as a server's error", async () => {
    // 26/12/2026: the FFVB's sites answered 503 « Maintenance en cours | FFvolley », listed as « erreur du serveur (503) ».
    const page = (body: string): typeof fetch => (async () => new Response(body, { status: 503 })) as typeof fetch;
    const l = { url: "https://www.ffvbbeach.org/ffvbapp/resu/vbspo_calendrier.php", verifier: null };
    expect(await sr.essayer(l, MORNING, page("<title>Maintenance en cours | FFvolley</title><h1>Serveur en maintenance</h1>"))).toEqual({ issue: "echec", constat: "maintenance" });
    expect(await sr.essayer(l, MORNING, page("<title>Service Unavailable</title>"))).toEqual({ issue: "echec", constat: "http_503" });
  });

  it("asks Météo-France's API at an address of its API, its root never answering", async () => {
    // 31/10/2026: the root closed the connection every morning (520 through Cloudflare), the vigilance read all along.
    const asked: string[] = [];
    const api = (n: number): typeof fetch =>
      (async (input: RequestInfo | URL) => {
        asked.push(String(input));
        if (new URL(String(input)).pathname === "/") throw new TypeError("Network connection lost.");
        return new Response("", { status: n });
      }) as typeof fetch;
    const l = { url: "https://public-api.meteofrance.fr/", verifier: null };
    expect(await sr.essayer(l, MORNING, api(401))).toEqual({ issue: "repond" });
    expect(asked).toEqual(["https://public-api.meteofrance.fr/public/DPVigilance/v1/vigilanceom/flux/dernier"]);
    expect(await sr.essayer(l, MORNING, api(503))).toEqual({ issue: "echec", constat: "http_503" });
  });

  it("asks Sensor.Community at the API the sensors are read from, its root answering 403", async () => {
    // From 29/10/2026 its row said « répond, mais pas aux lectures de rundata.re »: the root's 403, while the API answered 200.
    const asked: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response("[]", { status: new URL(String(input)).pathname === "/" ? 403 : 200 });
    }) as typeof fetch;
    expect(await sr.essayer({ url: "https://data.sensor.community/", verifier: null }, MORNING, fetcher)).toEqual({ issue: "repond" });
    expect(asked).toEqual(["https://data.sensor.community/airrohr/v1/filter/box=-21.42,55.20,-20.85,55.87"]);
  });

  it("asks each row not « revenu » once, writes everything in one batch and dates the pass", async () => {
    const { db, row } = database();
    const asked: string[] = [];
    const fetcher = answers({
      "ipgp.fr": () => (asked.push("ipgp"), timeout()),
      "reunion.gouv.fr": () => (asked.push("prefecture"), new Response("<title>Site en maintenance</title>")),
      "georisques.gouv.fr": () => (asked.push("georisques"), new Response('{"data":[]}')),
      "coastwatch.pfeg.noaa.gov": () => (asked.push("modis"), new Response("", { status: 403 })),
    });
    const done = await sr.reverifier(MORNING, fetcher);
    expect(asked.sort()).toEqual(["georisques", "ipgp", "modis", "prefecture"]);
    expect(done!.essayes).toBe(4);
    expect(row("ipgp.fr")).toMatchObject({ statut: "injoignable", constat: "delai", dernier_essai: T });
    expect(row("reunion.gouv.fr")).toMatchObject({ statut: "injoignable", constat: "maintenance" });
    // It answers: never shown, deleted.
    expect(row("georisques.gouv.fr")).toBeUndefined();
    expect(row("coastwatch.pfeg.noaa.gov")).toMatchObject({ statut: "a_verifier", n403: 1 });
    // Not asked: it had come back on 25/10.
    expect(row("coastwatch.noaa.gov")).toMatchObject({ statut: "revenu" });
    expect(db.prepare("SELECT t FROM sans_reponse_passage").get()).toEqual({ t: T });
    // A week later, the row come back is gone.
    await sr.reverifier(new Date(MORNING.getTime() + 8 * 86_400_000), answers({ "ipgp.fr": timeout, "reunion.gouv.fr": timeout, "coastwatch.pfeg.noaa.gov": timeout }));
    expect(row("coastwatch.noaa.gov")).toBeUndefined();
  });

  it("never shows a host for a 403 or a 429 seen in the day: only the morning's recheck, asked alone, can", async () => {
    const { db, row } = database();
    db.prepare("DELETE FROM sans_reponse").run();
    // A run of our reads turned away by the prefecture: the host is to check, nothing more, however many times.
    for (const constat of ["http_429", "http_429", "http_403"]) await sr.noter("prefecture_communiques", "https://www.reunion.gouv.fr/Actualites", constat, MORNING);
    expect(row("reunion.gouv.fr")).toMatchObject({ statut: "a_verifier", n403: 0 });
    expect(sr.publiques(await sr.lignes())).toEqual([]);
    // A host already listed keeps its state.
    db.prepare("INSERT INTO sans_reponse (hote, url, statut, premier_echec, constat) VALUES ('ipgp.fr', 'https://www.ipgp.fr/', 'injoignable', ?, 'delai')").run(T - 86_400);
    await sr.noter("ovpf_pdf", "https://www.ipgp.fr/x.pdf", "http_429", MORNING);
    expect(row("ipgp.fr")).toMatchObject({ statut: "injoignable", constat: "delai" });

    // The morning: this isolate read the prefecture a moment ago, the recheck waits a minute after that read.
    vi.useFakeTimers({ toFake: ["Date"], now: MORNING });
    try {
      const waits: number[] = [];
      const attendre = async (ms: number) => void (waits.push(ms), vi.setSystemTime(Date.now() + ms));
      const asked: number[] = [];
      const fetcher = answers({
        "reunion.gouv.fr": () => (asked.push(Date.now()), new Response("", { status: 429 })),
        "ipgp.fr": () => new Response("<title>Accueil</title>"),
      });
      sr.lu("https://www.reunion.gouv.fr/Actualites", Date.now() - 10_000);
      await sr.reverifier(MORNING, fetcher, attendre);
      expect(waits).toEqual([50_000]);
      expect(asked).toEqual([MORNING.getTime() + 50_000]);
      // One 429 in the morning is not enough either.
      expect(row("reunion.gouv.fr")).toMatchObject({ statut: "a_verifier", n403: 1 });
      // A host this isolate never leaves alone is not asked: left for the next morning, unchanged.
      asked.length = 0;
      const busy = async (ms: number) => void (vi.setSystemTime(Date.now() + ms), sr.lu("https://www.reunion.gouv.fr/", Date.now()));
      sr.lu("https://www.reunion.gouv.fr/", Date.now());
      await sr.reverifier(MORNING, fetcher, busy);
      expect(asked).toEqual([]);
      expect(row("reunion.gouv.fr")).toMatchObject({ statut: "a_verifier", n403: 1 });
    } finally {
      sr.lu("https://www.reunion.gouv.fr/", 0);
      vi.useRealTimers();
    }
  });

  it("runs at 06:00 in La Réunion only", () => {
    expect(sr.heureDuPassage(new Date("2026-10-26T02:00:00Z"))).toBe(true);
    expect(sr.heureDuPassage(new Date("2026-10-26T02:05:00Z"))).toBe(false);
    expect(sr.heureDuPassage(new Date("2026-10-26T06:00:00Z"))).toBe(false);
  });

  it("keeps the maintenance the recheck read when the day's reads only see the server's error", async () => {
    // 27/12/2026: the FFVB's page « Maintenance en cours », answered 503, was read at 06:02 as a maintenance; a read of the
    // sport's calendar failed at 06:35 with the same 503, which says nothing of the page, and the row went back to « erreur
    // du serveur (503) ». The sport then said « ne répond pas » instead of « en maintenance ».
    const { db, row } = database();
    db.prepare("DELETE FROM sans_reponse").run();
    const depuis = Math.floor(Date.parse("2026-12-24T06:00:00Z") / 1000);
    db.prepare("INSERT INTO sans_reponse (hote, url, statut, premier_echec, dernier_essai, constat) VALUES ('ffvbbeach.org', 'https://www.ffvbbeach.org/', 'injoignable', ?, ?, 'http_503')").run(depuis, depuis);
    const matin = new Date("2026-12-27T02:02:00Z");
    const page = () => new Response("<title>Maintenance en cours | FFvolley</title><h1>Serveur en maintenance</h1>", { status: 503 });
    await sr.reverifier(matin, answers({ "ffvbbeach.org": page }));
    expect(row("ffvbbeach.org")).toMatchObject({ statut: "injoignable", constat: "maintenance", premier_echec: depuis });
    const lecture = new Date("2026-12-27T02:35:00Z");
    await sr.noter("ffvb", "https://www.ffvbbeach.org/ffvbbeach/calendrier", "http_503", lecture);
    expect(row("ffvbbeach.org")).toMatchObject({ statut: "injoignable", constat: "maintenance", dernier_essai: Math.floor(lecture.getTime() / 1000) });
    // A read that no longer reaches the site at all says more than the page: it is written.
    const plusTard = new Date("2026-12-27T04:00:00Z");
    await sr.noter("ffvb", "https://www.ffvbbeach.org/ffvbbeach/calendrier", "delai", plusTard);
    expect(row("ffvbbeach.org")).toMatchObject({ constat: "delai", dernier_essai: Math.floor(plusTard.getTime() / 1000) });
  });
});

describe("what is shown", () => {
  let rows: sr.Ligne[];
  beforeEach(async () => {
    database();
    rows = await sr.lignes();
  });

  it("is only what a recheck confirmed, and nothing of a commune source that is not read", () => {
    const saintJoseph: sr.Ligne = { ...rows[0], hote: "saintjoseph.re", url: "https://saintjoseph.re/spip.php", nom: null, sources: ["actus_saint_joseph"], statut: "bloque" };
    // Saint-Joseph's news are read (public information of the commune since 20/11/2026): its site is shown.
    expect(sr.publiques([...rows, saintJoseph]).map((l) => l.hote)).toEqual(["ipgp.fr", "coastwatch.noaa.gov", "saintjoseph.re"]);
    // A commune source no longer read (one withdrawn on request, say) is not.
    const a = AUTORISATIONS["agenda:saint_joseph"];
    const etat = a.etat;
    a.etat = "demandee";
    try {
      expect(sr.publiques([...rows, saintJoseph]).map((l) => l.hote)).toEqual(["ipgp.fr", "coastwatch.noaa.gov"]);
    } finally {
      a.etat = etat;
    }
  });

  it("names a row without its editor from its sources", () => {
    sr.inscrire([{ id: "salles_spectacle", nom: "Programmes des salles de spectacle", organisme: "Salles de spectacle de La Réunion", licence: "", attribution: "", url: "" }]);
    const [l] = sr.publiques([{ ...rows[0], hote: "teat.re", nom: null, manque: null, theme: null, sources: ["salles_spectacle"], statut: "injoignable" }]);
    expect(l).toMatchObject({ nom: "Salles de spectacle de La Réunion", manque: "Programmes des salles de spectacle", theme: "Autres sites" });
  });

  it("gives a site with a « . » in its name a place to go to the next line, and keeps its link's name whole", () => {
    const sc: sr.Ligne = { ...rows[0], hote: "data.sensor.community", url: "https://data.sensor.community/", nom: "Sensor.Community" };
    const page = sansReponsePage("https://rundata.re", [sc], T);
    // « Sensor.Comm|unity » at 200 % without it; with a <wbr> alone, Chrome would name the link « Sensor. Community ».
    expect(page).toContain(' rel="nofollow noopener" aria-label="le site de Sensor.Community">le site de Sensor.<wbr>Community</a>');
  });

  it("says it on the page in the validated words, never down, closed, empty or refusing", () => {
    const page = typo(sansReponsePage("https://rundata.re", rows, T));
    expect(page).toContain("<title>Sites publics sans réponse · La Réunion (974)</title>");
    expect(page).toContain("<h1>Sites publics sans réponse</h1>");
    expect(page).toContain("Chaque site est revérifié chaque jour et quitte la liste dès qu'il répond.");
    expect(page).toContain('<a href="https://www.ipgp.fr/" rel="nofollow noopener">le site de l&#39;OVPF-IPGP</a> : sans réponse depuis le 21/10');
    expect(page).toContain('ce qui manque ici : <a href="/volcan">les bulletins et communiqués de l&#39;OVPF sur le Piton de la Fournaise</a>');
    expect(page).toContain('<h2 id="sans-reponse">Sans réponse</h2>');
    expect(page).toContain('<h2 id="repondent-de-nouveau">Répondent de nouveau</h2>');
    expect(page).toContain("répond de nouveau depuis le 25/10");
    expect(page).toContain("Une donnée publique déposée en fichier ouvert sur data.gouv.fr reste lisible même quand le site de son éditeur ne répond pas.");
    expect(page).toContain("Revérifié chaque jour, dernier passage le 26/10 à\u00a006:01. Un site de cette liste répond pour vous ? Écrivez à <a href=\"mailto:contact@rundata.re\" aria-label=\"contact@rundata.re\"><span class=\"adrweb\">contact@<wbr>rundata.<wbr>re</span></a>");
    // The rows still to check are not there.
    expect(page).not.toContain("georisques");
    // The band has more classes than its own (« band motif »): found by its first one, and found before it is read.
    const start = page.search(/<div class="band[ "]/);
    expect(start).toBeGreaterThan(0);
    const own = page.slice(start, page.indexOf("</main>"));
    expect(own).toContain("sans réponse depuis le 21/10");
    expect(own).not.toMatch(/en panne|hors ligne|hors service|ferm[ée]|\bvide\b|refus|ne publie pas|piraté/i);
  });

  it("says when no site is listed, with the date of the last pass when there was one", () => {
    expect(typo(sansReponsePage("https://rundata.re", [], T))).toContain("<p>Aucun site public sans réponse à la revérification du 26/10.</p>");
    expect(typo(sansReponsePage("https://rundata.re", [], undefined))).toContain("<p>Aucun site public sans réponse pour l'instant.</p>");
  });

  it("gives another answer one host's state as the page shows it, none for a host still to check", async () => {
    expect(await sr.etatHote(new Cache(), "www.ipgp.fr")).toMatchObject({ hote: "ipgp.fr", statut: "injoignable", premier_echec: 1792526400, nom: "l'OVPF-IPGP" });
    expect(await sr.etatHote(new Cache(), "coastwatch.noaa.gov")).toMatchObject({ statut: "revenu" });
    expect(await sr.etatHote(new Cache(), "coastwatch.pfeg.noaa.gov")).toBeUndefined();
    expect(await sr.etatHote(new Cache(), "inconnu.re")).toBeUndefined();
  });

  it("answers the tool with the whole list, or the sites a word names", async () => {
    const all = JSON.parse((await sitesSansReponse(new Cache(), undefined, MORNING)).content[0].text);
    expect(all.resume).toBe("1 site public sans réponse ce 26/10, revérifié chaque jour\u00a0; le plus ancien depuis le 21/10 (le site de l'OVPF-IPGP).");
    expect(all.sites[0]).toEqual({ site: "le site de l'OVPF-IPGP", statut: "sans réponse", depuis: "21/10", constat: "pas de réponse dans le délai", manque_ici: "les bulletins et communiqués de l'OVPF sur le Piton de la Fournaise", lien: "https://www.ipgp.fr/" });
    expect(all.sites[1]).toMatchObject({ site: "le site de la NOAA CoastWatch", statut: "répond de nouveau", depuis: "25/10" });
    expect(all.page).toBe("https://rundata.re/sites-sans-reponse");
    const volcan = JSON.parse((await sitesSansReponse(new Cache(), "volcan", MORNING)).content[0].text);
    expect(volcan.sites.map((s: { site: string }) => s.site)).toEqual(["le site de l'OVPF-IPGP"]);
    const eau = JSON.parse((await sitesSansReponse(new Cache(), "eau", MORNING)).content[0].text);
    expect(eau.resume).toBe("Aucun site public sans réponse ce 26/10 pour « eau », d'après la revérification quotidienne.");
  });

  it("finds a row by whole words, and gives a row without a theme that of its sources", () => {
    const row = (x: Partial<sr.Public>): sr.Public => ({ hote: "x.re", url: "https://x.re/", nom: "X", theme: "Autres sites", manque: null, page: null, sources: [], statut: "injoignable", premier_echec: 0, ...x } as sr.Public);
    // « eau » found « réseau » as a part of a word; a plural is the same word.
    expect(matches(row({ nom: "Réseau des médiathèques" }), "eau")).toBe(false);
    expect(matches(row({ nom: "Eaux de La Possession" }), "eau")).toBe(true);
    expect(matches(row({ theme: "Eau" }), "Eau")).toBe(true);
    expect(matches(row({ hote: "data.sensor.community" }), "sensor")).toBe(true);
    // The sensors of the air, under the menu's name of their part of the site.
    sr.inscrire([], { sensor_community: "Qualité de l'air" });
    const [l] = sr.publiques([{ ...row({}), theme: null, nom: "Sensor.Community", hote: "data.sensor.community", sources: ["sensor_community"], statut: "bloque" }]);
    expect(l.theme).toBe("Qualité de l'air");
    expect(matches(l, "air")).toBe(true);
  });
});

describe("a day of another year (04/01/2027)", () => {
  beforeEach(() => database());

  it("says its year on the page and in the tool, and only then", async () => {
    // Seen on the 04/01/2027 at 10:00, Réunion time: the failure of 21/10/2026 and the one of 31/12/2026 say their year.
    const now = new Date("2027-01-04T06:00:00Z");
    const fin = Math.floor(new Date("2026-12-31T18:00:00Z").getTime() / 1000);
    const rows = await sr.lignes();
    const decembre: sr.Ligne = { ...rows[0], statut: "injoignable", revenu_le: null, premier_echec: fin, dernier_essai: Math.floor(now.getTime() / 1000) - 3600 };
    expect(sr.statutEnMots(sr.publiques([decembre])[0], Math.floor(now.getTime() / 1000))).toBe("sans réponse depuis le 31/12/2026");
    const page = typo(sansReponsePage("https://rundata.re", [decembre], undefined, undefined, undefined, now));
    expect(page).toContain("sans réponse depuis le 31/12/2026");
    expect(page).toContain(typo("dernier essai le 04/01 à 09:00"));
    const tool = JSON.parse((await sitesSansReponse(new Cache(), undefined, now)).content[0].text);
    expect(tool.resume).toContain("le plus ancien depuis le 21/10/2026");
    expect(tool.sites[0].depuis).toBe("21/10/2026");
    // The same day of the same year keeps its short form, as on the 31/12/2026 at 23:30.
    const veille = new Date("2026-12-31T19:30:00Z");
    expect(typo(sansReponsePage("https://rundata.re", [decembre], undefined, undefined, undefined, veille))).toContain("sans réponse depuis le 31/12<");
    expect(JSON.parse((await sitesSansReponse(new Cache(), undefined, veille)).content[0].text).sites[0].depuis).toBe("21/10");
  });
});

describe("a site's name in a sentence", () => {
  it("takes its article: « le site du Quotidien », « d'Imaz Press », « de l'OVPF » (21/11/2026)", () => {
    expect(["Le Quotidien", "Imaz Press", "l'OVPF", "Sudéau", "Clicanoo"].map(sr.siteDe)).toEqual(["le site du Quotidien", "le site d'Imaz Press", "le site de l'OVPF", "le site de Sudéau", "le site de Clicanoo"]);
    // As listed live: « le site de Ville de Saint-Denis ».
    expect(["Ville de Saint-Denis", "TCO"].map(sr.siteDe)).toEqual(["le site de la Ville de Saint-Denis", "le site du TCO"]);
    // As listed live on 26/12/2026: « le site de Fédération française de volley », « de DGFiP », « de NASA », « de Territoire de l'Ouest ».
    expect(["Fédération française de volley", "DGFiP, Cerema", "NASA GSFC OBPG, diffusé par NOAA CoastWatch West Coast (PFEG)", "Territoire de l'Ouest (TCO)", "IGN", "Ministères économiques et financiers (DGCCRF)", "Météo-France", "OVPF-IPGP", "runéo", "La Créole"].map(sr.siteDe)).toEqual([
      "le site de la Fédération française de volley", "le site de la DGFiP, Cerema", "le site de la NASA GSFC OBPG, diffusé par NOAA CoastWatch West Coast (PFEG)", "le site du Territoire de l'Ouest (TCO)", "le site de l'IGN",
      "le site des Ministères économiques et financiers (DGCCRF)", "le site de Météo-France", "le site de l'OVPF-IPGP", "le site de runéo", "le site de La Créole",
    ]);
  });

  it("knows the article of every publisher the server names, with its first word or its own article", () => {
    const noms = new Set([...toutesLesSources().map((s) => s.organisme), ...[HOTES_MEDIAS, HOTES_EAU, HOTES_COURANT, HOTES_AGENDAS].flatMap((d) => Object.values(d).map((h) => h.nom))]);
    expect(noms.size).toBeGreaterThan(100);
    // A new publisher: its first word goes into ORGANISMES (articles.ts), with its article or `null`.
    expect([...noms].filter((n) => !(premierMot(n) in ORGANISMES) && !/^(?:(?:Le|La|Les)\s|L')/u.test(n))).toEqual([]);
    const lq: sr.Ligne = { hote: "lequotidien.re", url: "https://www.lequotidien.re/", nom: "Le Quotidien", theme: "Actualités", manque: null, page: null, sources: [], statut: "injoignable", premier_echec: T, constat: "delai", revenu_le: null, dernier_essai: T, n403: 0, verifier: null } as unknown as sr.Ligne;
    expect(sansReponsePage("https://rundata.re", [lq], T)).toContain(">le site du Quotidien</a>");
  });
});

describe("a medium's site, among the media's source", () => {
  it("is asked at the feed read and named by its medium: Clicanoo's root 403, its feed read (21/11/2026)", async () => {
    const { HOTES_MEDIAS } = await import("../src/providers/actualites.js");
    sr.inscrire([], {}, HOTES_MEDIAS);
    const asked: string[] = [];
    const clicanoo = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new URL(String(input)).pathname === "/rss" ? new Response("<rss></rss>", { status: 200 }) : new Response("", { status: 403 });
    }) as typeof fetch;
    expect(await sr.essayer({ url: "https://www.clicanoo.re/", verifier: null }, MORNING, clicanoo)).toEqual({ issue: "repond" });
    expect(asked).toEqual(["https://www.clicanoo.re/rss"]);
    const media = (hote: string): sr.Ligne => ({ hote, url: `https://www.${hote}/`, nom: null, theme: null, manque: null, page: null, sources: ["medias_locaux"], statut: "bloque", premier_echec: T, constat: "http_403", revenu_le: null, dernier_essai: T, n403: 2, verifier: null } as unknown as sr.Ligne);
    const shown = sr.publiques([media("temoignages.re"), media("clicanoo.re")]);
    expect(shown.map((l) => [l.nom, l.manque])).toEqual([["Témoignages", "Les titres de Témoignages dans les actualités"], ["Clicanoo", "Les titres de Clicanoo dans les actualités"]]);
    expect([HOTES_MEDIAS["lequotidien.re"].manque, HOTES_MEDIAS["imazpress.com"].manque]).toEqual(["Les titres du Quotidien dans les actualités", "Les titres d'Imaz Press dans les actualités"]);
  });
});

describe("a site among a source that reads several: its own name and its own notices (22/11/2026)", () => {
  it("names each distributor, mairie and agenda after itself, never the source that reads them all", async () => {
    const { HOTES_EAU, SOURCE: EAU } = await import("../src/providers/avis-eau.js");
    const { HOTES_COURANT, SOURCE: COURANT } = await import("../src/providers/coupures-courant.js");
    const { HOTES_AGENDAS, SOURCES } = await import("../src/providers/agenda.js");
    sr.inscrire([EAU, COURANT, SOURCES.mairies, { id: "salles_spectacle", nom: "Programmes des salles de spectacle", organisme: "Salles de spectacle de La Réunion", licence: "", attribution: "", url: "" }], {}, HOTES_EAU, HOTES_COURANT, HOTES_AGENDAS);
    const site = (hote: string, ...sources: string[]): sr.Ligne => ({ hote, url: `https://${hote}/`, nom: null, theme: null, manque: null, page: null, sources, statut: "injoignable", premier_echec: T, constat: "delai", revenu_le: null, dernier_essai: T, n403: 0, verifier: null } as unknown as sr.Ligne);
    const shown = sr.publiques([
      site("cirest.fr", "avis_eau"),
      site("dioneo.re", "avis_eau"),
      site("eauxdelapossession.re", "avis_eau"),
      site("runeo.re", "avis_eau"),
      site("ville-saintesuzanne.re", "mairies_edf"),
      site("letampon.fr", "agenda_mairies"),
      // One site read for two sources: its name once, what each misses of it.
      site("ville-saintemarie.re", "avis_eau", "mairies_edf"),
    ]);
    expect(shown.map((l) => [sr.siteDe(l.nom), l.manque])).toEqual([
      ["le site de la CIREST", "Avis de la CIREST\u00a0: coupures, travaux, eau non potable"],
      ["le site de Dionéo", "Avis de Dionéo\u00a0: coupures, travaux, eau non potable"],
      ["le site des Eaux de La Possession", "Avis des Eaux de La Possession\u00a0: coupures, travaux, eau non potable"],
      ["le site de runéo", "Avis de runéo\u00a0: coupures, travaux, eau non potable"],
      ["le site de la Ville de Sainte-Suzanne", "Avis de coupure d'électricité d'EDF Réunion relayés par la mairie de Sainte-Suzanne"],
      ["le site de la Ville du Tampon", "Agenda de la Ville du Tampon"],
      ["le site de la Ville de Sainte-Marie", "Avis de la ville de Sainte-Marie\u00a0: coupures, travaux, eau non potable\u00a0; Avis de coupure d'électricité d'EDF Réunion relayés par la mairie de Sainte-Marie"],
    ]);
    // Never the source's own name, which names them all.
    expect(shown.some((l) => /Distributeurs d'eau|Communes de La Réunion|relayés par les mairies/.test(`${l.nom} ${l.manque}`))).toBe(false);
    // A source read on that host but registered nothing for it: its own name still said.
    const autre = sr.publiques([site("letampon.fr", "agenda_mairies", "salles_spectacle")])[0];
    expect(autre.manque).toMatch(/^Agenda de la Ville du Tampon\u00a0; Programmes des salles de spectacle$/);
    // The page and the tool say it so.
    expect(sansReponsePage("https://rundata.re", shown, T)).toContain(">le site de Dionéo</a>");
  });
});

describe("the list's copy around the recheck, and a copy not read again (22/11/2026)", () => {
  // A cache that answers what it is given, and keeps the freshness asked.
  const stub = (copy: { value: unknown; fetchedAt: Date; stale: boolean }) => {
    const asked: number[] = [];
    return { asked, cache: { get: async (_k: string, fresh: number) => (asked.push(fresh), copy) } as unknown as Cache };
  };
  const at = (local: string) => new Date(`${local}:00+04:00`);
  const value = { lignes: [], passage: Math.floor(at("2026-11-21T06:04").getTime() / 1000) };

  it("reads the list again every minute in the recheck's half hour, every 15 minutes else", async () => {
    expect(sr.fraicheur(at("2026-11-22T05:59"))).toBe(900);
    expect(sr.fraicheur(at("2026-11-22T06:00"))).toBe(60);
    expect(sr.fraicheur(at("2026-11-22T06:29"))).toBe(60);
    expect(sr.fraicheur(at("2026-11-22T06:30"))).toBe(900);
    const s = stub({ value, fetchedAt: at("2026-11-22T06:01"), stale: false });
    await sr.etat(s.cache, at("2026-11-22T06:16"));
    expect(s.asked).toEqual([60]);
  });

  // 23/11/2026: the list of the day before served about 15 minutes after the recheck had written the new one.
  it("puts the rows the recheck has just written in place of the copy the same event read before it", async () => {
    const { db } = database();
    db.prepare("INSERT INTO sans_reponse_passage (id, t) VALUES (1, ?)").run(T - 86_400);
    let clock = MORNING.getTime() - 30_000;
    const cache = new Cache(new MemoryStore(), () => clock);
    // Read by the event (a page it builds) before the recheck: the passage of the day before.
    expect((await sr.etat(cache, new Date(clock))).passage).toBe(T - 86_400);
    expect(await sr.reverifier(MORNING, answers({}), async () => undefined)).not.toBeNull();
    clock = MORNING.getTime() + 10_000;
    // Without the new read, the copy is still good for its minute: the day before shown.
    expect((await sr.etat(cache, new Date(clock))).passage).toBe(T - 86_400);
    await sr.relire(cache);
    expect((await sr.etat(cache, new Date(clock))).passage).toBe(T);
  });

  it("is kept by the browsers no longer than its copy is good, and a minute at most for its banner of the vigilance", async () => {
    donnerSansReponse(undefined, async () => [] as never[]);
    const ask = async (iso: string) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(iso));
      try {
        const { handle } = await import("../src/app.js");
        return (await handle(new Request("https://rundata.re/sites-sans-reponse"), new Cache(new MemoryStore()))).headers.get("cache-control");
      } finally {
        vi.useRealTimers();
      }
    };
    expect(await ask("2026-11-23T02:05:00Z")).toBe("public, max-age=60");
    expect(await ask("2026-11-23T03:05:00Z")).toBe("public, max-age=60");
  });

  it("says a last copy served for a failed read once it is more than an hour old, never a fresh one", async () => {
    const old = await sr.etat(stub({ value, fetchedAt: at("2026-11-21T06:05"), stale: true }).cache, at("2026-11-22T07:00"));
    expect(old.pasRelue).toBe(true);
    expect((await sr.etat(stub({ value, fetchedAt: at("2026-11-22T06:40"), stale: true }).cache, at("2026-11-22T07:00"))).pasRelue).toBeUndefined();
    expect((await sr.etat(stub({ value, fetchedAt: at("2026-11-22T06:05"), stale: false }).cache, at("2026-11-22T07:30"))).pasRelue).toBeUndefined();
    const tool = JSON.parse((await sitesSansReponse(stub({ value, fetchedAt: at("2026-11-21T06:05"), stale: true }).cache, undefined, at("2026-11-22T07:00"))).content[0].text);
    expect(tool.avertissement).toBe("liste relue le 21/11 à 06:05, heure de La Réunion\u00a0; pas relue depuis, elle a pu changer");
    expect(sansReponsePage("https://rundata.re", [], value.passage, undefined, { relue: old.lu })).toContain("Liste relue le 21/11 à 06:05\u00a0; elle n'a pas pu être relue depuis et a pu changer.");
  });

  it("never says « no site » when no list could be read", () => {
    const page = sansReponsePage("https://rundata.re", [], undefined, undefined, { illisible: true });
    expect(page).toContain("La liste n'a pas pu être lue pour l'instant\u00a0: réessayez plus tard.");
    expect(page).not.toContain("Aucun site public sans réponse");
  });

  it("answers the tool with the same words when no list could be read", async () => {
    const broken = { get: async () => { throw new Error("D1 indisponible"); } } as unknown as Cache;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const tool = JSON.parse((await sitesSansReponse(broken, undefined, at("2026-11-22T07:00"))).content[0].text);
    expect(tool).toEqual({ avertissement: "liste non lue pour l'instant\u00a0: réessayer plus tard", page: "https://rundata.re/sites-sans-reponse" });
  });
});
