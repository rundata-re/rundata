import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { annuaireTool, branche } from "../src/tools/annuaire.js";
import { formationsAnswer, NOTE, PAGE_FORMATIONS } from "../src/tools/formations.js";
import { cherche, parse } from "../src/vie/formations.js";
import { annuaireEcolesPage, formationsSection } from "../src/web/ecoles-annuaire.js";

/**
 * Where to prepare a diploma in La Réunion: scripts/build-formations.py reads the ONISEP's LHEO archive, and
 * annuaire_services_publics answers from the list it builds. Every place, formation and link below is FICTIVE, written
 * for these tests (test/fixtures/formations/lheo-fictif.xml): none of it is the ONISEP's.
 */
const SCRIPT = "scripts/build-formations.py";
const FICTIF = "test/fixtures/formations/lheo-fictif.xml";

function python(code: string): string {
  const prelude = [
    "import importlib.util, json, io, zipfile",
    `spec = importlib.util.spec_from_file_location('formations', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", `${prelude}\n${code}`], { encoding: "utf8" });
  if (r.error) throw r.error;
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

describe("construction de la liste des formations (archive fictive)", () => {
  const built = JSON.parse(python(`l, hors = m.build(m.read('${FICTIF}')); print(json.dumps({'lieux': l, 'hors': hors}))`));

  it("keeps the places of La Réunion, a CEDEX or BP postcode too, under the server's spelling of their commune", () => {
    expect(built.lieux.map((l: { commune: string; nom: string }) => [l.commune, l.nom])).toEqual([
      ["Le Port", "Lycée Exemple Ouest (fictif)"],
      ["Saint-Denis", "Lycée Exemple Nord (fictif)"],
    ]);
    // A town the 24 communes do not name is left out and counted, never guessed.
    expect(built.hors).toBe(1);
  });

  it("gives each place its own formations, its own UAI, the level said in words and the ONISEP's page alone", () => {
    const [ouest, nord] = built.lieux;
    expect(nord.uai).toBe("0000001A");
    expect(nord.formations).toEqual([
      ["BTS Exemple de métier (fictif)", "niveau 5 (bac + 2)", "https://www.onisep.fr/http/redirection/formation/slug/FICTIF.1"],
      // A page outside onisep.fr is dropped.
      ["CAP Autre exemple (fictif)", "niveau 3 (CAP, BEP)", ""],
    ]);
    expect(ouest.uai).toBeUndefined();
    expect(ouest.formations).toEqual([
      // Level 0 is no level: nothing is said.
      ["Atelier sans niveau (fictif)", "", ""],
      ["BTS Exemple de métier (fictif)", "niveau 5 (bac + 2)", "https://www.onisep.fr/http/redirection/formation/slug/FICTIF.1"],
    ]);
  });

  it("reads the archive as the producer serves it, a zip holding the XML file", () => {
    const out = python([
      "b = io.BytesIO()",
      `with zipfile.ZipFile(b, 'w') as z: z.write('${FICTIF}', 'export.xml')`,
      "l, _ = m.build(m.racine(b.getvalue()))",
      "print(len(l))",
    ].join("\n"));
    expect(out.trim()).toBe("2");
  });
});

const LIEUX = parse([
  { commune: "Saint-Denis", nom: "Lycée Exemple Nord (fictif)", uai: "0000001A", formations: [["BTS Tourisme exemple (fictif)", "niveau 5 (bac + 2)", "https://example.org/a"], ["CAP Cuisine exemple (fictif)", "niveau 3 (CAP, BEP)", ""]] },
  { commune: "Saint-Pierre", nom: "Lycée Exemple Sud (fictif)", formations: [["BTS Tourisme exemple (fictif)", "niveau 5 (bac + 2)", ""]] },
]);
const json = (r: { content: { text: string }[] }) => JSON.parse(r.content[0]!.text);

describe("où préparer un diplôme", () => {
  it("finds the formations whose title holds every word asked", () => {
    expect(cherche("où préparer un BTS tourisme", LIEUX).map((l) => l.nom)).toEqual(["Lycée Exemple Nord (fictif)", "Lycée Exemple Sud (fictif)"]);
    expect(cherche("CAP cuisine", LIEUX).map((l) => [l.nom, l.formations.map((f) => f.intitule)])).toEqual([["Lycée Exemple Nord (fictif)", ["CAP Cuisine exemple (fictif)"]]]);
    expect(cherche("BTS cuisine", LIEUX)).toEqual([]);
  });

  it("gives the asked commune's places first, the ONISEP and its licence named, no ranking", () => {
    const r = json(formationsAnswer("BTS tourisme", "Saint-Pierre", LIEUX, "2026-12-01"));
    expect(r.resume).toBe("2 lieux de formation à La Réunion, dont 1 à Saint-Pierre.");
    expect(r.lieux.map((l: { nom: string }) => l.nom)).toEqual(["Lycée Exemple Sud (fictif)", "Lycée Exemple Nord (fictif)"]);
    expect(r.sources).toEqual([{ source: "Idéo-Actions de formation-La Réunion", licence: "ODbL", attribution: "ONISEP, Idéo-Actions de formation-La Réunion, ODbL" }]);
    expect(r.avertissements.join(" ")).toMatch(/sans l'apprentissage.*ne classe pas/);
    expect(r.mis_a_jour).toBe("01/12/2026");
    expect(r.page).toBe(PAGE_FORMATIONS);
  });

  it("says when nothing matches, and before the list is built", () => {
    expect(json(formationsAnswer("BTS cuisine", undefined, LIEUX, "2026-12-01")).resume).toMatch(/^Aucune formation de ce nom/);
    expect(json(formationsAnswer("BTS tourisme", undefined, [], "")).resume).toMatch(/pas encore chargée/);
  });

  it("is where annuaire_services_publics sends a diploma asked, a lycée's results staying the schools'", async () => {
    for (const q of ["où préparer un BTS tourisme", "CAP cuisine", "bac pro commerce", "formation initiale en hôtellerie", "quel diplôme pour être infirmier"]) {
      expect(branche(q), q).toBe("formations");
    }
    for (const q of ["où faire un CAP", "où passer un BTS", "où suivre une formation de soudeur", "cap pâtissier", "master droit"]) {
      expect(branche(q), q).toBe("formations");
    }
    // « où faire / passer » a démarche, a diploma's ceremony, a cape of the island: never a formation.
    for (const [q, b] of [
      ["où faire un passeport", "demarches"], ["où faire la carte grise", "demarches"], ["où faire le contrôle technique", "controle_technique"],
      ["où passer le permis", "annuaire"], ["remise des diplômes", "annuaire"], ["mairie de Cap Méchant", "annuaire"],
      ["Cap La Houssaye", "annuaire"], ["cap méchant", "annuaire"], ["but du match", "annuaire"], ["BP 26 Le Port", "annuaire"],
    ]) {
      expect(branche(q), q).toBe(b);
    }
    for (const [q, b] of [["résultats du bac", "ecoles"], ["lycée avec internat", "ecoles"], ["bac jaune", "collecte"]]) {
      expect(branche(q), q).toBe(b);
    }
    // The bundled list: the ONISEP's places, its licence and the page that shows them.
    const r = json(await annuaireTool(undefined as never, "bac pro commerce", "Saint-Denis"));
    expect(r.lieux.length).toBeGreaterThan(0);
    expect(r.lieux[0].commune).toBe("Saint-Denis");
    expect(r.sources[0].licence).toBe("ODbL");
    expect(r.page).toBe(PAGE_FORMATIONS);
  });
});

describe("la partie « Formations initiales » de /ecoles", () => {
  const sec = (formationsSection(LIEUX, "2026-12-01") as { texte: string }).texte;

  it("lists the same formations as the tool, commune by commune, folded, in alphabetical order", () => {
    expect(PAGE_FORMATIONS).toBe("https://rundata.re/ecoles#formations-initiales");
    expect(sec).toContain('<section id="formations-initiales"');
    expect(sec).toContain("3 formations dans 2 lieux de 2 communes.");
    expect(sec.match(/<details><summary><h3>([^<]+)/g)!.map((h) => h.replace(/.*<h3>/, "").trim())).toEqual(["Saint-Denis", "Saint-Pierre"]);
    expect(sec).toContain('id="f-saint-denis"');
    expect(sec).toContain("<h4>Lycée Exemple Nord (fictif)</h4>");
    expect(sec.indexOf("BTS Tourisme exemple")).toBeLessThan(sec.indexOf("CAP Cuisine exemple"));
    expect(sec).toContain('<a href="https://example.org/a" rel="noopener">BTS Tourisme exemple (fictif)</a>');
      });

  it("names the ONISEP and the ODbL, and says neither the apprenticeship nor the session days are there", () => {
    expect(sec).toContain("ONISEP, Idéo-Actions de formation-La Réunion, ODbL, liste du 01/12/2026.");
    expect(sec).toContain(NOTE.replaceAll("'", "&#39;"));
    expect(sec).toContain("sans l&#39;apprentissage");
    expect(sec).toContain("Les dates des sessions ne sont pas données ici");
    expect(sec).not.toMatch(/class="q-|moyenne|classement des/i);
  });

  it("gives each formation its level, as the tool does", () => {
    expect(sec).toContain('<th scope="row">CAP Cuisine exemple (fictif)</th><td>niveau 3 (CAP, BEP)</td>');
  });

  it("is on the page with the bundled list, and not before its first build", () => {
    expect(formationsSection([], "")).toBe("");
    expect(annuaireEcolesPage("https://rundata.re")).toContain('id="formations-initiales"');
  });
});
