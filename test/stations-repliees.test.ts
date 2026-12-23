import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { LISTE_STATIONS_JS, METEO_SCRIPT } from "../src/web/meteo-carte.js";
import { regionOf } from "../src/web/pages.js";

// The stations of /meteo folded by micro-region (pages.ts stationsList), the page's script run on a small page of
// three folds: what is opened, shown and brought into view, for a link, a commune, a sort or the nearest station.
type Li = { id: string; hidden: boolean; dataset: Record<string, string>; classList: { add(c: string): void; remove(c: string): void; contains(c: string): boolean }; offsetWidth: number; rows: Span[]; append(x: Span): void; getBoundingClientRect(): { top: number; bottom: number }; parentElement?: Ul; closest(s: string): Fold | null; scrollIntoView(): void };
type Span = { className: string; textContent: string; remove(): void };
type Ul = { children: Li[]; append(li: Li): void; prepend(li: Li): void };
type Fold = { id?: string; open: boolean; hidden: boolean; ul: Ul; querySelectorAll(s: string): Li[]; closest(s: string): Fold | null };

// On the screen, in px from the top of the button's paragraph: tools 300 high, each fold 400 below the one before, its
// title 40, each row 100. The window `ecran` high (844, a phone).
function page(hash: string, opts: { loading?: boolean; position?: { latitude: number; longitude: number } | "refus"; ecran?: number } = {}) {
  const on: Record<string, (() => void)[]> = {};
  const seen: string[] = [];
  const station = (id: string, c: string, z: number, t: string, la: number, lo: number): Li => ({
    id, hidden: false, dataset: { c, z: String(z), t, n: id, la: String(la), lo: String(lo) }, offsetWidth: 300,
    classList: (() => { const k = new Set<string>(); return { add: (c: string) => void k.add(c), remove: (c: string) => void k.delete(c), contains: (c: string) => k.has(c) }; })(),
    closest: () => null, scrollIntoView() { seen.push(this.id); },
    rows: [], append(x: Span) { this.rows.push(x); },
    getBoundingClientRect() {
      const d = this.closest("details")!;
      const bottom = 300 + folds.indexOf(d) * 400 + 40 + (d.ul.children.indexOf(this) + 1) * 100;
      return { top: bottom - 100, bottom };
    },
  });
  const fold = (r: string, rows: Li[]): Fold => {
    const ul: Ul = {
      children: rows,
      append(li) { this.children = [...this.children.filter((x) => x !== li), li]; },
      prepend(li) { this.children = [li, ...this.children.filter((x) => x !== li)]; },
    };
    const d: Fold = { id: r, open: false, hidden: false, ul, querySelectorAll: () => ul.children, closest: () => d };
    rows.forEach((li) => { li.parentElement = ul; li.closest = () => d; });
    return d;
  };
  // Rows in an order no sort gives, each sort its own, one station without a temperature in each fold sorted.
  const nord = fold("Nord", [station("st-le-brule", "Saint-Denis", 800, "21", -20.92, 55.46), station("st-gillot", "Sainte-Marie", 8, "27", -20.89, 55.53), station("st-a-ravine", "Sainte-Marie", 140, "", -20.9, 55.5)]);
  const sud = fold("Sud", [station("st-saint-pierre", "Saint-Pierre", 40, "28", -21.32, 55.48)]);
  const hauts = fold("Les Hauts", [station("st-plaine", "Le Tampon", 1550, "14", -21.21, 55.57), station("st-cilaos", "Cilaos", 1200, "", -21.13, 55.47), station("st-bebour", "Saint-Benoît", 1340, "16", -21.09, 55.6)]);
  let folds = [nord, sud, hauts];
  const lis = () => folds.flatMap((d) => d.ul.children);
  // « Comment lire cette page », folded at the bottom, outside the stations.
  const lire: Fold = { id: "lire", open: false, hidden: false, ul: { children: [], append() {}, prepend() {} }, querySelectorAll: () => [], closest: () => lire };
  const titreLire = { id: "h-lire", hidden: false, closest: () => lire, scrollIntoView() { seen.push("h-lire"); } };
  const stl = {
    querySelectorAll: (s: string) => (s === "details" ? folds : s === "ul" ? folds.map((d) => d.ul) : s === ".stvd" ? lis().flatMap((li) => li.rows) : lis()),
    contains: (el: unknown) => lis().includes(el as Li),
    prepend(d: Fold) { folds = [d, ...folds.filter((x) => x !== d)]; },
  };
  const sel = { value: "", on: [] as (() => void)[], addEventListener(_: string, g: () => void) { this.on.push(g); } };
  const buttons = ["z", "t", "n"].map((s) => ({ dataset: { s }, attrs: {} as Record<string, unknown>, on: [] as (() => void)[], setAttribute(k: string, v: unknown) { this.attrs[k] = v; }, addEventListener(_: string, g: () => void) { this.on.push(g); } }));
  const outils = { getBoundingClientRect: () => ({ top: 0, bottom: 40 }), scrollIntoView() { seen.push("stp"); } };
  const pr = { parentElement: outils, on: [] as (() => void)[], addEventListener(_: string, g: () => void) { this.on.push(g); } };
  const msg = { textContent: "" };
  const ids: Record<string, unknown> = { stl, stc: sel, stp: pr, stpm: msg, "h-lire": titreLire };
  const location = { hash };
  const geolocation = {
    getCurrentPosition(ok: (p: { coords: { latitude: number; longitude: number } }) => void, ko: () => void) {
      if (opts.position === "refus" || !opts.position) ko(); else ok({ coords: opts.position });
    },
  };
  runInNewContext(LISTE_STATIONS_JS, {
    location,
    navigator: { geolocation },
    document: {
      readyState: opts.loading ? "loading" : "complete",
      getElementById: (id: string) => ids[id] ?? lis().find((r) => r.id === id) ?? null,
      querySelectorAll: (s: string) => (s === "[data-s]" ? buttons : []),
      createElement: () => {
        const x: Span = { className: "", textContent: "", remove: () => lis().forEach((li) => { li.rows = li.rows.filter((y) => y !== x); }) };
        return x;
      },
    },
    innerHeight: opts.ecran ?? 844,
    addEventListener: (e: string, g: () => void) => (on[e] ??= []).push(g),
  });
  const fire = (e: string) => on[e]?.forEach((g) => g());
  const choose = (c: string) => { sel.value = c; sel.on.forEach((g) => g()); };
  const press = (i: number) => buttons[i].on.forEach((g) => g());
  const nearest = () => pr.on.forEach((g) => g());
  return { seen, folds: () => folds, nord, sud, hauts, lire, lis, sel, location, fire, choose, press, nearest, msg };
}

