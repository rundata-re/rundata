import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * scripts/verifier-positions.py compares each office of the annuaire with its address as the Base adresse nationale
 * places it. The BAN answers with the street it knows nearest in spelling, whatever its score: an address it does not
 * know comes back as another street, kilometres off and a different one each week, which read as a gap that grows.
 */
const SCRIPT = "scripts/verifier-positions.py";

function memeVoie(pairs: [string, string][]): boolean[] {
  const code = [
    "import importlib.util, json, sys",
    `spec = importlib.util.spec_from_file_location('positions', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    "print(json.dumps([m.meme_voie(a, v) for a, v in json.loads(sys.argv[1])]))",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code, JSON.stringify(pairs)], { encoding: "utf8" });
  if (r.error) throw r.error;
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout);
}

describe("the check of the annuaire's positions against the Base adresse nationale (verifier-positions.py)", () => {
  it("reads no gap from another street the BAN found for an address it does not know", () => {
    expect(
      memeVoie([
        ["Place du Barachois 97405 Saint-Denis Cedex", "Allée du Sous-Bois"],
        ["Place du Barachois 97405 Saint-Denis Cedex", "Route du Piton"],
        ["Place du 2-Décembre 97440 Saint-André", "Rue du Temple"],
        ["4 rue du Collège Plaine des Cafres 97418 Le Tampon", "Rue des Genêts"],
      ]),
    ).toEqual([false, false, false, false]);
  });

  it("keeps the address's own street, however the BAN spells it, and a town found with no street", () => {
    expect(
      memeVoie([
        ["64 rue Leconte-Delisle 97442 Saint-Philippe", "Rue Leconte de Lisle"],
        ["29 route de l'Entre-Deux 97410 Saint-Pierre", "Route de l’Entre Deux"],
        ["14 rue Adrien Lagourgue 97416 Saint-Leu", "RD11 Rue Adrien Lagourgue"],
        ["4 chemin de la Mairie 97460 Saint-Paul", "Chemin de la Mairie (La Saline)"],
        ["10 route Bois-de-Pomme 97433 Salazie", "Route de Bois de Pommes"],
        ["Résidence Paul et Virginie 97400 Saint-Denis", ""],
      ]),
    ).toEqual([true, true, true, true, true, true]);
  });
});
