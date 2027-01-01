/**
 * A trail the ONF's map says open on a part only: a closed section of another trail drawn on it, or a section without a
 * state. Never « ouvert » all along (01/01/2027: La Nouvelle - Maison Laclos over a landslide, Trou Blanc - Grand Sable).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { avecRecouvrements, type Carte, enPartieFerme, recouvertDit, resteDit, restesDe, type Sentier, type Statut } from "../src/providers/sentiers.js";
import { RANDONNEES, sentier, type TraceOnf } from "../src/providers/traces.js";
import { boutsOf } from "../src/tools/bouts.js";
import { repereOf, routeRow, sentiersRandonnee } from "../src/tools/sentiers.js";
import { boutsSentier } from "../src/traces/bouts.js";
import { portions, recouvrements } from "../src/traces/recouvrements.js";
import { SECTEURS } from "../src/traces/secteurs.js";
import { etat as etatMarmaille } from "../src/vie/marmailles.js";
import { buildRandonnees, buildSentiers, buildTrail, trailGpx } from "../src/web/data.js";
import { closedTrails, tracePage } from "../src/web/domains.js";
import { secteurPage } from "../src/web/randonnees.js";
import { closedMarkers, sentiersPage } from "../src/web/sentiers.js";

const NOW = new Date("2027-01-01T08:00:00Z");
const plat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ").replaceAll("&#39;", "'");
const LACLOS = "La Nouvelle - Maison Laclos";
const PAR_PR = `${LACLOS} par PR`;
const TROU = "Trou Blanc - Grand Sable";
const t = (nom: string, statut: Statut, longueur_m: number, plus: Partial<Sentier> = {}): Sentier => ({ nom, statut, longueur_m, longueur_km: Math.round(longueur_m / 100) / 10, points: [[55.42, -21.07], [55.43, -21.08]], ...plus });
const carte = (...sentiers: Sentier[]): Carte => ({ sentiers, routes: [], mise_a_jour: "2026-12-30T07:55:59Z" });
/** The map of 30/12/2026 for these trails. */
const laclos = (pr: Statut = "fermé") => [t(LACLOS, "inconnu", 3735), t(LACLOS, "ouvert", 3685), t(PAR_PR, pr, 892, { cause: "Glissement de terrain." })];
const trou = [t(TROU, "hors gestion ONF", 3007), t(TROU, "ouvert", 2086)];
const points = (slug: string) => boutsSentier(slug)!.bouts.map((b) => ({ lon: b.lon, lat: b.lat, ele: 1400 }));

describe("un tronçon fermé sous un autre nom", () => {
  it("les recouvrements : au moins 50 m, dans les deux sens, avec les randonnées qui les suivent", () => {
    expect(recouvrements.every((r) => r.m >= 50 && r.par !== r.sur && r.points.length > 1)).toBe(true);
    expect(recouvrements.find((r) => r.par === PAR_PR && r.sur === LACLOS)).toMatchObject({ m: 891, suivi: ["pr25"] });
    expect(recouvrements.some((r) => r.par === LACLOS && r.sur === PAR_PR)).toBe(true);
  });

  it("rend l'autre sentier « en partie fermé », et seulement quand la carte du jour ferme ce tronçon", () => {
    const c = avecRecouvrements(carte(...laclos()));
    const siens = c.sentiers.filter((s) => s.nom === LACLOS);
    expect(siens.find((s) => s.par)).toMatchObject({ statut: "fermé", cause: "Glissement de terrain.", par: { nom: PAR_PR, m: 891 } });
    expect(enPartieFerme(siens)).toBe(true);
    expect(repereOf(c, NOW)).toMatchObject({ en_partie: [sentier("la-nouvelle-maison-laclos")!.slug] });
    expect(avecRecouvrements(carte(...laclos("ouvert"))).sentiers.some((s) => s.par)).toBe(false);
    // No open section, only the other's closed one: in part still, never closed all along.
    expect(enPartieFerme([{ statut: "inconnu" }, { statut: "fermé", par: {} }])).toBe(true);
    expect(enPartieFerme([{ statut: "fermé" }, { statut: "hors gestion ONF" }])).toBe(false);
  });

  it("un sentier fermé sur un seul de ses tronçons ne ferme l'autre que par ce tronçon-là", () => {
    const grand = (s1: Statut, s2: Statut) => avecRecouvrements(carte(t("Sentier du Grand Bord", "ouvert", 8020), t(PAR_PR, s1, 892), t(PAR_PR, s2, 400), ...laclos().slice(0, 2))).sentiers.some((s) => s.par);
    expect(grand("fermé", "ouvert")).toBe(true);
    expect(grand("ouvert", "fermé")).toBe(false);
  });

  it("la phrase, avec ou sans cause et précision, sans double point", () => {
    const par = { nom: "X", m: 521 };
    expect(plat(recouvertDit({ par }))).toBe("L'ONF donne fermé « X », dessiné sur 520 m de ce sentier.");
    expect(plat(recouvertDit({ par, cause: "Travaux.", info: "Fermé jusqu'au 26 mars 2027 inclus" }))).toBe("L'ONF donne fermé « X », dessiné sur 520 m de ce sentier : Travaux. Fermé jusqu'au 26 mars 2027 inclus.");
  });

  it("coupe la randonnée qui suit ce passage (PR25), pas celles qui prennent le côté ouvert (GR R1, GR R2)", () => {
    const c = avecRecouvrements(carte(...laclos()));
    const row = (slug: string) => routeRow(RANDONNEES.find((r) => r.slug === slug)!, c, NOW);
    expect(row("pr25").etat).toMatch(/^1 tronçon fermé : La Nouvelle - Maison Laclos par PR/);
    expect(row("pr25").etat).not.toContain("hors de cet itinéraire");
    for (const s of ["gr-r1", "gr-r2"]) expect(row(s).etat).toContain("La Nouvelle - Maison Laclos, en partie fermé, hors de cet itinéraire");
    expect(row("gr-r3").etat).not.toContain("fermé");
  });
});

