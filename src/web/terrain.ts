/**
 * /terrain: the fiche of an address, for whoever buys, rents or builds (asked for in the real-estate groups). A form,
 * and with `?adresse=` the same fiche as the connector's fiche_terrain (tools/terrain.ts ficheDonnees): one object, so
 * that the page never says more nor less than the tool. Read at each view from the sources, through their cache; the
 * page itself is never kept (no-store): its address is what someone typed. In the validated words (20/11/2026).
 * /fiche-terrain and /immobilier lead here (site.ts ALIASES). /terrain?commune=<slug>, from a commune's page, prefills
 * the commune: the address typed without one gets it.
 */
import { INSEE } from "../places/insee.js";
import { nombre } from "../tools/format.js";
import { a as aCommune } from "../articles.js";
import { communeOf, type ficheDonnees } from "../tools/terrain.js";
import type { Alerte } from "./data.js";
import { connectorCta, crumbBar, crumbs, webPage } from "./domains.js";
import { brut, href as lienSur, html, type Html } from "./html.js";
import { ask, layout } from "./pages.js";
import type { PlacePage } from "./places.js";

export const PATH = "/terrain";
export const ALIASES = ["/fiche-terrain", "/immobilier"];
export const NOM = "Terrain";
const N = " ";
const q = (s: string) => html`«${N}${s}${N}»`;

// the validated words (20/11/2026), the no-break spaces theirs.
export const TITLE = `Fiche terrain${N}: PLU, risques, prix · La Réunion (974)`;
const META = `Une adresse à La Réunion (974)${N}: parcelle, zone du PLU, risques, prix médians des ventes voisines, loyers, fibre et antennes, d'après les sources publiques.`;
const H1 = "Fiche d'une adresse à La Réunion";
const LEAD = `Avant d'acheter, de louer ou de construire${N}: ce que les données publiques disent d'une adresse, chacune avec sa source et sa date.`;
const LABEL = "Adresse ou lieu-dit";
// A public street, without a number: never someone's address.
const EXEMPLE = "Rue de Paris, Saint-Denis";
const BOUTON = "Voir la fiche";
// No sentence on what is kept: nothing personal is (the data center's cache keeps the fiche's entries 3 days at most,
// providers/terrain.ts GARDE_TAPEE).
const AIDE = "Le numéro, la rue et la commune donnent le point le plus juste.";
const INTROUVABLE = `Cette adresse n'a pas été trouvée à La Réunion. Essayez avec le numéro, la rue et la commune, ou avec le nom d'un lieu-dit.`;
const VERIFIEZ = "Vérifiez sur la carte que c'est le bon endroit avant de lire la fiche.";
const GARDES = {
  cadastre: `Le cadastre ne prouve pas la propriété${N}: seul l'acte notarié le fait.`,
  plu: `La zone du PLU ne dit pas tout${N}: le règlement, les servitudes et le certificat d'urbanisme de la mairie font foi.`,
  prix: "Prix médians des ventes enregistrées autour du point (DVF), pas l'estimation d'un bien.",
  loyers: "Loyers d'annonce estimés pour la commune (ANIL), pas le loyer d'un logement.",
  fibre: `Part des logements éligibles dans la commune${N}: éligible ne veut pas dire raccordé. Pour votre adresse${N}: `,
  risques: `Cette fiche ne remplace pas l'état des risques, obligatoire à la vente et à la location${N}: il se fait sur `,
};
const ARCEP = "https://maconnexioninternet.arcep.fr";
const GEORISQUES = "https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi";
// Never « sans risque » nor « zone sûre ».
const HORS_PPR = "hors des zones réglementées des plans de prévention des risques";
const NON_LU = `Source momentanément indisponible${N}: rechargez la page dans un instant.`;
/**
 * A part of the risks not read, in the tool's words when it gives a reason of its own (the service in maintenance,
 * 26/12/2026: never « dans un instant » for it), else NON_LU. The page says « vous »: « réessayez », where the tool keeps the infinitive. Without « Indisponible : » nor a final point: the row already has its « : » (26/12/2026).
 */
