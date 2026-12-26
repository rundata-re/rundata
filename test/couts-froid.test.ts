import { readFileSync } from "node:fs";
import { coastwatch } from "./sst.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costOf, count, counted, measured, scheduled } from "../src/budget.js";
import { Cache, MemoryStore, TieredStore, type CacheEntry } from "../src/cache.js";
import { SHARED, SHARED_AFTER, type Shared } from "../src/web/partagees.js";
import * as transit from "../src/providers/transit.js";
import { bases } from "./contexte.js";
const donnerTransit = (d?: transit.TransitDb) => bases({ transit: d });

// What each shared copy's build takes from a cold cache, against the cold cost it declares (web/partagees.ts `cold`),
// which the scheduled event expects of it after a deploy and the budget's registry counts (src/registre.ts). Each copy
// is built alone, from an empty cache, its sources answered by the fixtures, then by none. In a file of its own: what
// the builds took is remembered per process (budget.ts).
//
// Node sees less than the Worker: no D1 (the silent sites, the bus timetables), no reader of KV (the stations of Atmo
// Réunion, the sensors). A cold cost may be above what this counts, never under it.

const NOW = new Date("2026-11-05T01:00:00Z");
const fixture = (path: string) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url));

// The data center's cache and KV, counted as the Worker counts them (worker.ts, EdgeStore and KvStore): one
// subrequest per read and per write. The isolate's memory before them, free.
class Counted extends MemoryStore {
  async get(key: string) {
    count(1, "read");
    return super.get(key);
  }
  async put(key: string, entry: CacheEntry) {
    count(1, true);
    return super.put(key, entry);
  }
}
// The bus timetables' database (D1, which Node does not count): the rows of the stations of Saint-Pierre, Bancoul and
// Hell-Bourg (test/transports.test.ts), so that /bus's build reads its feeds as in the Worker.
const rows = JSON.parse(fixture("transit/rows.json").toString()) as Record<string, Record<string, { id: number }[] | undefined>>;
const timetables: transit.TransitDb = {
  all: async <T>(sql: string, keys: unknown) =>
    (JSON.parse(String(keys)) as [string, number][]).flatMap(([feed, id]) =>
      (/FROM passes/.test(sql) ? rows[feed]?.passes : /FROM pattern_stops/.test(sql) ? rows[feed]?.pattern_stops : rows[feed]?.patterns)
        ?.filter((r) => r.id === id).map((r) => ({ feed, ...r })) ?? [],
    ) as T[],
};
const workerCache = () => new Cache(new TieredStore(new MemoryStore(), new Counted()), () => NOW.getTime(), false, new Counted());

