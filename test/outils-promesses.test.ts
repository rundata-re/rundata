import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import type { Info } from "../src/providers/actualites.js";
import { parse } from "../src/providers/seismes.js";
import { phaseOf, type Post } from "../src/providers/volcan.js";
import { cyclones } from "../src/tools/cyclones.js";
import { crues } from "../src/tools/crues.js";
import { ipgpMuet, officiel, volcanSeismes } from "../src/tools/volcan.js";
import type { Public } from "../src/sans-reponse.js";
import { meteoFrance } from "./contexte.js";

// What volcan_seismes, cyclones and crues_rivieres promise the person on paths no test ran yet: the
// OVPF's alert 2 said an eruption even in words that do not name one, the cyclone alert and the schools when the
// prefecture does not answer, and the nearest rivers said far when none
// is near. The recordings already in test/fixtures.
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("volcan_seismes: the OVPF's alert 2 above the prefecture's release", () => {
  const release = (titre: string, day: string) => phaseOf([{ titre, lien: `https://www.reunion.gouv.fr/x/${day}`, publie: new Date(`${day}T12:00:00+04:00`).toISOString() } as Info])!;
  const ALERTE_1 = release("Piton de la Fournaise : passage en alerte 1, fermeture de l’enclos", "2026-02-13");
  const VIGILANCE = release("Piton de la Fournaise : retour en vigilance, réouverture partielle de l'enclos", "2026-02-13");
  // An OVPF post that gives the level only, in no words of an eruption.
  const post = (texte: string): Post => ({ texte, date: "2026-02-13T06:45:58.423Z", lien: "https://bsky.app/profile/ovpf.bsky.social/post/x" });
  const NOW = new Date("2026-02-13T08:00:00Z");

  it("is an eruption under way, in the plan's own terms, when the OVPF says alert 2 without naming the eruption", async () => {
    const o = officiel(ALERTE_1, [post("Communiqué OVPF-IPGP - 13/02/2026 - Passage en Alerte 2-1.")], NOW);
    expect(o).toMatchObject({ niveau: "Alerte 2-1", eruption: true, niveauOvpf: { lien: "https://bsky.app/profile/ovpf.bsky.social/post/x" } });
    expect(o.eruptionOvpf).toBeUndefined();

    const store = new MemoryStore();
    const t = NOW.getTime();
    void store.put("seismes", { value: parse(String(fixture("ipgp_seismes.txt"))), fetchedAt: t });
    void store.put("volcan:ovpf", { value: [post("Communiqué OVPF-IPGP - 13/02/2026 - Passage en Alerte 2-1.")], fetchedAt: t });
    void store.put("volcan:pitonlive", { value: JSON.parse(String(fixture("pitonlive_state.json"))), fetchedAt: t });
    void store.put("volcan:prefecture:phase", { value: ALERTE_1, fetchedAt: t });
    const r = body(await volcanSeismes(new Cache(store, () => t), NOW));
    // Said first, with no day made up: neither the OVPF's start nor the prefecture's announcement was read.
    expect(r.resume.startsWith("ÉRUPTION EN COURS au Piton de la Fournaise.")).toBe(true);
    expect(r.etat).toMatchObject({ eruption_en_cours: true, niveau_orsec: "Alerte 2-1", communique_prefecture: { niveau: "Alerte 1" } });
  });

  it("is no eruption when the OVPF's higher level is alert 1, its level still said above the release's vigilance", () => {
    const o = officiel(VIGILANCE, [post("Communiqué OVPF-IPGP - 13/02/2026 - Passage en Alerte 1.")], NOW);
    expect(o).toMatchObject({ niveau: "Alerte 1", eruption: false, niveauOvpf: { date: "2026-02-13T06:45:58.423Z" } });
  });

  it("never takes an OVPF post older than the release's day", () => {
    const old = { ...post("Communiqué OVPF-IPGP - Passage en Alerte 2-1."), date: "2026-02-12T06:00:00.000Z" };
    expect(officiel(ALERTE_1, [old], NOW)).toMatchObject({ niveau: "Alerte 1", eruption: false });
    expect(officiel(ALERTE_1, [old], NOW).niveauOvpf).toBeUndefined();
  });
});

describe("volcan_seismes: the IPGP's site silent, said with only what is read", () => {
  // As sans-reponse.ts keeps its rows: silent since 21/10, asked again on 22/10 at 06:02 (La Réunion).
  const row = { hote: "ipgp.fr", url: "https://www.ipgp.fr/", nom: "l'OVPF-IPGP", theme: "Volcan", manque: null, page: "/volcan", sources: [], statut: "injoignable", premier_echec: 1792526400, dernier_essai: 1792634520, constat: "delai", revenu_le: null, n403: 0, verifier: null } as unknown as Public;

  it("names no other source as read when none answered", () => {
    const said = ipgpMuet(row, { bluesky: false, prefecture: false }, new Date("2026-10-23T06:00:00Z"));
    expect(said).toBe("Le site de l'OVPF-IPGP n'a pas répondu depuis le 21/10 (dernier essai le 22/10 à 06:02). Un communiqué ou un bulletin de l'observatoire publié depuis peut manquer ici.");
    expect(said).not.toMatch(/sont lu/);
  });

  it("says the last try « aujourd'hui » on its own day", () => {
    expect(ipgpMuet(row, { bluesky: true, prefecture: false }, new Date("2026-10-22T10:00:00Z"))).toContain("(dernier essai aujourd'hui à 06:02)");
  });
});

