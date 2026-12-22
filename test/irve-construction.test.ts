import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { STATIONS } from "../src/providers/irve.js";

/**
 * scripts/build-irve.py takes the national base of charging points as its operators declare it. On 21/12/2026 one of
 * them declared its stations of the island with its head office's address (« 26000 Valence »), a price text written in
 * UTF-8 read back as Mac Roman (« √©ventuelles »), and one station already declared by another operator under the
 * same name at the same position. The script mends them on the way in.
 */
const SCRIPT = "scripts/build-irve.py";

function python(code: string): string {
  const prelude = [
    "import importlib.util",
    `spec = importlib.util.spec_from_file_location('irve', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", `${prelude}\n${code}`], { encoding: "utf8" });
  if (r.error) throw r.error;
  expect(r.status, r.stderr).toBe(0);
  return r.stdout + r.stderr;
}

describe("construction de la liste des bornes", () => {
  it("keeps no address with a postcode outside the island, the station's commune standing for it", () => {
    const out = python([
      "print(repr(m.address('28 Rue des Mourettes, 26000 Valence, France')))",
      "print(repr(m.address('1BIS RUE LEOPOLD RAMBAUD 97400 SAINT DENIS')))",
      "print(repr(m.address(' Rte du Théâtre, Saint-Paul 97434 France')))",
    ].join("\n"));
    expect(out.trim().split("\n")).toEqual(["''", "'1BIS RUE LEOPOLD RAMBAUD SAINT DENIS'", "'Rte du Théâtre, Saint-Paul'"]);
    // Once its commune is found by its position, an empty address is the commune's name.
    expect(python("import inspect; print('s[\"adresse\"] = s[\"adresse\"] or s[\"commune\"]' in inspect.getsource(m.main))").trim()).toBe("True");
  });

  it("puts back a price read in the wrong encoding, and leaves it out when it cannot", () => {
    const out = python([
      "print(m.tarif('les √©ventuelles promotions aupr√®s du gestionnaire'))",
      "print(m.tarif('0.25€/kW h'))",
      "print(repr(m.tarif('déjà √© abîmé')))",
    ].join("\n"));
    expect(out.trim().split("\n")).toEqual(["les éventuelles promotions auprès du gestionnaire", "0.25€/kW h", "''"]);
  });

  it("keeps a station declared twice under the same name at the same position once, the one with an address, and says it", () => {
    const out = python([
      "s = lambda i, nom, adresse: {'id': i, 'nom': nom, 'reseau': nom, 'adresse': adresse, 'lon': 55.4669, 'lat': -20.88482, 'points': []}",
      "out = m.doublons([s('FRAEHAGERWP0071', 'VMC', '1BIS RUE LEOPOLD RAMBAUD SAINT DENIS'), s('FRY55P1978091240401133570', 'VMC', ''),",
      "                  s('FRY55P97400SCTSMPRR', 'SMPRR', '')])",
      "print([x['id'] for x in out])",
    ].join("\n"));
    expect(out).toContain("['FRAEHAGERWP0071', 'FRY55P97400SCTSMPRR']");
    expect(out).toContain("doublon écarté : FRY55P1978091240401133570 (VMC), même nom et même position que FRAEHAGERWP0071");
  });

  // 22/12/2026: geo.api.gouv.fr answering in 10 s with a 504 now and then, which stopped the build at the first one.
  it("asks geo.api.gouv.fr again for a station's commune while it answers 5xx, and gives up on another error", () => {
    const out = python([
      "import io, json, urllib.error",
      "m.ATTENTES_COMMUNE = (0, 0); m.time.sleep = lambda s: None",
      "def suite(*codes):",
      "    rest = list(codes)",
      "    def opened(url, attentes=None):",
      "        c = rest.pop(0)",
      "        if c != 200: raise urllib.error.HTTPError(url, c, 'x', None, None)",
      "        return io.StringIO(json.dumps([{'nom': 'Saint-Paul'}]))",
      "    return opened",
      "m.opened = suite(504, 502, 200); print(m.commune_at(55.27, -21.0))",
      "m.opened = suite(504, 504, 504)",
      "try: m.commune_at(55.27, -21.0)",
      "except urllib.error.HTTPError as e: print('abandon', e.code)",
      "m.opened = suite(404)",
      "try: m.commune_at(55.27, -21.0)",
      "except urllib.error.HTTPError as e: print('abandon', e.code)",
    ].join("\n"));
    expect(out).toContain("Saint-Paul\n");
    expect(out.match(/nouvel essai/g)).toHaveLength(4);
    expect(out).toContain("abandon 504\nabandon 404");
  });

  it("bundles no address outside the island, no price in the wrong encoding, no station twice", () => {
    for (const s of STATIONS) {
      expect(s.adresse, s.id).not.toMatch(/\b(?!974)\d{5}\b/);
      expect(s.adresse, s.id).not.toBe("");
      expect(s.tarif ?? "", s.id).not.toMatch(/√|Ã/);
    }
    const cles = STATIONS.map((s) => `${(s.nom || s.reseau).toLowerCase()} ${s.lon} ${s.lat}`);
    expect(new Set(cles).size).toBe(cles.length);
  });
});
