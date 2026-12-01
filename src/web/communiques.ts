/**
 * POST /propositions/communique: the events the team's script reads in the press releases organisers send to
 * contact@rundata.re, handed to the moderation of the proposals (src/propositions.ts `enregistrerCommunique`). A module
 * of its own, so that the clubs' pages do not take the Worker's whole app (app.ts, for `equipe`) with them.
 */
import { equipe } from "../app.js";
import { bodyText } from "../http.js";
import * as propositions from "../propositions.js";
import { COMMUNES } from "./propositions.js";

/** POST /propositions/communique: the team's script only (header rundata-jeton), never a page nor a form. */
export const COMMUNIQUE_PATH = "/propositions/communique";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

/**
 * One event the team's script read in a press release an organiser sent to contact@rundata.re, as JSON: the fields of
 * the form (titre, date, debut, fin, commune, lieu, organisateur, description, prix, lien), `recu_le`, the day the
 * press release came, today or before, `de_organisateur`, the organiser's name in its « de » form (« du Théâtre Luc
 * Donat »), and `annee_a_confirmer: true` when no year was written (its date then within six months of `recu_le`). Checked as the form is, without the e-mail, the consent nor « vous êtes »;
 * never repeated. Written « à modérer » with nothing about its sender (propositions.enregistrerCommunique). No
 * Turnstile: the team's secret, compared in constant time (app.ts `equipe`), is the door; 401 without it.
 */
export async function communique(request: Request, now = new Date()): Promise<Response> {
  if (request.method !== "POST") return json({ erreur: "méthode" }, 405);
  if (!equipe(request.headers)) return json({ erreur: "jeton" }, 401);
  let body: unknown;
  try {
    body = JSON.parse((await bodyText(request, 8000)) ?? "");
  } catch {
    return json({ erreur: "invalide" }, 422);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ erreur: "invalide" }, 422);
  const o = body as Record<string, unknown>;
  const f = new URLSearchParams();
  for (const k of ["titre", "date", "debut", "fin", "commune", "lieu", "organisateur", "description", "prix", "lien"]) if (typeof o[k] === "string") f.set(k, o[k] as string);
  const today = new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const recu = typeof o.recu_le === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.recu_le) && o.recu_le <= today ? o.recu_le : undefined;
  const read = propositions.lireProposition(f, COMMUNES, now, undefined, true);
  const de = typeof o.de_organisateur === "string" ? o.de_organisateur.replace(/\s+/g, " ").trim() : "";
  const aConfirmer = o.annee_a_confirmer === true;
  // A year not written: the next date within ANNEE_A_CONFIRMER_MOIS of the reception, never further (the script's rule, checked here too).
  const proche = !aConfirmer || (recu && typeof o.date === "string" && o.date <= propositions.addMonths(recu, propositions.ANNEE_A_CONFIRMER_MOIS));
  const erreurs = [...("erreurs" in read ? read.erreurs : []), ...(recu ? [] : ["recu_le"]), ...(o.repete ? ["repete"] : []),
    ...(de.length <= 130 && propositions.formeDe(de) ? [] : ["de_organisateur"]), ...(proche ? [] : ["annee_a_confirmer"])];
  if (erreurs.length || "erreurs" in read) return json({ erreurs }, 422);
  const issue = await propositions.enregistrerCommunique(read.proposition, { communique: recu!, de, ...(aConfirmer ? { annee: "a_confirmer" as const } : {}) }, now);
  return issue === "ok" ? json({ ok: true }, 201) : json({ erreur: issue }, issue === "limite" ? 429 : 503);
}
