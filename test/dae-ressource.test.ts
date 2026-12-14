import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * scripts/build-dae.py reads Géo'DAE from the first resource of the dataset that answers: the CSV, which alone has the
 * hours, then the GeoJSON. On 30/11/2026 the CSV of 05:00 answered 404 and the weekly rebuild stopped; the GeoJSON of
 * 14:01 answered. Read from the GeoJSON, a device keeps the hours of the bundled list (same name, place and address), only
 * when no other device of either list shares them.
 */
const SCRIPT = "scripts/build-dae.py";

function python(code: string): { status: number; out: string } {
  const prelude = [
    "import importlib.util, io, json, sys, urllib.error",
    `spec = importlib.util.spec_from_file_location('dae', '${SCRIPT}')`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
  ].join("\n");
  const r = spawnSync("python3", ["-I", "-c", `${prelude}\n${code}`], { encoding: "utf8" });
  if (r.error) throw r.error;
  return { status: r.status ?? -1, out: r.stdout + r.stderr };
}

const META = `{'resources': [
  {'format': 'json', 'url': 'https://static.example/geodae.json'},
  {'format': 'pdf', 'url': 'https://static.example/notice.pdf'},
  {'format': 'csv', 'url': 'https://static.example/geodae.csv'}]}`;

/** Two devices of the island and one of mainland France, as the GeoJSON gives them (booleans, numbers, nulls). */
const props = (nom: string, lon: number, lat: number, insee: string) =>
  `{'c_nom': '${nom}', 'c_long_coor1': ${lon}, 'c_lat_coor1': ${lat}, 'c_com_insee': '${insee}', 'c_doublon': False, ` +
  `'c_dae_mobile': False, 'c_etat_fonct': 'En fonctionnement', 'c_adr_num': None, 'c_adr_voie': 'Rue de Paris', ` +
  `'c_acc': 'Extérieur', 'c_acc_lib': True, 'c_acc_etg': '0', 'c_acc_complt': None, 'c_expt_rais': 'Commune'}`;
const GEOJSON = `json.dumps({'type': 'FeatureCollection', 'name': 'sql_statement', 'features': [
  {'type': 'Feature', 'properties': ${props("Mairie", 55.4481, -20.8789, "97411")}, 'geometry': None},
  {'type': 'Feature', 'properties': ${props("Gymnase", 55.4512, -20.8801, "97411")}, 'geometry': None},
  {'type': 'Feature', 'properties': ${props("Lorient", -3.36392, 47.755199, "56121")}, 'geometry': None}]})`;
const BUNDLED = `{'construit': '2026-11-25', 'defibrillateurs': [
  {'nom': 'Mairie', 'adresse': 'Rue de Paris', 'lon': 55.4481, 'lat': -20.8789, 'horaires': '24 h/24, 7 j/7'},
  {'nom': 'Gymnase', 'adresse': 'Rue de Paris', 'lon': 55.47, 'lat': -20.8801, 'horaires': 'lundi au vendredi : 08:00 – 17:00'}]}`;

