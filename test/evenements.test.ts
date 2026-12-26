import { describe, expect, it } from "vitest";
import { Cache } from "../src/cache.js";
import type { AgendaAnswer } from "../src/web/data.js";
import { agendaPage } from "../src/web/agenda.js";
import { concertsPage, holidays, inWeekend, occurrences, weekend, weekendPage, weekendText } from "../src/web/evenements.js";
import { CSS, STYLE_PATH } from "../src/web/style.js";
import { site } from "../src/web/site.js";
import { beside, couche, pointHit } from "../src/web/evenements-carte.js";
import { H, W } from "../src/web/map.js";

type Row = NonNullable<AgendaAnswer["evenements"]>[number];
const row = (titre: string, date: string, quand: string, more: Partial<Row> = {}): Row =>
  ({ titre, date, quand, genres: [], lien: `https://example.re/${encodeURIComponent(titre)}`, commune: "Saint-Paul", ...more }) as Row;

// Tuesday 27 October 2026, 10:00 in La Réunion; the weekend ahead ends with the Toussaint on the Sunday.
const TUESDAY = new Date("2026-10-27T06:00:00Z");
const ROWS: Row[] = [
  row("Marché forain", "2026-10-30T07:00", "vendredi 30/10 de 07:00 à 12:00", { genres: ["marché"] }),
  row("Concert de maloya", "2026-10-30T20:00", "vendredi 30/10 à 20:00", { genres: ["concert"], commune: "Le Port" }),
  row("Kabar du mardi", "2026-10-27T19:00", "mardi 27/10 à 19:00", { genres: ["concert"], autres_dates: ["samedi 31/10 à 19:00"] }),
  row("Fête du chouchou", "2026-10-29", "du jeudi 29/10 au lundi 02/11", { genres: ["festival"], commune: "Salazie" }),
  row("Conférence", "2026-10-28T18:00", "mercredi 28/10 à 18:00"),
  row("Théâtre", "2026-11-07T20:00", "samedi 07/11 à 20:00", { genres: ["théâtre"] }),
  row("Pique-nique créole", "2026-11-01T11:00", "dimanche 01/11 à 11:00", { genres: ["festival"] }),
];
// The weekend's copy as the tool cuts it (tools/agenda.ts, periode « ce_week_end »).
const data = (rows: Row[], fetchedAt = TUESDAY) => ({
  value: { resume: "", nombre: rows.length, evenements: rows, couverture: "Agendas lus.", a_savoir: "Heures de La Réunion.", sources: [], ce_week_end: rows.filter((r) => inWeekend(r, weekend(TUESDAY), TUESDAY).length) } as AgendaAnswer,
  fetchedAt,
});

