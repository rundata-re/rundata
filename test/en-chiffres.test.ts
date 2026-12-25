import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import * as climat from "../src/providers/climat.js";
import * as meteofrance from "../src/providers/meteofrance.js";
import type { MeteoAnswer, PlaceData } from "../src/web/data.js";
import {
  archiveOf, type Chiffres, chiffresDe, chiffresScript, CSS_CHIFFRES, chiffresScriptPath, DEFAUT, dessine, dit, enChiffres, FIGURES, KEY, LARGEUR, leadOf, type Reglages,
} from "../src/web/en-chiffres.js";
import { placePage } from "../src/web/lieu-page.js";
import { historiqueMeteo } from "../src/tools/historique.js";
import { heuresPluvio } from "../src/web/pluie-cumuls.js";
import { CSS } from "../src/web/style.js";
import { pageOf } from "../src/web/places.js";
import { site } from "../src/web/site.js";
import { bases } from "./contexte.js";
const donnerClimat = (d?: climat.ClimatDb, horaire?: climat.ClimatDb) => bases({ climat: d, climatHoraire: horaire });

// The hourly package of 25/10/2026, read at 12:57 Réunion time (its newest hour ends at 12:00), and the archive's days
// up to 23/10 (scripts/build-climat.py), as in test/station.test.ts.
const NOW = new Date("2026-10-25T08:57:00Z");
const HOURLY = meteofrance.parseHourly(readFileSync(new URL("./fixtures/meteofrance_horaire.csv", import.meta.url), "utf8"), NOW.getTime());
const PIERREFONDS = "97416463";
let db: DatabaseSync;
beforeAll(() => {
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./fixtures/historique/climat.sql", import.meta.url), "utf8"));
});
afterEach(() => donnerClimat(undefined));
const plug = () => donnerClimat({ all: async <T>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...(p as (string | number)[])) as T[] });

// Entre-Deux (382 m): no station of its own, Pierrefonds the nearest with a temperature each hour (the review's case).
const entreDeux = pageOf("entre-deux")!;
const LIEU = { nom: entreDeux.nom, lon: entreDeux.place.lon, lat: entreDeux.place.lat, altitude_m: entreDeux.place.altitude_m, commune: "Entre-Deux" };
const MESURE = { station: "Saint-Pierre Pierrefonds (aéroport)", source: "meteofrance", altitude_m: 21, heure_mesure: "25/10/2026 12:54", age_min: 3, mesures: { temperature: "27,1 °C" }, avertissements: [], distance_km: 9.2, pertinence: "moyenne" };
const AMATEUR = { station: "Bras de Pontho", source: "meteor_oi", altitude_m: 520, heure_mesure: "25/10/2026 12:50", age_min: 7, mesures: { temperature: "22,4 °C" }, avertissements: [], distance_km: 3.1, amateur: true };
const meteo = (stations = [MESURE, AMATEUR]): MeteoAnswer => ({ resume: "", stations, sources: [] });
const VEILLE = { jour: "2026-10-24", complet: true, stations: { [PIERREFONDS]: { rr: 0.4, tn: 21, tx: 29.4 } } };

