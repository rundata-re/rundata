import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cleCarte, dessinsCarte, draw, type Drawn, type HomeLive, IDS, LAYOUTS, sujets, type Sujet } from "../src/web/accueil-carte.js";
import { DESSIN_REVISION } from "../src/web/accueil-dessins.js";

// The drawings of the home page's map outlive a deploy in KV (web/accueil-dessins.ts): nothing but their key and
// DESSIN_REVISION tells the code of today that it may show those of yesterday. So a drawing that changes must change one
// of the two, and a drawing must depend on nothing that its key does not hold.

// 10:30 in La Réunion.
const NOW = new Date("2026-11-10T06:30:00Z");
const cached = <T>(value: T) => ({ value, fetchedAt: new Date("2026-11-10T06:00:00Z"), stale: false }) as never;
type At = [number, number];
const station = (id: string, lon: number, lat: number, temperature?: number) => ({ id, nom: id, source: "meteofrance", lon, lat, altitude_m: 10, time: "2026-11-10T06:00:00Z", stale: false, temperature });
const TROIS = [station("97418110", 55.5281, -20.8919, 24.4), station("97424410", 55.4719, -21.1336, 15.1), station("97422440", 55.5719, -21.2061, 10.2)];
const meteo = (stations = TROIS, mer: string[] = ["Plage de Boucan-Canot"]) => cached({ stations, toutes: stations, sources: [], indisponibles: [], mer: mer.map((nom) => ({ nom, valeur: 26, jour: "2026-11-09" })) });
const volcan = (niveau_orsec = "Vigilance", eruption_en_cours = false) => cached({ etat: { niveau_orsec, eruption_en_cours }, seismes: {} });
const air = (...niveaux: [string, number][]) => cached({ communes: niveaux.map(([commune, niveau]) => ({ commune, niveau })) });
const velos = (...l: [string, number, At?][]) => cached({
  communes: l.map(([commune, velos_disponibles]) => ({ commune, velos_disponibles })),
  stations: l.map(([commune, , at]) => ({ commune, ...(at && { lon: at[0], lat: at[1] }) })),
});
/** The closed trails of Cilaos, and the closed forest roads, where given. */
const onf = (trails: At[], roads: At[] = []) => cached({
  suivis: 300,
  points: trails.map(([lon, lat], i) => ({ nom: `S${i}`, lon, lat })),
  fermes_par_commune: trails.length ? [{ commune: "Cilaos", sentiers_fermes: trails.map((_, i) => ({ sentier: `S${i}` })) }] : [],
  routes_forestieres_fermees: roads.map((_, i) => ({ route: `Route forestière (RF${i + 1})` })),
  routes_points: roads.map(([lon, lat], i) => ({ nom: `Route forestière (RF${i + 1})`, lon, lat })),
});
const agenda = (titre: string, commune?: string, heure = "T19:00") => cached({ evenements: [{ titre, date: `2026-11-10${heure}`, ...(commune && { commune }) }] });
const electricite = (renouvelable_pct: number) => cached({ production: { heure_mesure: "10/11 10:15 heure de La Réunion", total_mw: 316, renouvelable_pct } });

