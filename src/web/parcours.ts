/**
 * « Le parcours en détail » of a trail's or a hike's page: what its trace says that no other page says, in words. The
 * profile told (start, end, highest and lowest points, the steepest kilometre), the communes and places it passes, what
 * the ONF's map says of it, the trails around it and the ONF's reception areas near it. All computed from the trace, the
 * IGN's altitudes, the gazetteer and the ONF's map, never written by hand: in December 2026, two trails' pages shared
 * 92 % of their words, about 30 words of each being its own, and search engines left most of them out of their index.
 * The words were reviewed for the site on 08/12/2026. A sentence whose data is missing is left out, never filled with a guess.
 * Where its communes, places and reception areas come from is said once, on /randonnees#lire-fiche, not on each page
 * (24/12/2026: the same method on every page weighed more than each page's own words).
 */
import { de, enumeration, nombre } from "../tools/format.js";
import { AIRES_KM, AUTOUR_KM, type Parcours } from "../tools/parcours.js";
import { carteBout, nomBout, reperesBout, retourPhrases, type VoieDite } from "../tools/bouts.js";
import { enPartieFerme, recouvertDit, type Reste, resteDit, majuscule } from "../providers/sentiers.js";
import { brut, echappe, href as lienSur, html, type Html } from "./html.js";
import { PAGES } from "./places.js";

export type { Parcours };

// ---------------------------------------------------------------- the words

const km1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "");
const m = (n: number) => `${nombre(Math.round(n))} m`;
/** A distance beside a name: « à 1,2 km », « à moins de 100 m » for what touches or crosses it. */
const loin = (km: number) => (km < 0.1 ? "à moins de 100 m" : `à ${km1(km)} km`);
const communeLink = (c: string) => {
  const p = PAGES.find((x) => x.commune && x.nom === c);
  return p ? html`<a href="/communes/${p.slug}">${c}</a>`.texte : html`${c}`.texte;
};
/** « 08/12 » of the ONF map's date, in La Réunion's time. */
export const jourCarte = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + 4 * 3600_000).toISOString().slice(5, 10).split("-").reverse().join("/") : undefined;
};
const stop = (s: string) => ([".", "!", "?", "…"].some((c) => s.endsWith(c)) ? s : `${s}.`);

