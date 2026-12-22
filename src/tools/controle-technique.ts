/**
 * The prices of the vehicle inspection (vie/controle-technique.ts), answered by annuaire_services_publics when the
 * question is about the contrôle technique: the centres nearest the place asked (or every centre, by commune), each
 * with the price of the inspection and of the re-inspection for the vehicle and energy asked (a private car on petrol
 * when none is said, and said so), each price with its day. The same lines as the block of /carburants. Never a
 * ranking said as a judgement: the order is the distance, or the commune.
 */
import { distanceKm } from "../geo.js";
import { resolvePlace } from "../places/resolve.js";
import * as ct from "../vie/controle-technique.js";
import { credits, de, fr, jourDuFichier, notFound, text } from "./format.js";

/** Whether `quoi` asks about the vehicle inspection. */
export const CONTROLE = /contr[ôo]le[s]? technique|contre[- ]visite|\bct\b.*(?:voiture|auto|moto)|(?:voiture|auto|moto).*\bct\b/i;

/** The kind of vehicle asked, in a resident's words; the dataset's ids (vehicules of the JSON). */
const VEHICULE: [RegExp, number][] = [
  [/4 ?x ?4|tout[- ]terrain|\bsuv\b/i, 2],
  [/collection/i, 3],
  [/camionnette|utilitaire|fourgon/i, 4],
  [/camping[- ]car/i, 5],
  [/cyclomoteur|scooter|mobylette|\b50 ?cm/i, 6],
  [/\bmoto|motocyclette/i, 7],
  [/tricycle|side[- ]car/i, 8],
  [/\bquad/i, 9],
  [/voiturette|sans permis/i, 10],
];
const ENERGIE: [RegExp, number][] = [
  [/diesel|gazole|gasoil/i, 2],
  [/\bgaz\b|\bgpl\b/i, 3],
  [/hybride/i, 4],
  [/[ée]lectrique/i, 5],
];
/** Two-wheelers and the like have one energy, the dataset's « toutes énergies ». */
const DEUX_ROUES = new Set([6, 7, 8, 9, 10]);

/** The vehicle and the energy asked, and whether each was said or is the default. */
export function asked(quoi: string) {
  const v = VEHICULE.find(([re]) => re.test(quoi))?.[1];
  const vehicule = v ?? 1;
  const e = ENERGIE.find(([re]) => re.test(quoi))?.[1];
  const energie = DEUX_ROUES.has(vehicule) ? 6 : e ?? 1;
  return { vehicule, energie, defaut: v == null || (!DEUX_ROUES.has(vehicule) && e == null) };
}

export const PAGE = "https://rundata.re/carburants#controle-technique";
const MAX = 8;

export function controleTechniqueAnswer(quoi: string, lieu: string | undefined, now = new Date()) {
  const res = lieu?.trim() ? resolvePlace(lieu) : null;
  if (lieu?.trim() && !res) return notFound(lieu);
  const { vehicule, energie, defaut } = asked(quoi);
  const quel = `${ct.VEHICULES[vehicule]}, ${ct.ENERGIES[energie]}`;
  const p = res?.lieu;
  const found = ct.CENTRES.flatMap((c) => {
    const t = ct.tarifOf(c, vehicule, energie);
    return t ? [{ c, t, d: p ? distanceKm(p.lon, p.lat, c.lon, c.lat) : null }] : [];
  });
  const ranked = (p ? [...found].sort((a, b) => a.d! - b.d!) : [...found].sort((a, b) => a.c.commune.localeCompare(b.c.commune, "fr") || a.c.nom.localeCompare(b.c.nom, "fr"))).slice(0, p ? MAX : found.length);
  const sources = credits([ct.SOURCE]);
  if (!ranked.length) {
    return text({
      resume: `Aucun centre de contrôle technique de La Réunion n'a déclaré de prix pour « ${quel} ».`,
      page: PAGE,
      sources,
    });
  }
  const first = ranked[0];
  const l0 = ct.ligne(first.c, first.t, now);
  return text({
    resume:
      (p
        ? `Le centre de contrôle technique le plus proche ${de(p.nom)} : ${first.c.nom}, ${first.c.adresse}, ${first.c.commune} (à ${fr(Math.round(first.d! * 10) / 10)} km). `
        : `${found.length} centres de contrôle technique ont déclaré un prix pour ce véhicule à La Réunion, classés par commune. `) +
      `Visite (${quel}) : ${l0.visite}\u00a0; contre-visite : ${l0.contre_visite}\u00a0; ${ct.tarifDit(ct.jourDu(first.t), now)}.`,
    vehicule: ct.VEHICULES[vehicule],
    energie: ct.ENERGIES[energie],
    choix: defaut ? `Véhicule ou énergie non précisés : ${quel}. D'autres véhicules et énergies sont sur la page.` : undefined,
    resultats: ranked.map(({ c, t, d }) => ({
      ...ct.ligne(c, t, now),
      adresse: c.adresse,
      distance_km: d != null ? Math.round(d * 10) / 10 : undefined,
      telephone: c.telephone,
      site: c.site,
    })),
    avertissements: [ct.A_SAVOIR],
    mis_a_jour: jourDuFichier(ct.LU_LE),
    page: PAGE,
    sources,
  });
}