const luDe = (dit: string) => (dit.startsWith("indisponible") ? dit.replace(/^indisponible\u00a0: /, "").replace(/^./, (x) => x.toUpperCase()).replace(/réessayer plus tard$/, "réessayez plus tard") : NON_LU);
// The area's sales alone not read, the street's shown above it.
const SECTEUR_MUET = `Ventes du secteur alentour (environ 600${N}m sur 600${N}m)${N}: source momentanément indisponible, rechargez la page dans un instant.`;

/**
 * The tool's « ventes non lues : ni le Cerema ni Etalab n'ont répondu le 22/11 à 05:46, heure de La Réunion ; … »
 * (tools/terrain.ts nonLues): who did not answer and when, for the page's own sentence (wording validated on 22/11/2026).
 */
function muet(x: unknown): string | undefined {
  return typeof x === "string" ? /^ventes non lues\u00a0: (.+), heure de La Réunion/u.exec(x)?.[1] : undefined;
}

/** The tool's precision, in the validated words after « l'adresse a été placée »; undefined for a point that is sure. */
const PLACEE: Record<string, string> = {
  "milieu de la rue": "au milieu de la rue",
  "centre de la commune": "au centre de la commune",
  "centre du lieu-dit": "au lieu-dit",
  "centre du lieu-dit ou de la commune": "au centre du lieu-dit ou de la commune",
};

type Fiche = Awaited<ReturnType<typeof ficheDonnees>>;
type O = Record<string, unknown>;
const obj = (v: unknown): O | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as O) : undefined);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const communeName = (insee: unknown) => Object.keys(INSEE).find((c) => INSEE[c] === insee);
const block = (id: string, title: string, inner: Html, garde?: Html | string) =>
  html`<section aria-labelledby="h-${id}"><div class="sec-h"><h2 id="h-${id}">${title}</h2></div><div class="card">${inner}${garde ? html`<p class="note">${garde}</p>` : ""}</div></section>`;
const li = (k: string, v: Html | string) => html`<li><b>${k}</b>${N}: ${v}</li>`;

/** The address asked: what was typed, with the commune of the page it came from when it names none. */
export function asked(adresse: string, commune?: PlacePage): string {
  const a = adresse.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!a || !commune || communeOf(a) || a.toLowerCase().includes(commune.nom.toLowerCase())) return a;
  return `${a}, ${commune.nom}`;
}

/**
 * Before the fiche, when its point may not be the place asked: the tool's own doubt (avertissement), or a point placed
 * at a street's middle, a place's or a commune's centre; and the commune it fell in when another than the one typed.
 */
export function doubt(adresse: string, fiche: O): string | undefined {
  const lieu = obj(fiche.lieu);
  const precision = str(lieu?.precision) ?? "";
  const placee = PLACEE[precision];
  if (!placee && !fiche.avertissement) return undefined;
  const typed = communeOf(adresse);
  const found = str(lieu?.insee);
  const ailleurs = typed && found && typed !== found ? html` Le point trouvé est ${aCommune(communeName(found) ?? found)}, pas ${aCommune(communeName(typed) ?? typed)}.` : "";
  // VERIFIEZ: the site's sentence, as it was written here.
  return html`<p><b>Lieu incertain${N}:</b> l'adresse a été placée ${placee ?? `(${precision})`}, ${q(str(lieu?.label) ?? "")}. ${brut(VERIFIEZ)}${ailleurs}</p>`.texte;
}

const mapLink = (lon: number, lat: number) =>
  html`<a href="https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lon}#map=18/${lat}/${lon}" rel="noopener">Voir le point sur la carte (OpenStreetMap)</a>`;

