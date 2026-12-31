/**
 * The OVPF-IPGP's daily « bulletin préliminaire d'activité » (its alert level, the rockfalls and the earthquakes it
 * recorded the day before, those too small to be located included) and the last picture of one of its cameras on the
 * volcano. Taken up with the observatory's written agreement of 09/12/2026, on the condition that the source is clearly
 * said: « bulletin préliminaire d'activité du JJ-MM-AAAA de l'OVPF-IPGP », the bulletin's day written as the bulletin
 * writes it; « images OVPF-IPGP » under the pictures. The bulletin says itself that its figures are not all validated:
 * « données non validées » goes with them wherever they are shown.
 */
import { isScheduled, later } from "../budget.js";
import type { Cache, Cached } from "../cache.js";
import { getFile, getText } from "../http.js";
import { type SourceInfo, UpstreamError } from "../types.js";

export const BULLETIN_URL = "https://www.ipgp.fr/volcanoweb/reunion/Bulletin_quotidien/bulletin.html";
export const CAMERAS_URL = "https://www.ipgp.fr/volcanoweb/reunion/html_static_webcam/cameras-ovpf.html";
/** The first camera of the observatory's page, the summit seen from the Piton des Basaltes, refreshed every 5 minutes. */
export const CAMERA = {
  url: "https://www.ipgp.fr/volcanoweb/reunion/Cameras/cameraBasalte.jpg",
  vue: "Le Piton de la Fournaise depuis le Piton des Basaltes",
};
/** Under the picture on /volcan: its time is written on it by the observatory (« 09/12/2026 03-30-21 TU »). */
export const CAMERA_HEURE = "Son heure est écrite dessus, en temps universel (TU)\u00a0: 4\u00a0h de plus à La Réunion.";
/** Where the site serves that picture (web/site.ts): the pages take their pictures from rundata.re alone. */
export const CAMERA_PATH = "/volcan/camera.jpg";
/**
 * Served at CAMERA_PATH when no picture is kept and the observatory does not answer: the figure of /volcan shows this
 * sentence in place of a broken picture. Same size as the camera's, 16:9. Its colours follow the phone's theme, dark
 * too (a picture does not see the site's own choice of theme, only the phone's). Its text on two lines at 60, about
 * 18 px on a phone 390 px wide.
 */
