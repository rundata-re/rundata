import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Cache, MemoryStore } from "../src/cache.js";
import { parse, typeMagnitude, where } from "../src/providers/seismes.js";
import type { Info } from "../src/providers/actualites.js";
import { activityPosts, phaseOf } from "../src/providers/volcan.js";
import { parseBulletin } from "../src/providers/ovpf-bulletin.js";
import * as copie from "../src/providers/prefecture-copie.js";
import { A_LIRE, COURT, depthText, MONTER_COURT, magnitudeMax, quakeSummary, volcanSeismes } from "../src/tools/volcan.js";
import { noteCourte } from "../src/tools/volcan-historique.js";
import { buildVolcan } from "../src/web/data.js";
import { volcanPage } from "../src/web/volcan.js";
import { esc } from "../src/web/map.js";
import { demos, type HomeLive } from "../src/web/home.js";
import { dansLeWorker, horsWorker } from "./contexte.js";

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
// Samples of 23/10/2026 around 03:00 heure de La Réunion: no eruption, Enclos partly open, inflation since September.
const NOW = new Date("2026-10-22T23:20:00Z");
const body = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);

/** `more`: other copies, read at NOW; `old`: the copies read two days before, to be asked again. */
function cacheWith(posts = activityPosts(JSON.parse(fixture("ovpf_bluesky.json"))), more: Record<string, unknown> = {}, old: string[] = []) {
  const store = new MemoryStore();
  const t = NOW.getTime();
  for (const [k, value] of Object.entries(more)) void store.put(k, { value, fetchedAt: t });
  void store.put("seismes", { value: parse(fixture("ipgp_seismes.txt")), fetchedAt: t });
  void store.put("volcan:ovpf", { value: posts, fetchedAt: old.includes("volcan:ovpf") ? t - 2 * 86_400_000 : t });
  void store.put("volcan:pitonlive", { value: JSON.parse(fixture("pitonlive_state.json")), fetchedAt: t });
  void store.put("volcan:prefecture:phase", { value: null, fetchedAt: t });
  // The last phase the prefecture declared, kept: back to vigilance in May, before pitonlive's status of October.
  const may = { titre: "Piton de la Fournaise : retour en vigilance, réouverture partielle de l'enclos", lien: "https://www.reunion.gouv.fr/x", publie: "2026-05-07T08:00:00.000Z" } as Info;
  void store.put("volcan:prefecture:derniere-phase", { value: phaseOf([may]), fetchedAt: t });
  return new Cache(store, () => t);
}