const ordinary: HomeLive = {
  meteo: meteo(), volcan: volcan(), air: air(["Saint-Denis", 2], ["Le Port", 2]), electricite: electricite(92),
  velos: velos(["Saint-Pierre", 12, [55.478, -21.341]], ["Saint-Louis", 6, [55.411, -21.286]]),
  sentiers: onf([[55.533, -21.06], [55.51, -21.05], [55.46, -21.12]], [[55.4206, -21.0306], [55.68, -21.2]]),
  agenda: agenda("Concert", "Le Tampon"),
};
// Fixed: a change here changes the fingerprint as a change of the drawing does.
const CASES: Record<string, HomeLive> = {
  ordinary,
  "no subject with a place but the volcano's summit, which always has one": {
    volcan: volcan(), air: air(["Saint-Denis", 2]), electricite: electricite(92), velos: velos(["Saint-Pierre", 12]), sentiers: onf([]),
    agenda: agenda("Concert"), meteo: meteo([], ["Une plage inconnue"]),
  },
  "one place a subject, an eruption, the air degraded in one commune": {
    ...ordinary, meteo: meteo([TROIS[0]]), volcan: volcan("Alerte 2-2", true), air: air(["Saint-Leu", 3], ["Le Port", 1]),
    velos: velos(["Saint-Pierre", 1, [55.478, -21.341]]), sentiers: onf([[55.533, -21.06]], [[55.68, -21.2]]),
  },
  "labels cut, on three lines, without their source": {
    ...ordinary, electricite: electricite(100), agenda: agenda("Rassemblement intercommunautaire exceptionnel", "L'Étang-Salé", ""), velos: velos(["Saint-Pierre", 123456789, [55.478, -21.341]]),
  },
  "the replacing stations": { ...ordinary, meteo: meteo([station("97411132", 55.49, -20.9, 25), station("97421220", 55.47, -21.03, 16), station("97406220", 55.63, -21.14, 17)]) },
  "places under a label, on a temperature, beside the summit": { ...ordinary, sentiers: onf([[55.25, -20.9], [55.4719, -21.1336], [55.7383, -21.2444], [55.5, -21.05]]) },
  "a crowd of trails, the last ones out of the network": {
    ...ordinary, sentiers: onf(Array.from({ length: 24 }, (_, i): At => [55.4 + (i % 6) * 0.05, -21.0 - Math.floor(i / 6) * 0.05]), [[55.45, -21.03], [55.55, -21.13], [55.5, -21.2]]),
  },
  // Saint-Pierre's beach, the nearest to the label, would leave Vélos without its track: the sea takes Saint-Denis's.
  "the sea giving way to a network": {
    meteo: meteo(TROIS, ["Plage de Saint-Pierre", "Saint-Denis"]), volcan: volcan(), air: air(["Saint-Denis", 2]), electricite: electricite(92),
    velos: velos(["Saint-Paul", 15, [55.382, -20.994]], ["Saint-Leu", 15, [55.361, -21.198]]),
  },
};
const NAMED = Object.keys(CASES).length;
// Places here and there, by a fixed sequence: the margins between tracks and places that the cases above do not meet.
let seed = 974;
const next = (from: number, to: number) => Math.round((from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from)) * 1000) / 1000;
const spots = (n: number) => Array.from({ length: n }, (): At => [next(55.3, 55.75), next(-21.3, -20.95)]);
for (let i = 1; i <= 4; i++) {
  const [a, b] = spots(2);
  CASES[`here and there, ${i}`] = { ...ordinary, sentiers: onf(spots(3), spots(2)), velos: velos(["Saint-Pierre", 12, a], ["Saint-Louis", 6, b]) };
}
const PAGES = Object.values(CASES).map((h) => ({ h, list: sujets(h, NOW), d: dessinsCarte(h, NOW)! }));
const DRAWINGS = PAGES.map((x) => x.d);
// Rounded to a thousandth of a unit: nothing anyone sees, and nothing that hangs on the machine's last decimal.
const fingerprint = (v: unknown) => createHash("sha256").update(JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : x))).digest("hex").slice(0, 16);

// One fingerprint per revision of the drawing, the last one now.
const DESSINS = ["58eaa005754d7e0c"];
const QUOI_FAIRE = `le dessin de la carte de l'accueil a changé : monte DESSIN_REVISION (src/web/accueil-dessins.ts) et ajoute cette nouvelle empreinte à la fin de DESSINS (test/accueil-dessins.test.ts), sinon les anciens dessins restent affichés jusqu'à 2 jours après la mise en ligne`;

