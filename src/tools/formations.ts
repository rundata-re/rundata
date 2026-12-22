/**
 * Where to prepare a diploma in La Réunion (vie/formations.ts, the ONISEP's Idéo dataset), answered by
 * annuaire_services_publics when the question is about a formation (« où préparer un BTS tourisme », « CAP cuisine »):
 * the places that give it, those of the asked commune first. In alphabetical order, never ranked; the ONISEP named.
 */
import { resolvePlace } from "../places/resolve.js";
import * as formations from "../vie/formations.js";
import { a, credits, jourDuFichier, notFound, text } from "./format.js";

// The diplomas' kinds. BUT, BP and CAP are also words or abbreviations (« le but », « BP 26 », « Cap Méchant »): alone,
// they are read below, by their case and the word after them.
const SORTES = String.raw`(?:cap|bts|but|bp|dut|dnmade|bac pro|licence pro|master|mention compl[ée]mentaire)`;
const MOTS = new RegExp(String.raw`\bformations? (?:initiales?|pour|en|de|d')|\bpr[ée]parer (?:un|une) |\bdipl[ôo]mes? (?:de|d'|du|en|pour)\b|\bo[uù] (?:faire|passer|suivre) (?:(?:un|une|le|la|les|l') ?)?(?:${SORTES}|formations?)\b|\b(?:bts|dut|dnmade|bac pro|licence pro|master|mention compl[ée]mentaire)\b`, "iu");
// CAP, BUT, BP in capitals, not before a proper name; « cap » before a trade in lower case (« cap pâtissier »), never a
// cape of the island (« Cap Méchant », « cap La Houssaye », « cap méchant »).
const SIGLES = /\b(?:CAP|BUT|BP)\b(?! ?\d)(?! \p{Lu})/u;
const CAP_METIER = /\b[Cc]ap (?!(?:la|le|les|de|du|des|m[ée]chant|noir|blanc|jaune|bernard|champagne|homard|rond)\b)(?!l')\p{Ll}/u;

/** A formation asked: a diploma's kind, « formation(s) » or « préparer un/une »; « où faire / passer / suivre » only
 * before a diploma's kind or « formation ». Not a démarche (« où faire un passeport »), not a cape. */
export const FORMATION = { test: (q: string) => MOTS.test(q) || SIGLES.test(q) || CAP_METIER.test(q) };

/** The part of /ecoles that lists the same formations, commune by commune. */
export const PAGE_FORMATIONS = "https://rundata.re/ecoles#formations-initiales";

/** The places shown in one answer. */
const SHOWN = 15;
export const NOTE = "Formations initiales d'après l'ONISEP, sans l'apprentissage, que l'ONISEP ne donne pas ici (il est au catalogue des Carif-Oref) : les places, l'inscription et les dates se demandent à l'établissement, ou sur Parcoursup et Affelnet. rundata.re ne classe pas les formations.";

const row = (l: formations.Lieu) => ({
  nom: l.nom,
  commune: l.commune,
  uai: l.uai,
  formations: l.formations.map((f) => ({ intitule: f.intitule, niveau: f.niveau, fiche_onisep: f.fiche })),
});

export function formationsAnswer(quoi: string, lieu: string | undefined, lieux: formations.Lieu[] = formations.LIEUX, built = formations.BUILT) {
  const res = lieu?.trim() ? resolvePlace(lieu) : null;
  if (lieu?.trim() && !res) return notFound(lieu);
  const base = { avertissements: [NOTE], sources: credits([formations.SOURCE]), ...(built ? { mis_a_jour: jourDuFichier(built) } : {}) };
  if (!lieux.length) return text({ resume: "La liste des formations initiales n'est pas encore chargée.", ...base });
  const avecPage = { ...base, page: PAGE_FORMATIONS };
  const found = formations.cherche(quoi, lieux);
  if (!found.length) return text({ resume: "Aucune formation de ce nom dans la liste de l'ONISEP pour La Réunion : essayer un autre mot du diplôme (« BTS tourisme », « CAP cuisine »).", ...avecPage });
  const commune = res?.lieu.commune;
  const here = commune ? found.filter((l) => l.commune === commune) : [];
  const ordered = [...here, ...found.filter((l) => !here.includes(l))];
  const shown = ordered.slice(0, SHOWN);
  const rest = ordered.length - shown.length;
  const n = found.length;
  return text({
    resume: `${n} lieu${n > 1 ? "x" : ""} de formation à La Réunion` +
      (commune ? (here.length ? `, dont ${here.length} ${a(commune)}` : `, aucun ${a(commune)}`) : "") + ".",
    lieux: shown.map(row),
    autres: rest > 0 ? `${rest} autre${rest > 1 ? "s" : ""}, non listé${rest > 1 ? "s" : ""} ici : préciser le diplôme ou la commune.` : undefined,
    ...avecPage,
  });
}
