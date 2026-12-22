import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decode } from "../src/providers/traces.js";

// The canyons and the « sentiers marmailles » are bundled lists, built from the Région's portal. Its date of change moves
// with no change of content (16/11/2026: both datasets « modified », both lists rebuilt the same): every Monday, each
// list is rebuilt in memory and compared with the bundled one, never written; the job fails when they differ.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("le contrôle du lundi des listes embarquées", () => {
  it("can rebuild the canyons and the sentiers marmailles in memory to compare them, writing nothing", () => {
    // The Monday job (.github/workflows/listes.yml) runs `python3 -I scripts/<script>.py --verifier 0` for each.
    for (const s of ["build-canyons", "build-marmailles"]) {
      const py = read(`scripts/${s}.py`);
      expect(py, s).toContain('"--verifier"');
      // Each entry by its id and all its fields, not the day it was built: a list rebuilt the same is the same.
      expect(py, s).toContain("def verifier(rows, ecart):");
      // Compared before anything is written.
      expect(py.indexOf("sys.exit(verifier("), s).toBeGreaterThan(0);
      expect(py.indexOf("sys.exit(verifier("), s).toBeLessThan(py.indexOf(".write_text("));
    }
  });


  it("gives two canyons of one name their ids by place, the western one first, whatever the portal's order", () => {
    // 21/12/2026: the portal gave « Chaloupe 1 » and « Grande Ravine » in another order, and the two of each name swapped
    // ids and lines (4 differences, none in the inventory).
    const py = read("scripts/build-canyons.py");
    expect(py).toContain('feats = sorted(feats, key=lambda f: (f["properties"]["geo_point_2d"]["lon"], f["properties"]["geo_point_2d"]["lat"]))');
    expect(py.indexOf("feats = sorted(feats")).toBeLessThan(py.indexOf('cid += "-bis"'));
    const list = JSON.parse(read("src/vie/canyons.json")) as { canyons: { id: string; lignes: string[] }[] };
    const west = (id: string) => Math.min(...list.canyons.find((c) => c.id === id)!.lignes.flatMap((l) => decode(l).map(([lon]) => lon)));
    const bis = list.canyons.filter((c) => c.id.endsWith("-bis")).map((c) => c.id);
    expect(bis).toEqual(["chaloupe-1-bis", "grande-ravine-bis"]);
    for (const id of bis) expect(west(id.replace(/-bis$/, "")), id).toBeLessThan(west(id));
  });

  it("asks Overpass again while it is busy, each wait twice the one before, then the second instance once, and says a failure once for both steps", () => {
    // Overpass at capacity answered 502 to both tries of 24/11/2026 (run 45382196547), « Retry … using exponential backoff »,
    // then through the whole 7.5 minutes of the waits (run 45388520386): a second public instance, asked once.
    const code = [
      "import importlib.util, io, urllib.error, urllib.request, urllib.parse",
      "spec = importlib.util.spec_from_file_location('v', 'scripts/verifier-positions.py')",
      "v = importlib.util.module_from_spec(spec); spec.loader.exec_module(v)",
      "waits, calls = [], []",
      "v.time.sleep = waits.append",
      "def busy(n, repli_ok=False):",
      "    def urlopen(req, timeout):",
      "        host = urllib.parse.urlsplit(req.full_url).netloc",
      "        calls.append(host + (' ' + req.get_header('User-agent') if host != 'overpass-api.de' else ''))",
      "        main = [c for c in calls if c == 'overpass-api.de']",
      "        if host == 'overpass-api.de' and len(main) <= n or host != 'overpass-api.de' and not repli_ok:",
      "            raise urllib.error.HTTPError(req.full_url, 502, 'Bad Gateway', {}, io.BytesIO())",
      "        return io.BytesIO(b'{\"elements\": [1]}')",
      "    return urlopen",
      "def reset(f):",
      "    waits.clear(); calls.clear(); v._OSM.clear(); v._OSM_ECHEC.clear(); v.urllib.request.urlopen = f",
      "reset(busy(3))",
      "print(v.get(v.OVERPASS), waits, len(calls))",
      "reset(busy(1))",
      "print(v.lieux_osm(), v.lieux_osm(), waits, calls)",
      "reset(busy(99))",
      "for step in ('centres', 'arrets'):",
      "    try: v.lieux_osm()",
      "    except urllib.error.HTTPError as e: print(step, e.code, urllib.parse.urlsplit(e.url).netloc)",
      "print(waits, calls)",
      "reset(busy(99, repli_ok=True))",
      "print(v.lieux_osm(), v.lieux_osm(), waits, calls[-1].split()[0], len(calls))",
    ].join("\n");
    const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8", cwd: new URL("..", import.meta.url) });
    if (r.error) throw r.error;
    expect(r.stderr).toBe("");
    const lines = r.stdout.trim().split("\n").filter((l) => !l.includes("occupé") && !l.includes("n'a pas répondu"));
    const ua = readFileSync(new URL("../scripts/user-agent.txt", import.meta.url), "ascii").trim();
    const main5 = Array(5).fill("'overpass-api.de'").join(", ");
    expect(lines).toEqual([
      "b'{\"elements\": [1]}' [30, 60, 120] 4",
      // The first instance answers after one wait: the second is never asked, and the answer is read once for both steps.
      "[1] [1] [30] ['overpass-api.de', 'overpass-api.de']",
      // Both fail: the second asked once, without waits, under the same name; the first one's failure, said by both steps.
      "centres 502 overpass-api.de",
      "arrets 502 overpass-api.de",
      `[30, 60, 120, 240] [${main5}, 'ovp.dresel.systems ${ua}']`,
      // The second answers: its places, for both steps.
      "[1] [1] [30, 60, 120, 240] ovp.dresel.systems 6",
    ]);
    expect(r.stdout).toContain("overpass-api.de occupé (HTTP 502), nouvel essai dans 30 s");
    expect(r.stdout).toContain("overpass-api.de n'a pas répondu (HTTPError: HTTP Error 502: Bad Gateway), une requête à ovp.dresel.systems");
    expect(r.stdout).toContain("ovp.dresel.systems n'a pas répondu non plus (HTTPError: HTTP Error 502: Bad Gateway)");
  });

  it("asks the second Overpass instance once for the trails too, when the first still fails after its tries", () => {
    // 22/12/2026: overpass-api.de unreachable from GitHub's runners broke the trails' check as it broke the positions'.
    const code = [
      "import importlib.util, io, urllib.error, urllib.parse",
      "spec = importlib.util.spec_from_file_location('t', 'scripts/build-traces.py')",
      "t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)",
      "spec = importlib.util.spec_from_file_location('v', 'scripts/verifier-positions.py')",
      "v = importlib.util.module_from_spec(spec); spec.loader.exec_module(v)",
      "print(t.OVERPASS_REPLI == v.OVERPASS_REPLI)",
      "t.time.sleep = lambda s: None",
      "def net(repli_ok):",
      "    def urlopen(req, timeout):",
      "        calls.append(urllib.parse.urlsplit(req.full_url).netloc)",
      "        if calls[-1] == 'overpass-api.de' or not repli_ok:",
      "            raise urllib.error.URLError('[Errno 101] Network is unreachable')",
      "        return io.BytesIO(b'{\"elements\": [2]}')",
      "    return urlopen",
      "calls = []; t.urllib.request.urlopen = net(True)",
      "print(t.fetch(t.OVERPASS, b'data=x'), calls)",
      "calls = []; t.urllib.request.urlopen = net(False)",
      "try: t.fetch(t.OVERPASS, b'data=x')",
      "except urllib.error.URLError as e: print('échec', e.reason, len(calls))",
      "calls = []",
      "try: t.fetch(t.ONF)",
      "except urllib.error.URLError: print('ONF', calls)",
    ].join("\n");
    const r = spawnSync("python3", ["-I", "-c", code], { encoding: "utf8", cwd: new URL("..", import.meta.url) });
    if (r.error) throw r.error;
    const main4 = Array(4).fill("'overpass-api.de'").join(", ");
    expect(r.stdout.trim().split("\n")).toEqual([
      "True",
      `{'elements': [2]} [${main4}, 'ovp.dresel.systems']`,
      // Both fail: the first one's failure; the second asked with its own tries.
      "échec [Errno 101] Network is unreachable 8",
      // Another source: no second instance.
      `ONF ${JSON.stringify(Array(4).fill("services1.arcgis.com")).replaceAll('"', "'").replaceAll(",", ", ")}`,
    ]);
    expect(r.stderr).toContain("overpass-api.de n'a pas répondu (URLError: <urlopen error [Errno 101] Network is unreachable>), une requête à ovp.dresel.systems");
    expect(r.stderr).toContain("ovp.dresel.systems n'a pas répondu non plus");
  });

  it("checks the places we give against a second source, saying only a gap the reference does not hold", () => {
    const yml = read(".github/workflows/listes.yml");
    expect(yml).toContain("run: python3 -I scripts/verifier.py verifier-positions.py --verifier");
    const py = read("scripts/verifier-positions.py");
    // One request to each source, under the reader's name, and the reference rewritten only on demand.
    expect(py).toContain('(Path(__file__).parent / "user-agent.txt").read_text(');
    expect(py.match(/^(ANNUAIRE|GEOCODAGE_CSV|OVERPASS) = /gm)).toHaveLength(3);
    expect(py.indexOf("if args.ecrire:")).toBeLessThan(py.indexOf(".write_text("));
    // The bus stops come from the GTFS of the networks the server is built from, the cable car left out, and the town
    // halls and the bus stops from one Overpass request.
    expect(py).toContain('Path(__file__).parent / "build-transit.py"');
    expect(py).toContain('if n[0] != "papang"');
    expect(py.match(/get\(OVERPASS,/g)).toHaveLength(1);
    // The second instance, asked once and only after the first has failed through all its waits (test above).
    expect(py.match(/get\(OVERPASS_REPLI, data, attentes=\(\)\)/g)).toHaveLength(1);
    // The reference: the annuaire's gaps by the office's id, the communes' by their name; every commune has its town hall.
    const ref = JSON.parse(read("scripts/positions-reference.json")) as Record<string, Record<string, { ecart_m: number | null }>>;
    expect(Object.keys(ref).sort()).toEqual(["annuaire", "arrets", "centres", "lus"]);
    // The places each source gave at the reference, which a later export must nearly reach (an export cut short).
    expect(Object.keys(ref.lus).sort()).toEqual(["annuaire", "arrets", "centres"]);
    for (const n of Object.values(ref.lus as unknown as Record<string, number>)) expect(n).toBeGreaterThan(0);
    delete ref.lus;
    // The stops by network and id, each with its case: the 45 suspects, the 7 homonyms and the shared point of 24/11/2026.
    const arrets = Object.entries(ref.arrets as unknown as Record<string, { cas: string; reseau: string; lon: number; lat: number }>);
    for (const [k, v] of arrets) {
      expect(k).toMatch(/^[a-z]+:\S+$/);
      expect(["soupçon", "homonyme", "doublon"]).toContain(v.cas);
      expect(v.lat).toBeGreaterThan(-21.4);
      expect(v.lat).toBeLessThan(-20.86);
    }
    expect(arrets.filter(([, v]) => v.cas === "soupçon")).toHaveLength(45);
    expect(arrets.filter(([, v]) => v.cas === "homonyme")).toHaveLength(7);
    expect(arrets.filter(([k]) => k.startsWith("citalis:2720"))).toHaveLength(2);
    delete ref.arrets;
    for (const v of Object.values(ref.annuaire)) expect(v.ecart_m).toBeGreaterThan(300);
    for (const [c, v] of Object.entries(ref.centres)) expect(v.ecart_m, c).toBeGreaterThan(1000);
  });

  it("is run by the Monday job, each list on its own step, any difference saying it aged", () => {
    const yml = read(".github/workflows/listes.yml");
    for (const s of ["build-canyons", "build-marmailles", "build-monuments"]) expect(yml, s).toContain(`run: python3 -I scripts/verifier.py ${s}.py --verifier 0`);
  });
});