/** What the profile says, in two or three sentences; `undefined` without a profile. */
export function profilDit(sujet: string, d: { genre?: string; km: number; dplus?: number; dmoins?: number; alt_max?: number; alt_min?: number; boucle?: boolean; profil: { km: number; ele: number }[] }): string | undefined {
  const p = d.profil;
  if (p.length < 2) return undefined;
  const last = p.length - 1;
  let hi = 0;
  let lo = 0;
  p.forEach((x, i) => {
    if (x.ele > p[hi].ele) hi = i;
    if (x.ele < p[lo].ele) lo = i;
  });
  // A point within 2 % of the length from an end is that end: « arrive à 2 275 m, son point le plus haut ».
  const end = (i: number) => (p[last].km - p[i].km <= p[last].km * 0.02 ? "fin" : p[i].km - p[0].km <= p[last].km * 0.02 ? "depart" : undefined);
  const max = d.alt_max ?? p[hi].ele;
  const min = d.alt_min ?? p[lo].ele;
  // An end said « son point le plus haut » is that height to the metre, as the « Altitudes » box; a top just before the end
  // is said beside it. A low point is an end only at its very height, else said with its kilometre.
  const ici = (i: number, v: number) => Math.round(p[i].ele) === Math.round(v);
  const hiEnd = end(hi);
  const hiAt = (w: "depart" | "fin") => (hiEnd !== w ? "" : ici(w === "fin" ? last : 0, max) ? ", son point le plus haut" : `, juste sous son point le plus haut (${m(max)})`);
  const loEnd = end(lo) && ici(end(lo) === "fin" ? last : 0, min) ? end(lo) : undefined;
  const out: string[] = [];
  const trace = d.genre === "sentier" && !d.boucle;
  if (d.boucle) {
    const extras = [hiEnd && ici(hiEnd === "fin" ? last : 0, max) ? "" : `un point haut à ${m(max)} au km\u00a0${km1(p[hi].km)}`, loEnd ? "" : `un point bas à ${m(min)} au km\u00a0${km1(p[lo].km)}`].filter(Boolean);
    out.push(`${sujet} part et revient à ${m(p[0].ele)} d'altitude${extras.length ? `, avec ${extras.join(" et ")}` : ""}.`);
  } else {
    // An ONF trail's trace is drawn in either direction: where it goes from and to, never where one starts (01/01/2027).
    const [de1, a1] = trace ? ["La trace va de", "à"] : [`${sujet} part à`, "et arrive à"];
    const at = (w: "depart" | "fin") => `${hiAt(w)}${loEnd === w ? ", son point le plus bas" : ""}`;
    const extras = [hiEnd ? "" : `un point haut à ${m(max)} au km\u00a0${km1(p[hi].km)}`, loEnd ? "" : `un point bas à ${m(min)} au km\u00a0${km1(p[lo].km)}`].filter(Boolean);
    const startSaid = at("depart");
    out.push(`${de1} ${m(p[0].ele)} d'altitude${startSaid ? `${startSaid},` : ""} ${a1} ${m(p[last].ele)}${at("fin")}${extras.length ? `, avec ${extras.join(" et ")}` : ""}.`);
  }
  // A trace that only climbs or only descends says the one it does, never « descend de 0 m ».
  if (d.dplus != null && d.dmoins != null && (d.dplus > 0 || d.dmoins > 0)) {
    const sens = [d.dplus > 0 ? `monte de ${m(d.dplus)}` : "", d.dmoins > 0 ? `descend de ${m(d.dmoins)}` : ""].filter(Boolean).join(" et ");
    out.push(trace ? `Dans ce sens, elle ${sens} au total en ${km1(d.km)}\u00a0km.` : `En ${km1(d.km)}\u00a0km, il ${sens} au total.`);
  }
  // The steepest kilometre: from each point, the first at least 1 km further; the largest climb or descent over it.
  if (p[last].km - p[0].km >= 1) {
    let best: { a: number; b: number; d: number; pente: number } | undefined;
    let j = 0;
    for (let i = 0; i < p.length; i++) {
      while (j < p.length && p[j].km - p[i].km < 1) j++;
      if (j >= p.length) break;
      const dz = p[j].ele - p[i].ele;
      const pente = Math.abs(dz) / ((p[j].km - p[i].km) * 10);
      if (!best || pente > best.pente) best = { a: p[i].km, b: p[j].km, d: dz, pente };
    }
    if (best && Math.round(Math.abs(best.d)) > 0) {
      out.push(`Le kilomètre le plus raide, du km\u00a0${km1(best.a)} au km\u00a0${km1(best.b)}, ${best.d > 0 ? "monte" : "descend"} de ${m(Math.abs(best.d))}, soit ${nombre(Math.round(best.pente))} % en moyenne.`);
    }
  }
  // The profile in words, what its drawing shows to those who do not see it: the altitude at each kilometre (every 2 or
  // more on a long trace: 12 altitudes at most with the start and the end), read at the point of the profile nearest to it.
  const len = p[last].km - p[0].km;
  if (len >= 1) {
    const step = Math.max(1, Math.ceil(len / 10));
    const at: string[] = [];
    for (let k = step; k < len - step / 2; k += step) {
      const x = p.reduce((b, y) => (Math.abs(y.km - k) < Math.abs(b.km - k) ? y : b));
      at.push(`${m(x.ele)} au km\u00a0${k}`);
    }
    if (at.length) out.push(`Altitude au fil du parcours : ${m(p[0].ele)} ${trace ? "au début de la trace" : "au départ"}, ${at.join(", ")}, ${m(p[last].ele)} ${trace ? "à la fin" : "à l'arrivée"}.`);
  }
  return out.join(" ");
}

type Troncon = { etat: string; cause?: string; precision?: string; par?: { nom: string; m: number } };