export const CAMERA_ABSENTE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><style>rect{fill:#f6f2ea}text{fill:#14202b}@media (prefers-color-scheme:dark){rect{fill:#14202b}text{fill:#f6f2ea}}</style><rect width="1280" height="720"/><text x="640" y="340" font-family="sans-serif" font-size="60" text-anchor="middle">Image de la caméra</text><text x="640" y="430" font-family="sans-serif" font-size="60" text-anchor="middle">indisponible pour le moment</text></svg>`;

/** Agreed by the OVPF-IPGP in writing, 09/12/2026. */
export const ACCORD = "accord écrit de l'OVPF-IPGP du 09/12/2026";

export const SOURCE: SourceInfo = {
  id: "ovpf_bulletin_quotidien",
  nom: "Bulletin préliminaire d'activité de l'Observatoire volcanologique du Piton de la Fournaise (OVPF-IPGP)",
  organisme: "OVPF-IPGP",
  licence: `Repris avec l'${ACCORD}, la source citée`,
  attribution: "OVPF-IPGP",
  url: BULLETIN_URL,
};

export const SOURCE_CAMERAS: SourceInfo = {
  id: "ovpf_cameras",
  nom: "Caméras de l'Observatoire volcanologique du Piton de la Fournaise (OVPF-IPGP)",
  organisme: "OVPF-IPGP",
  licence: `Reprises avec l'${ACCORD}, la source citée`,
  attribution: "images OVPF-IPGP",
  url: CAMERAS_URL,
};

/** The bulletin's own warning, said with its figures. */
export const NON_VALIDEES = "données non validées";
/** Under the camera's picture, as the observatory asks. */
export const IMAGES = "images OVPF-IPGP";
/** The mention the observatory asks for, with the bulletin's day as it writes it (« 07-12-2026 »). */
export const mention = (jour?: string) => `bulletin préliminaire d'activité ${jour ? `du ${jour} ` : ""}de l'OVPF-IPGP`;

export interface Plus {
  /** Its duration magnitude, as written (« 1.48 »), a number. */
  magnitude: number;
  duree_s?: number;
}

export interface Comptes {
  nombre: number;
  /** Absent for a count of 0, whose strongest the bulletin writes « 0.00 » (15/12/2026). */
  plus_fort?: Plus;
}

export interface Bulletin {
  /** The day the bulletin is of, as it writes it, « 07-12-2026 ». */
  jour: string;
  /** When it was made, ISO (UTC), when it says. */
  cree?: string;
  niveau: string;
  eboulements?: { nombre: number; zones: string[] };
  vt_sommitaux?: Comptes;
  vt_profonds?: Comptes;
  locaux?: Comptes;
}

const FRESH_SECONDS = 30 * 60;
const CAMERA_FRESH_SECONDS = 5 * 60;
/**
 * How long Cloudflare's edge keeps the picture for the reads above: as long as our own copies, the observatory's
 * rhythm. Its file says no Cache-Control, only Last-Modified and an ETag: the edge kept it up to two hours, and the time
 * said was that old (13:50 given at 15:17 on 18/12/2026, the picture of 15:10 on the observatory's site; reads « in
 * 0.0 s » in the logs, no request having gone to the observatory).
 */
export const CAMERA_EDGE_SECONDS = CAMERA_FRESH_SECONDS;
/**
 * How long a read of the camera may take. A view waits 12 s at most: its reads took 3.1 s at the 95th percentile, 5 s at
 * the 99th, 11 s at most (Worker, 05-12/12/2026). The scheduled event, which no one waits for, was cut at 12 s 13 times a
 * day from 10 to 12/12/2026, and keeps the time of the previous picture then: it waits longer.
 */
export const CAMERA_TIMEOUT_MS = 30_000;
export const CAMERA_TIMEOUT_VIEW_MS = 12_000;
/** How long a view waits for the camera when the observatory's site is already known not to answer (`camera`). */
export const CAMERA_MUETTE_MS = 1_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** The page's text, its tags as spaces: « &eacute; » and the like are Latin-1 letters, decoded by their code. */
export function plainText(html: string): string {
  const named: Record<string, number> = { eacute: 233, egrave: 232, ecirc: 234, agrave: 224, acirc: 226, ccedil: 231, ocirc: 244, icirc: 238, ucirc: 251, ugrave: 249, Eacute: 201, deg: 176 };
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<li>/gi, " • ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-zA-Z]+);/g, (all, n: string) => ENTITIES[n] ?? (named[n] ? String.fromCodePoint(named[n]) : all))
    .replace(/\s+/g, " ")
    .trim();
}

const num = (s: string | undefined) => (s == null ? undefined : Number(s.replace(",", ".")));

/** A count and its strongest event: « - Nombre de séismes … du 07-12-2026 : 12 … Durée : 12.24 s • Magnitude de durée : 1.48 ». */
function comptes(text: string, quoi: string): Comptes | undefined {
  const n = new RegExp(`Nombre de ${quoi} du \\d{2}-\\d{2}-\\d{4} : (\\d+)`).exec(text);
  if (!n) return undefined;
  // Its strongest, in the paragraph after the count and before the next « - Nombre ».
  const after = text.slice(n.index + n[0].length).split(" - Nombre ")[0];
  const m = /Magnitude de durée : (-?\d+(?:[.,]\d+)?)/.exec(after);
  const d = /Durée : (\d+(?:[.,]\d+)?) s/.exec(after);
  const nombre = Number(n[1]);
  return { nombre, ...(nombre > 0 && m && { plus_fort: { magnitude: num(m[1])!, ...(d && { duree_s: num(d[1]) }) } }) };
}

/** The bulletin's figures, as it writes them; a page without its day or its level is not a bulletin we can read. */
export function parseBulletin(html: string): Bulletin {
  const text = plainText(html);
  const jour = /Bulletin préliminaire d'activité du (\d{2}-\d{2}-\d{4})/.exec(text)?.[1];
  const niveau = /Niveau d'alerte : (.+?) (?:Sismologie|Déformations|Géochimie)\b/.exec(text)?.[1]?.trim();
  if (!jour || !niveau) throw new Error("bulletin de l'OVPF illisible : jour ou niveau d'alerte absent");
  const c = /Bulletin créé le (\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2}) TU/.exec(text);
  const e = /Nombre d'éboulements du \d{2}-\d{2}-\d{4} : (\d+)/.exec(text);
  // « Zones concernées par les éboulements : • Cone sommital • Enclos • Hors Enclos », up to the next count.
  const z = text.indexOf("Zones concernées par les éboulements :");
  const zones = e && z >= 0 ? text.slice(z).split(" - Nombre ")[0].split("•").slice(1).map((x) => x.trim()).filter(Boolean) : [];
  const vs = comptes(text, "séismes volcano-tectoniques \\(VT\\) sommitaux");
  const vp = comptes(text, "séismes volcano-tectoniques \\(VT\\) profonds");
  const lo = comptes(text, "séismes locaux \\(en dehors du massif du Piton de la Fournaise\\)");
  return {
    jour,
    ...(c && { cree: `${c[3]}-${c[2]}-${c[1]}T${c[4]}Z` }),
    niveau,
    ...(e && { eboulements: { nombre: Number(e[1]), zones } }),
    ...(vs && { vt_sommitaux: vs }),
    ...(vp && { vt_profonds: vp }),
    ...(lo && { locaux: lo }),
  };
}

