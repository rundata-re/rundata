import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { type Info, parseImazLive } from "../src/providers/actualites.js";
import { AGENDAS, type Evenement, parseIcs, parseIntraMuros, parseSalazie, parseTco } from "../src/providers/agenda.js";
import { annonceOf, annonces } from "../src/providers/agenda-presse.js";
import { type MetarJson, parseMetar } from "../src/providers/metar.js";

// What the readers of the sources promise the person when something goes wrong: a page whose form changed, a day or an
// hour missing, a page that does not answer with or without what was read before. Each case starts from a real read
// already in test/fixtures; where it changes a field to make a state that was not there that day, it says so.

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Imaz Press's live blog", () => {
  // Saturday 24/10/2026: its entries are stamped in Paris's time (UTC+2 that day), the first 09:33.
  const html = fixture("actualites/imaz_live.html");
  const LIEN = "https://imazpress.com/live";

  it("never dates an entry after now: a stamp more than 5 minutes ahead is the day before", () => {
    // Read at 09:28 in Paris: 09:33 is 5 minutes ahead, today still.
    const soon = parseImazLive(html, LIEN, new Date("2026-10-24T07:28:00Z"));
    expect(soon[0].publie).toBe("2026-10-24T07:33:00.000Z");
    // Read at 09:20 in Paris: 09:33 is 13 minutes ahead, so yesterday's 09:33; 09:21 is a minute ahead, today's.
    const before = parseImazLive(html, LIEN, new Date("2026-10-24T07:20:00Z"));
    expect(before[0].publie).toBe("2026-10-23T07:33:00.000Z");
    expect(before[1].publie).toBe("2026-10-24T07:21:00.000Z");
    expect(before.every((i) => Date.parse(i.publie) <= Date.parse("2026-10-24T07:25:00Z"))).toBe(true);
  });

  it("leaves out an entry without its time, never stamped with the time of the reading", () => {
    // The same page, the first entry's time taken out.
    const at = html.indexOf('class="elb-liveblog-list"');
    const sans = html.slice(0, at) + html.slice(at).replace("<time>09:33</time>", "");
    const NOW = new Date("2026-10-24T08:05:00Z");
    const all = parseImazLive(html, LIEN, NOW);
    const got = parseImazLive(sans, LIEN, NOW);
    expect(got).toHaveLength(all.length - 1);
    expect(got.map((i) => i.titre)).toEqual(all.slice(1).map((i) => i.titre));
    expect(got.some((i) => i.publie === NOW.toISOString())).toBe(false);
  });

  it("reads nothing from a page that is no longer a live blog, rather than its other text", () => {
    const page = html.replace(/class="elb-liveblog-list"/g, 'class="liste"');
    expect(parseImazLive(page, LIEN, new Date("2026-10-24T08:05:00Z"))).toEqual([]);
  });
});

describe("events cancelled or postponed, from the news", () => {
  const info = (titre: string, publie: string, resume?: string): Info => ({
    titre, resume, media: "Imaz Press", lien: "https://imazpress.com/a", publie, heure: true, communes: [], lieux: [], sujets: [],
  });
  const NOW = new Date("2026-12-24T10:00:00Z");

  it("puts a postponement « au 5 janvier » told in December in the next year", () => {
    const [a] = annonces([info("À Saint-Paul, le concert du Nouvel An est reporté au 5 janvier", "2026-12-24T08:00:00Z")], NOW);
    expect(a).toMatchObject({ statut: "reporté", commune: "Saint-Paul", reporte_au: "2027-01-05" });
  });

  it("gives no new day when the news gives none, never one guessed", () => {
    const [a] = annonces([info("À Saint-Paul, le concert du Nouvel An est reporté à une date ultérieure", "2026-12-24T08:00:00Z")], NOW);
    expect(a.statut).toBe("reporté");
    expect(a.reporte_au).toBeUndefined();
  });

  it("takes no announcement whose clause names two communes, nor marks an event without its commune", () => {
    expect(annonces([info("Le festival de Saint-Paul et de Saint-Leu est annulé", "2026-12-24T08:00:00Z")], NOW)).toEqual([]);
    const list = annonces([info("À Saint-Paul, le Festival Kaloubadia Mizik est annulé", "2026-12-24T08:00:00Z")], NOW);
    expect(list).toHaveLength(1);
    const e = (commune?: string): Evenement => ({
      id: "k", titre: "Festival Kaloubadia Mizik", commune, seances: [{ debut: "2026-12-26" }], categories: [], lien: "https://example.re/e", publie_par: "test",
    });
    expect(annonceOf(e("Saint-Paul"), list)?.statut).toBe("annulé");
    expect(annonceOf(e(undefined), list)).toBeUndefined();
  });
});

