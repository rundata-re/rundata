import type { Cache } from "../cache.js";
import { constatEnMots, etat, jour, jourHeure, publiques, siteDe, type Public } from "../sans-reponse.js";
import { PATH } from "../web/sans-reponse.js";
import { SITE_URL } from "./citer.js";
import { text } from "./format.js";
import { why } from "../types.js";

const STATUTS = { injoignable: "sans réponse", bloque: "répond, mais pas aux lectures de rundata.re", revenu: "répond de nouveau" } as const;

const plain = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[’']/g, " ").replace(/\s+/g, " ").trim();

/**
 * A row asked for by « volcan », « eau », « Saint-Joseph », « OVPF »: its editor, theme, host or what it is missing, by
 * whole words (a plural too: « eau » finds « Eaux de La Possession »). As a part of a word, « eau » found « réseau ».
 */
export const matches = (l: Public, quoi: string) => {
  const mot = new RegExp(`(?:^|[^\\p{L}\\p{N}])${plain(quoi).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[sx]?(?:$|[^\\p{L}\\p{N}])`, "u");
  return [l.nom, l.theme, l.hote, l.manque ?? ""].some((x) => mot.test(plain(x)));
};

const accueil = (l: Public) => {
  try {
    return `${new URL(l.url).origin}/`;
  } catch {
    return `https://${l.hote}/`;
  }
};

function site(l: Public, n: number) {
  const statut = l.statut as keyof typeof STATUTS;
  return {
    site: siteDe(l.nom),
    statut: STATUTS[statut],
    depuis: jour(statut === "revenu" ? (l.revenu_le ?? l.premier_echec) : l.premier_echec, n),
    dernier_essai: l.dernier_essai ? jourHeure(l.dernier_essai, n) : undefined,
    constat: statut === "injoignable" ? constatEnMots(l.constat) : undefined,
    manque_ici: statut === "revenu" ? undefined : (l.manque ?? undefined),
    lien: accueil(l),
  };
}

/** sites_sans_reponse: the public sites that do not answer, all of them or those `quoi` names. */
export async function sitesSansReponse(cache: Cache, quoi?: string, now = new Date()) {
  const e = await etat(cache, now).catch((err: unknown) => (console.error("sites sans réponse : liste illisible", why(err)), undefined));
  // No list read: never « no site », the page's words.
  if (!e) return text({ avertissement: "liste non lue pour l'instant\u00a0: réessayer plus tard", page: `${SITE_URL}${PATH}` });
  const { lignes, passage, lu, pasRelue } = e;
  const all = publiques(lignes);
  const asked = quoi?.trim() ? all.filter((l) => matches(l, quoi.trim())) : all;
  const silent = asked.filter((l) => l.statut !== "revenu");
  const n = Math.floor(now.getTime() / 1000);
  const today = jour(n);
  const oldest = silent[0];
  const resume = silent.length
    ? `${silent.length} site${silent.length > 1 ? "s" : ""} public${silent.length > 1 ? "s" : ""} sans réponse ce ${today}${quoi?.trim() ? ` pour « ${quoi.trim()} »` : ""}, revérifié${silent.length > 1 ? "s" : ""} chaque jour\u00a0; le plus ancien depuis le ${jour(oldest.premier_echec, n)} (${siteDe(oldest.nom)}).`
    : `Aucun site public sans réponse ce ${today}${quoi?.trim() ? ` pour « ${quoi.trim()} »` : ""}, d'après la revérification quotidienne.`;
  // The day's check, the date of what is said (tools/fraicheur.ts): not the time of this call.
  // The last copy, served for a failed read and more than an hour old: said with its time, as the page says it.
  const avertissement = pasRelue ? `liste relue le ${jourHeure(Math.floor(lu.getTime() / 1000), n)}, heure de La Réunion\u00a0; pas relue depuis, elle a pu changer` : undefined;
  return text({ ...(avertissement && { avertissement }), resume, ...(passage && { derniere_verification: jourHeure(passage, n) }), sites: asked.map((l) => site(l, n)), page: `${SITE_URL}${PATH}` });
}
