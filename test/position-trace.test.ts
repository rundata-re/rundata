import { afterEach, describe, expect, it, vi } from "vitest";
import island from "../src/places/island.json" with { type: "json" };
import { Cache, MemoryStore } from "../src/cache.js";
import * as onf from "../src/providers/sentiers.js";
import * as traces from "../src/providers/traces.js";
import { buildRoute, type TraceAnswer } from "../src/web/data.js";
import { tracePage } from "../src/web/domains.js";
import { H, W } from "../src/web/map.js";
import { FERME_PART, MOTS, positionBloc, SCRIPT, STALE_MS } from "../src/web/position-trace.js";
import { estDeclare } from "../src/web/scripts-declares.js";

const [A, B, C, D] = island.bbox;
const at = (lon: number, lat: number) => [((lon - A) / (C - A)) * W, ((D - lat) / (D - B)) * H];
/** A point of the island, and a map's frame of 125 units around it. */
const ICI = { lon: 55.5, lat: -21.1 };
const [cx, cy] = at(ICI.lon, ICI.lat);
const FRAME = `${cx - 60} ${cy - 45} 125 93.75`;

type Noeud = { n: string; a: Record<string, string>; kids: Noeud[]; setAttribute(k: string, v: unknown): void; appendChild(k: Noeud): void; remove(): void };
afterEach(() => vi.useRealTimers());

/** The script on a map, its button and its lines; the phone's answers are given by hand. */
function run(avec = true) {
  const mk = (i: string) => ({ i, hidden: true, textContent: "", on: {} as Record<string, () => void>, addEventListener(t: string, f: () => void) { this.on[t] = f; } });
  const els = Object.fromEntries(["pos-bloc", "pos", "pos-msg", "pos-det", "pos-avis", "pos-ferme"].map((i) => [i, mk(i)]));
  let layer: Noeud[] = [];
  const node = (_: string, n: string): Noeud => ({ n, a: {}, kids: [], setAttribute(k, v) { this.a[k] = String(v); }, appendChild(k) { this.kids.push(k); }, remove() { layer = layer.filter((x) => x !== this); } });
  let box = FRAME, vu = () => {};
  const boxes: unknown[] = [];
  const svg = { dataset: { zoom: "1", zoomFd: "8" } as Record<string, string>, getAttribute: () => box, appendChild: (g: Noeud) => layer.push(g), dispatchEvent: (e: { type: string; detail: unknown }) => boxes.push([e.type, e.detail]) };
  const doc = { hidden: false, getElementById: (i: string) => els[i] ?? null, querySelector: () => svg, createElementNS: node, addEventListener: () => {} };
  const cleared: number[] = [], watches: { ok: (p: unknown) => void; ko: (e: unknown) => void }[] = [];
  const navigator = avec ? { geolocation: { watchPosition: (ok: never, ko: never) => watches.push({ ok, ko }), clearWatch: (n: number) => cleared.push(n) } } : {};
  const fetch = vi.fn();
  class Obs { constructor(f: () => void) { vu = f; } observe() {} }
  class Ev { constructor(public type: string, public o: { detail: unknown }) {} get detail() { return this.o.detail; } }
  new Function("document", "navigator", "MutationObserver", "CustomEvent", "fetch", SCRIPT)(doc, navigator, Obs, Ev, fetch);
  return {
    svg, watches, cleared, boxes, fetch, bloc: els["pos-bloc"], btn: els.pos, msg: els["pos-msg"], det: els["pos-det"], avis: els["pos-avis"], ferme: els["pos-ferme"],
    layer: () => layer, tap: () => els.pos.on.click(), voir: (v: string) => { box = v; vu(); },
    fix: (lon: number, lat: number, accuracy = 20) => watches.at(-1)!.ok({ coords: { longitude: lon, latitude: lat, accuracy } }),
    rate: (code: number) => watches.at(-1)!.ko({ code }),
  };
}