/** The state an ONF trail's map gives it, in the reviewed sentences; `undefined` for a hike or a trail off the map. */
function onfDit(d: { genre: string; troncons: Troncon[]; hors_carte?: unknown; reste?: Reste; carte_mise_a_jour?: string }): string | undefined {
  if (d.genre !== "sentier" || d.hors_carte || !d.troncons.length) return undefined;
  const jour = jourCarte(d.carte_mise_a_jour);
  // Another trail's closed section drawn on this one: closed in part, in its own sentence.
  const sur = d.troncons.flatMap((t) => (t.par ? [recouvertDit({ par: t.par, cause: t.cause, info: t.precision })] : []));
  const shut = d.troncons.filter((t) => t.etat === "fermé" && !t.par);
  const open = d.troncons.some((t) => t.etat === "ouvert");
  // After the closure, the part without a state: « une partie est ouverte » first, or « le reste » would take the open one too.
  const reste = d.reste ? [majuscule(resteDit(d.reste))] : [];
  if (sur.length && !shut.length) return [jour ? `Sur la carte de l'ONF du ${jour}, il est en partie fermé.` : "", ...sur, ...reste].filter(Boolean).join(" ");
  if (!shut.length && !open && d.troncons.every((t) => t.etat === "inconnu")) return "L'ONF ne donne pas d'état pour ce sentier\u00a0: ni ouvert ni fermé ici. Se renseigner auprès de l'ONF.";
  if (!shut.length && !open) return "L'ONF ne gère pas ce sentier : sa carte ne dit pas s'il est ouvert. Renseignez-vous auprès de la commune ou du Parc national.";
  if (!jour) return undefined;
  if (!shut.length && d.reste) return `Sur la carte de l'ONF du ${jour}, ${resteDit(d.reste)}`;
  if (!shut.length) return `Sur la carte de l'ONF du ${jour}, il est ouvert sur toute sa longueur.`;
  const motif = shut[0].cause ? ` Motif donné par l'ONF : « ${shut[0].cause.replace(/[.\s]+$/, "")} ».` : "";
  const info = shut[0].precision ? ` ${stop(shut[0].precision)}` : "";
  return `Sur la carte de l'ONF du ${jour}, il est ${open ? "en partie fermé" : "fermé"}.${motif}${info}${[...sur, ...reste].map((s) => ` ${s}`).join("")}`;
}

const voie = (v: VoieDite) => (v.slug ? html`<a href="${lienSur(`/sentiers/${v.slug}`)}">${v.nom}</a>` : html`${v.nom}`).texte;
/** An ONF trail's two ends, and whether one comes back to where one set out (tools/bouts.ts, the tool's words); nothing when its copy has none. */
export function boutsSection(d: { parcours?: Parcours }): Html | "" {
  const b = d.parcours?.bouts;
  if (!b) return "";
  const lignes = b.bouts.map((x, i) => {
    const touche = x.touche.map((v) => `${voie(v)}${v.etat ? ` (${v.etat})` : ""}`);
    const ou = [touche.length ? `il rejoint ${enumeration(touche)}` : "", ...reperesBout(x).map((r) => echappe(r))].filter(Boolean);
    return html`<li><b>${nomBout(b, i)}</b>${x.alt != null ? `, à ${m(x.alt)} d'altitude` : ""}${ou.length ? html`\u00a0: ${brut(ou.join("\u00a0; "))}` : ""}.<br><a href="${lienSur(carteBout(x))}" rel="noopener">Voir ce point sur la carte\u00a0↗</a></li>`;
  });
  return html`<section aria-labelledby="h-bouts"><div class="sec-h"><p class="eyebrow">D'après la trace de l'ONF</p><h2 id="h-bouts">Les bouts du sentier</h2></div>
  <div class="card">${retourPhrases(b, voie).map((x) => html`<p>${brut(x)}</p>`)}${lignes.length ? html`<ul>${lignes}</ul>` : ""}</div></section>`;
}