describe("cyclones: the prefecture that does not answer", () => {
  const NOW = new Date("2026-10-24T06:00:00Z");
  // Météo-France's vigilance with the island in orange cyclone alert since the day before.
  const ORANGE = { emise: "2026-10-24T05:00:00Z", zones: { VIGI974: { 10: [{ couleur: 3, debut: "2026-10-23T12:00:00Z" }] } }, suivi: [] };
  const gdacs = (u: string) => (u.includes("geteventlist") ? new Response(fixture(`cyclones/${u.includes("pagenumber=2") ? "liste_page2.json" : "liste_page1.json"}`)) : undefined);
  /** A store whose prefecture copies cannot be read at all. */
  class SansPrefecture extends MemoryStore {
    override async get(key: string) {
      if (key.startsWith("prefecture")) throw new Error("préfecture injoignable dans ce test");
      return super.get(key);
    }
  }
  beforeEach(() => meteoFrance({ token: "test" }));
  afterEach(() => meteoFrance({}));

  it("still says Météo-France's alert and the schools closed by the plan, never an error", async () => {
    vi.stubGlobal("fetch", async (url: string | Request) => gdacs(typeof url === "string" ? url : url.url) ?? new Response("", { status: 503 }));
    const store = new SansPrefecture();
    await store.put("vigilance", { value: ORANGE, fetchedAt: NOW.getTime() });
    const r = await cyclones(new Cache(store, () => NOW.getTime()), undefined, NOW);
    expect((r as { isError?: boolean }).isError).toBeUndefined();
    const b = body(r);
    expect(b.alerte_cyclonique).toMatch(/^ALERTE CYCLONIQUE orange/);
    expect(b.resume.startsWith(b.alerte_cyclonique)).toBe(true);
    expect(b.ecoles).toMatchObject({ niveau: 3, fermees: true });
    // No decision made up: none read, none quoted.
    expect(b.ecoles.communique).toBeUndefined();
    expect(b.ecoles.ecart).toBeUndefined();
    expect(b.ecoles.source).toMatch(/Les annonces du jour viennent de la préfecture et du rectorat/);
  });

  it("does not wait for a prefecture that hangs beyond its 3 seconds", async () => {
    vi.stubGlobal("fetch", async (url: string | Request) => gdacs(typeof url === "string" ? url : url.url) ?? new Promise<Response>(() => undefined));
    const store = new MemoryStore();
    await store.put("vigilance", { value: ORANGE, fetchedAt: NOW.getTime() });
    const start = Date.now();
    const b = body(await cyclones(new Cache(store, () => NOW.getTime()), undefined, NOW));
    expect(Date.now() - start).toBeLessThan(6000);
    expect(b.alerte_cyclonique).toMatch(/^ALERTE CYCLONIQUE orange/);
    expect(b.ecoles).toMatchObject({ niveau: 3, fermees: true });
    expect(b.ecoles.communique).toBeUndefined();
  }, 15_000);
});

describe("crues_rivieres: a place with no station near", () => {
  const NOW = new Date("2026-10-23T23:52:00Z");
  beforeEach(() =>
    vi.stubGlobal("fetch", async (url: string, init?: { body?: URLSearchParams }) => {
      const form = init?.body ?? new URLSearchParams();
      const file = url.endsWith("vigilance.php") ? "vigicrues_vigilance.json" : `vigicrues_${form.get("mesure")}.json`;
      return new Response(fixture(file), { headers: { "content-type": "application/json" } });
    }),
  );

  it("gives the two nearest with their distance, said as perhaps on another river", async () => {
    // Cilaos: the nearest station about 14 km away.
    const b = body(await crues(new Cache(new MemoryStore(), () => NOW.getTime()), "Cilaos", NOW));
    expect(b.note).toBe("Aucune station de mesure à moins de 10 km : voici les plus proches, qui ne sont peut-être pas sur le même cours d'eau.");
    expect(b.stations).toHaveLength(2);
    for (const s of b.stations) expect(s.distance_km).toBeGreaterThan(10);
    expect(b.resume).toMatch(/Rivières suivies près de Cilaos/);
    expect(b.resume).toMatch(/\(à 1\d km\)/);
  });

  it("says Vigicrues silent for that place, never the rivers calm", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    const r = await crues(new Cache(new MemoryStore(), () => NOW.getTime()), "Cilaos", NOW);
    expect(r.isError).toBe(true);
    expect(body(r).erreur).toBe("Vigicrues Réunion ne répond pas pour le moment.");
    expect(body(r).resume).toBeUndefined();
  });
});