/**
 * The last bulletin, read every 30 minutes at most: the observatory makes one a day, around 05:00 UTC. Once its site is
 * found silent, a view gets the copy at once, the next try going on after the answer; the scheduled event waits for it
 * (31/12/2026: the site silent for 13 days, /volcan built in 12 to 13 s each time a try fell on a view).
 */
export async function bulletin(cache: Cache): Promise<Cached<Bulletin>> {
  return cache.island("volcan:ovpf:bulletin", FRESH_SECONDS, async () => parseBulletin(await getText(SOURCE.id, BULLETIN_URL, 12_000)), undefined, true);
}

/**
 * When the camera's last picture was taken, its Last-Modified, ISO; read every 5 minutes at most, kept by the data
 * center alone (no write to KV for a time that changes every 5 minutes). As the bulletin, not waited for by a view once
 * found silent. `muet`: whether the observatory's site is already known not to answer (the bulletin's copy, in KV for
 * every data center): a data center that has not found it out itself, with no copy of its own to serve, then waits for
 * the camera CAMERA_MUETTE_MS only, its read going on after the answer.
 */
export async function camera(cache: Cache, muet?: Promise<boolean>): Promise<Cached<{ prise: string }>> {
  const lue = readPrise(cache);
  if (!muet || isScheduled()) return lue;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const assez = muet.then((m) => (m ? new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), CAMERA_MUETTE_MS))) : lue));
  const got = await Promise.race([lue, assez]).finally(() => clearTimeout(timer));
  if (got) return got;
  later(lue.catch(() => undefined));
  throw new UpstreamError(SOURCE_CAMERAS.id, "site de l'observatoire déjà sans réponse, lecture poursuivie après la réponse");
}

function readPrise(cache: Cache): Promise<Cached<{ prise: string }>> {
  return cache.get("volcan:ovpf:camera", CAMERA_FRESH_SECONDS, async () => {
    const debut = Date.now();
    const f = await getFile(SOURCE_CAMERAS.id, CAMERA.url, isScheduled() ? CAMERA_TIMEOUT_MS : CAMERA_TIMEOUT_VIEW_MS, CAMERA_EDGE_SECONDS);
    // Its time against the delay given, from the Worker: only the cut reads were in its logs (12/12/2026).
    console.log(`source ${SOURCE_CAMERAS.id} : image lue en ${((Date.now() - debut) / 1000).toFixed(1)} s`);
    const t = f.modifie ? Date.parse(f.modifie) : NaN;
    if (!Number.isFinite(t) || f.bytes.byteLength === 0) throw new Error("caméra de l'OVPF : image sans heure");
    const prise = new Date(t).toISOString();
    if (isScheduled()) await keepPicture(cache, prise, f.bytes);
    return { prise };
  }, undefined, true);
}