/** The section « Le parcours en détail », or nothing when the copy has no surroundings (one built before them). */
export function parcoursSection(kind: "sentier" | "randonnee", d: { sans_ordre?: boolean; reste?: Reste; genre: string; km: number; dplus?: number; dmoins?: number; alt_max?: number; alt_min?: number; boucle?: boolean; profil: { km: number; ele: number }[]; troncons: Troncon[]; hors_carte?: unknown; carte_mise_a_jour?: string; parcours?: Parcours }): Html | "" {
  const pc = d.parcours;
  if (!pc) return "";
  const sujet = kind === "sentier" ? "Le sentier" : "L'itinéraire";
  const profil = profilDit(sujet, d);
  const communes = pc.communes.length
    // Never « de Les Avirons »: one commune with its article (`de`), several counted.
    ? pc.communes.length > 1
      ? `Il traverse ${pc.communes.length} communes${d.sans_ordre ? "" : ", dans cet ordre"}\u00a0: ${enumeration(pc.communes.map(communeLink))}.`
      : `Il traverse la commune ${de(pc.communes[0]).replace(echappe(pc.communes[0]), communeLink(pc.communes[0]))}.`
    : "";
  // Each with its altitude from the gazetteer (IGN, OpenStreetMap), when it has one: « Caverne Dufour (2 478 m) ».
  // « près d'Ilet Alcipe », « près du Bloc »: the first name with its article (de), the others as they are.
  const lieux = pc.lieux.length ? html`En chemin, il passe près ${enumeration(pc.lieux.map((x, i) => { const n = i ? x.nom : de(x.nom); return x.alt == null ? n : n.endsWith(")") ? `${n.slice(0, -1)}, ${m(x.alt)})` : `${n} (${m(x.alt)})`; }))}.`.texte : "";
  const onf = onfDit(d);
  const jour = jourCarte(d.carte_mise_a_jour);
  let autour: Html | "" = "";
  if (pc.autour && pc.autour_nombre != null) {
    const n = pc.autour_nombre;
    const k = pc.autour_fermes ?? 0;
    const autres = n > 1 ? `${n} autres sentiers suivis par l'ONF` : "1 autre sentier suivi par l'ONF";
    // Closed in part said apart, as each trail's own page says it: « dont 2 fermés et 1 en partie fermé ».
    const e = pc.autour_en_partie ?? 0;
    const o = pc.autour_ouverts_en_partie ?? 0;
    const dont = [k ? `${k} ${k > 1 ? "fermés" : "fermé"}` : "", e ? `${e} en partie ${e > 1 ? "fermés" : "fermé"}` : "", o ? `${o} ${o > 1 ? "ouverts" : "ouvert"} en partie` : ""].filter(Boolean);
    const etats = n > 1 ? (dont.length ? `dont ${dont.length > 2 ? `${dont.slice(0, -1).join(", ")} et ${dont[2]}` : dont.join(" et ")}` : "tous ouverts") : k ? "fermé" : e ? "en partie fermé" : o ? "ouvert en partie" : "ouvert";
    const carte = jour ? `sur la carte du ${jour}` : "sur la même carte";
    autour = n
      ? html`<p>À moins de ${AUTOUR_KM} km de la trace, ${autres}, ${etats} ${carte}${n > pc.autour.length ? html` ; les ${pc.autour.length} plus proches` : ""} :</p>
  <ul>${pc.autour.map((t) => html`<li><a href="${lienSur(`/sentiers/${t.slug}`)}">${t.nom}</a>, ${loin(t.km)}, ${t.etat}</li>`)}</ul>`
      : html`<p>Aucun autre sentier suivi par l'ONF à moins de ${AUTOUR_KM} km de la trace.</p>`;
  }
  const airesDit = pc.aires.length
    ? html`<p>${pc.aires.length > 1 ? "Aires d'accueil de l'ONF" : "Aire d'accueil de l'ONF"} à moins de ${nombre(AIRES_KM * 1000)} m : ${brut(enumeration(pc.aires.map((x) => html`${x.nom} (${loin(x.km)})`.texte)))}.</p>`
    : "";
  const lieuxP = [communes, lieux].filter(Boolean).join(" ");
  return html`<section aria-labelledby="h-parcours"><div class="sec-h"><p class="eyebrow">D'après la trace, l'IGN et l'ONF</p><h2 id="h-parcours">Le parcours en détail</h2></div>
  <div class="card">${profil ? html`<p>${profil}</p>` : ""}${lieuxP ? html`<p>${brut(lieuxP)}</p>` : ""}${onf ? html`<p>${onf}</p>` : ""}${autour}${airesDit}</div></section>`;
}

