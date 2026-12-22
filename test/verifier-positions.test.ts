import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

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

const dir = mkdtempSync(join(tmpdir(), "positions-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The check's main() with each source stubbed to give `n` places and no gap, against a reference that counted 383, 24, 9942. */
function run(mode: "--verifier" | "--ecrire", annuaire: number | [number, number]): { status: number; out: string; ref: string } {
  const ref = join(dir, `ref-${mode}-${annuaire}.json`);
  const before = JSON.stringify({ annuaire: {}, arrets: {}, centres: {}, lus: { annuaire: 383, arrets: 9942, centres: 24 } });
  writeFileSync(ref, before);
  const code = [
    "import importlib.util, pathlib, sys",
    `spec = importlib.util.spec_from_file_location('positions', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    `m.REFERENCE = pathlib.Path(${JSON.stringify(ref)}); m.MAIRIES_OSM = pathlib.Path(${JSON.stringify(join(dir, "mairies.json"))}); m.ROOT = pathlib.Path(${JSON.stringify(dir)})`,
    // The annuaire gives its first count, then its second when read again; the pause is not waited.
    `lus = ${JSON.stringify(typeof annuaire === "number" ? [annuaire, annuaire] : annuaire)}; m.PAUSE_RELECTURE = 0`,
    `m.ecarts_annuaire = lambda: (lus.pop(0), {}); m.ecarts_centres = lambda: (24, {}); m.cas_arrets = lambda: (9942, {})`,
    `sys.argv = ['verifier-positions.py', '${mode}']`,
    "m.main()",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8" });
  if (r.error) throw r.error;
  return { status: r.status ?? -1, out: r.stdout + r.stderr, ref: readFileSync(ref, "utf8") === before ? "unchanged" : "rewritten" };
}

describe("an export of the annuaire cut short (verifier-positions.py)", () => {
  // 03/12/2026: the export gave 141, 206 then 308 offices of 383 within the hour; the missing ones read as gaps closed.
  it("fails the check and writes nothing when a source gives clearly fewer places than the reference counted", () => {
    const check = run("--verifier", 308);
    expect(check.status).toBe(2);
    expect(check.out).toContain("nouvelle lecture de annuaire dans 0 min");
    expect(check.out).toContain("annuaire : 308 lieux lus, 383 à la référence : export partiel, rien n'en est lu");
    expect(check.out).not.toContain("écart fermé");
    const write = run("--ecrire", 308);
    expect(write.status).toBe(1);
    expect(write.out).toContain("export partiel");
    expect(write.ref).toBe("unchanged");
  });

  it("reads a source whose count moved by a few places, and writes its count into the reference", () => {
    expect(run("--verifier", 370).status).toBe(0);
    const write = run("--ecrire", 370);
    expect(write.status, write.out).toBe(0);
    expect(write.ref).toBe("rewritten");
    expect(JSON.parse(readFileSync(join(dir, "ref---ecrire-370.json"), "utf8")).lus).toEqual({ annuaire: 370, arrets: 9942, centres: 24 });
  });

  it("reads a source cut short once more after a pause, and goes on when it is whole again", () => {
    const check = run("--verifier", [206, 383]);
    expect(check.status, check.out).toBe(0);
    expect(check.out).toContain("annuaire : 206 lieux lus, 383 à la référence : export partiel");
    expect(check.out).toContain("nouvelle lecture de annuaire dans 0 min");
    expect(check.out).toContain("aucun écart nouveau");
    const write = run("--ecrire", [141, 383]);
    expect(write.status, write.out).toBe(0);
    expect(write.ref).toBe("rewritten");
  });
});

/**
 * The check's main() with the town halls and the bus stops read from Overpass through a stubbed get(), answering in turn
 * each of `reponses` (an exception when it is an error's name), the annuaire stubbed whole.
 */
function runOverpass(reponses: string[]): { status: number; out: string; demandes: number } {
  const ref = join(dir, `ref-overpass-${reponses.length}.json`);
  writeFileSync(ref, JSON.stringify({ annuaire: {}, arrets: {}, centres: {}, lus: { annuaire: 383, arrets: 9942, centres: 24 } }));
  const code = [
    "import importlib.util, json, pathlib, sys, urllib.error",
    `spec = importlib.util.spec_from_file_location('positions', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    `m.REFERENCE = pathlib.Path(${JSON.stringify(ref)}); m.ROOT = pathlib.Path(${JSON.stringify(dir)}); m.PAUSE_RELECTURE = 0`,
    `reponses = ${JSON.stringify(reponses)}; demandes = []`,
    "def get(url, data=None, headers=None, attentes=()):",
    "    demandes.append(url); r = reponses.pop(0)",
    "    if r == '502': raise urllib.error.HTTPError(url, 502, 'Bad Gateway', None, None)",
    "    return r.encode()",
    "m.get = get",
    "m.ecarts_annuaire = lambda: (383, {})",
    "m.ecarts_centres = lambda: (len(m.lieux_osm()) and 24, {})",
    "m.cas_arrets = lambda: (len(m.lieux_osm()) and 9942, {})",
    "sys.argv = ['verifier-positions.py', '--verifier']",
    "try:",
    "    m.main()",
    "finally:",
    "    print('demandes', len(demandes))",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8" });
  if (r.error) throw r.error;
  const out = r.stdout + r.stderr;
  return { status: r.status ?? -1, out, demandes: Number(/demandes (\d+)/.exec(out)?.[1]) };
}

describe("Overpass not answering, then answering after the pause (verifier-positions.py)", () => {
  const osm = JSON.stringify({ elements: [{ type: "node", id: 1, lat: -20.88, lon: 55.45, tags: { amenity: "townhall" } }] });

  // 21/12/2026: overpass-api.de busy, the second instance answering a page; the read after the pause gave back the
  // first failure without asking Overpass again, and the check broke.
  it("asks Overpass again after the pause, and goes on when it answers", () => {
    const r = runOverpass(["502", "<html>busy</html>", osm]);
    expect(r.out).toContain("nouvelle lecture de centres, arrets dans 0 min");
    expect(r.demandes).toBe(3);
    expect(r.status, r.out).toBe(0);
  });

  it("names the instance that answered something else than JSON, and how its answer starts", () => {
    const r = runOverpass(["502", "<html>busy</html>", "502", "<html>still</html>"]);
    expect(r.status).toBe(2);
    expect(r.out).toContain("overpass.private.coffee a répondu autre chose que du JSON d'Overpass (JSONDecodeError), début : b'<html>still</html>'");
  });
});