function place(fiche: O): Html {
  const lieu = obj(fiche.lieu)!;
  const lon = Number(lieu.lon);
  const lat = Number(lieu.lat);
  const alt = typeof fiche.altitude_m === "number" ? `${nombre(fiche.altitude_m)}${N}m` : undefined;
  return block(
    "lieu",
    "Le point retenu",
    html`<p>${str(lieu.label) ?? ""} <span class="note">(${str(lieu.precision) ?? ""})</span></p>
<ul class="plain">${alt ? li("Altitude", alt) : ""}${li("Coordonnées", `${lat}, ${lon}`)}</ul>
<p>${mapLink(lon, lat)}</p>`,
  );
}

function cadastre(fiche: O): Html {
  const c = fiche.cadastre;
  const p = obj(c);
  const inner = p
    ? html`<ul class="plain">${li("Parcelle", html`section ${String(p.section)}, n°${N}${String(p.numero)}`)}${li("Surface cadastrale", `${Number(p.contenance_m2).toLocaleString("fr-FR")}${N}m²`)}${li("Identifiant", String(p.idu))}</ul>`
    : html`<p>${str(c) ?? NON_LU}</p>`;
  return block("cadastre", "Cadastre", inner, GARDES.cadastre);
}

function urbanisme(fiche: O): Html {
  const z = obj(fiche.urbanisme);
  const inner = z
    ? html`<ul class="plain">${li("Zone", html`${String(z.zone)}${z.libelle ? html` (${String(z.libelle)})` : ""}`)}${z.type ? li("Type", String(z.type)) : ""}${z.document ? li("Document", String(z.document)) : ""}${z.approuve_le ? li("Approuvé le", String(z.approuve_le)) : ""}</ul>
<p><a href="${lienSur(String(z.voir_le_reglement))}" rel="noopener">Le règlement sur le Géoportail de l'urbanisme</a></p>`
    : html`<p>${str(fiche.urbanisme) ?? NON_LU}</p>`;
  return block("plu", "Urbanisme (PLU)", inner, GARDES.plu);
}

function risques(fiche: O, vague: boolean): Html {
  const r = obj(vague ? fiche.risques_dans_la_commune : fiche.risques) ?? {};
  const top = html`<p class="note">${GARDES.risques}<a href="${GEORISQUES}" rel="noopener">Géorisques</a>.</p>`;
  const rows: Html[] = [];
  if (!vague) {
    const ppr = r.plans_de_prevention;
    if (Array.isArray(ppr)) {
      for (const p of ppr.map(obj)) if (p) rows.push(li(String(p.plan).replace(/^./, (x) => x.toUpperCase()), html`${String(p.au_point)}${p.approuve_ou_revise_le ? html`, approuvé ou révisé le ${String(p.approuve_ou_revise_le)}` : ""}. <a href="${lienSur(String(p.voir_sur_la_carte))}" rel="noopener">La carte</a>`));
    } else if (typeof ppr === "string") {
      // The tool's sentence for no zone at the point is the connector's; the page says it in the validated words.
      rows.push(li("Plans de prévention", ppr.startsWith("le point n'est dans aucune") ? `le point est ${HORS_PPR} (la commune peut en avoir ailleurs)` : ppr));
    }
  }
  const cat = obj(r.catastrophes_naturelles);
  if (cat) {
    const last = Array.isArray(cat.derniers) ? cat.derniers.map(obj).filter(Boolean) as O[] : [];
    rows.push(li("Catastrophes naturelles dans la commune", html`${String(cat.arretes_dans_la_commune)} arrêté${Number(cat.arretes_dans_la_commune) > 1 ? "s" : ""}${last.length ? html`, les derniers${N}: ${last.map((c, i) => html`${i ? `${N}; ` : ""}${String(c.evenement)} du ${String(c.du)} au ${String(c.au)}`)}` : ""}${cat.lu ? ` (${String(cat.lu)})` : ""}`));
  } else if (typeof r.catastrophes_naturelles === "string") rows.push(li("Catastrophes naturelles", luDe(r.catastrophes_naturelles)));
  const mvt = obj(r.mouvements_de_terrain_recenses);
  if (mvt) rows.push(li("Mouvements de terrain recensés à moins de 500 m", `${String(mvt.nombre)}${mvt.lu ? ` (${String(mvt.lu)})` : ""}`));
  else if (typeof r.mouvements_de_terrain_recenses === "string") rows.push(li("Mouvements de terrain recensés", luDe(r.mouvements_de_terrain_recenses)));
  for (const [k, name] of [["seisme", "Séisme"], ["radon", "Radon"], ["cyclone_et_volcan", "Cyclone et volcan"]] as const) if (str(r[k])) rows.push(li(name, str(r[k])!));
  return html`<section aria-labelledby="h-risques"><div class="sec-h"><h2 id="h-risques">Risques</h2></div><div class="card">${top}<ul class="plain">${rows}</ul></div></section>`;
}