describe("the weekly rebuild of the defibrillators reads the resource of Géo'DAE that answers", () => {
  it("takes the CSV first, and passes over a resource that answers 404 for the next one", () => {
    const r = python(`
def open_url(url):
    if url.endswith('.csv'):
        raise urllib.error.HTTPError(url, 404, 'Not Found', {}, None)
    return 'flux de ' + url
print(m.resources(${META}))
print(m.national(${META}, open_url))`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("[('csv', 'https://static.example/geodae.csv'), ('json', 'https://static.example/geodae.json')]");
    expect(r.out).toContain("Géo'DAE : https://static.example/geodae.csv répond 404, ressource suivante");
    expect(r.out).toContain("('json', 'https://static.example/geodae.json', 'flux de https://static.example/geodae.json')");
  });

  it("stops, saying so, when no resource answers", () => {
    const r = python(`
def open_url(url):
    raise urllib.error.HTTPError(url, 404, 'Not Found', {}, None)
m.national(${META}, open_url)`);
    expect(r.status).toBe(1);
    expect(r.out).toContain("Géo'DAE : aucune ressource du jeu ne répond");
  });

  it("reads the GeoJSON feature by feature, in pieces cut anywhere, each value as the CSV writes it", () => {
    const r = python(`
rows = list(m.json_rows(io.StringIO(${GEOJSON}), chunk=7))
print(len(rows), rows[0]['c_nom'], rows[0]['c_doublon'], rows[0]['c_acc_lib'], repr(rows[0]['c_adr_num']), rows[0]['c_long_coor1'])`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("3 Mairie f t '' 55.4481");
  });

  it("keeps the island's devices, each with the bundled list's hours when the GeoJSON has none, and says so", () => {
    const r = python(`
out = m.devices(m.json_rows(io.StringIO(${GEOJSON})), ${BUNDLED})
print(json.dumps(out, ensure_ascii=False))`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("Géo'DAE sans les horaires : ceux de la liste du 2026-11-25 repris pour 1 défibrillateurs");
    const out = JSON.parse(r.out.trim().split("\n").at(-1)!) as { nom: string; horaires?: string; acces_libre: boolean }[];
    expect(out.map((d) => d.nom)).toEqual(["Gymnase", "Mairie"]);
    // The Mairie at the same place keeps its hours; the Gymnasium moved, so its old hours are not given to it.
    expect(out.find((d) => d.nom === "Mairie")?.horaires).toBe("24 h/24, 7 j/7");
    expect(out.find((d) => d.nom === "Gymnase")?.horaires).toBeUndefined();
    expect(out.every((d) => d.acces_libre)).toBe(true);
    expect(r.out).not.toContain("_horaires");
  });

  it("reads the hours from the CSV itself, without the bundled list", () => {
    const r = python(`
row = {k: m.as_csv(v) for k, v in ${props("Mairie", 55.4481, -20.8789, "97411")}.items()}
out = m.devices([dict(row, c_dispo_horaires='Mo-Fr 08:00-17:00')], {'construit': 'jamais', 'defibrillateurs': []})
print(out[0]['horaires'])`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("lundi au vendredi : 08:00 – 17:00");
    expect(r.out).not.toContain("sans les horaires");
  });

  it("reads the form's default as not said, with or without the bank holidays, and keeps real hours closed on them", () => {
    const r = python(`
for t in ['Mo-Su off', 'Mo-Su off; PH off', ' Mo-Su off ; PH off ', 'Mo-Fr 09:00-18:00; Sa-Su off; PH off']:
    print(repr(m.hours(t)))`);
    expect(r.status).toBe(0);
    expect(r.out.trim().split("\n")).toEqual(["''", "''", "''", "'lundi au vendredi : 09:00 – 18:00\\xa0; samedi au dimanche : fermé'"]);
  });

  it("gives no device the hours of a neighbour with the same name and place but another address, nor of a twin", () => {
    // Four devices of one operator side by side: the hours of the one in « Zone Industrielle N°2 » are its own.
    const fromagerie = (voie: string, lon: number, lat: number) =>
      `dict(${props("DAE-FROMAGERIE", lon, lat, "97416")}, c_adr_voie='${voie}')`;
    const r = python(`
rows = [{k: m.as_csv(v) for k, v in f.items()} for f in [
    ${fromagerie("Zone Industrielle N°2", 55.47581, -21.31771)},
    ${fromagerie("2 Zone Industrielle N 2", 55.47582, -21.31772)},
    ${fromagerie("Chemin Village Expo", 55.4771, -21.3167)},
    ${fromagerie("Chemin Village Expo", 55.4771, -21.3167)}]]
bundled = {'construit': '2026-11-25', 'defibrillateurs': [
    {'nom': 'DAE-FROMAGERIE', 'adresse': 'Zone Industrielle N°2', 'lon': 55.4758, 'lat': -21.3177, 'horaires': '24 h/24, 7 j/7'},
    {'nom': 'DAE-FROMAGERIE', 'adresse': 'Chemin Village Expo', 'lon': 55.4771, 'lat': -21.3167, 'horaires': '24 h/24, 7 j/7'}]}
for d in m.devices(rows, bundled):
    print(d['adresse'], '|', d.get('horaires'))`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("Zone Industrielle N°2 | 24 h/24, 7 j/7");
    expect(r.out).toContain("2 Zone Industrielle N 2 | None");
    expect(r.out.match(/Chemin Village Expo \| None/g)).toHaveLength(2);
    expect(r.out).toContain("repris pour 1 défibrillateurs, pas pour 2 qui partagent nom, lieu et adresse avec un autre");
  });

  it("reads as not said the hours that one operator gave to a great many devices, each keeping the bundled list's", () => {
    // CSV of 13/12/2026: one company gave « Mo-Fr 09:00-18:00; Sa-Su off » to most devices of the island, under three names
    // and with or without « PH off », its form filled in at once. The same hours from another operator (another SIREN,
    // even under the same name), and an operator giving the same hours to fewer devices, are kept.
    const r = python(`
base = {k: m.as_csv(v) for k, v in ${props("Mairie", 55.4481, -20.8789, "97411")}.items()}
LOT = 'Mo-Fr 09:00-18:00; Sa-Su off'
# One company under two names (one SIREN), the hours with and without « PH off »: one lot.
rows = [dict(base, c_nom=f'Bureau {i}', c_adr_voie=f'Rue {i}', c_expt_siren='500000001', c_expt_rais='LOUEUR' if i % 2 else 'LOUEUR BUREAU',
             c_dispo_horaires=LOT + ('; PH off' if i % 3 else ''), c__edit_datemaj=f'2026-12-{10 + i % 4} 11:41:05') for i in range(m.BULK)]
rows += [dict(base, c_nom=f'Gymnase {i}', c_adr_voie=f'Allée {i}', c_expt_rais='COMMUNE', c_dispo_horaires='Mo-Fr 07:00-16:30') for i in range(m.BULK - 1)]
rows.append(dict(base, c_nom='Cabinet', c_expt_siren='500000002', c_expt_rais='LOUEUR', c_dispo_horaires=LOT))
bundled = {'construit': '2026-12-07', 'defibrillateurs': [
    {'nom': 'Bureau 0', 'adresse': 'Rue 0', 'lon': 55.4481, 'lat': -20.8789, 'horaires': '24 h/24, 7 j/7'},
    {'nom': 'Bureau 1', 'adresse': 'Rue 1', 'lon': 55.4481, 'lat': -20.8789, 'horaires': m.hours(LOT)}]}
out = {d['nom']: d.get('horaires') for d in m.devices(rows, bundled)}
print(json.dumps(out, ensure_ascii=False))`);
    expect(r.status).toBe(0);
    expect(r.out).toContain("Géo'DAE : « lundi au vendredi : 09:00 – 18:00\u00a0; samedi au dimanche : fermé » donné par l'exploitant 500000001 à 50 défibrillateurs, lu comme non dit");
    expect(r.out).toContain("ceux de la liste du 2026-12-07 repris pour 1 défibrillateurs");
    const out = JSON.parse(r.out.trim().split("\n").at(-1)!) as Record<string, string | null>;
    expect(out["Bureau 0"]).toBe("24 h/24, 7 j/7");
    // The same filling in the bundled list, from an older week, is not taken back.
    expect(out["Bureau 1"]).toBeNull();
    expect(Object.entries(out).filter(([n, h]) => n.startsWith("Bureau") && h !== null)).toHaveLength(1);
    expect(out.Cabinet).toBe("lundi au vendredi : 09:00 – 18:00\u00a0; samedi au dimanche : fermé");
    expect(Object.entries(out).filter(([n, h]) => n.startsWith("Gymnase") && h === "lundi au vendredi : 07:00 – 16:30")).toHaveLength(49);
    expect(r.out).not.toContain("_lot");
  });

  it("drops the serial number an operator appends to the name, letters and digits after its dash", () => {
    const r = python(`
for n in ['Hôtel de Ville - AF3-5A068723', 'ADECCO - St Pierre - X25L969856', 'Pharmacie - AF-123456', 'Salle - RN2']:
    print(m.name({'c_nom': n, 'c_expt_rais': 'Commune'}))`);
    expect(r.status).toBe(0);
    expect(r.out.trim().split("\n")).toEqual(["Hôtel de Ville", "ADECCO - St Pierre", "Pharmacie", "Salle - RN2"]);
  });
});