/**
 * The last picture the scheduled event read, in KV, for every data center: the route serves it when the observatory
 * does not answer and its data center keeps none (20/12/2026: the observatory silent since the day before, no picture
 * kept anywhere, the picture that says so under a caption of 17/12). Written by the scheduled event alone, once per
 * build of /volcan's copy, every 30 minutes, every 5 during an alert, without reading it before: the observatory takes
 * one every 5 minutes, so the picture has always changed since the build before.
 */
export const CAMERA_KV = "volcan:ovpf:camera:image";
export const CAMERA_KV_KEEP_SECONDS = 30 * 86_400;
interface Gardee {
  /** When it was taken, ISO (its Last-Modified). */
  prise: string;
  /** The JPEG, in base64. */
  jpeg: string;
}

const toB64 = (b: ArrayBuffer) => {
  const u = new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keepPicture(cache: Cache, prise: string, bytes: ArrayBuffer): Promise<void> {
  await cache.keep(CAMERA_KV, { prise, jpeg: toB64(bytes) } satisfies Gardee, CAMERA_KV_KEEP_SECONDS).catch((err: unknown) => console.error("volcan : image de la caméra de l'OVPF non gardée dans KV", err instanceof Error ? err.message : String(err)));
}

/** When the picture kept in KV was taken, ISO; none while none is kept: then no page announces one. */
export async function keptPrise(cache: Cache): Promise<string | undefined> {
  return (await cache.kept<Gardee>(CAMERA_KV).catch(() => undefined))?.value.prise;
}

// The Cache API of the data center (none in Node, where each request reads the camera).
const CAMERA_CACHE = "https://rundata.re/cache/ovpf-camera.jpg";
const CAMERA_MAX_AGE = 5 * 60;
/**
 * How long the data center keeps the last picture read, for when the observatory does not answer: served at once, with
 * its own time (Last-Modified), rather than an error after the read's whole delay (19/12/2026: 502 after 12 s for hours,
 * a broken picture on /volcan). The browser keeps that old picture one minute only.
 */
export const CAMERA_KEEP_SECONDS = 2 * 86_400;
export const CAMERA_STALE_MAX_AGE = 60;
/** When our read put the picture in the Cache API: its age, whatever duration the copy comes back with. */
const READ_AT = "x-rundata-lu";

const spentOf = (r: Response) => {
  const at = Number(r.headers.get(READ_AT));
  if (at > 0) return Math.max(0, Math.floor((Date.now() - at) / 1000));
  const age = Number(r.headers.get("age"));
  return Number.isFinite(age) ? Math.max(0, Math.floor(age)) : 0;
};

/** A copy of the Cache API as served to the browser: for what is left of its 5 minutes, or a minute if older. */
function served(hit: Response, spent: number): Response {
  const headers = new Headers(hit.headers);
  headers.delete(READ_AT);
  headers.delete("age");
  headers.set("cache-control", `public, max-age=${spent <= CAMERA_MAX_AGE ? CAMERA_MAX_AGE - spent : CAMERA_STALE_MAX_AGE}`);
  return new Response(hit.body, { status: 200, headers });
}

/** Reads the picture from the observatory and keeps it in the Cache API (CAMERA_KEEP_SECONDS). */
async function readCamera(store: globalThis.Cache | undefined): Promise<Response> {
  const f = await getFile(SOURCE_CAMERAS.id, CAMERA.url, CAMERA_TIMEOUT_VIEW_MS, CAMERA_EDGE_SECONDS);
  const headers = {
    "content-type": "image/jpeg",
    "x-content-type-options": "nosniff",
    ...(f.modifie && { "last-modified": f.modifie }),
  };
  await store
    ?.put(CAMERA_CACHE, new Response(f.bytes, { headers: { ...headers, "cache-control": `public, max-age=${CAMERA_KEEP_SECONDS}`, [READ_AT]: String(Date.now()) } }))
    .catch(() => undefined);
  return new Response(f.bytes, { headers: { ...headers, "cache-control": `public, max-age=${CAMERA_MAX_AGE}` } });
}

// A failed read with no picture kept, remembered in the Cache API: the views after it answer at once (web/site.ts, the
// picture that says so) rather than each waiting CAMERA_TIMEOUT_VIEW_MS for a site that does not answer (19/12/2026:
// 12.2 s per view of /volcan/camera.jpg while the observatory was silent). Past CAMERA_ECHEC_SECONDS, the next view
// still answers at once and reads the observatory after the answer, the mark put again before, so one view at a time.
const CAMERA_ECHEC = "https://rundata.re/cache/ovpf-camera-echec";
export const CAMERA_ECHEC_SECONDS = 90;

const markFailure = (store: globalThis.Cache | undefined) =>
  store?.put(CAMERA_ECHEC, new Response("", { headers: { "cache-control": `public, max-age=${CAMERA_KEEP_SECONDS}`, [READ_AT]: String(Date.now()) } })).catch(() => undefined);

/** The observatory read after the answer, unless a read failed lately: one view at a time, as above. */
async function readAfter(store: globalThis.Cache | undefined): Promise<void> {
  const failed = await store?.match(CAMERA_ECHEC).catch(() => undefined);
  if (failed && spentOf(failed) <= CAMERA_ECHEC_SECONDS) return;
  await markFailure(store);
  later(readCamera(store).catch(() => markFailure(store)));
}

/** No picture kept: read and waited for, unless a read failed lately, then the failure thrown at once. */
async function withoutPicture(store: globalThis.Cache | undefined): Promise<Response> {
  const failed = await store?.match(CAMERA_ECHEC).catch(() => undefined);
  if (failed) {
    const spent = spentOf(failed);
    if (spent > CAMERA_ECHEC_SECONDS) {
      await markFailure(store);
      later(readCamera(store).catch(() => markFailure(store)));
    }
    throw new Error(`caméra de l'OVPF : lecture ratée il y a ${spent} s, pas d'image gardée`);
  }
  return readCamera(store).catch(async (err: unknown) => {
    await markFailure(store);
    throw err;
  });
}

/**
 * The camera's last picture, as rundata.re serves it (CAMERA_PATH): read from the observatory once every 5 minutes at
 * most per data center, and kept by the browser for what is left of them. Older, the copy kept is served at once and
 * the observatory read after the answer for the next view, so a view never waits for a site that does not answer. With
 * no copy in the data center, the one the scheduled event kept in KV, the same way; with none at all, the read is
 * waited for, and its failure thrown.
 */
export async function cameraImage(cache?: Cache): Promise<Response> {
  const store = typeof caches === "undefined" ? undefined : await caches.open("ovpf-camera").catch(() => undefined);
  const hit = await store?.match(CAMERA_CACHE).catch(() => undefined);
  if (!hit) {
    const gardee = cache && (await cache.kept<Gardee>(CAMERA_KV).catch(() => undefined));
    if (!gardee) return withoutPicture(store);
    await readAfter(store);
    return new Response(fromB64(gardee.value.jpeg), {
      headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff", "last-modified": new Date(gardee.value.prise).toUTCString(), "cache-control": `public, max-age=${CAMERA_STALE_MAX_AGE}` },
    });
  }
  const spent = spentOf(hit);
  if (spent > CAMERA_MAX_AGE) {
    later(readCamera(store).catch((err: unknown) => console.error("volcan : image de la caméra de l'OVPF non relue, dernière image gardée servie", err instanceof Error ? err.message : String(err))));
  }
  return served(hit, spent);
}
