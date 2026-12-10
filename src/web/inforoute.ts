/**
 * POST /trafic/inforoute: a « COMMUNIQUÉ INFOROUTE » of the Région Réunion, read by the team's script in the e-mail the
 * Région sends (src/inforoute.ts). The team's script only (header rundata-jeton), never a page nor a form. Published at
 * once, without moderation: a road closed tonight cannot wait. A module of its own, as web/communiques.ts.
 */
import { equipe } from "../app.js";
import { bodyText } from "../http.js";
import * as inforoute from "../inforoute.js";

export const INFOROUTE_PATH = "/trafic/inforoute";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

/** 201 written, 200 already written (same key) or corrected (same key and issue, another end or text, still shown), 422 with the fields that do not hold, 401 without the token, 429 past the day's cap. */
export async function inforoutePost(request: Request, now = new Date()): Promise<Response> {
  if (request.method !== "POST") return json({ erreur: "méthode" }, 405);
  if (!equipe(request.headers)) return json({ erreur: "jeton" }, 401);
  let body: unknown;
  try {
    body = JSON.parse((await bodyText(request, 12000)) ?? "");
  } catch {
    return json({ erreur: "invalide" }, 422);
  }
  const read = inforoute.lire(body, now);
  if ("erreurs" in read) return json({ erreurs: read.erreurs }, 422);
  const issue = await inforoute.enregistrer(read.communique, now, read.remplace);
  if (issue === "ok") return json({ ok: true }, 201);
  if (issue === "corrige") return json({ ok: true, corrige: true }, 200);
  if (issue === "deja") return json({ ok: true, deja: true }, 200);
  return json({ erreur: issue }, issue === "limite" ? 429 : 503);
}
