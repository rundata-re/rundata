import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { AGENDAS, type AgendaStore, PLANIFIES } from "../src/providers/agenda.js";
import { AZENDA, communeSure, CREDIT, evenements, FICHES, FLUX, type Fiche, lienAzenda, lire, parseFiche, parseFlux } from "../src/providers/agenda-azenda.js";
import { autorisee } from "../src/providers/autorisations.js";
import { agenda } from "../src/tools/agenda.js";
import { agendaPage } from "../src/web/agenda.js";
import { buildAgenda } from "../src/web/data.js";

// Its feed and the page of one of its announcements, read on 03/12/2026 at 10:13 and 10:16 (the footer's address
// of its web designer replaced).
const FEED = readFileSync(new URL("./fixtures/agenda/azenda-feed.xml", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("./fixtures/agenda/azenda-christophe-zoogones.html", import.meta.url), "utf8");
const NOW = new Date("2026-12-03T06:20:00Z");
const ZOOGONES = "https://azenda.re/musique/christophe-zoogones/";
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

/** The scheduled event's bundle as `lire` sees it: what it kept, and how long ago. */
function bundle(now: () => number) {
  const kept = new Map<string, { value: unknown; at: number }>();
  const store: AgendaStore = {
    get: async (_k, _s, load) => ({ value: await load(), fetchedAt: new Date(now()), stale: false }),
    set: (k, v) => void kept.set(k, { value: v, at: now() }),
    peek: (k) => {
      const e = kept.get(k);
      return e && { value: e.value, fetchedAt: e.at, ageMs: now() - e.at };
    },
  };
  return { store, kept };
}

describe("Azenda.re's outings, with its written agreement of 03/12/2026", () => {
  it("is read by the scheduled event once an hour, one request a reading, said « Source : Azenda.re »", () => {
    expect(AGENDAS).toContain(AZENDA);
    expect(autorisee("agenda:azenda")).toBe(true);
    expect(AZENDA).toMatchObject({ planifie: true, relecture: 3600, requetes: 1, credit: "Azenda.re", faits: true });
  });

  it("takes from its feed each announcement's link, title, genres and part of the island, never its text", () => {
    const annonces = parseFlux(FEED);
    expect(annonces).toHaveLength(10);
    expect(annonces[0]).toEqual({ lien: ZOOGONES, titre: "Christophe Zoogonès", genres: ["Musique", "Jazz", "Pei"], zone: "Sud" });
    expect(annonces.find((a) => a.titre === "Milonga du dimanche")).toEqual({ lien: "https://azenda.re/danse/milonga-du-dimanche/", titre: "Milonga du dimanche", genres: ["Danse", "tango"], zone: "Sud" });
    // « [CONCERT ANNULÉ] » at the head of its text: the state only, said first.
    expect(annonces.find((a) => a.titre === "Lanbély")?.statut).toBe("annulé");
    expect(annonces.every((a) => a.lien.startsWith("https://azenda.re/"))).toBe(true);
    expect(JSON.stringify(annonces)).not.toMatch(/Faut-il encore présenter|wp-content/);
  });

  it("never says an article of another site, gathered by Azenda's aggregator, comes from it", () => {
    const item = (link: string, guid = link) => `<item><title>Un titre</title><link>${link}</link><guid>${guid}</guid><category><![CDATA[Musique]]></category></item>`;
    expect(parseFlux(`<rss>${item("https://azenda.re/wprss_feed_item/un-titre/")}${item("https://www.exemple.re/agenda/un-titre/")}${item("https://azenda.re/musique/un-titre/", "https://azenda.re/?post_type=wprss_feed_item&p=12")}</rss>`)).toEqual([]);
    expect(lienAzenda("https://azenda.re/lieux/alidou-culture-bar/")).toBeUndefined();
    expect(lienAzenda("https://azenda.re/musique/rawb")).toBe("https://azenda.re/musique/rawb/");
  });

  it("takes from an announcement's page its table's day, hour and hall, never its price", () => {
    expect(parseFiche(PAGE)).toEqual([{ jour: "2026-12-19", heure: "20:00", salle: "Alidou Culture Bar", zone: "Sud" }]);
    expect(parseFiche("<html><body>Pas de tableau</body></html>")).toEqual([]);
  });

  it("names a commune only when the hall or the title names a single one, else its part of the island beside its hall", () => {
    const fiche = (titre: string, salle: string): Fiche => ({ lien: ZOOGONES, titre, genres: ["Musique"], zone: "Sud", lignes: [{ jour: "2026-12-19", heure: "20:00", salle, zone: "Sud" }] });
    const [alidou] = evenements([fiche("Christophe Zoogonès", "Alidou Culture Bar")], NOW);
    expect(alidou).toEqual({ id: ZOOGONES, titre: "Christophe Zoogonès", seances: [{ debut: "2026-12-19T20:00" }], lieu: "Alidou Culture Bar (Sud)", categories: ["Musique"], lien: ZOOGONES, publie_par: "Azenda.re" });
    expect(evenements([fiche("Concert de Noël", "Église de Saint-Joseph")], NOW)[0]).toMatchObject({ lieu: "Église de Saint-Joseph", commune: "Saint-Joseph" });
    expect(communeSure("Entre Saint-Pierre et Saint-Joseph")).toBeUndefined();
    // Past days left out.
    expect(evenements([{ ...fiche("Hier", "Alidou Culture Bar"), lignes: [{ jour: "2026-12-02", salle: "Alidou Culture Bar" }] }], NOW)).toEqual([]);
  });

  it("reads the feed at most once an hour, else one announcement's page not read yet, each page once", async () => {
    let t = NOW.getTime();
    const { store, kept } = bundle(() => t);
    const asked: string[] = [];
    const fetch = async (url: string) => (asked.push(url), url.endsWith("/feed/") ? FEED : url === ZOOGONES ? PAGE : "<html></html>");
    // First reading: the feed, no page yet.
    expect(await lire(store, NOW, fetch)).toEqual([]);
    expect(asked).toEqual(["https://azenda.re/feed/"]);
    // Each hour after: the page of the oldest announcement not read, one request; the feed again after six hours.
    for (let h = 1; h <= 11; h++) {
      t += 3600_000;
      await lire(store, new Date(t), fetch);
      expect(asked).toHaveLength(1 + h);
    }
    expect(asked.map((u, i) => (u.endsWith("/feed/") ? i : -1)).filter((i) => i >= 0)).toEqual([0, 6]);
    expect(new Set(asked).size).toBe(11);
    expect(asked[1]).toBe("https://azenda.re/musique/power-80-2/");
    expect(asked.at(-1)).toBe(ZOOGONES);
    // All read: the feed again, an hour on; the pages never again.
    t += 3600_000;
    const events = await lire(store, new Date(t), fetch);
    expect(asked.at(-1)).toBe("https://azenda.re/feed/");
    expect(events).toEqual([expect.objectContaining({ titre: "Christophe Zoogonès", seances: [{ debut: "2026-12-19T20:00" }], lien: ZOOGONES })]);
    // An announcement gone from the feed is kept while it has a day to come; one without its table is forgotten.
    const fiches = kept.get(FICHES)!.value as Record<string, Fiche>;
    kept.set(FLUX, { value: [], at: t - 7 * 3600_000 });
    t += 3600_000;
    await lire(store, new Date(t), async (url) => (asked.push(url), "<rss></rss>"));
    expect(Object.keys(kept.get(FICHES)!.value as Record<string, Fiche>)).toEqual([ZOOGONES]);
    expect(Object.keys(fiches)).toHaveLength(10);
  });

  it("reads the feed again at least every six hours while pages wait", async () => {
    let t = NOW.getTime();
    const { store } = bundle(() => t);
    const asked: string[] = [];
    const fetch = async (url: string) => (asked.push(url), url.endsWith("/feed/") ? FEED : "<html></html>");
    await lire(store, NOW, fetch);
    for (let h = 1; h <= 6; h++) {
      t += 3600_000;
      await lire(store, new Date(t), fetch);
    }
    expect(asked.map((u) => u.endsWith("/feed/"))).toEqual([true, false, false, false, false, false, true]);
  });

  it("is said in the tool with « Source : Azenda.re », the hour it was read and the link to the announcement's page", async () => {
    const store = new MemoryStore();
    const kept = (v: unknown) => ({ value: v, fetchedAt: NOW.getTime() - 60_000 });
    const lignes = parseFiche(PAGE);
    const [annonce] = parseFlux(FEED);
    await store.put(PLANIFIES, kept({ "agenda:azenda": kept(evenements([{ ...annonce, lignes }], NOW)) }));
    const out = body(await agenda(new Cache(store, () => NOW.getTime()), undefined, "2026-12-19", "Zoogonès", NOW));
    const e = out.evenements.find((x: { titre: string }) => x.titre === "Christophe Zoogonès");
    expect(e).toMatchObject({ lieu: "Alidou Culture Bar (Sud)", lien: ZOOGONES, source: "Azenda.re (site lu le jeudi 03/12 à 10:19)" });
    expect(e.prix).toBeUndefined();
    expect(e.description).toBeUndefined();
  });

  it("says « Source : Azenda.re » once on /evenements, as agreed with Azenda.re, not « Source : Source : »", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("pas de réseau");
    });
    try {
      const store = new MemoryStore();
      const kept = (v: unknown) => ({ value: v, fetchedAt: NOW.getTime() - 60_000 });
      const concert = { id: "https://azenda.re/musique/tiroule-karaoke/", titre: "Tiroule Karaoké", seances: [{ debut: "2026-12-05T19:30" }], lieu: "Chez Tiroule (Ouest)", categories: ["Musique"], lien: "https://azenda.re/musique/tiroule-karaoke/", publie_par: "Azenda.re" };
      await store.put(PLANIFIES, kept({ "agenda:azenda": kept([concert]) }));
      const page = agendaPage("https://rundata.re", { value: await buildAgenda(new Cache(store, () => NOW.getTime()), NOW), fetchedAt: NOW }, NOW);
      // The text a visitor reads: the tags left out, never fed back into a page.
      const texte = page.split(/<[^>]*>/).join("").replaceAll("\u00a0", " ");
      expect(texte).toContain("Tiroule Karaoké");
      // At its row « Source : Azenda.re » with the hour of the read, as its agreement of 03/12/2026 asks.
      expect(texte).toContain("Tiroule Karaoké Chez Tiroule (Ouest) · Source : Azenda.re, lu à 10:19");
      expect(texte).not.toContain("Azenda.re, lu le");
      expect(texte).not.toMatch(/Source : Source/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says the day of the read too when Azenda.re's copy is not of the day: « lu le 02/12 à 10:19 »", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("pas de réseau");
    });
    try {
      const store = new MemoryStore();
      const veille = (v: unknown) => ({ value: v, fetchedAt: NOW.getTime() - 24 * 3600_000 - 60_000 });
      const concert = { id: "https://azenda.re/musique/tiroule-karaoke/", titre: "Tiroule Karaoké", seances: [{ debut: "2026-12-05T19:30" }], lieu: "Chez Tiroule (Ouest)", categories: ["Musique"], lien: "https://azenda.re/musique/tiroule-karaoke/", publie_par: "Azenda.re" };
      await store.put(PLANIFIES, veille({ "agenda:azenda": veille([concert]) }));
      const page = agendaPage("https://rundata.re", { value: await buildAgenda(new Cache(store, () => NOW.getTime()), NOW), fetchedAt: NOW }, NOW);
      const texte = page.split(/<[^>]*>/).join("").replaceAll("\u00a0", " ");
      expect(texte).toContain("Tiroule Karaoké Chez Tiroule (Ouest) · Source : Azenda.re, lu le 02/12 à 10:19");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