// ---------------------------------------------------------------- a trail's title and description

/** « ouvert », « fermé », « en partie fermé » from the ONF's map; `undefined` for a trail it does not follow. */
export function etatCourt(troncons: { etat: string; par?: unknown }[]): string | undefined {
  const shut = troncons.some((t) => t.etat === "fermé");
  const open = troncons.some((t) => t.etat === "ouvert");
  return shut ? (enPartieFerme(troncons.map((t) => ({ statut: t.etat, par: t.par }))) ? "en partie fermé" : "fermé") : open ? "ouvert" : undefined;
}

/**
 * A trail's own title (reviewed words, 08/12/2026): « Sentier Mario (Les Avirons) : 0,3 km, 52 m de montée », with « fermé » or
 * « en partie fermé » when the ONF's map says so. Within
 * `max` characters, the climb, then the commune give way; a part whose data is missing is left out (no state for a trail
 * open or one the ONF does not follow, no climb for a trace that only descends). `undefined` when even the shortest does not fit: the page keeps its former title.
 */
export function titreSentier(d: { km: number; dplus?: number; troncons: { etat: string }[]; parcours?: Parcours }, nom: string, max: number, twin?: string): string | undefined {
  // Never two brackets in a row: « Chemin route forestière de Bois Blanc (RF18) » keeps its name without the commune.
  const commune = /\)$/.test(nom) && !twin ? undefined : d.parcours?.communes[0];
  // Never « ouvert » (09/12/2026): a search engine keeps a title for days, and an « ouvert » outliving a closure would send
  // people onto a closed trail; a « fermé » outliving a reopening endangers no one. The description says the map's date.
  const court = etatCourt(d.troncons);
  const etat = court === "ouvert" ? undefined : court;
  const say = (withCommune: boolean, withClimb: boolean) => {
    const paren = [twin, withCommune ? commune : undefined].filter(Boolean).join(", ");
    const facts = [d.km ? `${km1(d.km)} km` : "", withClimb && d.dplus != null && Math.round(d.dplus) > 0 ? `${m(d.dplus)} de montée` : "", etat ?? ""].filter(Boolean).join(", ");
    return `${nom}${paren ? ` (${paren})` : ""}${facts ? ` : ${facts}` : ""}`;
  };
  return [say(true, true), say(true, false), say(false, true), say(false, false)].find((t) => t.length <= max);
}

/**
 * A trail's own description (reviewed words, 08/12/2026): « Sentier Mario, Les Avirons : 0,3 km de 120 à 172 m, trace GPX de
 * l'ONF et état du sentier d'après la carte de l'ONF du 08/12. » Only for a trail the ONF says open: a closed one keeps the
 * preview that says so first and never offers its trace. `undefined` when a datum is missing or it does not fit in `max`.
 */
export function descriptionSentier(d: { genre: string; km: number; alt_min?: number; alt_max?: number; troncons: { etat: string }[]; carte_mise_a_jour?: string }, nom: string, secteur: string | undefined, max: number): string | undefined {
  const jour = jourCarte(d.carte_mise_a_jour);
  if (d.genre !== "sentier" || etatCourt(d.troncons) !== "ouvert" || !d.km || !secteur || d.alt_min == null || d.alt_max == null || !jour) return undefined;
  const t = `${nom}, ${secteur} : ${km1(d.km)} km de ${nombre(Math.round(d.alt_min))} à ${m(d.alt_max)}, trace GPX de l'ONF et état du sentier d'après la carte de l'ONF du ${jour}.`;
  return t.length <= max ? t : undefined;
}