function prix(fiche: O): Html {
  const m = obj(fiche.marche_immobilier);
  const quiet = muet(fiche.marche_immobilier);
  if (!m) return block("prix", "Prix des ventes voisines", html`<p>${quiet ? `Prix des ventes non lus${N}: ${quiet}. Réessayez plus tard.` : NON_LU}</p>`, GARDES.prix);
  const kind = (name: string, k: unknown) => {
    const x = obj(k);
    if (!x) return "";
    return html`<tr><th scope="row">${name}</th><td>${String(x.ventes)}</td><td>${str(x.prix_m2_median) ?? "—"}</td><td>${str(x.prix_median) ?? str(x.note) ?? "—"}</td></tr>`;
  };
  const voie = obj(m.sur_la_voie);
  const street = voie ? html`<p>${String(voie.voie)}${N}: ${str(voie.note) ?? str(voie.non_lues) ?? `${voie.ventes} ventes depuis ${voie.depuis}`}</p>` : "";
  // The area's sales not read, the street's read (tools/terrain.ts `secteur`): the street said, as in the tool's summary.
  if (m.secteur) {
    const q = muet(m.secteur);
    return block("prix", "Prix des ventes voisines", html`${street}<p>${q ? `Ventes du secteur alentour (environ 600${N}m sur 600${N}m) non lues${N}: ${q}. Réessayez plus tard.` : SECTEUR_MUET}</p>`, GARDES.prix);
  }
  return block(
    "prix",
    "Prix des ventes voisines",
    html`<p>${String(m.perimetre)}, depuis ${String(m.depuis)}.</p>
<div class="table-wrap"><table class="drought niveaux"><caption class="sr">Ventes enregistrées autour du point</caption><thead><tr><th scope="col">Bien</th><th scope="col">Ventes</th><th scope="col">Prix médian au m²</th><th scope="col">Prix médian</th></tr></thead>
<tbody>${kind("Maisons", m.maisons)}${kind("Appartements", m.appartements)}${kind("Terrains nus", m.terrains_nus)}</tbody></table></div>${street}`,
    GARDES.prix,
  );
}

function loyers(fiche: O): Html | "" {
  const l = obj(fiche.loyers_d_annonce);
  if (!l) return "";
  const kinds = Object.values(l).map(obj).filter((x): x is O => !!x && "loyer_m2_charges_comprises" in x);
  return block(
    "loyers",
    `Loyers d'annonce ${aCommune(String(l.commune))}`,
    html`<ul class="plain">${kinds.map((k) => li(String(k.logement), `${String(k.loyer_m2_charges_comprises)} charges comprises (entre ${String(k.intervalle_95)})`))}</ul>`,
    GARDES.loyers,
  );
}

function fibre(fiche: O): Html | "" {
  const n = obj(fiche.internet_dans_la_commune);
  if (!n) return "";
  return block(
    "fibre",
    "Fibre et internet",
    html`<p>${String(n.eligibles_a_la_fibre)} des logements et locaux professionnels de la commune sont éligibles à la fibre, au ${String(n.au)}.</p>`,
    html`${GARDES.fibre}<a href="${ARCEP}" rel="noopener">Ma connexion internet (Arcep)</a>.`,
  );
}