describe("stations of /meteo folded by micro-region: the page's script", () => {
  it("leaves every fold closed with nothing aimed at", () => {
    for (const hash of ["", "#carte", "#st-inconnue", "#%E0"]) {
      const p = page(hash);
      expect(p.folds().map((d) => d.open), hash).toEqual([false, false, false]);
      expect(p.seen, hash).toEqual([]);
    }
  });

  it("opens the fold of a station aimed at, and brings its row into view, at the load once the scripts have run and on a new link", () => {
    const p = page("#st-cilaos");
    expect([p.hauts.open, p.nord.open, p.seen]).toEqual([true, false, ["st-cilaos"]]);
    p.location.hash = "#st-saint-pierre";
    p.fire("hashchange");
    expect([p.sud.open, p.seen]).toEqual([true, ["st-cilaos", "st-saint-pierre"]]);
    const q = page("#st-gillot", { loading: true });
    expect(q.seen).toEqual([]);
    q.fire("DOMContentLoaded");
    expect([q.nord.open, q.seen]).toEqual([true, ["st-gillot"]]);
  });

  it("opens « Comment lire cette page » for a link to its title", () => {
    const p = page("#h-lire");
    expect([p.lire.open, p.seen]).toEqual([true, ["h-lire"]]);
  });

  it("shows only the commune chosen, its fold opened and the others hidden; every commune again for a station of another", () => {
    const p = page("");
    p.choose("Saint-Denis");
    expect(p.lis().filter((li) => !li.hidden).map((li) => li.id)).toEqual(["st-le-brule"]);
    expect(p.folds().map((d) => [d.id, d.open, d.hidden])).toEqual([["Nord", true, false], ["Sud", false, true], ["Les Hauts", false, true]]);
    p.location.hash = "#st-cilaos";
    p.fire("hashchange");
    expect(p.sel.value).toBe("");
    expect(p.lis().every((li) => !li.hidden)).toBe(true);
    expect(p.folds().every((d) => !d.hidden)).toBe(true);
    expect(p.seen).toEqual(["st-cilaos"]);
  });

  it("sorts each fold, by altitude, by temperature (a station without one last) or by name, each order its own", () => {
    const p = page("");
    const ids = () => [p.nord, p.hauts].map((d) => d.ul.children.map((li) => li.id));
    // Before any sort: the order of the page, which no sort below gives back.
    expect(ids()).toEqual([["st-le-brule", "st-gillot", "st-a-ravine"], ["st-plaine", "st-cilaos", "st-bebour"]]);
    p.press(0);
    expect(ids()).toEqual([["st-gillot", "st-a-ravine", "st-le-brule"], ["st-cilaos", "st-bebour", "st-plaine"]]);
    p.press(1);
    expect(ids()).toEqual([["st-gillot", "st-le-brule", "st-a-ravine"], ["st-bebour", "st-plaine", "st-cilaos"]]);
    p.press(2);
    expect(ids()).toEqual([["st-a-ravine", "st-gillot", "st-le-brule"], ["st-bebour", "st-cilaos", "st-plaine"]]);
    // Each fold sorted on its own: a fold of one station stays as it was.
    expect(p.sud.ul.children.map((li) => li.id)).toEqual(["st-saint-pierre"]);
  });

  it("puts the nearest station first, its fold first and open, once the button is pressed, and says how far", () => {
    // Le Brûlé, above Saint-Denis.
    const p = page("", { position: { latitude: -20.925, longitude: 55.465 } });
    expect(p.seen).toEqual([]);
    p.nearest();
    expect(p.folds()[0].id).toBe("Nord");
    expect(p.nord.open).toBe(true);
    expect(p.nord.ul.children[0].id).toBe("st-le-brule");
    // The message and the station both on the screen: the message brought into view, the station right under it.
    expect(p.seen).toEqual(["stp"]);
    expect(p.msg.textContent).toBe("La plus proche : st-le-brule, à 1 km.");
    // The station found marked as a link's target, as the message stays at the top while the page goes down.
    expect(p.lis().filter((li) => li.classList.contains("stv")).map((li) => li.id)).toEqual(["st-le-brule"]);
    const q = page("", { position: { latitude: -21.13, longitude: 55.471 } });
    q.nearest();
    expect([q.folds()[0].id, q.hauts.open]).toEqual(["Les Hauts", true]);
    expect(q.lis().filter((li) => li.classList.contains("stv")).map((li) => li.id)).toEqual(["st-cilaos"]);
    // In a fold lower down (Les Hauts, last at the start), brought first: still under the message, nothing repeated.
    expect([q.seen, q.lis().flatMap((li) => li.rows)]).toEqual([["stp"], []]);
    // Pressed again: a single station marked, the mark of an earlier search taken away.
    const w = page("", { position: { latitude: -20.925, longitude: 55.465 } });
    w.lis().find((li) => li.id === "st-gillot")!.classList.add("stv");
    w.nearest();
    expect(w.lis().filter((li) => li.classList.contains("stv")).map((li) => li.id)).toEqual(["st-le-brule"]);
  });

  it("on a screen too small for both, brings the station into view with the message said again in its row, once", () => {
    const p = page("", { position: { latitude: -21.13, longitude: 55.471 }, ecran: 500 });
    p.nearest();
    expect(p.seen).toEqual(["st-cilaos"]);
    const cilaos = p.lis().find((li) => li.id === "st-cilaos")!;
    expect(cilaos.rows.map((x) => [x.className, x.textContent])).toEqual([["stvd", p.msg.textContent]]);
    expect(p.msg.textContent).toMatch(/^La plus proche\s:\sst-cilaos, à\s\d+\skm\.$/);
    // Pressed again: the row said once, never twice.
    p.nearest();
    expect(p.lis().flatMap((li) => li.rows)).toHaveLength(1);
  });

  it("says when the position is refused, or far from the island, and opens nothing", () => {
    const p = page("", { position: "refus" });
    p.nearest();
    expect(p.msg.textContent).toMatch(/^Position non disponible/);
    expect(p.lis().some((li) => li.classList.contains("stv"))).toBe(false);
    const q = page("", { position: { latitude: 48.85, longitude: 2.35 } });
    q.nearest();
    expect(q.msg.textContent).toMatch(/loin de l'île/);
    expect(q.folds().every((d) => !d.open)).toBe(true);
  });

  it("is the start of the page's script", () => {
    expect(METEO_SCRIPT.startsWith(LISTE_STATIONS_JS)).toBe(true);
  });
});

describe("regionOf", () => {
  it.each([
    ["Saint-Denis", 30, "Nord"], ["Sainte-Suzanne", 50, "Nord"], ["Salazie", 600, "Est"], ["Sainte-Rose", 10, "Est"],
    ["Le Port", 5, "Ouest"], ["Saint-Leu", 200, "Ouest"], ["Saint-Pierre", 40, "Sud"], ["Saint-Philippe", 30, "Sud"],
    ["Cilaos", 1200, "Les Hauts"], ["Saint-Paul", 2200, "Les Hauts"], ["Le Tampon", 1000, "Les Hauts"], ["Le Tampon", 999, "Sud"],
  ])("%s à %i m : %s", (commune, z, r) => {
    expect(regionOf(commune, z)).toBe(r);
  });
});