describe("une partie sans état", () => {
  it("ne compte que ce qu'aucun tronçon ouvert ni fermé ne couvre, à partir de 50 m", () => {
    expect(restesDe(trou)[TROU]).toEqual({ hors: 3000, inconnu: 0 });
    // The second drawing of La Nouvelle lies on the open section, and on the closed one where the landslide is.
    expect(restesDe(laclos())).toEqual({});
    // That stretch is no longer closed nor open on the map: it has no state.
    expect(restesDe([...laclos().slice(0, 2), t(PAR_PR, "inconnu", 892)])[LACLOS]).toEqual({ hors: 0, inconnu: 870 });
    // Open all along, or open nowhere: nothing to add.
    expect(restesDe([t(TROU, "ouvert", 3007), t(TROU, "ouvert", 2086)])).toEqual({});
    expect(restesDe([t(TROU, "hors gestion ONF", 3007)])).toEqual({});
  });

  it("un tronçon redessiné par l'ONF compte en entier", () => {
    expect(restesDe([t(TROU, "hors gestion ONF", 2500), trou[1]])[TROU]).toEqual({ hors: 2500, inconnu: 0 });
  });

  it("chaque morceau du paquet renvoie à un tronçon", () => {
    for (const [nom, p] of Object.entries(portions)) expect(p.p.every(([, ...i]) => i.every((x) => x < p.t.length)), nom).toBe(true);
  });

  it("« hors gestion ONF » seulement quand l'ONF l'écrit", () => {
    expect(plat(resteDit({ hors: 3000, inconnu: 0 }))).toBe("une partie de ce sentier est ouverte. Le reste, 3 km, est hors gestion ONF : état non connu, ni ouvert ni fermé ici. Se renseigner auprès de la commune ou du Parc national.");
    expect(plat(resteDit({ hors: 0, inconnu: 870 }))).toBe("une partie de ce sentier est ouverte. Pour le reste, 0,9 km, l'ONF ne donne pas d'état : ni ouvert ni fermé ici. Se renseigner auprès de l'ONF.");
  });

  it("une promenade marmailles qui le suit n'est pas dite ouverte", () => {
    const m = { sentiers_onf: [TROU], part_onf: 1 } as never;
    expect(etatMarmaille(m, trou, restesDe(trou))).toMatchObject({ etat: "en partie suivi par l'ONF", texte: expect.stringContaining("Ouvert en partie, le reste sans état connu") });
    expect(etatMarmaille(m, trou).etat).toBe("ouvert sur les sentiers de l'ONF");
  });
});