function antennes(fiche: O): Html | "" {
  const a = obj(fiche.antennes_a_moins_de_500_m);
  const m = obj(a?.antennes_mobiles);
  if (!a || !m) return "";
  const near = Array.isArray(m.plus_proches) ? (m.plus_proches.map(obj).filter(Boolean) as O[]) : [];
  // Each of the nearest supports as the sheet of /antennes says it: operators, systems and bands, state, day, azimuths.
  const support = (x: O) => {
    const ops = Array.isArray(x.operateurs) ? (x.operateurs.map(obj).filter(Boolean) as O[]) : [];
    const head = html`à ${String(x.distance_m)}${N}m${x.support_n != null ? html`, support n°${N}${String(x.support_n)}` : ""}${x.support || x.hauteur_m ? html` (${[x.support && String(x.support), x.hauteur_m && `${String(x.hauteur_m).replace(".", ",")}${N}m`].filter(Boolean).join(", ")})` : ""}${N}: ${ops.map((o) => String(o.operateur)).join(", ")}`;
    const detail = ops.map((o) => {
      const sys = Array.isArray(o.systemes) ? (o.systemes.map(obj).filter(Boolean) as O[]) : [];
      const rows = sys.map((y) => html`<li>${String(y.systeme)}${N}: ${String(y.etat)}, ${y.mise_en_service === "non publiée" ? "date de mise en service non publiée" : html`mise en service le ${String(y.mise_en_service)}`}${y.azimuts ? html`${N}; azimuts${N}: ${String(y.azimuts)}` : ""}</li>`);
      return html`<p><b>${String(o.operateur)}</b></p><ul>${rows}</ul>${o.azimuts ? html`<p>Azimuts des antennes${N}: ${String(o.azimuts)} (0${N}° = nord).</p>` : ""}`;
    });
    return html`<li><details><summary>${head}</summary>${detail}</details></li>`;
  };
  return block(
    "antennes",
    "Antennes à moins de 500 m",
    html`<p>${String(m.supports)} support${Number(m.supports) > 1 ? "s" : ""} d'antennes mobiles déclaré${Number(m.supports) > 1 ? "s" : ""} à l'ANFR${near.length ? html`, le plus proche à ${String(near[0].distance_m)}${N}m` : ""} (fichier du ${String(m.fichier_du)}).</p>${
      near.length ? html`<ul class="antproches">${near.map(support)}</ul>${m.puissance ? html`<p>Puissance d'émission${N}: ${String(m.puissance)}.</p>` : ""}` : ""}`,
    html`${String(a.note).split(". ")[0] + "."} Valeurs déclarées par les opérateurs à l'ANFR, pas des mesures.`,
  );
}

function couverture(fiche: O): Html | "" {
  const c = obj(fiche.couverture_mobile_declaree);
  if (!c) return "";
  const ops = Array.isArray(c.operateurs) ? (c.operateurs.map(obj).filter(Boolean) as O[]) : [];
  const carte = html`<a href="/antennes#h-couv">Zones sans couverture déclarée</a>`;
  const inner = ops.length
    ? html`<p>D'après les cartes de l'Arcep du ${String(c.trimestre)} (situation au ${String(c.situation_au)}).</p><div class="table-wrap"><table class="drought niveaux"><caption>Couverture mobile déclarée à ce point</caption><thead><tr><th scope="col">Opérateur</th><th scope="col">Internet 4G</th><th scope="col">Appels (2G, 3G)</th></tr></thead><tbody>${ops.map((o) => html`<tr><th scope="row">${String(o.operateur)}</th><td data-label="Internet 4G">${String(o.internet_4g)}</td><td data-label="Appels (2G, 3G)">${String(o.appels)}</td></tr>`)}</tbody></table></div>`
    : html`<p>${String(c.non_calculee).replace(/\s*: voir la carte des zones sans couverture déclarée\.$/, ".")}</p>`;
  return block("couverture", "Couverture mobile déclarée", html`${inner}<p>${carte}${N}: la carte de l'île.</p>`, String(c.note));
}