describe("the weekend's events", () => {
  it("knows the holidays of La Réunion, the moving ones too", () => {
    const h = holidays(2027);
    expect(h.get("2027-03-29")).toBe("lundi de Pâques");
    expect(h.get("2027-05-06")).toBe("Ascension");
    expect(h.get("2027-05-17")).toBe("lundi de Pentecôte");
    expect(h.get("2027-12-20")).toBe("Fèt Kaf");
  });

  it("is Friday evening to Sunday, the coming one from Monday, with a holiday next to it", () => {
    expect(weekend(TUESDAY)).toMatchObject({ du: "2026-10-30", au: "2026-11-01", vendredi: "17:00" });
    expect([...weekend(TUESDAY).feries]).toEqual([["2026-11-01", "Toussaint"]]);
    // Sunday: still this one; Monday: the next.
    expect(weekend(new Date("2026-11-01T06:00:00Z")).du).toBe("2026-10-30");
    expect(weekend(new Date("2026-11-02T06:00:00Z")).du).toBe("2026-11-06");
    // Easter Monday belongs to the weekend before it, even on the day.
    expect(weekend(new Date("2027-03-24T06:00:00Z"))).toMatchObject({ du: "2027-03-26", au: "2027-03-29" });
    expect(weekend(new Date("2027-03-29T06:00:00Z")).du).toBe("2027-03-26");
    expect(weekendText(weekend(TUESDAY), TUESDAY)).toBe("samedi 31 octobre et dimanche 1er novembre (Toussaint)");
    expect(weekendText(weekend(new Date("2026-11-01T06:00:00Z")), new Date("2026-11-01T06:00:00Z"))).toBe("dimanche 1er novembre (Toussaint)");
  });

  it("reads the dates of a row as the agenda writes them", () => {
    expect(occurrences(ROWS[2])).toEqual([
      { du: "2026-10-27", au: "2026-10-27", debut: "19:00", fin: undefined, quand: "mardi 27/10 à 19:00" },
      { du: "2026-10-31", au: "2026-10-31", debut: "19:00", fin: undefined, quand: "samedi 31/10 à 19:00" },
    ]);
    expect(occurrences(ROWS[3])).toEqual([{ du: "2026-10-29", au: "2026-11-02", debut: undefined, fin: undefined, quand: "du jeudi 29/10 au lundi 02/11" }]);
    // Across the new year.
    expect(occurrences(row("Réveillon", "2026-12-31T21:00", "du jeudi 31/12 à 21:00 au vendredi 01/01 à 04:00"))[0]).toMatchObject({ du: "2026-12-31", au: "2027-01-01" });
    // With both years, as the agenda now writes such a period.
    expect(occurrences(row("Réveillon", "2026-12-31T21:00", "du jeudi 31/12/2026 à 21:00 au vendredi 01/01/2027 à 04:00"))[0]).toEqual({ du: "2026-12-31", debut: "21:00", au: "2027-01-01", fin: "04:00", quand: "du jeudi 31/12/2026 à 21:00 au vendredi 01/01/2027 à 04:00" });
    expect(occurrences(row("Exposition", "2026-05-23", "du samedi 23/05/2026 au samedi 22/05/2027"))[0]).toMatchObject({ du: "2026-05-23", au: "2027-05-22" });
  });

  it("keeps what happens that weekend: not Friday's daytime, the other dates of a row too", () => {
    const w = weekend(TUESDAY);
    const days = (r: Row) => inWeekend(r, w, TUESDAY).map((o) => o.day);
    expect(days(ROWS[0])).toEqual([]);
    expect(days(ROWS[1])).toEqual(["2026-10-30"]);
    expect(days(ROWS[2])).toEqual(["2026-10-31"]);
    // A fête of several days, on each of them (20/11/2026: only on its first, Sunday looked empty).
    expect(days(ROWS[3])).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(days(ROWS[4])).toEqual([]);
    expect(days(ROWS[5])).toEqual([]);
  });

  it("has its own page, title and trail, from the events page's copy", () => {
    const html = weekendPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(html).toContain("<title>Que faire ce week-end à La Réunion (974) ?</title>");
    expect(html).toContain("<h1>Ce week-end à La Réunion</h1>");
    expect(html).toContain(`content="Samedi 31 octobre et dimanche 1er novembre (Toussaint)\u00a0: 4 sorties à La Réunion (974), concerts, fêtes, marchés et spectacles, commune par commune.`);
    expect(html).toContain(`<li><a href="/evenements">Événements</a></li><li aria-current="page">Ce week-end</li>`);
    expect(html).toContain(`"position":3,"name":"Ce week-end","item":"https://rundata.re/evenements/ce-week-end"`);
    expect(html).toContain("Vendredi 30 octobre soir");
    // The day small in the sentence, as the connector's « ce_week_end » counts them.
    expect(html).toContain(`<span class="big">4</span><p>événements : samedi 31 octobre et dimanche 1er novembre (Toussaint), et dès le vendredi soir.</p>`);
    expect(html).toContain("Dimanche 1er novembre (Toussaint, férié)");
    // The other date of a row, with its hours.
    expect(html).toMatch(/Kabar du mardi<\/a>.*?<span class="q-none">19\u00a0h<\/span>/s);
    // Among the events (the markets of the weekend's days have their own section after them).
    expect(html.slice(0, html.indexOf('id="h-marches"'))).not.toContain("Marché forain");
    expect(html).not.toContain("Conférence");
    expect(html).toContain(`<a href="/evenements/ce-week-end" aria-current="page">Ce week-end</a>`);
    // Each event once, at its date that weekend, for search engines.
    expect(html).toContain(`"@type":"Event","name":"Kabar du mardi","startDate":"2026-10-31T19:00:00+04:00"`);
    expect(html.match(/"@type":"Event"/g)).toHaveLength(4);
  });

  it("lists an event of two days on both, and an exhibition of a month once, apart, as the tool counts", () => {
    const graffiti = row("Réunion Graffiti", "2026-10-31T10:00", "du samedi 31/10 à 10:00 au dimanche 01/11 à 18:00", { genres: ["festival"], commune: "Saint-Pierre" });
    const expo = row("Exposition Gauguin", "2026-10-15", "du jeudi 15/10 au dimanche 15/11", { commune: "Saint-Denis" });
    const rows = [...ROWS, graffiti, expo];
    const w = weekend(TUESDAY);
    expect(inWeekend(graffiti, w, TUESDAY).map((o) => o.day)).toEqual(["2026-10-31", "2026-11-01"]);
    expect(inWeekend(expo, w, TUESDAY).map((o) => [o.day, o.long])).toEqual([["2026-10-30", true], ["2026-10-31", true], ["2026-11-01", true]]);
    const html = weekendPage("https://rundata.re", data(rows), TUESDAY);
    // Six events that weekend, the exhibition among them; on each day, Graffiti, the exhibition said beside.
    expect(html).toContain(`<span class="big">6</span>`);
    const day = (title: string) => html.slice(html.indexOf(title), html.indexOf("</li></ul>", html.indexOf(title)));
    expect(day("Samedi 31 octobre")).toContain("Réunion Graffiti");
    expect(day("Dimanche 1er novembre")).toContain("Réunion Graffiti");
    expect(html).toContain(`Dimanche 1er novembre (Toussaint, férié) <span class="note">3\u00a0événements, et 1 sur plusieurs semaines</span>`);
    expect(html.match(/Exposition Gauguin<\/a>/g)).toHaveLength(1);
    expect(html).toMatch(/<li class="card" id="longs"><details><summary><h3>Sur plusieurs semaines\u00a0<span class="note">· 1\u00a0événement<\/span><\/h3><\/summary><p class="note">Expositions, saisons et autres événements de plus d&#39;une semaine, en cours ce week-end\.<\/p>.*Exposition Gauguin/s);
    // Each event once for search engines.
    expect(html.match(/"@type":"Event"/g)).toHaveLength(6);
  });

  it("does the same on the events page, over its two weeks", () => {
    const graffiti = row("Réunion Graffiti", "2026-10-31T10:00", "du samedi 31/10 à 10:00 au dimanche 01/11 à 18:00", { commune: "Saint-Pierre" });
    const expo = row("Exposition Gauguin", "2026-10-15", "du jeudi 15/10 au dimanche 15/11", { commune: "Saint-Denis" });
    const html = agendaPage("https://rundata.re", data([...ROWS, graffiti, expo]), TUESDAY);
    const days = [...html.matchAll(/<h3>([^<]*(?:<span class="jm">[^<]*<\/span>)?)[^<]*<span class="note">([^<]*)<\/span><\/h3>/g)].map((m) => [m[1].replace('<span class="jm">', "").replace("</span>", ""), m[2].replace(/^· /, "")]);
    expect(days).toContainEqual(["Samedi 31 octobre", "3\u00a0événements, et 1 sur plusieurs semaines"]);
    expect(days).toContainEqual(["Dimanche 1er novembre", "3\u00a0événements, et 1 sur plusieurs semaines"]);
    expect(html.match(/Réunion Graffiti<\/a>/g)).toHaveLength(2);
    expect(html.match(/Exposition Gauguin<\/a>/g)).toHaveLength(1);
    expect(html).toContain("un événement de plusieurs jours compte pour chacun de ses jours");
  });

  it("says so when the agendas have nothing for it", () => {
    expect(weekendPage("https://rundata.re", data([ROWS[5]]), TUESDAY)).toContain("Aucun événement trouvé dans les agendas lus pour ce week-end");
    expect(weekendPage("https://rundata.re", null, TUESDAY)).toContain("se charge");
  });
});

describe("the concerts", () => {
  it("are the agenda's concerts, tonight's apart", () => {
    const html = concertsPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(html).toContain("<title>Concerts à La Réunion (974) : ce soir et dans les 15 jours</title>");
    expect(html).toContain("<h1>Concerts à La Réunion</h1>");
    expect(html).toContain("dont 1 ce soir");
    expect(html).toContain("Concert de maloya");
    expect(html).not.toContain("Fête du chouchou");
    expect(html).toContain("Aujourd&#39;hui, mardi 27 octobre");
    // The Kabar of Tuesday and of Saturday: one Event a date.
    expect(html.match(/"@type":"Event"/g)).toHaveLength(3);
    expect(html).toContain(`<meta name="description" content="Concerts à La Réunion ce soir et dans les 15 jours\u00a0: date, salle, commune et lien de chaque concert, d&#39;après les salles, mairies et offices de tourisme.">`);
  });

  it("have their own line under the title, not the events page's", () => {
    const html = concertsPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(html).toContain(`<p class="hook">Ce soir et dans les deux semaines à venir : les concerts annoncés par les salles, les mairies et les offices de tourisme.</p>`);
    expect(html).not.toContain("concerts, fêtes et marchés");
    // The title says the same window, in the page's head and in its JSON-LD.
    expect(html.match(/"name":"Concerts à La Réunion \(974\) : ce soir et dans les 15 jours"/g)?.length).toBeGreaterThan(0);
    expect(html).not.toContain("ce soir et ce week-end · 974");
    // The weekend's page keeps the events page's, which says it.
    expect(weekendPage("https://rundata.re", data(ROWS), TUESDAY)).toContain(`<p class="hook">Ce week-end : concerts, fêtes et marchés, commune par commune.</p>`);
  });

  it("point to the halls' programmes when the agendas have none", () => {
    const html = concertsPage("https://rundata.re", data([ROWS[0]]), TUESDAY);
    expect(html).toContain("Aucun concert trouvé");
    expect(html).toContain(`href="https://kabardock.com/"`);
  });

  it("names its source under each event without the hour of the read, said once per source under the list; a link to its own page", () => {
    const PORT = "site de la commune du Port (©\u00a0www.ville-port.re)";
    const port = (titre: string, date: string, quand: string) =>
      row(titre, date, quand, { commune: "Le Port", publie_par: "Ville du Port", lu_le: "mardi 27/10 à 08:00", source: `${PORT}, lu le mardi 27/10 à 08:00`, source_due: `${PORT}, lu le mardi 27/10 à 08:00` });
    const html = agendaPage("https://rundata.re", data([
      row("Fête des lettres", "2026-10-30T18:00", "vendredi 30/10 à 18:00", { commune: "Le Tampon", publie_par: "Ville du Tampon", lu_le: "mardi 27/10 à 08:00", source: "site de la commune du Tampon, lu le mardi 27/10 à 08:00", lien: "https://letampon.fr/" }),
      row("Semaine créole", "2026-10-30", "vendredi 30/10", { commune: "Petite-Île", publie_par: "Ville de Petite-Île", lu_le: "mardi 27/10 à 08:00", source: "site de la commune de Petite-Île, lu le mardi 27/10 à 08:00", lien: "https://www.petite-ile.re/actualites/agenda/semaine-creole" }),
      row("Kabar", "2026-10-30T20:00", "vendredi 30/10 à 20:00", { publie_par: "Kabardock", lu_le: "mardi 27/10 à 08:00" }),
      port("Fanfare", "2026-10-28T18:00", "mercredi 28/10 à 18:00"),
      port("Bal", "2026-10-31T20:00", "samedi 31/10 à 20:00"),
    ]), TUESDAY);
    const list = html.slice(html.indexOf('<div id="jours">'), html.indexOf("D'où viennent ces événements"));
    const lues = html.slice(html.indexOf("D'où viennent ces événements"), html.indexOf("</details>", html.indexOf("D'où viennent ces événements")));
    const texte = (h: string) => h.split(/<[^>]*>/).join("").replaceAll("\u00a0", " ");
    // At each row: what the terms ask beside each event, with its hour (Le Port's « © »), else who publishes it, without it.
    expect(texte(list).match(/lu le/g)).toHaveLength(2);
    expect(texte(list).match(/Source : site de la commune du Port \(© www\.ville-port\.re\), lu le mardi 27\/10 à 08:00/g)).toHaveLength(2);
    expect(texte(list)).toContain("Le Tampon · Ville du Tampon");
    expect(texte(list)).not.toContain("site de la commune du Tampon");
    // Under the list, folded: each of the others once, with its hour.
    expect(texte(lues)).toContain("3 sources");
    expect(texte(lues)).toContain("Kabardock, lu le mardi 27/10 à 08:00 ; Ville de Petite-Île, lu le mardi 27/10 à 08:00 ; Ville du Tampon, lu le mardi 27/10 à 08:00.");
    // Petite-Île's site read as the commune's public information since 20/11/2026: its event's own page, as any other
    // (its home page, in a new window, before).
    expect(html).toContain(`<a href="https://www.petite-ile.re/actualites/agenda/semaine-creole" rel="noopener">Semaine créole</a>`);
    expect(html).not.toContain(`Kabar")}" rel="noopener" target`);
    // In the weekend's tile, only what an agreement asks; the map's point keeps its source when the source places it.
    const tampon = row("Fête des lettres", "2026-10-30T18:00", "vendredi 30/10 à 18:00", { commune: "Le Tampon", lieu: "Théâtre Luc Donat", position: { lat: -21.27, lon: 55.52 }, publie_par: "Ville du Tampon", source: "site de la commune du Tampon, lu le mardi 27/10 à 08:00" });
    const bal = port("Bal", "2026-10-31T20:00", "samedi 31/10 à 20:00");
    const tile = agendaPage("https://rundata.re", { value: { ...data([tampon, bal]).value, ce_week_end: [tampon, bal] }, fetchedAt: TUESDAY }, TUESDAY);
    expect(tile).toContain("Fête des lettres <span class=\"note\" style=\"color:var(--on-night-muted)\">(Le Tampon)</span>");
    expect(texte(tile)).toContain("Bal (Le Port) · Source : site de la commune du Port (© www.ville-port.re), lu le mardi 27/10 à 08:00");
    expect(tile).toContain(`data-pn="Théâtre Luc Donat" data-p2="Fête des lettres" data-p3="Source\u00a0: site de la commune du Tampon, lu le mardi 27/10 à 08:00"`);
    // The weekend's and the concerts' pages list their rows the same way.
    const we = weekendPage("https://rundata.re", data([bal, row("Kabar", "2026-10-30T20:00", "vendredi 30/10 à 20:00", { publie_par: "Kabardock", lu_le: "mardi 27/10 à 08:00" })]), TUESDAY);
    expect(texte(we)).toContain("D'où viennent ces événements, et quand ils ont été lus · 1 source");
  });

  it("fold the method and the markets under their titles, a link to them opening them", () => {
    for (const html of [agendaPage("https://rundata.re", data(ROWS), TUESDAY), weekendPage("https://rundata.re", data(ROWS), TUESDAY), concertsPage("https://rundata.re", data(ROWS), TUESDAY)]) {
      expect(html).toContain('<details class="pli"><summary><h2 id="h-couv">Ce qui est couvert</h2></summary>');
    }
    const we = weekendPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(we).toMatch(/<details class="pli"><summary><h2 id="h-marches">Marchés forains <small>· \d+\u00a0marchés sur \d\u00a0jours<\/small><\/h2><\/summary>/);
    // The weekend's summary links to them: UNFOLD_SCRIPT opens the fold that holds the title.
    expect(we).toContain('href="#h-marches"');
    expect(we).toContain('t.closest("details")');
  });

  it("say, in one card, the agendas that did not answer and those not read lately", () => {
    const d = data(ROWS);
    const notes = { ...d, value: { ...d.value, indisponible: ["CINOR", "Ville du Port"], remises: ["Ville du Port"], non_lus: ["Ville de Saint-Leu : dernière lecture le 22/10 à 10:00", "Ligue réunionnaise de volley-ball : dernière lecture sans succès (le 25/10 à 22:05)"] } };
    for (const html of [agendaPage("https://rundata.re", notes, TUESDAY), weekendPage("https://rundata.re", notes, TUESDAY), concertsPage("https://rundata.re", notes, TUESDAY)]) {
      expect(html).toContain("<li>Agendas sans lecture récente : Ville de Saint-Leu, dernière lecture le 22/10 à 10:00\u00a0; Ligue réunionnaise de volley-ball, dernière lecture sans succès (le 25/10 à 22:05). Leurs événements peuvent manquer ici.</li>");
      expect(html).toContain("<li>Sans réponse à la dernière lecture de rundata.re (le 27/10 à 10:00) : CINOR. Lecture remise à la suivante : Ville du Port. Leurs événements peuvent manquer ici.</li>");
      expect(html.match(/<h3>À savoir<\/h3>/g)).toHaveLength(1);
    }
    expect(agendaPage("https://rundata.re", data(ROWS), TUESDAY)).not.toContain("sans lecture récente");
  });

  it("put the end of an event of several days under its title on a phone, its hours beside it otherwise", async () => {
    const html = agendaPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(html).toContain(`<span class="q-none fin">jusqu&#39;au lundi 02/11</span>`);
    expect(html).toContain(`<span class="q-none">20\u00a0h</span>`);
    // The rule is in the stylesheet the page links to.
    expect(html).toContain(`<link rel="stylesheet" href="${STYLE_PATH}">`);
    const style = await site(new Request(`https://rundata.re${STYLE_PATH}`), new Cache(), () => {});
    expect(await style!.text()).toContain("@media (max-width:30rem){.rows.eau li>.fin{grid-column:1/-1}}");
  });

  it("keep a day's number with its month on one line, but on a small screen with the text enlarged", () => {
    const html = agendaPage("https://rundata.re", data(ROWS), TUESDAY);
    const titres = [...html.slice(html.indexOf('<div id="jours">')).matchAll(/<h3>(.*?)<span class="note">/g)].map((m) => m[1]);
    expect(titres.length).toBeGreaterThan(3);
    // Not by a no-break space: Chrome never cuts « novembre » with a hyphen after one, and at 320 px and 200 % it cut
    // « 10 novembre » at a letter (« novembr/e »). A span, nowrap but under 19.9 em, where the month goes whole to the next line.
    expect(titres.filter((t) => /\d\u00a0/.test(t))).toEqual([]);
    expect(titres).toContain('Mardi <span class="jm">27 octobre</span> ');
    expect(titres.every((t) => /^\p{Lu}\p{Ll}+ <span class="jm">(?:\d+|1er) \p{Ll}+<\/span>[ \u00a0]$/u.test(t))).toBe(true);
    expect(CSS).toContain(".jm{white-space:nowrap}");
    expect(CSS).toContain("code,#jours h3,h2>time{hyphens:manual;-webkit-hyphens:manual}.jm{white-space:normal}");
  });

  it("are linked from the events page", () => {
    const html = agendaPage("https://rundata.re", data(ROWS), TUESDAY);
    expect(html).toContain(`<a href="/evenements/concerts">Concerts</a>`);
    expect(html).toContain(`<a href="/evenements" aria-current="page">`);
  });
});

describe("the map of /evenements", () => {
  const layerOf = (html: string, id: string) => html.match(new RegExp(`<g class="ly ly-${id}">[\\s\\S]*?</g>`, "g"))?.join("") ?? "";
  const page = (rows: Row[], weekend: Row[] = []) => agendaPage("https://rundata.re", { value: { ...data(rows).value, ce_week_end: weekend }, fetchedAt: TUESDAY }, TUESDAY);

  it("counts tonight's, tomorrow's and the weekend's events in a round per commune, at its centre", () => {
    const html = page(ROWS, ROWS.filter((r) => inWeekend(r, weekend(TUESDAY), TUESDAY).length));
    // A map that filters: in the content, under the band, as the charter of the maps wants.
    expect(html).toContain(`<section aria-labelledby="h-carte"><h2 id="h-carte">Sur la carte</h2><figure class="card mapcard evmap">`);
    expect(html.indexOf('id="h-carte"')).toBeGreaterThan(html.indexOf('class="wrap intro"'));
    // A genre's tab goes on its own line and, alone wider than the map (« Expositions et visites » at 150 % on a 320 px
    // phone), on two: never cut at the map's edge, which content-visibility hides without widening the page.
    expect(html).toContain(".evmap .tabs label{font-size:.82rem;padding:.22rem .62rem}");
    // Tonight: the kabar of Tuesday at 19:00, not the Wednesday talk nor the fête of several days.
    expect(layerOf(html, "soir-0")).toContain(`aria-label="Saint-Paul : 1 événement, voir le détail"`);
    expect(layerOf(html, "soir-0")).not.toContain("Salazie");
    // Tomorrow: the talk at 18:00.
    expect(layerOf(html, "demain-0")).toContain(`aria-label="Saint-Paul : 1 événement, voir le détail"`);
    // The weekend: the agenda's own, Friday evening to the Toussaint.
    expect(layerOf(html, "we-0")).toContain(`aria-label="Saint-Paul : 2 événements, voir le détail"`);
    expect(layerOf(html, "we-0")).toContain(`aria-label="Salazie : 1 événement, voir le détail"`);
    expect(layerOf(html, "we-0")).toContain(`aria-label="Le Port : 1 événement, voir le détail"`);
    // A count in the night's colour; the legend draws each mark, then the nature, source and time.
    expect(layerOf(html, "we-0")).toContain('fill="#14202b"');
    expect(html).toContain('<circle r="34" fill="#14202b"/><text y="11">3</text></svg>événements de la commune<span class="sr">\u00a0</span></span>');
    expect(html).toContain('<circle r="17" fill="#56b4e9" style="paint-order:stroke"/></svg>lieu de l&#39;événement, d&#39;après l&#39;annonce<span class="sr">\u00a0</span></span>');
    expect(html).toContain('<span class="mls">Annonces des salles, des mairies et des offices de tourisme, d&#39;après les agendas lus le 27/10 à 10:00.</span>');
    // Read another day: the day too.
    const yesterday = agendaPage("https://rundata.re", { value: { ...data(ROWS).value, ce_week_end: [] }, fetchedAt: new Date(TUESDAY.getTime() - 86400_000) }, TUESDAY);
    expect(yesterday).toContain("d&#39;après les agendas lus le 26/10 à 10:00.</span>");
    // The weekend's list stays in the band.
    expect(html).toContain(`<a href="/evenements/ce-week-end" style="color:var(--on-night)">Tout le week-end →</a>`);
  });

  it("draws a point only where the source gives the venue's position, never for a commune alone", () => {
    const placed = row("Kabar", "2026-10-27T19:00", "mardi 27/10 à 19:00", { lieu: "Léspas, Saint-Paul", position: { lat: -21.01, lon: 55.27 }, genres: ["concert"] });
    const html = page([placed, row("Bal la poussière", "2026-10-27T20:00", "mardi 27/10 à 20:00", { commune: "Salazie" })]);
    const tonight = layerOf(html, "soir-0");
    expect(tonight.match(/class="mk evp"/g)).toHaveLength(1);
    expect(tonight).toContain(`<a class="mk evp" href="https://example.re/Kabar" rel="noopener" aria-label="Léspas : Kabar, voir l&#39;annonce" data-pv="annonce" data-pn="Léspas" data-p2="Kabar" tabindex="-1">`);
    expect(tonight).toContain(`aria-label="Salazie : 1 événement, voir le détail"`);
    // Several events at one venue: one point, which leads to the list.
    const two = layerOf(page([placed, { ...placed, titre: "Kabar 2", lien: "https://example.re/k2" }]), "soir-0");
    expect(two.match(/class="mk evp"/g)).toHaveLength(1);
    expect(two).toContain(`<a class="mk evp" href="#jours" aria-label="Léspas : 2 événements, voir le détail"`);
  });

  it("filters by genre, and says when a time has nothing of that genre", () => {
    const html = page(ROWS, ROWS.filter((r) => inWeekend(r, weekend(TUESDAY), TUESDAY).length));
    // The genres of the three, in the list's order, « Tous » first: not the market of Friday morning, in none of them.
    expect(html).toContain(`<div class="tabs evg" role="radiogroup" aria-label="Genre"><input type="radio" name="evg" id="evg-0" checked><label for="evg-0">Tous</label><input type="radio" name="evg" id="evg-1"><label for="evg-1">Concerts</label><input type="radio" name="evg" id="evg-2"><label for="evg-2">Fêtes et festivals</label></div>`);
    expect(layerOf(html, "we-1")).toContain(`aria-label="Saint-Paul : 1 événement, voir le détail"`);
    expect(layerOf(html, "we-1")).toContain(`aria-label="Le Port : 1 événement, voir le détail"`);
    expect(html).toContain(`<p class="note ev0 ly ly-demain-1">Rien de trouvé demain en « concerts » dans les agendas lus.</p>`);
    // Each pair shown by its two buttons.
    expect(html).toContain(`.evmap:has(#evt-demain:checked):has(#evg-1:checked) .ly-demain-1{display:block}`);
    expect(html).toContain(`.evmap:has(#evt-we:checked):has(#evg-1:checked) .ly-we-1{display:inline}`);
  });

  it("draws a point under a round beside it, never on its figure, and the points over the rounds", () => {
    // On its place when free; beside the round, on the side of its place, when under it.
    expect(beside([100, 100], [[300, 300]])).toEqual([100, 100]);
    expect(beside([310, 300], [[300, 300]])).toEqual([358, 300]);
    const [x, y] = beside([300, 300], [[300, 300], [357, 300]]);
    expect(Math.hypot(x - 300, y - 300)).toBeGreaterThanOrEqual(57);
    expect(Math.hypot(x - 357, y - 300)).toBeGreaterThanOrEqual(57);
    const placed = row("Kabar", "2026-10-27T19:00", "mardi 27/10 à 19:00", { lieu: "Léspas, Saint-Paul", position: { lat: -21.01, lon: 55.27 } });
    // Drawn after the rounds, so that a click at a point's centre opens the venue, never the round whose hit area
    // (66 units) reaches the point beside it, 57 units away (06/11/2026: 22 venues of 23).
    const html = page([placed]);
    expect(html.indexOf('class="mk evp"')).toBeGreaterThan(html.indexOf('aria-label="Saint-Paul : 1 événement, voir le détail"'));
    // Its own hit area stops at the round's figure (34 units), which stays the round's: never under its own dot (17).
    expect(pointHit([358, 300], [[300, 300]])).toBe(24);
    expect(pointHit([100, 100], [[300, 300]])).toBe(30);
    expect(pointHit([100, 100], [])).toBe(30);
    expect(pointHit([340, 300], [[300, 300]])).toBe(17);
    const hit = /<a class="mk evp"[^>]*><circle class="hit" cx="([\d.]+)" cy="([\d.]+)" r="(\d+)"/.exec(html)!;
    const round = /<a class="mk" href="#jours" aria-label="Saint-Paul : 1 événement, voir le détail"[^>]*><circle class="hit" cx="([\d.]+)" cy="([\d.]+)"/.exec(html)!;
    expect(Math.hypot(+hit[1] - +round[1], +hit[2] - +round[2]) - +hit[3]).toBeGreaterThanOrEqual(34);
  });

  it("gives its layer as data, apart from its drawing: rounds of communes, points of placed venues", () => {
    const placed = row("Kabar", "2026-10-27T19:00", "mardi 27/10 à 19:00", { lieu: "Léspas, Saint-Paul", position: { lat: -21.01, lon: 55.27 }, source: "Léspas (site lu le mardi 27/10 à 08:00)" });
    const c = couche([placed, { ...placed, titre: "Kabar 2", lien: "https://example.re/k2" }, row("Bal la poussière", "2026-10-27T20:00", "mardi 27/10 à 20:00", { commune: "Salazie" })]);
    expect(c.ronds).toEqual([{ commune: "Saint-Paul", lon: expect.any(Number), lat: expect.any(Number), nombre: 2 }, { commune: "Salazie", lon: expect.any(Number), lat: expect.any(Number), nombre: 1 }]);
    // Two events at one venue: counted, without the one's link or source.
    expect(c.points).toEqual([{ lieu: "Léspas", lon: 55.27, lat: -21.01, nombre: 2, titre: "Kabar" }]);
    expect(couche([placed]).points).toEqual([{ lieu: "Léspas", lon: 55.27, lat: -21.01, nombre: 1, titre: "Kabar", lien: "https://example.re/Kabar", source: "Léspas (site lu le mardi 27/10 à 08:00)" }]);
  });

  it("waits in a template until it nears the screen, its room kept, its buttons and its empty lines in the page", () => {
    const html = page(ROWS, ROWS.filter((r) => inWeekend(r, weekend(TUESDAY), TUESDAY).length));
    const fig = html.slice(html.indexOf('<figure class="card mapcard evmap">'), html.indexOf("</figure>", html.indexOf('<figure class="card mapcard evmap">')));
    const [open, close] = [fig.indexOf('<div class="evm"><template class="carte"><svg class="map'), fig.indexOf("</template><script>")];
    expect(open).toBeGreaterThan(0);
    // The layers wait with the map; the buttons that choose them, and the lines that say a pair has nothing, do not.
    expect(fig.slice(open, close)).toContain('<g class="ly ly-we-0">');
    expect(fig.slice(open, close)).not.toContain('<input type="radio"');
    expect(fig.indexOf('<div class="tabs evt"')).toBeLessThan(open);
    expect(fig.indexOf('<p class="note ev0 ly ly-demain-1">')).toBeGreaterThan(close);
    // Its room, the map's own shape, so that nothing moves when it comes.
    expect(html).toContain(`.evm{aspect-ratio:${W}/${H}}`);
  });

  it("opens on the first time that has events, and is left out when none has", () => {
    const later = row("Théâtre", "2026-11-07T20:00", "samedi 07/11 à 20:00");
    const html = page([row("Conférence", "2026-10-28T18:00", "mercredi 28/10 à 18:00"), later]);
    expect(html).toContain(`<input type="radio" name="evt" id="evt-demain" checked>`);
    expect(html).toContain(`<p class="note ev0 ly ly-soir-0">Rien de trouvé ce soir dans les agendas lus.</p>`);
    expect(page([later])).not.toContain("evmap");
  });
});
