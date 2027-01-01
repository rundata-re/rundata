import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as carburants from "../src/providers/carburants.js";
import { annuaireTool } from "../src/tools/annuaire.js";
import { carburantsAnswer, FUEL, keep } from "../src/tools/carburants.js";
import { handle } from "../src/app.js";
import { carburantsPage, descriptionOf, titleOf } from "../src/web/carburants.js";
import { CSS } from "../src/web/style.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const LIEN = "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Prix-des-carburants-en-octobre";
const NOW = new Date("2026-10-24T08:00:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
// The page keeps amounts and dates on one line (« 1,54\u00a0€ »): read here with plain spaces.
const flat = (s: string) => s.replaceAll("\u00a0", " ");
// A day with its month, as the page keeps it on one line (« <span class="jm">1er novembre</span> »).
const jm = (s: string) => s.replace(/(\d{1,2}|1er) (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/g, '<span class="jm">$1 $2</span>');
const render = (...a: Parameters<typeof carburantsPage>) => flat(carburantsPage(...a));

afterEach(() => {
  horsWorker();
  vi.useRealTimers();
});

describe("the prefect's fuel prices", () => {
  it("are read from the release's table, whatever the way its columns are dated", () => {
    const oct = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    expect(oct.depuis).toBe("2026-10-01");
    expect(oct.precedent_depuis).toBe("2026-09-01");
    expect(oct.produits.slice(0, 2)).toEqual([
      { produit: "Supercarburant", unite: "€/litre", prix_eur: 2, precedent_eur: 1.83, note: undefined },
      { produit: "Gazole", unite: "€/litre", prix_eur: 1.8, precedent_eur: 1.68, note: undefined },
    ]);
    expect(oct.produits.find((p) => p.produit === "Gaz")).toMatchObject({ unite: "€/bouteille de 12,5 kg", prix_eur: 20.81, note: "18 € avec aides locales" });
    expect(oct.titre).toMatch(/^Évolution des prix des carburants en octobre/);
    // August's release dates its columns « 1-juil.-26 » and « 1-août-26 ».
    const aout = carburants.parseRelease(fixture("carburants_aout.html"), LIEN, NOW)!;
    expect(aout.depuis).toBe("2026-08-01");
    expect(aout.produits[0]).toMatchObject({ produit: "Supercarburant", prix_eur: 1.78, precedent_eur: 1.82 });
    expect(aout.produits.find((p) => p.produit === "Gaz")?.note).toBe("18 € avec aides de la Région");
    // November 2026's release puts a table of the diesel with and without the State's aid before the table of prices.
    const nov = carburants.parseRelease(fixture("carburants_novembre.html"), LIEN, NOW)!;
    expect(nov).toMatchObject({ depuis: "2026-11-01", precedent_depuis: "2026-10-01", publie: "2026-10-31" });
    expect(nov.produits.map((p) => [p.produit, p.prix_eur, p.precedent_eur])).toEqual([
      ["Supercarburant", 2.11, 2], ["Gazole", 1.69, 1.8], ["GNR", 1.15, 1.26], ["Pétrole lampant", 1.14, 1.25],
      ["Supercarburant destiné aux professionnels de la mer", 1.15, 1.07], ["Gazole destiné aux professionnels de la mer", 1.15, 1.26],
      ["Gaz", 21.87, 20.81],
    ]);
    expect(nov.titre).toBe("Évolution du prix des carburants : baisse de 11 centimes du gazole, hausse du sans-plomb de 11 centimes");
    // January 2027's release leaves the gas bottle's bracket open: « stable (18€ avec aides locales ».
    const janv = carburants.parseRelease(fixture("carburants_janvier.html"), LIEN, new Date("2027-01-01T06:00:00Z"))!;
    expect(janv).toMatchObject({ depuis: "2027-01-01", precedent_depuis: "2026-12-01", publie: "2026-12-31" });
    expect(janv.produits.find((p) => p.produit === "Gaz")).toEqual({ produit: "Gaz", unite: "€/bouteille de 12,5 kg", prix_eur: 22.96, precedent_eur: 22.52, note: "18 € avec aides locales" });
    expect(janv.produits.filter((p) => p.note).map((p) => p.produit)).toEqual(["Gaz"]);
    // A page without the table is not taken for one.
    expect(carburants.parseRelease("<h1>Prix des carburants</h1><p>Voir le tableau.</p>", LIEN)).toBeUndefined();
  });

  it("are found in the list of press releases, newest first", () => {
    const list = `<a class="fr-card__link" href="/Actualites/Communiques-de-presse/Prix-des-carburants-en-octobre">x</a>
      <a href="/Actualites/Communiques-de-presse/Secheresse">y</a><a href="/Actualites/Communiques-de-presse/Prix-des-carburants-au-1er-septembre-2026">z</a>`;
    expect(carburants.releases(list)).toEqual([LIEN, "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Prix-des-carburants-au-1er-septembre-2026"]);
    // The address follows the title, which does not always say « Prix des carburants » (November 2026).
    const NOV = "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Baisse-de-11-centimes-du-gazole-hausse-du-sans-plomb-de-11-centimes";
    expect(carburants.releases(`<a href="/Actualites/Communiques-de-presse/Retour-en-phase-de-vigilance">x</a><a href="${new URL(NOV).pathname}">y</a>`)).toEqual([NOV]);
    // A link planted in the list, to another site or in http, is never read.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(carburants.releases(`<a href="https://pirate.example/Communiques-de-presse/Prix-des-carburants-en-octobre">x</a><a href="http://www.reunion.gouv.fr/Communiques-de-presse/Prix-des-carburants">y</a>${list}`)).toEqual(carburants.releases(list));
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
    expect(carburants.headerDay("01/10/2026")).toBe("2026-10-01");
    expect(carburants.headerDay("1-déc.-26")).toBe("2026-12-01");
  });

  it("are read from the prefecture's site one page at a time, with the pause asked between two pages", async () => {
    const list = `<a href="/Actualites/Communiques-de-presse/Prix-des-carburants-sans-tableau">x</a><a href="/Actualites/Communiques-de-presse/Prix-des-carburants-en-octobre">y</a>`;
    const asked: [string, number][] = [];
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push([url, Date.now()]);
      return new Response(url.endsWith("sans-tableau") ? "<h1>Prix des carburants</h1>" : url.endsWith("en-octobre") ? fixture("carburants_octobre.html") : list);
    });
    try {
      const got = carburants.gather(NOW, 1, 60_000);
      await vi.advanceTimersByTimeAsync(130_000);
      expect((await got)?.lien).toBe(LIEN);
      const t0 = asked[0][1];
      expect(asked.map(([u, t]) => [u.replace("https://www.reunion.gouv.fr/Actualites/Communiques-de-presse", ""), t - t0])).toEqual([
        ["", 0],
        ["/Prix-des-carburants-sans-tableau", 60_000],
        ["/Prix-des-carburants-en-octobre", 120_000],
      ]);
      // Without a pause asked (the Worker), no timer at all.
      asked.length = 0;
      await carburants.gather(NOW, 1);
      expect(asked.map(([, t]) => t - asked[0][1])).toEqual([0, 0, 0]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ask a page again a minute later when its connection fails, never on an HTTP error nor without a pause", async () => {
    const list = `<a href="/Actualites/Communiques-de-presse/Prix-des-carburants-en-octobre">y</a>`;
    const asked: [string, number][] = [];
    let refusals = 0;
    let status = 200;
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push([url, Date.now()]);
      if (refusals > 0) {
        refusals--;
        throw new TypeError("fetch failed");
      }
      return new Response(url.endsWith("en-octobre") ? fixture("carburants_octobre.html") : list, { status });
    });
    try {
      refusals = 2;
      const got = carburants.gather(NOW, 1, 60_000);
      await vi.advanceTimersByTimeAsync(200_000);
      expect((await got)?.lien).toBe(LIEN);
      const t0 = asked[0][1];
      expect(asked.map(([u, t]) => [u.replace("https://www.reunion.gouv.fr/Actualites/Communiques-de-presse", ""), t - t0])).toEqual([
        ["", 0],
        ["", 60_000],
        ["", 120_000],
        ["/Prix-des-carburants-en-octobre", 180_000],
      ]);
      expect(error).toHaveBeenCalledTimes(2);
      // Three refusals in a row: the run fails.
      asked.length = 0;
      refusals = 3;
      const failed = expect(carburants.gather(NOW, 1, 60_000)).rejects.toThrow("prefecture_carburants: fetch failed");
      await vi.advanceTimersByTimeAsync(200_000);
      await failed;
      expect(asked).toHaveLength(3);
      // An HTTP error is an answer: not asked again.
      asked.length = 0;
      status = 503;
      const refused = expect(carburants.gather(NOW, 1, 60_000)).rejects.toThrow("HTTP 503");
      await vi.advanceTimersByTimeAsync(200_000);
      await refused;
      expect(asked).toHaveLength(1);
      // Without a pause (a local server), a failure is not asked again either.
      asked.length = 0;
      status = 200;
      refusals = 1;
      await expect(carburants.gather(NOW, 1)).rejects.toThrow("fetch failed");
      expect(asked).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      error.mockRestore();
    }
  });

  it("are never read from the prefecture by the Worker: an empty store leaves them unavailable", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (asked.push(String(url)), new Response("", { status: 500 })));
    try {
      dansLeWorker({ [carburants.KV_KEY]: () => null });
      await expect(carburants.prix(new Cache(), NOW)).rejects.toThrow(/absents du stockage/);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const r = await annuaireTool(new Cache(), "prix de l'essence", undefined, NOW);
      expect(body(r).erreur).toBe("Les prix des carburants ne sont pas disponibles pour le moment.");
      expect(asked.filter((u) => u.includes("reunion.gouv.fr"))).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it("are what the public services tool answers about fuel, from the stored copy", async () => {
    const prix = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    dansLeWorker({ [carburants.KV_KEY]: () => prix });
    const r = body(await annuaireTool(new Cache(), "prix de l'essence", undefined, NOW));
    expect(r.resume).toBe("Prix maximum à La Réunion depuis le 1er octobre 2026 (arrêté du préfet) : sans plomb (« supercarburant » dans l'arrêté) 2,00 €/litre (+0,17 €)\u00a0; gazole 1,80 €/litre (+0,12 €)\u00a0; gaz 20,81 € la bouteille de 12,5 kg (+0,21 €), 18 € avec aides locales. Les mêmes dans toute l'île.");
    expect(r.prix_maximums).toHaveLength(7);
    expect(r.communique.lien).toBe(LIEN);
    expect(r.avertissements).toEqual([]);
    expect(r.sources[0].licence).toMatch(/Licence Ouverte/);
    // In November, before the new order is read: said to be October's.
    const later = body(await annuaireTool(new Cache(), "gazole", undefined, new Date("2026-11-03T08:00:00Z")));
    expect(later.avertissements[0]).toBe("Les prix maximum de novembre 2026 ne sont pas encore lus : ce sont ceux d'octobre 2026, qui ont pu changer le 1er du mois.");
  });

  it("say the gas bottle's price with the local aids on the page and in the tool, its bracket left open in the release", async () => {
    const now = new Date("2027-01-01T07:00:00Z");
    const prix = carburants.parseRelease(fixture("carburants_janvier.html"), LIEN, now)!;
    dansLeWorker({ [carburants.KV_KEY]: () => prix });
    const r = body(await annuaireTool(new Cache(), "gaz", undefined, now));
    expect(r.resume).toContain("gaz 22,96 € la bouteille de 12,5 kg (+0,44 €), 18 € avec aides locales. Les mêmes dans toute l'île.");
    const page = render("https://rundata.re", { value: prix, fetchedAt: now, stale: false }, now);
    expect(page).toContain('<span class="cf-v">22,96 €</span> <span class="cf-u">la bouteille de 12,5 kg</span> <span class="cf-u">+0,44 € par rapport à décembre</span> <span class="cf-u">18 € avec aides locales</span>');
  });

  it("are asked in plain words, and only then", () => {
    for (const q of ["carburant", "prix de l'essence", "gazole", "sans plomb", "SP95", "bouteille de gaz", "prix à la pompe", "station-service"]) expect(FUEL.test(q), q).toBe(true);
    for (const q of ["mairie", "CAF", "préfecture", "impôts", "France Travail", "tribunal", "CPAM", "sous-préfecture de Saint-Pierre"]) expect(FUEL.test(q), q).toBe(false);
  });

  it("have their page, titled with the month, its description with the figures it has", async () => {
    const prix = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    const at = { value: prix, fetchedAt: NOW, stale: false };
    const page = render("https://rundata.re", at, NOW);
    expect(titleOf(prix).length).toBeLessThanOrEqual(60);
    expect(page).toContain(`<title>${titleOf(prix).replace(/'/g, "&#39;")}</title>`);
    expect(page).toContain('<h1>Prix des carburants à La Réunion, octobre 2026</h1>');
    // The validated sentence, its end dropped when it would not fit in what search engines show.
    expect(descriptionOf(prix)).toBe("Prix de l'essence à La Réunion en octobre 2026 : sans plomb 2,00 €/L, gazole (gasoil) 1,80 €/L, gaz 20,81 € la bouteille. Prix maximum du préfet.");
    for (const depuis of ["2026-09-01", "2026-02-01", "2026-12-01"]) expect(descriptionOf({ ...prix, depuis }).length).toBeLessThanOrEqual(160);
    // A figure the order does not give is left out, not printed empty.
    expect(descriptionOf({ ...prix, produits: prix.produits.filter((x) => x.produit !== "Gazole") })).toBe("Prix de l'essence à La Réunion en octobre 2026 : sans plomb 2,00 €/L, gaz 20,81 € la bouteille. Prix maximum du préfet.");
    // The three prices people look for in big figures, each with its gap to last month (UX review 23/12/2026).
    expect(page).toContain('<ul class="cf" aria-label="Les prix du mois"><li><span class="cf-n">Sans plomb</span> <span class="cf-v">2,00 €</span> <span class="cf-u">le litre</span> <span class="cf-u">+0,17 € par rapport à septembre</span></li>');
    expect(page).toContain('<span class="cf-n">Gaz</span> <span class="cf-v">20,81 €</span> <span class="cf-u">la bouteille de 12,5 kg</span> <span class="cf-u">+0,21 € par rapport à septembre</span> <span class="cf-u">18 € avec aides locales</span>');
    expect(page).toContain(`<p class="lead">${jm("Prix maximum depuis le 1er octobre 2026")}, fixés par le préfet : les mêmes dans toute l'île.</p>`);
    // Two columns, readable at 390 px: last month's price and the gap under each price, no column cut at the edge.
    expect(page).toContain(`<td><b>2,00 €</b><br><span class="note">+0,17 € ; ${jm("1er septembre")} : 1,83 €</span></td>`);
    expect(page).toContain("<td><b>1,26 €</b><br>");
    expect(page).not.toContain("Écart");
    expect(page).not.toMatch(/<th scope="col">[^<]*<span class="jm">1er septembre/);
    // The order's long wordings said short, given whole under the table, folded.
    expect(page).toContain('<th scope="row">Sans plomb, professionnels de la mer <span class="note">(€/litre)</span></th>');
    expect(page).toContain("<details><summary>Les libellés exacts de l'arrêté</summary><ul class=\"plain\"><li><b>Sans plomb, professionnels de la mer</b> : « Supercarburant destiné aux professionnels de la mer »</li>");
    // The roadworthiness test folded under its title, on a page of fuel prices.
    expect(page).toMatch(/<h2 id="h-ct">Le prix du contrôle technique, centre par centre<\/h2><\/div>\s*<p>[^<]*<\/p>\s*<details class="ct-plie"><summary>Voir les \d+ centres, commune par commune<\/summary>\s*<form id="ctf"/);
    // Its address (/carburants#controle-technique, given by the tools) lands on its title, below the sticky header.
    expect(page).toContain('<section id="controle-technique"');
    expect(CSS).toContain("#controle-technique{scroll-margin-top:1rem}");
    // The three prices on rows they share: a name on two lines leaves its figure level with the others'.
    expect(CSS).toContain(".cf li{grid-row:span 5;grid-template-rows:subgrid");
    // No green dot: the order's month, not a reading of the day.
    expect(page).toContain('<p class="pill">Arrêté du préfet · Prix depuis le 1er octobre</p>');
    expect(page).toContain('content="https://rundata.re/og/carburants.');
    expect(page).not.toContain("pas encore publiés");
    // On the 2nd of November, before the new order: October's, said to be in force since the 1st of October.
    const early = render("https://rundata.re", at, new Date("2026-11-02T06:00:00Z"));
    expect(early).toContain('<h1>Prix des carburants à La Réunion, octobre 2026</h1>');
    expect(early).toContain(jm("Les prix maximum de novembre 2026 ne sont pas encore publiés ou pas encore lus : voici ceux en vigueur depuis le 1er octobre 2026."));
  });

  it("unread, say so on their page in the tool's words, with the prefecture's link, never « se charge »", () => {
    const page = render("https://rundata.re", null, NOW);
    expect(page).toContain(`<p class="lead">Les prix des carburants ne sont pas disponibles pour le moment : voir la préfecture (<a href="${carburants.SOURCE.url}" rel="noopener" aria-label="reunion.gouv.fr"><span class="adrweb">reunion.<wbr>gouv.<wbr>fr</span></a>).</p>`);
    expect(page).not.toMatch(/se charge|rechargez/);
  });

  it("are served at /carburants", async () => {
    const prix = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    dansLeWorker({ [carburants.KV_KEY]: () => prix });
    const cache = new Cache();
    const r = await handle(new Request("https://rundata.re/carburants", { headers: { accept: "text/html" } }), cache);
    expect(r.status).toBe(200);
    expect(flat(await r.text())).toContain('<span class="cf-v">2,00 €</span> <span class="cf-u">le litre</span> <span class="cf-u">+0,17 € par rapport à septembre</span>');
  });
});

// November 2025's release, as the Wayback Machine kept it the morning it came out (trimmed): published on the 31st
// of October, for the 1st of November.
describe("a new order read before its 1st", () => {
  const NOV = "https://www.reunion.gouv.fr/Actualites/Communiques-de-presse/Prix-des-carburants-en-novembre-2025";
  const READ = new Date("2025-10-31T09:00:00Z");
  const nov = () => carburants.parseRelease(fixture("carburants_novembre_2025.html"), NOV, READ)!;
  const at = (p: carburants.Prix) => ({ value: p, fetchedAt: READ, stale: false });
  const ANNONCE = "Prix maximum au 1er novembre, fixés par la préfecture (communiqué du 31 octobre) : sans plomb 1,54 €/litre (−0,02 €)\u00a0; gazole 1,23 €/litre (−0,01 €)\u00a0; gaz 18,59 € la bouteille de 12,5 kg (−0,50 €), 18 € avec aides locales";
  // Every way the prices of November could be said in force.
  const IN_FORCE = /depuis le (?:<span class="jm">)?1er novembre|à La Réunion, novembre 2025<\/h1>/;

  it("gives its release's day", () => {
    const p = nov();
    expect(p).toMatchObject({ depuis: "2025-11-01", precedent_depuis: "2025-10-01", publie: "2025-10-31" });
    expect(carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!.publie).toBeUndefined();
  });

  it("is announced on the page above the month in force, never said in force before the 1st at 0 h", () => {
    for (const t of ["2025-10-31T05:00:00Z", "2025-10-31T09:00:00Z", "2025-10-31T19:59:59Z"]) {
      const page = render("https://rundata.re", at(nov()), new Date(t));
      expect(page, t).toContain('<h1>Prix des carburants à La Réunion, octobre 2025</h1>');
      // The page is put in French typography as it is sent (web/typo.ts), not here.
      expect(page, t).toContain(jm(`<p class="lead">${ANNONCE.replaceAll("\u00a0;", " ;")}.</p><p class="lead">En vigueur jusqu&#39;au 31 octobre : sans plomb 1,56 €/litre ; gazole 1,24 €/litre ; gaz 19,09 € la bouteille de 12,5 kg.</p>`));
      expect(page, t).toContain(jm('<th scope="col">Au 1er novembre 2025</th></tr>'));
      expect(page, t).toContain(jm('<td><b>1,54 €</b><br><span class="note">−0,02 € ; jusqu&#39;au 31 octobre : 1,56 €</span></td>'));
      // Before the 1st, no big figures: neither month would be the one of the day said alone.
      expect(page, t).not.toContain('<ul class="cf"');
      expect(page, t).not.toMatch(IN_FORCE);
      expect(page, t).not.toContain("pas encore publiés");
    }
    // Without the release's day: the sentence without it.
    const undated = render("https://rundata.re", at({ ...nov(), publie: undefined }), READ);
    expect(undated).toContain(jm("Prix maximum au 1er novembre, fixés par la préfecture : sans plomb 1,54 €/litre"));
  });

  it("never glues a day to its month with a no-break space, which stops the month's hyphenation (« novem / bre » at 200 %)", () => {
    const COLLE = /(?:\d|1er)(?:\u00a0|&nbsp;)(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/;
    for (const t of ["2025-10-31T05:00:00Z", "2025-10-31T20:00:00Z", "2025-11-12T08:00:00Z"]) {
      const page = carburantsPage("https://rundata.re", at(nov()), new Date(t));
      expect(page, t).not.toMatch(COLLE);
      expect(page, t).toContain('<span class="jm">1er novembre</span>');
    }
    expect(keep("depuis le 1er novembre 2025 : 1,54 € ; 12,5 kg")).toBe("depuis le 1er novembre 2025 : 1,54\u00a0€ ; 12,5\u00a0kg");
  });

  it("is in force from the 1st at 0 h, Réunion time, with no new reading", () => {
    const page = render("https://rundata.re", at(nov()), new Date("2025-10-31T20:00:00Z"));
    expect(page).toContain('<h1>Prix des carburants à La Réunion, novembre 2025</h1>');
    expect(page).toContain(jm("<p class=\"lead\">Prix maximum depuis le 1er novembre 2025, fixés par le préfet : les mêmes dans toute l'île.</p>"));
    expect(page).toContain('<span class="cf-n">Sans plomb</span> <span class="cf-v">1,54 €</span> <span class="cf-u">le litre</span> <span class="cf-u">−0,02 € par rapport à octobre</span>');
    expect(page).not.toContain(jm("au 1er novembre,"));
    expect(carburantsPage("https://rundata.re", at(nov()), new Date("2025-10-31T20:00:00Z"))).toContain('<span class="cf-v">1,54\u00a0€</span> <span class="cf-u">le litre</span> <span class="cf-u">−0,02\u00a0€ par rapport à octobre</span>');
    expect(page).not.toContain("En vigueur jusqu");
  });

  it("is told by the tool in two sentences, today's prices first", async () => {
    dansLeWorker({ [carburants.KV_KEY]: () => nov() });
    const r = body(await annuaireTool(new Cache(), "prix de l'essence", undefined, READ));
    expect(r.resume).toBe(
      "Prix maximum en vigueur aujourd'hui à La Réunion, jusqu'au 31 octobre (arrêté du préfet) : sans plomb (« supercarburant » dans l'arrêté) 1,56 €/litre\u00a0; gazole 1,24 €/litre\u00a0; gaz 19,09 € la bouteille de 12,5 kg. " +
      `${ANNONCE}. Les mêmes dans toute l'île.`,
    );
    expect(r.en_vigueur_depuis).toBe("1er octobre 2025");
    expect(r.prix_maximums[0]).toMatchObject({ produit: "Sans plomb", prix: "1,56 €/litre" });
    expect(r.a_venir).toMatchObject({ applicables_le: "1er novembre 2025" });
    // Said short as on the page, with the order's own wording beside it.
    expect(r.a_venir.prix_maximums[4]).toMatchObject({ produit: "Sans plomb, professionnels de la mer", libelle_arrete: "Supercarburant destiné aux professionnels de la mer" });
    expect(r.a_venir.prix_maximums[0].libelle_arrete).toBeUndefined();
    expect(r.a_venir.prix_maximums[0]).toMatchObject({ produit: "Sans plomb", prix: "1,54 €/litre", mois_precedent: "1,56 €", evolution: "−0,02 €" });
    expect(r.avertissements).toEqual([]);
    // At 0 h on the 1st: November's, in force.
    const first = body(await annuaireTool(new Cache(), "prix de l'essence", undefined, new Date("2025-10-31T20:01:00Z")));
    expect(first.resume).toMatch(/^Prix maximum à La Réunion depuis le 1er novembre 2025 \(arrêté du préfet\) : sans plomb \(« supercarburant » dans l'arrêté\) 1,54 €\/litre/);
    expect(first.en_vigueur_depuis).toBe("1er novembre 2025");
    expect(first.a_venir).toBeUndefined();
  });

  it("on the 1st, an order not read yet is still said to be the past month's", () => {
    const oct = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    const page = render("https://rundata.re", at(oct), new Date("2026-10-31T20:01:00Z"));
    expect(page).toContain(jm("Les prix maximum de novembre 2026 ne sont pas encore publiés ou pas encore lus : voici ceux en vigueur depuis le 1er octobre 2026."));
  });

  it("is asked for again every quarter of an hour while the copy is a past month's", async () => {
    const oct = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    let copy = oct;
    dansLeWorker({ [carburants.KV_KEY]: () => copy });
    let clock = Date.parse("2026-11-01T02:00:00Z");
    const cache = new Cache(new MemoryStore(), () => clock);
    expect((await carburants.prix(cache, new Date(clock))).value.depuis).toBe("2026-10-01");
    copy = { ...oct, depuis: "2026-11-01", precedent_depuis: "2026-10-01" };
    clock += 10 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.depuis).toBe("2026-10-01");
    clock += 6 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.depuis).toBe("2026-11-01");
    // The month's own copy too on the 1st and the 2nd, when what was read of the new order may be put right.
    copy = { ...copy, titre: "corrigé" };
    clock += 16 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).toBe("corrigé");
    // From the 3rd, a copy of the month is kept its six hours.
    clock = Date.parse("2026-11-03T02:00:00Z");
    await carburants.prix(cache, new Date(clock));
    copy = { ...copy, titre: "relu" };
    clock += 60 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).not.toBe("relu");
    // And read again once they are past: 5 h 59 after it was read, still the copy; 6 h 01, the store.
    clock += (4 * 60 + 59) * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).not.toBe("relu");
    clock += 2 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).toBe("relu");
  });

  it("is asked for again every quarter of an hour from the 28th, until the new order is in the copy", async () => {
    const oct = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    let copy = oct;
    dansLeWorker({ [carburants.KV_KEY]: () => copy });
    let clock = Date.parse("2026-10-27T10:00:00Z");
    const cache = new Cache(new MemoryStore(), () => clock);
    await carburants.prix(cache, new Date(clock));
    copy = { ...oct, titre: "relu" };
    // The 27th: its six hours.
    clock += 20 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).not.toBe("relu");
    // The 31st: a quarter of an hour, the new order once there kept its six hours.
    clock = Date.parse("2026-10-31T15:00:00Z");
    expect((await carburants.prix(cache, new Date(clock))).value.titre).toBe("relu");
    copy = { ...oct, depuis: "2026-11-01", precedent_depuis: "2026-10-01" };
    clock += 16 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.depuis).toBe("2026-11-01");
    copy = { ...copy, titre: "relu encore" };
    clock += 16 * 60_000;
    expect((await carburants.prix(cache, new Date(clock))).value.titre).not.toBe("relu encore");
  });
});