describe("la fiche, le GPX, les listes et l'outil", () => {
  let cache: Cache;
  const poser = async (slug: string, sentiers: Sentier[], statuts: Statut[]) => {
    cache = new Cache(new MemoryStore());
    await cache.get("onf:sentiers", 3600, async () => carte(...sentiers));
    await cache.get(`onf:trace:${slug}`, 3600, async () => ({ nom: sentier(slug)!.nom, troncons: statuts.map((statut) => ({ statut, points: points(slug) })) }) as unknown as TraceOnf);
  };
  const fiche = async (slug: string) => {
    const s = sentier(slug)!;
    const d = await buildTrail(cache, s, NOW);
    return { d, h: plat(tracePage("https://rundata.re", "sentier", slug, s.nom, { value: d, fetchedAt: NOW, stale: false }, NOW)), g: plat(await trailGpx(cache, "https://rundata.re", s, NOW)) };
  };
  const outil = async (q: string) => JSON.parse((await sentiersRandonnee(cache, q, NOW)).content[0].text);
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 }))); });

  it("la liste de /sentiers dit le même état, les mêmes randonnées coupées et le même nombre que les fiches et l'outil", async () => {
    const DFCI = "Piste DFCI de la Glacière";
    const ECOLE = "Sentier de l'École Normale";
    const sections = [...laclos(), t(DFCI, "fermé", 1800, { cause: "Travaux." }), t(DFCI, "ouvert", 2400), t(ECOLE, "fermé", 4200), t(ECOLE, "ouvert", 600)];
    await poser("la-nouvelle-maison-laclos", sections, ["inconnu", "ouvert"]);
    const d = await buildSentiers(cache, NOW);
    const rows = new Map(d.fermes_par_commune.flatMap((c) => c.sentiers_fermes).map((x) => [x.sentier, x]));
    // The hikes the list says cut are those whose own page says a section closed, and no other.
    const c = avecRecouvrements(carte(...sections));
    const coupe = (slug: string) => [...rows.values()].some((x) => x.randonnees!.some((r) => r.slug === slug));
    for (const slug of ["gr-r1", "gr-r2", "pr25"]) expect(coupe(slug), slug).toBe(/tronçons? fermé/.test(routeRow(RANDONNEES.find((r) => r.slug === slug)!, c, NOW).etat));
    expect(rows.get(LACLOS)).toMatchObject({ ferme_en_partie: true, longueur_fermee_km: 0.9, randonnees: [{ slug: "pr25" }] });
    expect(rows.get(DFCI)).toMatchObject({ ferme_en_partie: true, longueur_km: sentier("piste-dfci-de-la-glaciere")!.km, longueur_fermee_km: 1.8 });
    expect(rows.get(PAR_PR)).not.toHaveProperty("ferme_en_partie");

    const h = plat(sentiersPage("https://rundata.re", { value: d, fetchedAt: NOW, stale: false }, NOW));
    const ligne = (id: string) => h.slice(h.indexOf(`id="t-${id}"`), h.indexOf("</li>", h.indexOf(`id="t-${id}"`)));
    expect(ligne("la-nouvelle-maison-laclos")).toContain('<span class="q-mauvaise">en partie fermé</span>');
    expect(ligne("la-nouvelle-maison-laclos")).not.toContain("gr-r1");
    expect(ligne("piste-dfci-de-la-glaciere")).toContain('<span class="q-mauvaise">en partie fermé</span>');
    // Without a cause, never « fermé » beside « en partie fermé ».
    expect(ligne("sentier-de-l-ecole-normale")).toContain('<span class="q-mauvaise">en partie fermé</span>');
    expect(ligne("sentier-de-l-ecole-normale")).not.toMatch(/<small>[^<]*fermé/);
    expect(ligne("la-nouvelle-maison-laclos-par-pr")).toContain('<span class="q-mauvaise">fermé</span>');
    expect(closedMarkers(d).map((m) => m.say)).toEqual(["sentier fermé", "sentier en partie fermé", "sentier en partie fermé"]);

    // The sector's page too, in its list of closed trails.
    const mafate = plat(secteurPage("https://rundata.re", SECTEURS.find((s) => s.slug === "mafate")!, { value: await buildRandonnees(cache, NOW), fetchedAt: NOW, stale: false }, null, NOW));
    expect(mafate).toContain(">La Nouvelle - Maison Laclos</a> (en partie) : ");
    expect(mafate).not.toContain("par PR</a> (en partie)");

    // Counted once each, the one closed under another's name too.
    expect(closedTrails(d)).toBe(rows.size);
    expect(h).toContain('<span class="big">4</span><p>sentiers fermés, dont 3 en partie, sur');
    expect((await buildRandonnees(cache, NOW)).fermes).toBe(4);
    expect(d.resume).toMatch(/^4 sentiers fermés \(dont 3 en partie\) sur/);
  });

  it("La Nouvelle - Maison Laclos : en partie fermé partout, la fermeture dite, aucun retour à pied", async () => {
    const slug = "la-nouvelle-maison-laclos";
    await poser(slug, laclos(), ["inconnu", "ouvert"]);
    const { d, h, g } = await fiche(slug);
    const dit = "L'ONF donne fermé « La Nouvelle - Maison Laclos par PR », dessiné sur 890 m de ce sentier : Glissement de terrain.";
    expect(d.ferme).toBe(true);
    expect(d.etat).toMatch(/^En partie fermé/);
    expect(new Set(d.lignes.map((l) => l.etat))).toEqual(new Set(["ouvert", "ferme"]));
    expect(h).toMatch(/Ce sentier fermé coupe : <a [^>]*>PR25<\/a>\./);
    expect(h).toMatch(/Ce sentier fait partie de : <a [^>]*>GR R1<\/a>, <a [^>]*>GR R2<\/a>\./);
    expect(h).toContain(`Sur la carte de l'ONF du 30/12, il est en partie fermé. ${dit}`);
    expect(h).not.toMatch(/sur toute sa longueur|Un retour à pied relie|hors gestion ONF<|état non connu</);
    expect(g).toContain(`EN PARTIE FERMÉ. ${dit}`);
    expect(g).toContain("<name>FERMÉ : La Nouvelle - Maison Laclos par PR");
    const b = await outil(LACLOS);
    expect(b.sentiers_nommes.find((x: { sentier: string }) => x.sentier === LACLOS)).toMatchObject({ etat: "fermé", ferme_en_partie: true });
    expect(plat(b.resume)).toContain(dit);
    const items = (await buildRandonnees(cache, NOW)).secteurs.flatMap((z) => z.sentiers);
    expect(items.find((x) => x.nom === LACLOS)).toMatchObject({ etat: "fermé", partiel: true });
  });

  it("un passage fermé, une partie ouverte et une partie sans état : la fermeture d'abord, puis le reste sans les mètres fermés", async () => {
    const slug = "la-nouvelle-maison-laclos";
    await poser(slug, [t(LACLOS, "inconnu", 5000), ...laclos().slice(1)], ["inconnu", "ouvert"]);
    const { h } = await fiche(slug);
    expect(h).toContain("Glissement de terrain. Une partie de ce sentier est ouverte. Pour le reste, 5 km, l'ONF ne donne pas d'état : ni ouvert ni fermé ici. Se renseigner auprès de l'ONF.");
    expect(h).toContain("</i>état non connu</span>");
    expect(h).not.toContain("</i>hors gestion ONF</span>");
  });

  it("Trou Blanc - Grand Sable : ouvert en partie, le reste sans état connu", async () => {
    const slug = sentier("trou-blanc-grand-sable")!.slug;
    await poser(slug, trou, ["hors gestion ONF", "ouvert"]);
    const { h, g } = await fiche(slug);
    expect(h).toMatch(/<p class="lead">Ouvert en partie, le reste sans état connu, d'après (<a [^>]*>)?la carte de l'ONF du 30\/12/);
    expect(h).toContain("Sur la carte de l'ONF du 30/12, une partie de ce sentier est ouverte. Le reste, 3 km, est hors gestion ONF");
    expect(h).not.toContain("sur toute sa longueur");
    expect(h).toContain("</i>hors gestion ONF</span>");
    expect(g).toContain(": ouvert en partie, le reste sans état connu.");
    const b = await outil(TROU);
    expect(b.resume).toContain("Trou Blanc - Grand Sable : ouvert en partie, le reste sans état connu.");
    expect(b.sentiers_nommes[0]).toMatchObject({ etat: "ouvert", ouvert_en_partie: true, reste_sans_etat: expect.stringContaining("hors gestion ONF") });
  });

  it("aucun retour à pied par un sentier en partie sans état, ni depuis lui", () => {
    const index = { ...repereOf(carte(), NOW), hors: {}, fermes: [], en_partie: [], sans_etat: [], routes_fermees: [] };
    const avec = "roche-ancree-grand-place";
    const lignes = [points(avec).map((p): [number, number] => [p.lon, p.lat])];
    const libre = boutsOf(lignes, avec, index, () => true)!;
    expect(libre.retour).toBeDefined();
    expect(boutsOf(lignes, avec, { ...index, restes: { [avec]: {} } }, () => true)).toMatchObject({ sans_retour: "inconnu" });
    const autre = boutsSentier(avec)!.retours.flatMap((r) => [...r.par, ...r.prend]).flatMap((v) => ("slug" in v ? [v.slug] : []));
    const b = boutsOf(lignes, avec, { ...index, restes: Object.fromEntries(autre.map((s) => [s, {}])) }, () => true)!;
    expect(b.retour).toBeUndefined();
  });

  it("sans l'index de la carte, un sentier de ce genre n'est pas dit ouvert", async () => {
    await poser("trou-blanc-grand-sable", trou, ["hors gestion ONF", "ouvert"]);
    const c = cache;
    cache = new Cache(new MemoryStore());
    await cache.get("onf:trace:trou-blanc-grand-sable", 3600, async () => (await c.peek<TraceOnf>("onf:trace:trou-blanc-grand-sable"))!.value);
    expect((await fiche("trou-blanc-grand-sable")).d.etat).toMatch(/^Ouvert en partie, le reste sans état connu/);
  });
});