describe("agendas: a day missing or impossible", () => {
  const NOW = new Date("2026-10-24T04:00:00Z");

  it("drops an IntraMuros item whose start is not a date, and keeps the others", () => {
    const item = (titre: string, start: string) =>
      `<item><title>${titre}</title><link>https://example.re/${titre}</link><ev:startdate>${start}</ev:startdate><ev:enddate>${start}</ev:enddate></item>`;
    const got = parseIntraMuros(`<rss><channel>${item("Kabaré", "2026-11-07T19:00:00+04:00")}${item("Sans date", "à venir")}</channel></rss>`, "Ville de La Possession", "La Possession");
    expect(got.map((e) => e.titre)).toEqual(["Kabaré"]);
  });

  it("drops a Salazie item without its day, never dated by the reading", () => {
    const item = (id: number, titre: string, texte: string) =>
      `<div class="e-loop-item post-${id}"><h1 class="elementor-heading-title">${titre}</h1><div class="elementor-widget-theme-post-excerpt.default">${texte}</div></div>`;
    const html = item(1, "Fête du chouchou", "Date de l'événement: 14/11/26 Au village") + item(2, "Marché forain", "Tous les samedis au village");
    expect(parseSalazie(html, NOW).map((e) => e.titre)).toEqual(["Fête du chouchou"]);
  });

  it("gives a recurring event whose rule it cannot read its first day only, never days guessed", () => {
    const ics = [
      "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:a", "SUMMARY:Atelier couture", "DTSTART:20261028T140000",
      // BYSETPOS is not read: the rule is not followed.
      "RRULE:FREQ=MONTHLY;BYDAY=WE;BYSETPOS=-1", "END:VEVENT",
      "BEGIN:VEVENT", "UID:b", "SUMMARY:Marché nocturne", "DTSTART;VALUE=DATE:20261030", "RRULE:FREQ=YEARLY;BYDAY=FR", "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const got = parseIcs(ics, "Agenda", "https://example.re/agenda", NOW, "Saint-Paul");
    expect(got.find((e) => e.titre === "Atelier couture")!.seances).toEqual([{ debut: "2026-10-28T14:00" }]);
    expect(got.find((e) => e.titre === "Marché nocturne")!.seances).toEqual([{ debut: "2026-10-30" }]);
  });

  it("takes from the TCO's page no card without its link, and no service notice", () => {
    // Its agenda read on 24/11/2026 at 23:23: one card dated ahead, « Dann Ker lé O », in Le Port.
    const html = fixture("agenda/agenda-tco-2411.html");
    const NOV = new Date("2026-11-24T23:30:00+04:00");
    expect(parseTco(html, NOV).map((e) => e.titre)).toEqual(["Dann Ker lé O : nou dsann Lo Port !"]);
    const card = [...html.matchAll(/<article class="feature[^"]*">[\s\S]*?<\/article>/g)].map((m) => m[0]).find((c) => c.includes("Dann Ker"))!;
    // The same card, its link taken out: nothing, never an event without its page.
    const sansLien = html.replace(card, card.replace(/<a class="h5[^"]*" href="[^"]+">([\s\S]*?)<\/a>/, "<span>$1</span>"));
    expect(parseTco(sansLien, NOV)).toEqual([]);
    // The same card retitled as a notice of the waste service: no event.
    const avis = html.replace(card, card.replace(/Dann Ker lé O : nou dsann Lo Port !/, "Collecte des déchets au Port : perturbations"));
    expect(parseTco(avis, NOV)).toEqual([]);
  });
});

describe("agendas: a page that does not answer", () => {
  const NOW = new Date("2026-10-24T04:00:00Z");
  const serve = (down: RegExp | undefined, files: (url: string) => string | undefined) =>
    vi.stubGlobal("fetch", async (u: string) => {
      const url = String(u);
      const f = files(url);
      return f && !(down && down.test(url)) ? new Response(fixture(`agenda/${f}`)) : new Response("", { status: 503 });
    });

  it("L'Étang-Salé, read by the scheduled event: a page that no longer answers keeps the last day read before", async () => {
    let down: RegExp | undefined;
    const files = (url: string) => (url.includes("?limit=") ? "etang-sale.html" : /\/(758|769|773)-/.exec(url) ? `etang-sale_${/\/(758|769|773)-/.exec(url)![1]}.html` : undefined);
    vi.stubGlobal("fetch", async (u: string) => {
      const url = String(u);
      const f = url.includes("letangsale") ? files(url) : undefined;
      return f && !(down && down.test(url)) ? new Response(fixture(`agenda/${f}`)) : new Response("", { status: 503 });
    });
    const etang = AGENDAS.find((a) => a.id === "etang_sale")!;
    let t = NOW.getTime();
    const bundle = await new Cache(new MemoryStore(), () => t).bundle("planifie", 60);
    const odyssea = (l: Evenement[]) => l.find((e) => e.titre === "Odyssea Réunion 2026")!.seances;
    expect(odyssea((await etang.load(bundle, NOW)).value)).toEqual([{ debut: "2026-11-07T09:18", fin: "2026-11-08" }]);
    // Eight days later its page is due again and does not answer: the end read before, said in the logs.
    t += 8 * 86400_000;
    down = /\/758-/;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(odyssea((await etang.load(bundle, new Date(t))).value)).toEqual([{ debut: "2026-11-07T09:18", fin: "2026-11-08" }]);
    expect(err.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("fiche non lue"))).toHaveLength(1);
  });

  it("the Département: a page that does not answer loses its event alone, the others read, and it is said", async () => {
    const files = (url: string) => (url.endsWith("departement974.fr/agenda") ? "departement_agenda.html" : url.includes("departement974.fr/agenda/") ? `departement_${url.split("/agenda/")[1]}.html` : undefined);
    serve(/salon-des-createurs/, files);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dep = AGENDAS.find((a) => a.id === "departement")!;
    const got = (await dep.load(new Cache(new MemoryStore(), () => NOW.getTime()), NOW)).value;
    expect(got.map((e) => e.titre)).toContain("Exposition Hugues Savalli - 2026");
    // Its days are on its page only: without it, no day guessed.
    expect(got.some((e) => e.titre === "LE SALON DES CRÉATEURS")).toBe(false);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("salon-des-createurs"))).toHaveLength(1);
  });

  it("the Département: its list not answering is an error, never an agenda without events", async () => {
    serve(/departement974/, () => "departement_agenda.html");
    const dep = AGENDAS.find((a) => a.id === "departement")!;
    await expect(dep.load(new Cache(new MemoryStore(), () => NOW.getTime()), NOW)).rejects.toThrow();
  });
});