// Each source's fixture, by the URL its build asks for.
const ROUTES: [RegExp, string | ((body: string) => string)][] = [
  // The buses' feeds in real time (/bus, /trafic): Car Jaune's, for the three networks that have one.
  [/c0a17be1-e89a-48a3-aca1-d8eb8e89a55e|146fe36f-16c5-44bc-ac1a-06c0fedcc4dd|alterneo-civis-gtfs-rt-trip-update/, "gtfs_rt_carjaune.pb"],
  [/vigilanceom\/flux\/dernier/, "vigilance_om.zip"],
  [/clicanoo\.re\/rss/, "actualites/clicanoo.xml"],
  [/imazpress\.com\/sitemap-news/, "actualites/imaz_news.xml"],
  [/freedom\.fr\/feed/, "actualites/freedom.xml"],
  [/parallelesud\.com\/feed/, "actualites/parallelesud.xml"],
  [/lequotidien\.re\/$/, "actualites/quotidien.html"],
  [/temoignages\.re\/spip\.php\?page=sitemap-news/, "actualites/temoignages.xml"],
  [/reunion\.gouv\.fr\/Actualites\/Communiques-de-presse/, "actualites/prefecture.html"],
  [/reunion\.gouv\.fr\/Actualites\//, "actualites/prefecture-alerte1-enclos.html"],
  [/vigicrues\/vigilance\.php/, "vigicrues_vigilance.json"],
  [/vigicrues\/valeurs\.php/, (body) => (/debit/i.test(body) ? "vigicrues_debit.json" : "vigicrues_hauteur.json")],
  [/FeatureServer\/5\/query/, "onf/sentiers.json"],
  [/FeatureServer\/4\/query/, "onf/routes.json"],
  [/FeatureServer\/5\?f=json/, "onf/couche.json"],
  [/njq-knwu0diqrdup6tya8qxi/, "edf_mix.json"],
  [/7tgfic35sejxtbi0ose84dbx/, "edf_signal.json"],
  [/dioneo\.re\/rss/, "avis-eau/dioneo.xml"],
  [/runeo\.re\/rss/, "avis-eau/runeo.xml"],
  [/eauxdelapossession\.re/, "avis-eau/possession.xml"],
  [/cirest\.fr\/wp-json/, "avis-eau/cirest.json"],
  [/lacreole\.re/, "avis-eau/lacreole.html"],
  [/ville-saintemarie\.re\/wp-json\/wp\/v2\/posts/, "avis-eau/saintemarie.json"],
  [/saintleu\.re\/wp-json/, "avis-eau/saintleu.json"],
  // The water notices the communes post, read since 20/11/2026 (their copies of that day).
  [/saintphilippe\.re\/wp-json\/wp\/v2\/posts\?search=eau/, "avis-eau/saint-philippe.json"],
  [/ville-cilaos\.fr\/wp-json\/wp\/v2\/posts\?search=eau/, "avis-eau/cilaos.json"],
  [/trois-bassins\.re\/feed\//, "avis-eau/trois-bassins.xml"],
  [/petite-ile\.re\/taxonomy\/term\/301\/feed/, "avis-eau/petite-ile.xml"],
  // Sudéau's notices posted by the town of Le Tampon, its search feed of 24/11/2026.
  [/letampon\.fr\/\?s=sud/, "avis-eau/le-tampon.xml"],
  // Saint-Joseph's feed and Les Avirons's sitemap, read since 24/11/2026 (their copies of that day).
  [/saintjoseph\.re\/spip\.php\?page=backend/, "avis-eau/saint-joseph.xml"],
  [/mairie-avirons\.fr\/sitemap\.xml/, "avis-eau/avirons-sitemap.xml"],
  // Sainte-Suzanne's orders allowing runéo's works (providers/arretes-travaux.ts), its page of 20/11/2026.
  [/ville-saintesuzanne\.re\/type-de-document\/arretes-de-travaux/, "avis-eau/sainte-suzanne-arretes.html"],
  // Saint-André's notices of power cuts, read since its written agreement of 16/11/2026 (live on that day).
  [/saint-andre\.re\/wp-json\/wp\/v2\/posts/, "courant/saint-andre_posts.json"],
  [/saint-andre\.re\/wp-json\/wp\/v2\/media/, "courant/saint-andre_media.json"],
  // The notices of Cilaos, Saint-Philippe and Sainte-Suzanne, read as the communes' public information since 20/11/2026
  // (live on that day).
  [/saintphilippe\.re\/wp-json\/wp\/v2\/posts\?search/, "courant/saint-philippe_posts.json"],
  [/ville-cilaos\.fr\/wp-json\/wp\/v2\/posts\?search/, "courant/cilaos_posts.json"],
  [/ville-saintesuzanne\.re\/wp-json\/wp\/v2\/posts\?search/, "courant/sainte-suzanne_posts.json"],
  [/atmo-france\.org/, "atmo_974.json"],
  [/erddap\/griddap\/erdMH1sst/, "modis.csv"],
  [/maregraphie\/observation\/json\/110/, "shom_110.json"],
  [/maregraphie\/observation\/json\/832/, "shom_832.json"],
  [/marine-api\.open-meteo\.com.*meteofrance_wave/, "openmeteo_houle_mf.json"],
  [/marine-api\.open-meteo\.com/, "openmeteo_houle.json"],
  [/fr-en-calendrier-scolaire/, "calendrier_scolaire.json"],
  [/calendrier\.api\.gouv\.fr\/jours-feries/, "jours_feries.json"],
  [/ws\.ipgp\.fr\/fdsnws/, "ipgp_seismes.txt"],
  [/www\.tco\.re\/feed/, "tco_feed.xml"],
  [/ipgp\.fr\/volcanoweb\/.*\.pdf/, "ovpf/OVPF_20260421_08h30_communique.pdf"],
  [/ipgp\.fr\/volcanoweb\/reunion\/Bulletin_quotidien\//, "ovpf-bulletin.html"],
  // Any bytes: its time is read from its Last-Modified, which a fixture has not (one read all the same).
  [/ipgp\.fr\/volcanoweb\/reunion\/Cameras\//, "ovpf-bulletin.html"],
  [/pitonlive\.com/, "pitonlive_state.json"],
  [/public\.api\.bsky\.app/, "ovpf_bluesky.json"],
  [/aviationweather\.gov/, "metar.json"],
  [/datasets\/r\/047b2ab9/, "ffvl_releves.json"],
  [/altervelo\/station_information/, "altervelo_station_information.json"],
  [/altervelo\/station_status/, "altervelo_station_status.json"],
  [/ensemble\/static\/meta\.json/, "openmeteo_ens_meta.json"],
  [/ensemble-api\.open-meteo\.com\/v1\/ensemble/, "openmeteo_ens_ile.json"],
  [/mairie-saintpaul\.re\/evenements\/\?ical=1/, "agenda/ics_saint-paul.ics"],
  [/ville-port\.re\/wp-json\/tribe/, "agenda/tribe_le-port.json"],
  [/trois-bassins\.re\/wp-json\/tribe/, "agenda/tribe_trois-bassins.json"],
  [/ville-saintemarie\.re\/wp-json\/tribe/, "agenda/tribe_sainte-marie.json"],
  [/letampon\.fr\/agenda\/feed/, "agenda/rss_le-tampon.xml"],
  [/saintdenis\.re\/spip\.php\?page=backend/, "agenda/rss_saint-denis.xml"],
  [/saintpierre\.re\/rss\.xml/, "agenda/rss_saint-pierre.xml"],
  [/lapossession\.re\/agenda\/rss/, "agenda/rss_la-possession.xml"],
  [/petite-ile\.re\/actualites\/agenda/, "agenda/petite-ile.html"],
  [/saint-benoit\.re\/evenements\/general/, "agenda/saint-benoit.html"],
  [/saintlouis\.re\/agenda/, "agenda/rss_saint-louis-agenda.xml"],
  [/lesechoir\.com/, "agenda/sechoir.json"],
  [/braspanon\.re\/fr\/ev\//, "agenda/bras-panon_2026-11.html"],
  [/saint-andre\.re\/category\/agenda\/feed/, "agenda/rss_saint-andre.xml"],
  [/openagenda\.com\/agendas\/50316469/, "agenda/openagenda_cinor.json"],
  [/openagenda\.com\/agendas\/32570974/, "agenda/openagenda_otnord.json"],
  [/openagenda\.com\/agendas\/88167337/, "agenda/openagenda_saint_denis-3011.json"],
  [/theatrelucdonat\.re\/tld_agenda/, "agenda/luc-donat.html"],
  [/theatrelucdonat\.re\/prog/, "agenda/luc-donat-saison.html"],
  [/kabardock\.com/, "agenda/kabardock.html"],
  [/letangsale\.fr/, "agenda/etang-sale.html"],
  // /sport's sources, the fixtures of test/sport.test.ts (Saturday 24/10/2026).
  [/livetrail.*global-event$/, "sport/livetrail_event.json"],
  [/livetrail.*summaries$/, "sport/livetrail_summaries.json"],
  [/livetrail/, "sport/livetrail_lives.json"],
  [/ffhandball.*masculin.*journee-5/, "sport/ffhb_d1sm_j5.html"],
  [/ffhandball.*masculin/, "sport/ffhb_d1sm.html"],
  [/ffhandball.*journee-5/, "sport/ffhb_d1sf_j5.html"],
  [/ffhandball/, "sport/ffhb_d1sf.html"],
  [/ffvbbeach.*poule=R1M/i, "sport/ffvb_r1m.html"],
  [/ffvbbeach.*poule=R1F/i, "sport/ffvb_r1f.html"],
  [/ffvbbeach.*poule=R2F/i, "sport/ffvb_r2f.html"],
  [/ffvbbeach.*poule=2MA/i, "sport/ffvb_2ma.html"],
  [/ffvbbeach.*poule=2MB/i, "sport/ffvb_2mb.html"],
  [/lrvb\.re/, "sport/lrvb_home.html"],
  [/ffvoile/, "sport/ffvoile.json"],
  [/ffgolf/, "sport/ffgolf.json"],
  [/lsar/, "sport/lsar.json"],
];

let unrouted: string[] = [];
const urlOf = (input: string | URL | Request) => (input instanceof Request ? input.url : String(input));
const answering = async (input: string | URL | Request, init?: RequestInit) => {
  const url = urlOf(input);
  // CoastWatch's /pub/, read by ranges (test/sst.ts).
  const pub = coastwatch(url, init);
  if (pub) return pub;
  const route = ROUTES.find(([re]) => re.test(url));
  if (!route) {
    unrouted.push(url);
    return new Response("", { status: 503 });
  }
  const path = typeof route[1] === "string" ? route[1] : route[1](String(init?.body ?? ""));
  return new Response(fixture(path), { status: 200 });
};
const silent = async () => new Response("", { status: 503 });

/**
 * What the build of `s` takes alone from a cold cache, as the Worker counts it for its copy (`costOf`), in the scheduled
 * event that builds it: a page without a copy claims its read first (cache.ts `claim`), the event does not.
 */
async function coldCost(s: Shared, scenario: string): Promise<number> {
  const key = `${s.key}#${scenario}`;
  const cache = workerCache();
  const run = await counted(1000, () => {
    scheduled();
    return measured(key, () => s.build(cache, NOW)).catch(() => undefined);
  });
  await run.settled();
  return costOf(key) ?? 0;
}

const ALL = [...SHARED, ...SHARED_AFTER];

describe("each shared copy's build from a cold cache (web/partagees.ts `cold`)", () => {
  beforeEach(() => {
    donnerTransit(timetables);
    unrouted = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    donnerTransit(undefined);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("takes no more than its cold cost when its sources answer, every source given its fixture", async () => {
    vi.stubGlobal("fetch", answering);
    const over: string[] = [];
    for (const s of ALL) {
      const cost = await coldCost(s, "answering");
      expect(cost, s.key).toBeGreaterThan(0);
      if (cost > (s.cold ?? 0)) over.push(`${s.key} : ${cost} pour ${s.cold}`);
    }
    expect(over).toEqual([]);
    // A source read by a build and given no fixture here: add it to ROUTES, or the build is counted as if it failed.
    expect([...new Set(unrouted)]).toEqual([]);
  }, 60_000);

  it("takes no more than its cold cost when no source answers, its retries included", async () => {
    vi.stubGlobal("fetch", silent);
    const over: string[] = [];
    for (const s of ALL) {
      const cost = await coldCost(s, "silent");
      if (cost > (s.cold ?? 0)) over.push(`${s.key} : ${cost} pour ${s.cold}`);
    }
    expect(over).toEqual([]);
  }, 60_000);
});