async function figures(o: Partial<Parameters<typeof chiffresDe>[0]> = {}): Promise<Chiffres> {
  plug();
  const ids = ["97416463", "97422440", "97424410", "97412356", "97412384"];
  return chiffresDe({ place: LIEU, meteo: meteo(), hourly: HOURLY, observations: [], lu: NOW, veille: VEILLE, archive: await archiveOf(new Cache(), ids, NOW), now: NOW, ...o })!;
}
const D = (c: Chiffres) => ({ ...c, mois: ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"], vent: ["du nord", "du nord-est", "d'est", "du sud-est", "du sud", "du sud-ouest", "d'ouest", "du nord-ouest"], figures: FIGURES });
const draw = (c: Chiffres, r: Partial<Reglages> = {}, w = LARGEUR) => dessine(D(c), { ...DEFAUT, ...r }, w);
/** The text of some HTML, as a reader sees it (the markup is ours: tags only, no comment nor script). */
const text = (html: string) => html.split("<").map((p, i) => (i ? p.slice(p.indexOf(">") + 1) : p)).join(" ").replace(/[ \t\n]+/g, " ").trim();

describe("« <Lieu> en chiffres » (the user, 10/11/2026: « oui, supprime les variantes 6h et ajoute 30j »)", () => {
  it("offers the nearest stations with a temperature each hour, the one the page names first by default", async () => {
    const c = await figures();
    expect(c.defaut).toBe(PIERREFONDS);
    expect(c.stations[0].nom).toBe("Saint-Pierre Pierrefonds, aéroport");
    expect(c.stations.filter((s) => !s.am).every((s) => s.h!.t.some((t) => t != null))).toBe(true);
    // Its hours oldest first, the newest ending at 12:00 (08:00Z); its last 30 days up to the archive's last, 23/10.
    const p = c.stations[0];
    expect(p.h!.t).toHaveLength(24);
    expect(p.h!.t.at(-1)).toBe(HOURLY.mesures![PIERREFONDS].t[0]);
    expect(p.j!.au).toBe("2026-10-23");
    expect(p.j!.tx).toHaveLength(31);
    // Yesterday is not in the archive yet: from the hours kept that night, said provisional.
    expect(p.hier).toEqual({ j: "2026-10-24", tn: 21, tx: 29.4, rr: 0.4, prov: true });
    // The amateur station of the page's answer: its last temperature only.
    expect(c.stations.find((s) => s.am)).toMatchObject({ nom: "Bras de Pontho", now: { t: 22.4 }, alt: 520 });
  });

  it("gives yesterday's strongest gust from the archive, the very value historique_meteo gives for that day", async () => {
    // At noon on 24/10, the archive has 23/10: the day's gust of Météo-France, not the hourly readings' strongest.
    const at = new Date("2026-10-24T08:57:00Z");
    const p = (await figures({ now: at, veille: undefined })).stations[0];
    expect(p.hier).toMatchObject({ j: "2026-10-23", prov: false });
    expect(p.hier!.raf).toBeGreaterThan(0);
    const tool = JSON.parse((await historiqueMeteo(new Cache(), "Saint-Pierre", { du: "2026-10-23", detail: "jour" }, at)).content[0].text);
    expect(tool.stations[0].station).toBe("Saint-Pierre Pierrefonds (aéroport)");
    expect(tool.jours[0].rafale_max_kmh).toBe(p.hier!.raf);
    expect(draw(await figures({ now: at, veille: undefined })).chips).toContain(`rafale la plus forte ${p.hier!.raf}\u00a0km/h`);
    // Provisional, from the hours: no gust said for the day.
    expect((await figures()).stations[0].hier!.raf).toBeUndefined();
  });

  it("says when the station is far or at another altitude, never « plus frais » nor « plus chaud »", async () => {
    const c = await figures();
    expect(c.stations[0].lead).toMatch(/^Pas de mesure de température à Entre-Deux\. Mesuré à 12:00 à Saint-Pierre Pierrefonds, aéroport \(21\u00a0m\), à [\d,]+\u00a0km et 3\d\d\u00a0m plus bas\u00a0: la température peut être différente à Entre-Deux\.$/);
    // Salazie: its own station measures only the rain (the review: « Pas de station à Salazie » would be false).
    expect(leadOf({ nom: "Bellevue Bras-Panon", alt: 480, d: 8.5, at: "2026-11-09T20:24:00Z" }, { nom: "Salazie", alt: 417, pluieSeule: "Salazie-Village" }))
      .toBe("La station de Salazie-Village ne mesure que la pluie. Température mesurée à 00:24 à Bellevue Bras-Panon (480\u00a0m), à 8,5\u00a0km\u00a0: elle peut être différente à Salazie.");
    // Near and at about its altitude: where and when, nothing more.
    expect(leadOf({ nom: "Saint-Leu", alt: 79, d: 2.5, at: "2026-11-09T13:00:00Z" }, { nom: "Saint-Leu", alt: 3 }))
      .toBe("Mesuré à 17:00 par la station Météo-France de Saint-Leu (79\u00a0m), à 2,5\u00a0km.");
    expect(leadOf({ nom: "Gillot", alt: 8, d: 7, at: "2026-11-09T13:00:00Z" }, { nom: "Le Tampon", alt: 10 })).toContain("différente au Tampon.");
    // The commune has its own station and the visitor chose another: nothing missing, the station's article right.
    expect(leadOf({ nom: "Le Tévelave", alt: 908, d: 9, at: "2026-11-10T06:54:00Z" }, { nom: "Saint-Leu", alt: 3, tempIci: true }))
      .toBe("Mesuré à 10:54 au Tévelave (908\u00a0m), à 9\u00a0km et 905\u00a0m plus haut\u00a0: la température peut être différente à Saint-Leu.");
    expect(leadOf({ nom: "Le Port", alt: 9, d: 2, at: "2026-11-10T06:54:00Z" }, { nom: "Le Port", alt: 5 })).toBe("Mesuré à 10:54 par la station Météo-France du Port (9\u00a0m), à 2\u00a0km.");
    for (const s of c.stations) expect(s.lead).not.toMatch(/plus (frais|chaud)/);
  });

  it("gives six figures, each with its value, its time and its station, never the place's name again nor « Voir la page »", async () => {
    const d = draw(await figures());
    const keys = [...d.chips.matchAll(/data-k="(\w+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(["h24", "hier", "pluie", "mois", "vent", "vois"]);
    const tips = [...d.chips.matchAll(/<span class="mk-tip" role="tooltip">(.*?)<\/span><\/button>/g)].map((m) => m[1]);
    expect(tips).toHaveLength(6);
    for (const t of tips) {
      expect(t).not.toContain("Entre-Deux");
      expect(t).not.toContain("Voir la page");
      expect(t, t).toMatch(/station (Météo-France|amateur)/);
      expect(t, t).toMatch(/\d/);
    }
    // The last 24 hours: their lowest and highest, at their hour.
    expect(tips[0]).toMatch(/^<b>[\d,]+\u00a0°C à \d\d:\d\d le 2[45]\/10<\/b><br>station Météo-France de Saint-Pierre Pierrefonds, aéroport, 21\u00a0m<br>le plus bas\u00a0: /);
    expect(text(d.chips)).toContain("Hier, 24/10 21 → 29,4\u00a0°C provisoire, d'après les relevés horaires");
    // The rain of 7 days, its dates, and its normal said as rundata.re's computation.
    expect(tips[2]).toMatch(/^<b>[\d,]+\u00a0mm du 17\/10 au 23\/10<\/b>/);
    expect(tips[2]).toContain("calculé par rundata.re sur la normale 1991-2020 de la station");
    expect(text(d.chips)).toContain("Octobre");
    // The station near: the amateur one hidden by default.
    expect(d.chips).not.toContain("Bras de Pontho");
    expect(draw(await figures(), { am: true }).chips).toContain('Bras de Pontho\u00a0: 22,4\u00a0°C<span class="mk-am">amateur</span>');
  });

  it("draws 24 hours, 7 days or 30 days, never 6 hours, each point with its value, time and station", async () => {
    const c = await figures();
    const h = draw(c);
    expect(h.pts).toHaveLength(HOURLY.mesures![PIERREFONDS].t.filter((t) => t != null).length);
    expect(h.pts.at(-1)!.html).toMatch(/^<b>[\d,]+\u00a0°C à 12:00 le 25\/10<\/b><br>station Météo-France de Saint-Pierre Pierrefonds, aéroport, 21\u00a0m<br>pluie de l'heure [\d,]+\u00a0mm · mesure horaire$/);
    expect(h.note).toBe("Relevé de chaque heure ; en bleu, la pluie de l'heure.");
    const w = draw(c, { p: "7" });
    expect(w.pts).toHaveLength(7);
    expect(w.pts[6].html).toMatch(/^<b>23\/10\u00a0: [\d,]+\u00a0°C → [\d,]+\u00a0°C<\/b>/);
    expect(draw(c, { p: "30" }).pts).toHaveLength(30);
    const block = enChiffres(c, "Entre-Deux", "entre-deux");
    expect(block).toContain('<button type="button" data-p="30" aria-pressed="false">30 jours</button>');
    expect(block).not.toMatch(/6\u00a0h|"6"/);
    for (const p of [...h.pts, ...w.pts]) expect(p.html).not.toContain("Entre-Deux");
  });

  it("counts the month's rain from the 1st when the archive's last day is a 31, and keeps a whole month for it", async () => {
    const c = await figures();
    const s = c.stations.find((x) => x.id === c.defaut)!;
    expect(s.j!.rr).toHaveLength(31);
    // The archive up to 31/10: 10 mm the 1st, 1 mm each other day, so 40 mm from the 1st, 39 had the 1st been left out.
    const rr = [10, ...Array.from({ length: 30 }, () => 1)];
    const j = { au: "2026-10-31", tn: rr.map(() => 20), tx: rr.map(() => 28), rr };
    const d = draw({ ...c, stations: c.stations.map((x) => (x === s ? { ...x, j } : x)) });
    const mois = d.chips.slice(d.chips.indexOf('data-k="mois"') + 36);
    expect(text(mois.slice(0, mois.indexOf("</button>")))).toMatch(/^Octobre 40\u00a0mm du 1er au 31\/10/);
    expect(draw({ ...c, stations: c.stations.map((x) => (x === s ? { ...x, j } : x)) }, { p: "30" }).pts).toHaveLength(30);
  });

  it("follows the settings: °F, knots, the figures hidden, another station", async () => {
    const c = await figures();
    const f = draw(c, { ut: "f", uv: "kt", hide: ["mois"] });
    expect(f.chips).toMatch(/°F/);
    expect(f.chips).not.toMatch(/°C/);
    expect(f.chips).not.toContain('data-k="mois"');
    expect(f.chips).toMatch(/nœuds/);
    const other = c.stations.find((s) => !s.am && s.id !== PIERREFONDS)!;
    const o = draw(c, { st: other.id });
    expect(o.titre).toBe(`Température mesurée ${/^Le /.test(other.nom) ? `au ${other.nom.slice(3)}` : `à ${other.nom}`}`);
    expect(o.href).toBe(`/meteo/station/${other.id}`);
    expect(o.lead).toBe(other.lead.replace(/&/g, "&amp;"));
    // An unknown station (another place's, or gone) falls back on the default.
    expect(draw(c, { st: "00000000" }).href).toBe(`/meteo/station/${PIERREFONDS}`);
  });

  it("says the dates of its 7 days while the archive ends before yesterday, « en 7 jours » once yesterday is loaded", async () => {
    // Read at 12:57 on 25/10, the archive up to 23/10: yesterday, 24/10, is loaded at 11:45 each day (wording validated on 12/11/2026).
    const c = await figures();
    const pluie = (d: ReturnType<typeof draw>) => { const x = d.chips.slice(d.chips.indexOf('data-k="pluie"')); return x.slice(0, x.indexOf("</button>")); };
    const early = draw(c);
    expect(pluie(early)).toMatch(/<span class="mk-s">[\d,]+\u00a0mm du <span class="nw">17\/10<\/span> au <span class="nw">23\/10<\/span>/);
    expect(text(pluie(early))).not.toContain("en 7 jours");
    expect(draw(c, { p: "7" }).note).toBe("Jusqu'au 23/10\u00a0: la journée d'hier est ajoutée d'habitude vers midi. Barres\u00a0: le plus bas et le plus haut de chaque jour ; en bleu, la pluie (de 10\u00a0h à 10\u00a0h le lendemain).");
    expect(draw(c, { p: "30" }).note).toMatch(/^Jusqu'au 23\/10\u00a0: la journée d'hier est ajoutée d'habitude vers midi\. Barres/);
    expect(early.note).not.toContain("Jusqu'au");
    // Yesterday loaded: the archive's days up to 24/10, its window said as before, no note.
    const s = c.stations.find((x) => x.id === c.defaut)!;
    const add = (xs: (number | null)[], v: number) => [...xs.slice(1), v];
    const j = { au: "2026-10-24", tn: add(s.j!.tn, 21), tx: add(s.j!.tx, 29.4), rr: add(s.j!.rr, 0) };
    const loaded = { ...c, stations: c.stations.map((x) => (x === s ? { ...x, j } : x)) };
    // Read at 12:57, its last hour 12:00: the archive's 7 days to 25/10 10 h and the 2 hours after, said from their start.
    expect(text(pluie(draw(loaded)))).toMatch(/[\d,]+\u00a0mm depuis le 18\/10 à 10\u00a0h/);
    // It may go to the next line between its words, never inside its date or its hour (a 320 px phone, text at 200 %).
    expect(pluie(draw(loaded))).toContain('depuis le <span class="nw">18/10</span> <span class="nw">à 10\u00a0h</span>');
    expect(text(pluie(draw(loaded)))).not.toContain("en 7 jours");
    for (const p of ["7", "30"] as const) expect(draw(loaded, { p }).note).toMatch(/^Barres/);
    // No rain at all: « 0 mm du … au … », never « pas de pluie ».
    const dry = { ...c, stations: c.stations.map((x) => (x === s ? { ...x, h: { ...x.h!, rr: x.h!.rr.map(() => null) }, j: { ...x.j!, rr: x.j!.rr.map(() => 0) } } : x)) };
    expect(text(pluie(draw(dry)))).toContain("0\u00a0mm du 17/10 au 23/10");
  });

  it("ends its 24 hours and its 7 days at the same last measure, the 24 hours within the 7 days and equal to the widget's", async () => {
    // Le Baril, 02/12/2026 (the user: « on a pas un problème de cohérence des données affichées ?? »): 38,6 mm in 24 h
    // up to 12:00, 36,6 mm over the archive's 7 days, which stopped at 10 h; the widget's « 24 h » 25,9 mm over 22 hours.
    const c = await figures();
    const s = c.stations.find((x) => x.id === c.defaut)!;
    const pluie = (d: ReturnType<typeof draw>) => { const x = d.chips.slice(d.chips.indexOf('data-k="pluie"')); return x.slice(0, x.indexOf("</button>")); };
    const num = (x: string) => Number(x.replace(",", "."));
    // The hours: 13 mm in the two hours after the archive's last day (11 h and 12 h), 25,6 mm over the 22 before.
    const rr = Array.from({ length: 24 }, (_, k) => (k >= 22 ? 6.5 : k >= 18 ? 6.4 : 0));
    const j = { au: "2026-10-24", tn: s.j!.tn, tx: s.j!.tx, rr: [...s.j!.rr.slice(0, -7).map(() => 0), 0, 0, 0, 0, 0, 0, 25.6].slice(-s.j!.rr.length) };
    const baril = { ...c, stations: c.stations.map((x) => (x === s ? { ...x, h: { ...x.h!, rr }, j } : x)) };
    const said = text(pluie(draw(baril)));
    const [r24, r7] = [...said.matchAll(/([\d,]+)\u00a0mm/g)].map((m) => num(m[1]));
    expect(said).toContain("38,6\u00a0mm en 24\u00a0h");
    expect(r24).toBeLessThanOrEqual(r7);
    expect(r7).toBe(38.6);
    expect(pluie(draw(baril))).toContain("<b>38,6\u00a0mm du 18/10 à 10\u00a0h au 25/10 à 12:00</b>");
    // The widget's 24 hours: the same hours of the gauge, to its last one, 24 of them.
    const fin = Date.parse(s.h!.end);
    const w = heuresPluvio(rr, fin, "24", fin - 22 * 3600_000 + 20 * 60_000, fin + 20 * 60_000)!;
    expect(w[0]).toBeCloseTo(r24, 5);
    expect((w[2] - w[1]) / 3600_000).toBe(24);
    expect(w[2]).toBe(fin);
    // Its last hour exactly at 10 h: the archive's 7 days are the last 7 days, « en 7 jours ».
    const dix = { ...baril, stations: baril.stations.map((x) => (x.id === s.id ? { ...x, h: { ...x.h!, end: "2026-10-25T06:00:00Z" } } : x)) };
    expect(text(pluie(draw(dix)))).toMatch(/[\d,]+\u00a0mm en 7 jours/);
    // An hour after the archive not measured: the archive's 7 days alone, said by their dates.
    const trou = { ...baril, stations: baril.stations.map((x) => (x.id === s.id ? { ...x, h: { ...x.h!, rr: [...rr.slice(0, -1), null] } } : x)) };
    expect(text(pluie(draw(trou)))).toContain("25,6\u00a0mm du 18/10 au 24/10");
  });

  it("reads a point of the curve on a touch, not only on a move, the page still scrolling", () => {
    const script = chiffresScript();
    expect(script).toContain('plot.addEventListener("pointermove",near);plot.addEventListener("pointerdown",near);');
    expect(CSS_CHIFFRES).toMatch(/\.mx-plot\{[^}]*touch-action:pan-y/);
  });

  it("closes a figure's bubble on a touch anywhere else and on Échap", () => {
    const script = chiffresScript();
    // A touch outside the figures closes the one open; a touch on a figure is its own click.
    expect(script).toContain('document.addEventListener("pointerdown",(ev)=>{if(!(ev.target instanceof Element&&ev.target.closest("#mx .mk")))mx.querySelectorAll(".mk[aria-expanded=true]").forEach((x)=>x.setAttribute("aria-expanded","false"))});');
    // Échap closes it, and hides the one under the pointer or the focus until the pointer leaves or the focus goes.
    expect(script).toMatch(/document\.addEventListener\("keydown",\(ev\)=>\{if\(ev\.key==="Escape"\).*setAttribute\("data-x",""\);x\.setAttribute\("aria-expanded","false"\)/);
    expect(script).toContain('b.addEventListener("pointerleave",()=>b.removeAttribute("data-x"));b.addEventListener("blur",()=>b.removeAttribute("data-x"))');
    const show = CSS_CHIFFRES.indexOf(".mk:hover .mk-tip,.mk:focus-visible .mk-tip,.mk[aria-expanded=true] .mk-tip{display:block}");
    expect(show).toBeGreaterThan(0);
    expect(CSS_CHIFFRES.indexOf(".mk[data-x] .mk-tip{display:none}")).toBeGreaterThan(show);
  });

  it("graduates the curve at round steps, 5 °C or 10 °F, evenly spaced, every point between its lines", async () => {
    const c = await figures();
    const s = c.stations.find((x) => x.id === c.defaut)!;
    // 30 days from 14,2 to 36,1 °C: more than five steps of 5 (10 to 40), so steps of 10.
    const tx = s.j!.tx.map((_, i) => 26 + (i % 7)), tn = s.j!.tn.map((_, i) => 17 + (i % 5));
    const wide = { ...c, stations: c.stations.map((x) => (x === s ? { ...x, j: { ...x.j!, tx: [...tx.slice(0, -1), 36.1], tn: [...tn.slice(0, -1), 14.2] } } : x)) };
    const axis = (svg: string) => [...svg.matchAll(/<line class="gr" x1="40" x2="\d+(?:\.\d+)?" y1="([\d.]+)"[^>]*\/><text class="ax" x="34" y="[\d.]+" text-anchor="end">(−?\d+)<\/text>/g)].map((m) => [+m[1], +m[2].replace("−", "-")]);
    for (const [d, r, step] of [[c, {}, 5], [c, { p: "7" }, 5], [c, { p: "30" }, 5], [c, { ut: "f" }, 10], [c, { p: "7", ut: "f" }, 10], [wide, { p: "30" }, 10]] as const) {
      const drawn = draw(d, r as Partial<Reglages>);
      const ticks = axis(drawn.svg);
      expect(ticks.length, JSON.stringify(r)).toBeGreaterThanOrEqual(2);
      for (const [, v] of ticks) expect(v % step, `${v} ${JSON.stringify(r)}`).toBe(0);
      const values = ticks.map(([, v]) => v), ys = ticks.map(([y]) => y);
      for (let k = 1; k < ticks.length; k++) {
        expect(values[k - 1] - values[k], JSON.stringify(r)).toBe(-step);
        expect(Math.abs(ys[k - 1] - ys[k] - (ys[0] - ys[1])), JSON.stringify(r)).toBeLessThan(0.2);
      }
      for (const p of drawn.pts) expect(p.y >= Math.min(...ys) - 0.1 && p.y <= Math.max(...ys) + 0.1, `${p.y} ${JSON.stringify(r)}`).toBe(true);
    }
    expect(axis(draw(wide, { p: "30" }).svg).map(([, v]) => v)).toEqual([10, 20, 30, 40]);
  });

  it("draws the rain in a band of its own, below the temperatures, so that a bar never hides a point", async () => {
    const c = await figures();
    const s = c.stations.find((x) => x.id === c.defaut)!;
    // A wet 7 days, the coolest night on the wettest day (the 04/11 of the review).
    const rr = s.j!.rr.map((_, i) => (i % 3 ? 2 : 40));
    const tn = s.j!.tn.map((_, i) => (i % 3 ? 22 : 18));
    const wet = { ...c, stations: c.stations.map((x) => (x === s ? { ...x, j: { ...x.j!, rr, tn }, h: { ...x.h!, rr: x.h!.rr.map((_, i) => (i % 4 ? 0.2 : 6)) } } : x)) };
    for (const p of ["24", "7", "30"] as const) {
      const svg = draw(wet, { p }).svg;
      const bars = [...svg.matchAll(/<rect class="br" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map((m) => [+m[1], +m[2]]);
      expect(bars.length, p).toBeGreaterThan(0);
      for (const [y, h] of bars) {
        expect(y, p).toBeGreaterThanOrEqual(176);
        expect(y + h, p).toBeCloseTo(210, 1);
      }
      const temps = [...svg.matchAll(/<circle class="d[xn]" cx="[\d.]+" cy="([\d.]+)"/g), ...svg.matchAll(/[ML][\d.]+,([\d.]+)/g)].map((m) => +m[1]);
      expect(temps.length, p).toBeGreaterThan(0);
      for (const y of temps) expect(y, p).toBeLessThanOrEqual(160);
      expect(svg).toMatch(/^<svg class="mx-svg" viewBox="0 0 640 250"/);
      expect(svg).toContain('<text class="ax" x="34" y="197" text-anchor="end">pluie</text>');
    }
  });

  it("gives its bubbles a border in both themes, wider than a figure from 641 px, and names the units of each measure", async () => {
    expect(CSS_CHIFFRES).toMatch(/\.mk-tip,\.mx-tip\{[^}]*border:1px solid color-mix\(in srgb,var\(--on-night\) 28%,transparent\)/);
    expect(CSS_CHIFFRES).toContain("@media (min-width:641px){.mx-chips>.mk .mk-tip{right:auto;width:min(27rem,calc(200% - .4rem))}");
    const block = enChiffres(await figures(), "Entre-Deux", "entre-deux");
    const units = block.slice(block.indexOf("<legend>Unités</legend>"), block.indexOf("</fieldset>", block.indexOf("<legend>Unités</legend>")));
    expect(text(units)).toBe("Unités Température °C °F Vent km/h nœuds m/s");
    expect(units.indexOf('<p class="mx-sub">Vent</p>')).toBeLessThan(units.indexOf('value="kmh"'));
    expect(units.indexOf('<p class="mx-sub">Vent</p>')).toBeGreaterThan(units.indexOf('value="f"'));
  });

  it("puts the curve's bubble under the hour axis up to 640 px, in place of the note, in a zone of fixed height", () => {
    const script = chiffresScript();
    // At 390 px (12/11): the bubble took the whole width over the curve and hid the points around the one read.
    expect(script).toContain('nar=matchMedia("(max-width:640px)")');
    // The zone under the axis is sized once for the longest bubble of the period, for the note and the bubble alike.
    expect(script).toContain('const lg=pts.reduce((a,p)=>p.html.length>a.length?p.html:a,"")');
    expect(script).toContain('cn.style.minHeight=h+"px";tp.style.minHeight=h+"px"');
    expect(script).toContain("pts=d.pts;cur=-1;fit();");
    // While reading: the bubble at the note's place, the note hidden but keeping its room; back when the reading stops.
    expect(script).toContain('if(nar.matches){const cn=$("mx-cn");tp.style.left="";tp.style.top=Math.ceil(cn.getBoundingClientRect().top-plot.getBoundingClientRect().top)+"px";cn.style.visibility="hidden";return}');
    expect(script).toContain('const hide=()=>{$("mx-tip").hidden=true;$("mx-cn").style.visibility="";');
    expect(CSS_CHIFFRES).toContain("@media (max-width:640px){#mx-cn{margin-top:.4rem}.mx-tip{left:0;right:0;width:auto;max-width:none;transform:none;box-shadow:none;box-sizing:border-box}}");
    // Above 640 px, the bubble still follows the point, over the curve.
    expect(script).toContain('tp.style.left=Math.max(w/2,Math.min(pw-w/2,p.x*k))+"px";tp.style.top=Math.max(0,p.y*k-tp.offsetHeight-14)+"px"');
    expect(() => new Function(script)).not.toThrow();
  });

  it("serves its script at its address, kept a year, valid JavaScript", async () => {
    const res = await site(new Request(`https://rundata.re${chiffresScriptPath()}`), new Cache(new MemoryStore()), () => {});
    expect(res!.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await res!.text()).toBe(chiffresScript());
    expect(() => new Function(chiffresScript())).not.toThrow();
  });

  it("keeps the settings in the browser only, a failure of its storage keeping the defaults", async () => {
    const block = enChiffres(await figures(), "Entre-Deux", "entre-deux");
    const script = chiffresScript();
    // One file for every place, kept a year by the browser: the page carries its data and its slug only.
    expect(block).toContain(`<script src="${chiffresScriptPath()}" defer></script>`);
    expect(chiffresScriptPath()).toMatch(/^\/meteo\/chiffres-\w+\.js$/);
    expect(block).toContain(' data-s="entre-deux" data-avant-ia>');
    expect(script).toContain(`K=${JSON.stringify(KEY)}`);
    expect(script).toContain('let S={};try{S=JSON.parse(localStorage.getItem(K)||"{}")||{}}catch(x){}');
    expect(script).toMatch(/try\{const o=.*localStorage\.setItem\(K,JSON\.stringify\(o\)\)\}catch\(x\)\{\}/);
    expect(script).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
    expect(block).toContain("Vos réglages restent dans ce navigateur. Rien n'est envoyé, sans compte.");
    expect(block).toContain('<input type="checkbox" id="mx-am"> <span>Montrer aussi les stations amateur (MétéoR-OI), à la fiabilité non vérifiée</span>');
    // The panel of settings is no text of the page: inside a template, put in the page when it is first opened. On
    // 20/11/2026 its 300 words were the same on the 30 pages /meteo/<lieu>, where Google indexed none.
    expect(block).toContain('<details class="mx-reg"><summary>Réglages</summary><template id="mx-reg-t">');
    expect(block.replace(/<template\b[\s\S]*?<\/template>/g, "")).not.toMatch(/Montrer aussi les stations amateur|Vos réglages restent|Période de la courbe<\/legend>/);
    expect(script).toContain('reg.addEventListener("toggle",()=>{if(reg.open&&!$("mx-am")){reg.appendChild(regT.content.cloneNode(true));bind();all()}})');
    // Drawn before the panel is there: its fields are filled once it is.
    expect(script).toContain('if($("mx-am")){$("mx-am").checked=R.am;');
    // The drawing in the page is this module's, with nothing named inside that the build would wrap (keepNames).
    expect(script).toContain(`draw=${dessine}`);
    const built = buildSync({ entryPoints: ["src/web/en-chiffres.ts"], write: false, keepNames: true, format: "esm" }).outputFiles[0].text;
    const fn = built.slice(built.indexOf("const dessine"), built.indexOf("const LARGEUR"));
    expect(fn.match(/__name/g)).toHaveLength(1); // its own name, outside the text put in the page
  });

  it("draws the same in the page's script as on the server", async () => {
    const c = await figures();
    const out = runInNewContext(`(${dessine})(D, R, 640)`, { D: D(c), R: DEFAUT }) as ReturnType<typeof dessine>;
    expect(JSON.parse(JSON.stringify(out))).toEqual(JSON.parse(JSON.stringify(draw(c))));
  });

  it("comes after the page's band, before the measures, the question to an assistant after <main>", async () => {
    const c = await figures({ meteo: meteo([MESURE]) });
    const data: PlaceData = { meteo: { resume: "", stations: [{ ...MESURE, avertissements: [] }], sources: [] }, chiffres: c };
    const html = placePage("https://rundata.re", entreDeux, { value: data, fetchedAt: NOW, stale: false }, NOW);
    const main = html.slice(html.indexOf("<main"));
    const at = (s: string) => main.indexOf(s);
    expect(at('<section class="mx" id="mx"')).toBeGreaterThan(0);
    expect(at('<section class="mx" id="mx"')).toBeLessThan(at('id="h-now"'));
    expect(at('<div class="askbox">')).toBeGreaterThan(at("</main>"));
    expect(main).toContain("<h2 id=\"mx-t\">Entre-Deux en chiffres</h2>");
    expect(main).toContain(`<a class="mx-link" id="mx-link" href="/meteo/station/${PIERREFONDS}">Les relevés de la station de Saint-Pierre Pierrefonds, aéroport depuis `);
    // A copy built before the block: the page as before.
    const old = placePage("https://rundata.re", entreDeux, { value: { meteo: data.meteo }, fetchedAt: NOW, stale: false }, NOW);
    expect(old).not.toContain('id="mx"');
    expect(CSS).toContain(".mx-chips{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))");
  });

  it("names a station of an airport once, without two brackets", () => {
    expect(dit("Saint-Pierre Pierrefonds (aéroport)")).toBe("Saint-Pierre Pierrefonds, aéroport");
    expect(dit("Saint-Leu")).toBe("Saint-Leu");
  });
});