describe("the airports' METAR", () => {
  // The first row of the read of 17/10/2026 (Gillot, CAVOK, no gust, no weather), one field changed in each case.
  const base = (JSON.parse(fixture("metar.json")) as MetarJson[])[0];
  const one = (m: Partial<MetarJson>) => parseMetar([{ ...base, ...m }])[0].readings;
  const value = (r: ReturnType<typeof one>, v: string) => r.find((x) => x.variable === v)?.valeur;

  it("says the gusts in km/h, and none when the METAR gives none", () => {
    expect(value(one({ wgst: 25 }), "rafales")).toBe(46);
    expect(value(one({}), "rafales")).toBeUndefined();
  });

  it("says the weather it reports in words, its intensity, and an unknown group as given", () => {
    expect(value(one({ wxString: "-RA BR" }), "temps_present")).toBe("pluie faible, brume");
    expect(value(one({ wxString: "+FG" }), "temps_present")).toBe("brouillard fort");
    expect(value(one({ wxString: "SHGR" }), "temps_present")).toBe("averses (grêle)");
    expect(value(one({ wxString: "XYZ" }), "temps_present")).toBe("XYZ");
    expect(value(one({}), "temps_present")).toBeUndefined();
  });

  it("says the sky by its most covering layer, whatever their order", () => {
    expect(value(one({ cover: "BKN", clouds: [{ cover: "FEW", base: 4900 }, { cover: "BKN", base: 14000 }] }), "ciel")).toBe("très nuageux");
    expect(value(one({ cover: "OVC", clouds: [{ cover: "OVC", base: 4800 }, { cover: "SCT", base: 3000 }] }), "ciel")).toBe("couvert");
    // A cover it does not know: no sky said.
    expect(value(one({ cover: "VV", clouds: [] }), "ciel")).toBeUndefined();
  });

  it("gives no humidity without both temperatures, no wind direction without the wind", () => {
    const sansRosee = one({ dewp: null });
    expect(value(sansRosee, "temperature")).toBe(22);
    expect(value(sansRosee, "humidite")).toBeUndefined();
    expect(value(one({ temp: null }), "humidite")).toBeUndefined();
    expect(value(one({ temp: null }), "temperature")).toBeUndefined();
    expect(value(one({ wspd: null }), "vent_direction")).toBeUndefined();
  });

  it("keeps the newest METAR of each of the two airports, and no other station", () => {
    const rows = JSON.parse(fixture("metar.json")) as MetarJson[];
    const got = parseMetar([...rows, { ...base, icaoId: "FMCH", obsTime: base.obsTime + 600 }]);
    expect(got.map((o) => o.station.id).sort()).toEqual(["FMEE", "FMEP"]);
    expect(got.every((o) => o.time.getTime() === Math.max(...rows.filter((r) => r.icaoId === o.station.id).map((r) => r.obsTime)) * 1000)).toBe(true);
  });
});