describe("the home page map's drawings, kept across the deploys", () => {
  it("are what their revision says: one fingerprint per DESSIN_REVISION", () => {
    expect(fingerprint(DRAWINGS), QUOI_FAIRE).toBe(DESSINS.at(-1));
    expect(DESSINS, QUOI_FAIRE).toHaveLength(DESSIN_REVISION);
    expect(new Set(DESSINS).size).toBe(DESSINS.length);
  });

  it("are fingerprinted over every kind of drawing: each subject with and without a place, each thing left out", () => {
    const all = DRAWINGS.flatMap((x) => x.dessins.map((k) => k.d));
    expect(new Set(DRAWINGS.flatMap((x) => x.dessins.map((k) => JSON.parse(k.key)[0])))).toEqual(new Set(LAYOUTS.map((L) => L.name)));
    const some = (f: (d: Drawn) => boolean) => all.some(f);
    for (const id of IDS) {
      expect(some((d) => !!d.labels[id]), id).toBe(true);
      // The figure of the whole island has no place, ever; the volcano's is its summit, the temperatures' their discs.
      if (id !== "elec") expect(some((d) => !!d.places[id]?.length && !!d.leaders[id]), `${id} avec lieu`).toBe(true);
      if (id !== "volcan") expect(some((d) => !d.places[id]?.length), `${id} sans lieu`).toBe(true);
    }
    for (const id of ["velos", "sentiers", "routes", "meteo"] as const) expect(some((d) => !!d.nets[id]?.length), `${id} en réseau`).toBe(true);
    const texts = all.flatMap((d) => Object.values(d.texts));
    expect(texts.some((t) => t.t3)).toBe(true);
    expect(texts.some((t) => t.t2.endsWith("…"))).toBe(true);
    const problems = all.flatMap((d) => d.problems).join("\n");
    for (const re of [/sous une étiquette/, /hors du réseau/, /^piste /m]) expect(problems).toMatch(re);
    // The sea gives way: alone in its list, its nearest beach leaves Vélos without a track; with the other, it is not taken.
    const h = CASES["the sea giving way to a network"];
    const [list, L] = [sujets(h, NOW), LAYOUTS.find((x) => x.name === "large")!];
    const nearest = draw(L, list.map((s) => (s.one ? { ...s, pts: s.pts.slice(0, 1), one: s.one.slice(0, 1) } : s)), temps(h));
    const both = draw(L, list, temps(h));
    expect(nearest.problems).toContain("piste velos");
    expect(both.problems).not.toContain("piste velos");
    expect(both.places.mer).toEqual([list.find((s) => s.one)!.pts[1]]);
  });

  // What the code's version hid: a drawing that depends on something its key does not hold would now be shown for
  // another page.
  it("read nothing of a subject that their key does not hold", () => {
    // In the key as they are, or through the label's size (fit()).
    const held = new Set(["id", "pts", "temp", "summit", "one", "k", "src", "value", "entier"]);
    const read = new Set<string>();
    const spy = (s: Sujet) => new Proxy(s, { get: (o, p, r) => (typeof p === "string" && read.add(p), Reflect.get(o, p, r)), ownKeys: () => { throw new Error("un sujet lu en entier"); } });
    for (const { h, list } of PAGES.slice(0, NAMED)) for (const L of LAYOUTS) draw(L, list.map(spy), temps(h));
    expect([...read].sort()).toEqual([...held].sort());
  });

  it("have in their key all that they read of a subject", () => {
    for (const { h, list, d } of PAGES) {
      const keys = d.cle.split("\n").map((k) => JSON.parse(k));
      expect(keys).toEqual(LAYOUTS.map((L, i) => {
        const { labels } = d.dessins[i].d;
        const size = (s: Sujet) => [labels[s.id]![2] - labels[s.id]![0], labels[s.id]![3] - labels[s.id]![1]];
        return [L.name, temps(h), list.map((s) => [s.id, size(s), s.pts, s.one?.length ?? 0, !!s.temp, !!s.summit])];
      }));
    }
  });

  it("are the same for two pages of one key, whatever their words; the words kept with them are never shown", () => {
    for (const { h, list, d: kept } of PAGES.slice(0, NAMED)) {
      // Other words of the same widths, and everything else otherwise.
      const other = list.map((s): Sujet => ({
        ...s, value: s.value.replace(/\p{L}/gu, "x").replace(/\d/g, "8"), color: "#000", href: "/autre", lu: "autre", dit: "autre", coupe: !s.coupe, pousse: !s.pousse,
        tip: { place: "autre", value: "autre", detail: "autre" }, ...(s.one && { one: s.one.map(() => ({ place: "autre", value: "autre", detail: "autre" })) }),
      }));
      const geometry = ({ texts: _, tips: __, ...d }: Drawn) => d;
      LAYOUTS.forEach((L, i) => expect(geometry(draw(L, other, temps(h)))).toEqual(geometry(kept.dessins[i].d)));
    }
  });

  it("have a key of their own for each of these pages", () => {
    expect(new Set(Object.values(CASES).map((h) => cleCarte(h, NOW)!.cle)).size).toBe(Object.keys(CASES).length);
  });
});

/** The temperatures' discs, as the page's key holds them. */
function temps(h: HomeLive) {
  return JSON.parse(cleCarte(h, NOW)!.cle.split("\n")[0])[1];
}