function sources(fiche: O): Html {
  const list = Array.isArray(fiche.sources) ? (fiche.sources.map(obj).filter(Boolean) as O[]) : [];
  return html`<section aria-labelledby="h-sources"><div class="sec-h"><h2 id="h-sources">Sources</h2></div><p class="sources">${list.map((s, i) => html`${i ? ", " : ""}${String(s.source)} (${String(s.licence)})`)}.</p></section>`;
}

/** The form: the address typed kept in it, the commune of the page it came from as a hidden field. */
export function form(adresse = "", commune?: PlacePage): string {
  const placeholder = commune ? `Numéro et rue, ${commune.nom}` : EXEMPLE;
  return html`<form class="card filter" role="search" action="${PATH}" method="get"><label class="q">${LABEL} <input name="adresse" type="search" placeholder="${placeholder}" autocomplete="street-address" required maxlength="200" value="${adresse}"></label>${commune ? html`<input type="hidden" name="commune" value="${commune.slug}">` : ""}<button class="btn sun" type="submit">${BOUTON}</button><p class="note">${AIDE}</p></form>`.texte;
}

/** The question to an assistant, in French only (no Creole without the user's yes): the page's own address when one was asked. */
function question(origin: string, adresse: string, commune?: PlacePage): string {
  if (adresse) return ask("", `Cette adresse est-elle en zone inondable${N}? Lis ${origin}${PATH}?adresse=${encodeURIComponent(adresse)} et dis-le-moi.`);
  const c = commune?.nom ?? "Saint-Paul";
  return ask("", `Mon adresse ${c === "Le Port" ? "au Port" : `à ${c}`} est-elle en zone inondable${N}? Lis ${origin}${PATH}?adresse=… et dis-le-moi.`);
}

export function terrainPage(origin: string, adresse: string, r: Fiche | undefined, commune?: PlacePage, alerte?: Alerte): string {
  // crumbBar(), form(), question() (ask()), doubt(), connectorCta(): HTML the site writes itself.
  const band = html`${brut(crumbBar(NOM))}
<div class="wrap intro solo"><div class="pitch">
  <p class="pill">Données publiques</p>
  <h1>${H1}</h1>
  <p class="lead">${LEAD}</p>
  ${brut(form(adresse, commune))}
  ${brut(question(origin, adresse, commune))}
</div></div>`;
  let main: Html | Html[] | "" = "";
  if (r?.erreur) {
    const near = Array.isArray(r.erreur.voies_proches) ? (r.erreur.voies_proches as string[]) : [];
    // encodeURIComponent(): written as it was, a « ' » kept in the address.
    main = html`<section class="card warn" aria-live="polite"><p>${INTROUVABLE}</p>${near.length ? html`<p>Voies au nom proche${N}: ${near.map((v, i) => html`${i ? ", " : ""}<a href="${PATH}?adresse=${brut(encodeURIComponent(v))}">${v}</a>`)}.</p>` : ""}</section>`;
  } else if (r?.fiche) {
    const f = r.fiche;
    const vague = !("cadastre" in f);
    const d = doubt(adresse, f);
    main = [
      d ? html`<section class="card warn" aria-live="polite">${brut(d)}</section>` : "",
      place(f),
      vague ? html`<section class="card"><p>${`Pour un terrain, donnez son adresse (numéro, rue, commune)${N}: la parcelle, la zone du PLU et les risques changent d'un terrain à l'autre.`}</p></section>` : html`${cadastre(f)}\n${urbanisme(f)}`,
      risques(f, vague),
      prix(f),
      loyers(f),
      fibre(f),
      vague ? "" : antennes(f),
      vague ? "" : couverture(f),
      sources(f),
    ].filter(Boolean).map((x, i) => html`${i ? "\n" : ""}${x}`);
  }
  const body = html`${main}\n${brut(connectorCta("fiche_terrain", "le terrain"))}`;
  return layout(origin, { title: TITLE, description: META, path: PATH, noindex: !!adresse, jsonld: [crumbs(origin, NOM, PATH), webPage(origin, PATH, TITLE, META, null)], alerte }, band.texte, body.texte);
}