describe("a copy kept because its read failed", () => {
  afterEach(() => (horsWorker(), vi.restoreAllMocks()));

  it("says the source answers and rundata.re cannot read it, never « la source n'a pas répondu »", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const oct = carburants.parseRelease(fixture("carburants_octobre.html"), LIEN, NOW)!;
    let fail = false;
    dansLeWorker({ [carburants.KV_KEY]: () => { if (fail) throw new Error("copie dans une forme inattendue"); return oct; } });
    let clock = Date.parse("2026-10-24T08:00:00Z");
    const cache = new Cache(new MemoryStore(), () => clock);
    await carburantsAnswer(cache, new Date(clock));
    fail = true;
    clock += 7 * 3_600_000;
    const r = JSON.parse((await carburantsAnswer(cache, new Date(clock))).content[0].text);
    expect(r.avertissements).toContain("Copie de secours : la source répond, mais rundata.re n'arrive pas à lire ce qu'elle publie.");
    expect(r.avertissements).not.toContain("Copie de secours : la source n'a pas répondu.");
  });
});

describe("the products said short", () => {
  // December 2026's order, its two GNR as written (the unit inside the second).
  const GNR1 = "GNR relevant des produits pétroliers mentionnés à l'annexe 1 de l'arrêté du 27 octobre 2026";
  const GNR2 = "GNR (€/litre) relevant d'un autre code CANA non mentionné à l’annexe 1 de l’arrêté du 27 octobre 2026, notamment destiné à la production d'électricité";

  it("in a few words for a table cell, the order's wording beside, its unit even when written inside", () => {
    expect([GNR1, GNR2, "Supercarburant", "Gazole", "Gaz", "Pétrole lampant", "Supercarburant destiné aux professionnels de la mer"].map(carburants.label))
      .toEqual(["GNR", "GNR, autres usages", "Sans plomb", "Gazole", "Gaz", "Pétrole lampant", "Sans plomb, professionnels de la mer"]);
    expect(carburants.libelleArrete(GNR2)).toBe("GNR relevant d'un autre code CANA non mentionné à l’annexe 1 de l’arrêté du 27 octobre 2026, notamment destiné à la production d'électricité");
    expect([GNR1, "Supercarburant", "Gazole"].map(carburants.libelleArrete)).toEqual([GNR1, undefined, undefined]);
    expect(carburants.uniteOf({ produit: GNR2, unite: "" })).toBe("€/litre");
    // A wording none of the rules knows is said as the order writes it.
    expect(carburants.label("Fioul domestique")).toBe("Fioul domestique");
  });

  it("on the page, the unit of the second GNR in its cell and both wordings under the table", () => {
    const NOW = new Date("2026-12-12T08:00:00Z");
    const prix: carburants.Prix = {
      depuis: "2026-12-01", precedent_depuis: "2026-11-01", titre: "Prix des carburants", lien: LIEN, lu: NOW.toISOString(),
      produits: [
        { produit: "Supercarburant", unite: "€/litre", prix_eur: 1.82, precedent_eur: 2.11 },
        { produit: "Gazole", unite: "€/litre", prix_eur: 1.62, precedent_eur: 1.69 },
        { produit: GNR1, unite: "€/litre", prix_eur: 1.09, precedent_eur: 1.15 },
        { produit: GNR2, unite: "", prix_eur: 1.16 },
      ],
    };
    const page = render("https://rundata.re", { value: prix, fetchedAt: NOW, stale: false }, NOW);
    expect(page).toMatch(/<th scope="row">(?:<abbr[^>]*>)?GNR(?:<\/abbr>)?, autres usages <span class="note">\(€\/litre\)<\/span><\/th><td><b>1,16 €<\/b><\/td>/);
    expect(page).toContain("annexe 1 de l&#39;arrêté du 27 octobre 2026 »</li>");
    expect(page).toContain("notamment destiné à la production d&#39;électricité »</li>");
    expect(page).not.toContain("GNR relevant des produits pétroliers mentionnés à l&#39;annexe 1 de l&#39;arrêté du 27 octobre 2026 <span");
  });
});