describe("earthquakes", () => {
  it("reads the FDSN text, newest first, times in UTC", () => {
    const list = parse(fixture("ipgp_seismes.txt"));
    expect(list).toHaveLength(18);
    expect(list[0]).toMatchObject({ time: "2026-10-21T17:45:52.561Z", type_magnitude: "Md" });
  });

  it("says where in words", () => {
    expect(where(55.7131, -21.2391)).toBe("sous le sommet du Piton de la Fournaise");
    expect(where(55.488, -21.0)).toBe("à 6 km au nord-ouest de Salazie");
    expect(where(55.55, -21.2)).toMatch(/du Tampon$/);
  });

  it("says each earthquake's magnitude type, the catalogue's, in the tool", () => {
    const ML = "ovpf2026yopccp|2026-10-20T21:10:14.612423|-21.208332|55.583678|20.80078125|a||OVPF|x|ML|3.850497991|a|Mauritius-Reunion Region";
    const md = quakeSummary(parse(fixture("ipgp_seismes.txt")), NOW);
    expect(md.derniers.every((s) => s.type_magnitude === "magnitude de durée (Md)")).toBe(true);
    expect(md.note).toContain("en magnitude de durée (Md), d'après son catalogue.");
    expect(md.note).not.toContain("ML");
    const q = quakeSummary(parse(`${fixture("ipgp_seismes.txt")}\n${ML}`), NOW);
    expect(q.derniers.find((s) => s.magnitude === 3.9)!.type_magnitude).toBe("magnitude locale (ML)");
    expect(q.ailleurs_sur_l_ile).toMatchObject({ magnitude_max_30j: 3.9, type_magnitude_max_30j: "magnitude locale (ML)" });
    expect(q.sous_le_volcan.type_magnitude_max_30j).toBe("magnitude de durée (Md)");
    expect(magnitudeMax(q.ailleurs_sur_l_ile)).toBe("magnitude locale max 3,9");
    expect(q.note).toContain("en magnitude de durée (Md) ou magnitude locale (ML) selon le séisme, d'après son catalogue.");
  });

  it("keeps a type it does not know as the catalogue writes it, and says none for an empty one", () => {
    expect(typeMagnitude("ml").texte).toBe("magnitude locale (ML)");
    expect(typeMagnitude("Mw").texte).toBe("magnitude Mw");
    expect(typeMagnitude("").texte).toBe("magnitude");
    expect(magnitudeMax({ magnitude_max_30j: 1.4 })).toBe("magnitude max 1,4");
    expect(quakeSummary([], NOW).note).toMatch(/^Séismes localisés par l'OVPF\. La plupart/);
  });

  it("counts under the volcano and elsewhere", () => {
    const q = quakeSummary(parse(fixture("ipgp_seismes.txt")), NOW);
    expect(q.sous_le_volcan["30_jours"]).toBe(11);
    expect(q.ailleurs_sur_l_ile["30_jours"]).toBe(7);
    expect(q.derniers[0].heure).toBe("21/10 21:45 heure de La Réunion");
    // The largest magnitude to a tenth, as each event's.
    for (const m of [q.sous_le_volcan.magnitude_max_30j, q.ailleurs_sur_l_ile.magnitude_max_30j]) expect(m).toBe(Math.round(m! * 10) / 10);
    // The depth from the sea level: above it under the summit, said in words beside the signed number.
    const above = q.derniers.find((s) => s.profondeur_km < 0)!;
    expect(above.profondeur).toBe(`${String(-above.profondeur_km).replace(".", ",")}\u00a0km au-dessus du niveau de la mer`);
  });

  it("says a depth from the sea level, in words", () => {
    expect(depthText(-1.20703125)).toBe("1,2\u00a0km au-dessus du niveau de la mer");
    expect(depthText(0.3)).toBe("0,3\u00a0km sous le niveau de la mer");
    expect(depthText(-0.02)).toBe("0\u00a0km sous le niveau de la mer");
    expect(depthText(12)).toBe("12\u00a0km sous le niveau de la mer");
  });
});

describe("volcano", () => {
  it("keeps the observatory's activity posts, not its conferences or job offers", () => {
    const posts = activityPosts(JSON.parse(fixture("ovpf_bluesky.json")));
    expect(posts[0].texte).toMatch(/^Bulletin mensuel OVPF-IPGP – Septembre 2026/);
    expect(posts.some((p) => /Offre d.emploi|Conférence/.test(p.texte))).toBe(false);
    expect(posts[0].lien).toMatch(/^https:\/\/bsky\.app\/profile\/ovpf\.bsky\.social\/post\//);
  });

  it("keeps a release given as an image alone, said as such, never a repost", async () => {
    const post = (rkey: string, createdAt: string, text: string, embed?: object, reason?: object) => ({
      ...(reason && { reason }),
      post: { uri: `at://did:plc:x/app.bsky.feed.post/${rkey}`, author: { handle: "ovpf.bsky.social" }, record: { text, createdAt }, ...(embed && { embed }) },
    });
    const image = (alt = "") => ({ $type: "app.bsky.embed.images#view", images: [{ alt, thumb: "https://cdn.bsky.app/x.jpg", fullsize: "https://cdn.bsky.app/y.jpg" }] });
    const feed = {
      feed: [
        // 24/10 at 19:46: « Arrêt crise sismique… Niveau d'alerte : Alerte 1 », as an image, no text nor alternative text.
        post("arret", "2026-10-24T15:46:00.000Z", "", image()),
        // A repost from another observatory, an image alone too: not the OVPF's.
        post("revosima", "2026-10-24T16:00:00.000Z", "", image(), { $type: "app.bsky.feed.defs#reasonRepost" }),
        // An image whose alternative text says what it is: its words, filtered as a text.
        post("alt", "2026-10-23T10:00:00.000Z", "", image("Communiqué OVPF : crise sismique en cours")),
        post("fete", "2026-10-22T10:00:00.000Z", "", image("Fête de la science à la Cité du Volcan")),
        // A link alone, no image: nothing to show.
        post("lien", "2026-10-21T10:00:00.000Z", "", { $type: "app.bsky.embed.external#view" }),
        post("bulletin", "2026-10-05T10:00:00.000Z", "Bulletin mensuel OVPF-IPGP – Septembre 2026", image()),
      ],
    };
    const posts = activityPosts(feed);
    expect(posts.map((p) => p.lien.split("/").pop())).toEqual(["arret", "alt", "bulletin"]);
    expect(posts[0]).toEqual({ date: "2026-10-24T15:46:00.000Z", texte: "Publication en une image, sans texte", lien: "https://bsky.app/profile/ovpf.bsky.social/post/arret", image: true, images: 1 });
    expect(posts[1].texte).toBe("Communiqué OVPF : crise sismique en cours");

    // The same in the answer and on /volcan: its day, the words, the link; nothing read from the image.
    const r = body(await volcanSeismes(cacheWith(posts), NOW));
    expect(r.resume).toContain("Dernière publication de l'OVPF, le 24/10 à 19:46 : une image, sans texte. rundata.re ne lit pas les images : à voir sur https://bsky.app/profile/ovpf.bsky.social/post/arret.");
    // Newer than the release of 07/05 the state comes from: the state may not account for it, and nothing is drawn from it.
    expect(r.resume).toContain("La dernière publication de l'OVPF est une image, qui n'est pas lue\u00a0: l'état ci-dessus peut ne pas en tenir compte.");
    expect(r.etat).toMatchObject({ image_ovpf_plus_recente: true, eruption_en_cours: false, niveau_orsec: "Vigilance" });
    expect(r.publications_ovpf[0]).toMatchObject({ texte: "Publication en une image, sans texte", image: true, lien: "https://bsky.app/profile/ovpf.bsky.social/post/arret", a_lire: A_LIRE });
    expect(r.publications_ovpf[1].a_lire).toBeUndefined();
    const html = volcanPage("https://rundata.re", { value: r, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<p>Publication en une image, sans texte</p><p><a href="https://bsky.app/profile/ovpf.bsky.social/post/arret">Voir les images sur Bluesky<span class="sr"> (${r.publications_ovpf[0].date})</span> →</a></p>`);
    expect(html).toContain(`<p class="lead">La dernière publication de l&#39;OVPF est une image, qui n&#39;est pas lue\u00a0: l&#39;état ci-dessus peut ne pas en tenir compte.</p>`);

    // An image older than what the state comes from, the day of the release: nothing more said.
    const older = body(await volcanSeismes(cacheWith(activityPosts({ feed: [post("ancienne", "2026-05-06T08:00:00.000Z", "", image())] })), NOW));
    expect(older.resume).toContain("une image, sans texte. rundata.re ne lit pas les images");
    expect(older.resume).not.toContain("peut ne pas en tenir compte");
    expect(older.etat.image_ovpf_plus_recente).toBeUndefined();
  });

  it("says the post of 25/10 given in three images, at the post's time, once under the alert", async () => {
    // The real post of 25/10 08:02: the release of 08:00 (an intrusion on the 24th, alert 1) as three images, no text,
    // no alternative text. Nothing is read from the images: neither the 08:00 written in them nor what they say.
    const posts = activityPosts(JSON.parse(fixture("ovpf_bluesky_2026-10-25.json")));
    const lien = "https://bsky.app/profile/ovpf.bsky.social/post/3myod6frais2s";
    expect(posts).toEqual([{ date: "2026-10-25T04:02:38.225Z", texte: "Publication en 3 images, sans texte", lien, image: true, images: 3 }]);

    // Under the prefecture's alert 1 of the 24th, read the morning after.
    const now = new Date("2026-10-25T06:20:00Z");
    const store = new MemoryStore();
    const t = now.getTime();
    void store.put("seismes", { value: parse(fixture("ipgp_seismes.txt")), fetchedAt: t });
    void store.put("volcan:ovpf", { value: posts, fetchedAt: t });
    void store.put("volcan:pitonlive", { value: JSON.parse(fixture("pitonlive_state.json")), fetchedAt: t });
    const alerte = { titre: "Piton de la Fournaise : passage en alerte 1, fermeture de l’enclos", lien: "https://www.reunion.gouv.fr/x", publie: "2026-10-24T13:00:00.000Z" } as Info;
    void store.put("volcan:prefecture:phase", { value: phaseOf([alerte]), fetchedAt: t });
    const cache = new Cache(store, () => t);
    const r = body(await volcanSeismes(cache, now));
    expect(r.resume).toContain(`L'OVPF et la préfecture n'ont pas annoncé d'éruption dans les textes lus par rundata.re. La dernière publication de l'OVPF, le 25/10 à 08:02, est en images, qui ne sont pas lues : la voir, ${lien}.`);
    expect(r.resume).not.toContain("08:00");
    // Said once under the alert: neither « Dernière publication de l'OVPF… » nor « l'état ci-dessus peut ne pas en tenir
    // compte » besides; the flag stays.
    expect(r.resume.split(lien)).toHaveLength(2);
    expect(r.resume).not.toContain("Dernière publication de l'OVPF");
    expect(r.resume).not.toContain("peut ne pas en tenir compte");
    expect(r.etat.image_ovpf_plus_recente).toBe(true);
    // For the AI: the entry, and to open the link before saying anything of it.
    expect(r.publications_ovpf[0]).toEqual({ date: "25/10 08:02 heure de La Réunion", texte: "Publication en 3 images, sans texte", lien, image: true, images: 3, a_lire: A_LIRE });

    // On /volcan: under the lead, the link; the card says what it is and where to see it. And the home page's demo.
    const v = await buildVolcan(cache, now);
    const html = volcanPage("https://rundata.re", { value: v, fetchedAt: now, stale: false }, now).replace(/&#39;/g, "'");
    expect(html).toContain(`<p class="note">La dernière publication de l'OVPF, le 25/10 à 08:02, est en images, qui ne sont pas lues\u00a0: <a href="${lien}">la voir sur Bluesky ↗</a></p>`);
    expect(html.split("facebook.com/ObsVolcano")).toHaveLength(2);
    expect(html).not.toContain("peut ne pas en tenir compte");
    expect(html).toContain(`<p>Publication en 3 images, sans texte</p><p><a href="${lien}">Voir les images sur Bluesky<span class="sr"> (25/10 08:02 heure de La Réunion)</span> →</a></p>`);
    const demo = demos({ volcan: { value: v, fetchedAt: now, stale: false } } as unknown as HomeLive, now).find((d) => d.call === "volcan_seismes()")!;
    expect(demo.answer.replace(/&#39;/g, "'")).toContain(`dans les textes lus par rundata.re. La dernière publication de l'OVPF, le 25/10 à 08:02, est en images, qui ne sont pas lues : <a href="${lien}">la voir sur Bluesky ↗</a>, ou suivre <a href="https://www.facebook.com/ObsVolcanoPitonFournaise">l'OVPF sur Facebook ↗</a>. Le volcan est en alerte 1`);
  });

  it("keeps a release in images with a word or two as such, its words quoted, and a gallery counted", () => {
    const post = (rkey: string, text: string, embed: object) => ({ post: { uri: `at://did:plc:x/app.bsky.feed.post/${rkey}`, author: { handle: "ovpf.bsky.social" }, record: { text, createdAt: "2026-10-25T04:00:00.000Z" }, embed } });
    const images = (n: number) => ({ $type: "app.bsky.embed.images#view", images: Array.from({ length: n }, () => ({ alt: "" })) });
    const posts = activityPosts({
      feed: [
        // A word or two that the activity filter would not keep: the release is in the images.
        post("emoji", "🌋 👇", images(2)),
        post("deux", "Point situation", images(1)),
        post("galerie", "", { $type: "app.bsky.embed.gallery#view", items: [{}, {}, {}, {}] }),
        // A few words of what the filter leaves out, and a full text: as before.
        post("conference", "Conférence 14h30", images(1)),
        post("texte", "Conférence scientifique le 24 octobre à la Cité du Volcan", images(1)),
      ],
    });
    expect(posts.map((p) => [p.lien.split("/").pop(), p.texte])).toEqual([
      ["emoji", "Publication en 2 images, avec pour seul texte : « 🌋 👇 »"],
      ["deux", "Publication en une image, avec pour seul texte : « Point situation »"],
      ["galerie", "Publication en 4 images, sans texte"],
    ]);
  });

  it("sums it all up", async () => {
    const r = body(await volcanSeismes(cacheWith(), NOW));
    // The official texts first, never « pas d'éruption » on pitonlive's word (the user, 25/10).
    expect(r.resume.startsWith("L'OVPF et la préfecture n'ont pas annoncé d'éruption dans les textes lus par rundata.re. Communiqué de la préfecture du 07/05/2026")).toBe(true);
    expect(r.resume).toContain("Niveau du dispositif ORSEC volcan : Vigilance.");
    // The last eruption, the OVPF's dates, never pitonlive's.
    expect(r.resume).toContain("Dernière éruption : du 13 février au 12 avril 2026, selon l'OVPF (https://bsky.app/profile/ovpf.bsky.social/post/3mjdrynd4ns2g).");
    expect(r.etat.derniere_eruption).toEqual({ debut: "2026-02-13", fin: "2026-04-12", lien: "https://bsky.app/profile/ovpf.bsky.social/post/3mjdrynd4ns2g", source: "OVPF-IPGP" });
    expect(r.resume).not.toContain("pitonlive");
    // The Enclos as the release says it, never pitonlive's « partiel » nor the decree it names.
    expect(r.resume).toContain("Accès à l'Enclos : « réouverture partielle » selon le communiqué de la préfecture du 07/05/2026.");
    expect(r.resume).not.toMatch(/« partiel »|2026-627/);
    expect(r.etat.source).toBe("préfecture de La Réunion (communiqués) et OVPF-IPGP (publications)");
    expect(r.resume).toContain("11 sous le volcan (magnitude de durée max 1)");
    // pitonlive.com said nowhere, so not credited.
    expect(r.sources.map((s: { source: string }) => s.source)).toHaveLength(3);
  });

  it("answers short by default (Claude's directory), every warning, the access and the state kept, the rest with detail", async () => {
    const full = await volcanSeismes(cacheWith(), NOW);
    const short = await volcanSeismes(cacheWith(), NOW, false);
    const [f, r] = [body(full), body(short)];
    expect(short.content[0].text.length).toBeLessThan(full.content[0].text.length / 2);
    expect(f.alertes_precedentes.episodes.length).toBeGreaterThan(3);
    expect(r.detail).toBe(COURT);
    expect(f.detail).toBeUndefined();
    // The summary: whether it erupts, the level, the access, the last eruption, the quakes of 7 days (06/11/2026: 2 740
    // characters). The past alerts in their field only, the 3 newest, without their quotes.
    expect(r.resume.length).toBeLessThan(800);
    expect(r.resume).not.toMatch(/Alertes précédentes|Définition|avec detail/);
    expect(r.resume).toContain(`Niveau du dispositif ORSEC volcan : Vigilance. ${MONTER_COURT} Dernière éruption : du 13 février au 12 avril 2026, selon l'OVPF`);
    expect(r.resume).toMatch(/Séismes localisés par l'OVPF sous le volcan : 2 ces 7 derniers jours \(11 en 30 jours, magnitude de durée max [\d,]+\)\.$/);
    expect(r.alertes_precedentes.episodes).toEqual(f.alertes_precedentes.episodes.slice(0, 3).map(({ citations: _, ...e }: { citations?: unknown }) => e));
    expect(r.alertes_precedentes.note).toBe(noteCourte(3, f.alertes_precedentes.episodes.length));
    expect(r.alertes_precedentes.plus_recente).toBeUndefined();
    // The full answer, as before: every alert in the summary, the access line by line, the quakes day by day.
    expect(f.resume).toMatch(/Alertes précédentes dont le début et la fin/);
    expect(f.resume).not.toContain(MONTER_COURT);
    expect(f.resume).toContain("par jour (heure de La Réunion)");
    expect(f.resume).not.toContain("avec detail");
    expect(r.seismes.par_jour_sous_le_volcan).toEqual(f.seismes.par_jour_sous_le_volcan.slice(-7));
    expect(r.seismes.derniers).toEqual(f.seismes.derniers.slice(0, 3));
    for (const k of ["puis_je_monter", "etat", "publications_ovpf", "avertissements", "consulter", "sources"]) expect(r[k]).toEqual(f[k]);
    expect(r.seismes.sous_le_volcan).toEqual(f.seismes.sous_le_volcan);
  });

  it("no longer says the IPGP's site silent once its bulletin or its camera is read there again, before the list's recheck", async () => {
    // 18/12/2026: the camera read again at 13:57, the bulletin at 14:02, the list still « injoignable » at 15:05.
    const ipgp = { "sans-reponse": { lignes: [{ hote: "ipgp.fr", url: "https://www.ipgp.fr/", nom: "l'OVPF-IPGP", theme: "Volcan", manque: null, page: "/volcan", sources: [], statut: "injoignable", premier_echec: 1792526400, dernier_essai: 1792634520, constat: "delai", revenu_le: null, n403: 0, verifier: null }] } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bulletin = parseBulletin(readFileSync(new URL("./fixtures/ovpf-bulletin.html", import.meta.url), "utf8"));
    const r = body(await volcanSeismes(cacheWith(undefined, { ...ipgp, "volcan:ovpf:bulletin": bulletin }), NOW));
    expect(r.injoignable).toBeUndefined();
    expect(r.resume).not.toContain("n'a pas répondu");
    expect(r.bulletin_ovpf).toBeDefined();
    // Neither read there (the copies kept while it was silent): still said.
    expect(body(await volcanSeismes(cacheWith(undefined, ipgp), NOW)).injoignable).toMatch(/^Le site de l'OVPF-IPGP n'a pas répondu depuis le 21\/10/);
  });

  it("says the IPGP's site silent as /sites-sans-reponse lists it, right after the state, and only the sources read", async () => {
    // As sans-reponse.ts keeps its rows: silent since 21/10, asked again on 22/10 at 06:02.
    const ipgp = (statut: string) => ({ "sans-reponse": { lignes: [{ hote: "ipgp.fr", url: "https://www.ipgp.fr/", nom: "l'OVPF-IPGP", theme: "Volcan", manque: null, page: "/volcan", sources: [], statut, premier_echec: 1792526400, dernier_essai: 1792634520, constat: "delai", revenu_le: null, n403: 0, verifier: null }] } });
    const said = "Le site de l'OVPF-IPGP n'a pas répondu depuis le 21/10 (dernier essai le 22/10 à 06:02). Un communiqué ou un bulletin de l'observatoire publié depuis peut manquer ici\u00a0; ses publications sur Bluesky et les communiqués de la préfecture, eux, sont lus.";
    const r = body(await volcanSeismes(cacheWith(undefined, ipgp("injoignable")), NOW));
    expect(r.injoignable).toBe(said);
    expect(r.resume).toMatch(/^L'OVPF et la préfecture n'ont pas annoncé d'éruption dans les textes lus par rundata.re\. Le site de l'OVPF-IPGP n'a pas répondu depuis le 21\/10 /);
    const html = volcanPage("https://rundata.re", { value: r, fetchedAt: NOW, stale: false }, NOW);
    expect(html).toContain(`<p class="note">${esc(said)} <a href="/sites-sans-reponse">Voir les sites sans réponse</a>.</p>`);
    // Under the state line, above what follows it.
    // « ORSEC » in its <abbr>: the line as the page writes it, found before it is compared.
    const level = html.search(/<span class="vck">Niveau <abbr[^>]*>ORSEC<\/abbr><\/span>/);
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(html.indexOf("Le site de l&#39;OVPF-IPGP"));

    // The collector's copy of the releases not renewed for 2 hours (our machine or the site, we do not know which): not
    // said to be read, only when it read the site.
    const copy = { "prefecture:communiques:copie": { liste: [], lu_le: new Date(NOW.getTime() - 2 * 3600_000).toISOString() } };
    dansLeWorker({ [copie.KV_KEY]: async () => null });
    try {
      expect(body(await volcanSeismes(cacheWith(undefined, { ...ipgp("injoignable"), ...copy }), NOW)).injoignable).toBe("Le site de l'OVPF-IPGP n'a pas répondu depuis le 21/10 (dernier essai le 22/10 à 06:02). Un communiqué ou un bulletin de l'observatoire publié depuis peut manquer ici\u00a0; ses publications sur Bluesky, elles, sont lues\u00a0; dernière lecture du site de la préfecture\u00a0: le 23/10 à 01:20.");
    } finally {
      horsWorker();
    }

    // What did not answer this time is not said to be read: the Bluesky feed silent, its last copy shown.
    vi.stubGlobal("fetch", async () => {
      throw new Error("timeout");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const x = body(await volcanSeismes(cacheWith(undefined, ipgp("injoignable"), ["volcan:ovpf"]), NOW));
      expect(x.injoignable).toBe("Le site de l'OVPF-IPGP n'a pas répondu depuis le 21/10 (dernier essai le 22/10 à 06:02). Un communiqué ou un bulletin de l'observatoire publié depuis peut manquer ici\u00a0; les communiqués de la préfecture, eux, sont lus.");
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
    // Answering, but not to our reads, in /sites-sans-reponse's words; asked again the same day: « aujourd'hui ».
    expect(body(await volcanSeismes(cacheWith(undefined, ipgp("bloque")), NOW)).injoignable).toMatch(/^Le site de l'OVPF-IPGP répond, mais pas aux lectures de rundata.re, depuis le 21\/10 \(dernier essai le 22\/10 à 06:02\)\. /);
    const sameDay = new Date("2026-10-22T05:00:00Z");
    expect(body(await volcanSeismes(cacheWith(undefined, ipgp("injoignable")), sameDay)).injoignable).toContain("(dernier essai aujourd'hui à 06:02)");

    // Back, unknown, or the table absent: nothing.
    for (const more of [ipgp("revenu"), { "sans-reponse": { lignes: [] } }, {}]) {
      const x = body(await volcanSeismes(cacheWith(undefined, more), NOW));
      expect(x.injoignable).toBeUndefined();
      expect(x.resume).not.toContain("OVPF-IPGP n'a pas");
    }
  });

  it("leaves out the last eruption's dates once the OVPF posts a newer end, for check-sources to say", async () => {
    const fin = { date: "2026-10-20T10:00:00Z", texte: "Communiqué OVPF-IPGP - 20/10/2026 - 14h 🌋 Arrêt de l'éruption ✅ Arrêt du trémor vers 13h heure locale", lien: "https://bsky.app/profile/ovpf.bsky.social/post/fin" };
    const r = body(await volcanSeismes(cacheWith([fin, ...activityPosts(JSON.parse(fixture("ovpf_bluesky.json")))]), NOW));
    expect(r.resume).not.toContain("Dernière éruption");
    expect(r.etat.derniere_eruption).toBeUndefined();
    expect(r.etat.derniere_eruption_a_dater).toEqual({ date: "20/10 14:00 heure de La Réunion", lien: fin.lien });
    // An end in images is not read: the dates stay.
    const image = body(await volcanSeismes(cacheWith([{ ...fin, image: true as const }, ...activityPosts(JSON.parse(fixture("ovpf_bluesky.json")))]), NOW));
    expect(image.etat.derniere_eruption_a_dater).toBeUndefined();
    expect(image.resume).toContain("Dernière éruption : du 13 février au 12 avril 2026, selon l'OVPF");
  });
});

describe("the OVPF's cameras", () => {
  it("are linked in the answer and on /volcan, a picture never taken from the observatory's site by the page", async () => {
    const lien = "https://www.ipgp.fr/volcanoweb/reunion/html_static_webcam/cameras-ovpf.html";
    const r = JSON.parse((await volcanSeismes(cacheWith(), NOW)).content[0].text);
    expect(r.cameras_ovpf).toEqual({ texte: "Les caméras de l'OVPF en direct", lien });
    for (const html of [volcanPage("https://rundata.re", { value: r, fetchedAt: NOW, stale: false }, NOW), volcanPage("https://rundata.re", null, NOW)]) {
      expect(html).toContain(`<a href="${lien}">Les caméras de l&#39;OVPF en direct</a> (sur le site de l'observatoire).`);
      expect(html).not.toMatch(/<img[^>]+ipgp\.fr/);
    }
  });
});