describe("« Ma position sur la carte »", () => {
  it("asks for nothing before the tap, follows, and stops at the second tap", () => {
    const r = run();
    expect(r.bloc.hidden).toBe(false);
    expect(r.watches).toHaveLength(0);
    r.tap();
    expect(r.watches).toHaveLength(1);
    expect([r.btn.textContent, r.msg.textContent, r.avis.hidden, r.ferme.hidden]).toEqual([MOTS.arreter, MOTS.cherche, false, false]);
    r.fix(ICI.lon, ICI.lat);
    r.fix(ICI.lon + 0.001, ICI.lat);
    expect(r.layer()).toHaveLength(1);
    const [cercle, halo, point] = r.layer()[0].kids;
    expect(+cercle.a.cx).toBeCloseTo(at(ICI.lon + 0.001, ICI.lat)[0], 6);
    expect(point.a.d).toBe(halo.a.d);
    expect(r.msg.hidden).toBe(true);
    expect(r.det.textContent).toMatch(/^Position reçue à \d\d:\d\d, à 20\u00a0m près selon votre appareil\.$/);
    r.tap();
    expect(r.cleared).toEqual([1]);
    expect(r.layer()).toHaveLength(0);
    expect([r.btn.textContent, r.det.hidden, r.avis.hidden, r.ferme.hidden]).toEqual([MOTS.voir, true, true, true]);
    // An answer that comes after the stop draws nothing.
    r.fix(ICI.lon, ICI.lat);
    expect(r.layer()).toHaveLength(0);
  });

  it("draws the accuracy at the map's scale, the same metres across and down", () => {
    const r = run();
    r.tap();
    r.fix(ICI.lon, ICI.lat, 300);
    const c = r.layer()[0].kids[0].a;
    const m = Math.PI / 180;
    expect((+c.rx / W) * (C - A) * 111320 * Math.cos(ICI.lat * m)).toBeCloseTo(300, 3);
    expect((+c.ry / H) * (D - B) * 111320).toBeCloseTo(300, 3);
  });

  it("never sends the position nor moves the map towards it", () => {
    const r = run();
    r.tap();
    const before = [...r.boxes];
    // The tap allows a closer zoom, on the view as it is.
    expect(before).toEqual([["zbox", { x: cx - 60, y: cy - 45, w: 125 }]]);
    expect(r.svg.dataset.zoom).toBe("8");
    for (let i = 0; i < 5; i++) r.fix(ICI.lon + i / 100, ICI.lat);
    expect(r.boxes).toEqual(before);
    expect(r.fetch).not.toHaveBeenCalled();
    expect(SCRIPT).not.toMatch(/fetch|sendBeacon|XMLHttpRequest|localStorage|zshow|geopf/);
    r.tap();
    expect(r.svg.dataset.zoom).toBe("1");
  });

  it("says a refusal, a position not found, one out of the island, out of the map and out of the view", () => {
    const sans = run(false);
    sans.tap();
    expect(sans.msg.textContent).toBe(MOTS.sans);
    const r = run();
    r.tap();
    r.rate(3);
    expect([r.msg.textContent, r.btn.textContent]).toEqual([MOTS.perdue, MOTS.arreter]);
    r.fix(ICI.lon, ICI.lat);
    r.rate(3);
    expect(r.msg.hidden).toBe(true);
    r.voir(`${cx + 20} ${cy} 10 7.5`);
    expect(r.msg.textContent).toBe(MOTS.cache);
    r.voir(FRAME);
    expect(r.msg.hidden).toBe(true);
    r.fix(55.75, -21.35);
    expect(r.msg.textContent).toBe(MOTS.dehors);
    r.fix(ICI.lon, ICI.lat, 2400);
    expect([r.msg.textContent, r.layer()[0].kids[2].a.d]).toEqual([MOTS.vague, ""]);
    r.fix(2.35, 48.85);
    expect([r.msg.textContent, r.btn.textContent, r.cleared, r.layer().length]).toEqual([MOTS.ailleurs, MOTS.voir, [1], 0]);
    r.tap();
    r.rate(1);
    expect([r.msg.textContent, r.btn.textContent]).toEqual([MOTS.refus, MOTS.voir]);
  });

  it("says a dot no longer renewed as the last one received", () => {
    vi.useFakeTimers();
    const r = run();
    r.tap();
    r.fix(ICI.lon, ICI.lat);
    vi.advanceTimersByTime(STALE_MS + 16_000);
    expect(r.layer()[0].a.class).toBe("pos vieux");
    expect(r.det.textContent).toMatch(/^Dernière position reçue à /);
    r.fix(ICI.lon, ICI.lat);
    expect(r.layer()[0].a.class).toBe("pos");
  });

  it("never says whether one is on the trail, nor invites onto a closed one", () => {
    const dits = Object.values(MOTS).join(" ");
    expect(dits.match(/sur le sentier/g)).toHaveLength(1);
    expect(dits).toContain("le point ne dit pas si vous êtes sur le sentier");
    expect(dits).not.toMatch(/hors du sentier/);
    expect([positionBloc(1, false), positionBloc(FERME_PART, false), positionBloc(0, true)]).toEqual(["", "", ""]);
    expect(positionBloc(0.89, false)).toContain("En rouge sur la carte\u00a0: fermé.");
    expect(positionBloc(0, false)).not.toContain("En rouge sur la carte\u00a0: fermé.");
    expect(estDeclare(SCRIPT)).toBe(true);
  });

  it("is under the map of a trail's and of a hike's page", () => {
    const d = { nom: "X", slug: "x", km: 1, etat: "Ouvert", ferme: false, boucle: false, troncons: [], profil: [], randonnees: [], fermes: [], inconnus: [], sources: [], lignes: [{ etat: "ouvert", points: [[55.5, -21.1], [55.51, -21.11]] }] };
    for (const genre of ["sentier", "randonnee"] as const) {
      const page = (etat: string) => tracePage("https://rundata.re", genre, "x", "X", { value: { ...d, genre, lignes: [{ ...d.lignes[0], etat }], ...(etat === "ferme" && { part_fermee: 1 }) } as unknown as TraceAnswer, fetchedAt: new Date(), stale: false });
      const h = page("ouvert");
      expect(h.indexOf('id="pos-bloc"')).toBeGreaterThan(h.indexOf('class="tabs fonds"'));
      expect(page("ferme")).not.toContain('id="pos-bloc"');
    }
  });

  // The copy kept before a release is served once after it, without the part closed.
  it("is not on a copy that says closed without its part closed", () => {
    const d = { nom: "X", slug: "x", km: 1, etat: "", boucle: false, troncons: [], profil: [], randonnees: [], fermes: [], inconnus: [], sources: [], lignes: [{ etat: "", points: [[55.5, -21.1], [55.51, -21.11]] }] };
    for (const genre of ["sentier", "randonnee"] as const) {
      const page = (ferme: boolean) => tracePage("https://rundata.re", genre, "x", "X", { value: { ...d, genre, ferme } as unknown as TraceAnswer, fetchedAt: new Date(), stale: false });
      expect(page(true), genre).not.toContain('id="pos-bloc"');
      expect(page(false), genre).toContain('id="pos-bloc"');
    }
  });

  // A hike's whole trace is one line without a state, its closed stretches drawn over it (data.ts buildRoute).
  it("is not on a hike closed on its whole length, and stays on one closed on a part, the closure said under the button", async () => {
    const now = new Date("2026-10-30T04:00:00Z");
    const page = async (slug: string, ferme: (nom: string, i: number) => boolean) => {
      vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
      const r = traces.RANDONNEES.find((x) => x.slug === slug)!;
      const store = new MemoryStore();
      await store.put(onf.KEY, { value: { sentiers: r.sentiers_onf.map((nom, i) => ({ nom, statut: ferme(nom, i) ? "fermé" : "ouvert", longueur_km: 1, points: [] })), routes: [] }, fetchedAt: now.getTime() });
      const d = await buildRoute(new Cache(store, () => now.getTime()), r, now).finally(() => vi.unstubAllGlobals());
      expect(d.lignes[0].etat).not.toBe("ferme");
      return { d, h: tracePage("https://rundata.re", "randonnee", r.slug, r.nom, { value: d, fetchedAt: now, stale: false }, now) };
    };
    for (const slug of ["bassin-des-hirondelles", "sentier-de-l-ecole-normale", "sentier-de-takamaka"]) {
      const { d, h } = await page(slug, () => true);
      expect(d.part_fermee, slug).toBe(1);
      expect(h, slug).not.toContain('id="pos-bloc"');
    }
    const trou = await page("sentier-du-trou-de-fer", () => true);
    expect(trou.d.part_fermee).toBeCloseTo(0.795, 2);
    expect(trou.h).toContain('id="pos-bloc"');
    expect(trou.h).toMatch(/id="pos">[^<]*<\/button>\s*<p class="note" id="pos-ferme" hidden><b>En rouge sur la carte\u00a0: fermé\./);
    const ouvert = await page("sentier-de-takamaka", () => false);
    expect(ouvert.d.part_fermee).toBeUndefined();
    expect(ouvert.h).toContain('id="pos-bloc"');
    expect(ouvert.h).not.toContain('id="pos-ferme"');
  });

  // Said closed without its part closed (data.ts buildRoute), a page would lose its button for good.
  it("finds on every hike's trace the stretch of each trail it follows", () => {
    const sans: string[] = [];
    let couples = 0;
    for (const r of traces.RANDONNEES) {
      const pieces = traces.routePieces(r);
      for (const nom of r.sentiers_onf) {
        couples++;
        if (!(traces.measure(traces.portionsOf(r, nom, pieces)).km > 0)) sans.push(`${r.slug} : ${nom}`);
      }
    }
    expect(couples).toBeGreaterThan(100);
    expect(sans).toEqual([]);
  });
});
