#!/usr/bin/env python3
"""Build src/dae/dae.json: the public defibrillators of La Réunion, bundled with the server.

From Géo'DAE, the national base of automated external defibrillators (ministry of health, published every day on
data.gouv.fr): the devices of the island declared working, without the duplicates and the mobile ones (in a vehicle),
with where each one is, whether it is outside or freely reachable, its floor and its hours when declared.
Most devices carry « Mo-Su off » as hours, the form's default: read as « not said », not as « never ». The same hours given
by one operator to a great many devices are read as not said too (BULK), each device keeping the bundled list's hours.
Also the compact list that the « Autour de moi » button of /defibrillateurs loads on the phone (public/dae/,
src/dae/liste.json): served by Cloudflare before the Worker runs, its name changes with its content.
The dataset gives the base as a CSV and as a GeoJSON. The CSV comes first: only it has the hours (c_dispo_horaires).
A resource that does not answer is passed over for the next one (30/11/2026: the CSV of 05:00 answered 404, the GeoJSON
of 14:01 answered). Read from the GeoJSON, each device keeps the hours of the bundled list (same name, place and address,
when no other device shares them), and the script says so.
Licence Ouverte 2.0. Usage: python3 -I scripts/build-dae.py [--csv geodae.csv | --json geodae.json | --from-bundle]
"""
import argparse
import csv
import hashlib
import importlib.util
import io
import math
import json
from collections import Counter
from datetime import date
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATASET = "https://www.data.gouv.fr/api/1/datasets/61556e1e9d6adb2df86eb0fc/"
UA = {"User-Agent": (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()}
LON0, LAT0, LON1, LAT1 = 55.1, -21.5, 55.9, -20.8
# The same hours (in words: « …; PH off » says what « … » says) given by one operator (its SIREN, the same under its several
# names) to this many of the island's devices are its form filled in at once, not the hours of each place: in the CSV of
# 13/12/2026, one company gave « Mo-Fr 09:00-18:00; Sa-Su off » to 830 devices kept here, under three names, with and
# without « PH off », all « Intérieur »; no other operator gave the same hours to more than 7. Read as not said, as from
# the GeoJSON: a device keeps the hours of the bundled list, or has none.
BULK = 50
DAYS = {"Mo": "lundi", "Tu": "mardi", "We": "mercredi", "Th": "jeudi", "Fr": "vendredi", "Sa": "samedi", "Su": "dimanche"}


def opened(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600)


ORDER = {"csv": 0, "json": 1, "geojson": 1}


def resources(meta):
    """The dataset's files that the script reads, the CSV first: [(format, url)]."""
    return sorted(((r["format"], r["url"]) for r in meta["resources"] if r["format"] in ORDER), key=lambda r: ORDER[r[0]])


def national(meta, open_url=None):
    """(format, url, stream) of the first resource that answers; the others said on stderr."""
    open_url = open_url or opened
    for fmt, url in resources(meta):
        try:
            return fmt, url, open_url(url)
        except urllib.error.HTTPError as e:
            print(f"Géo'DAE : {url} répond {e.code}, ressource suivante", file=sys.stderr)
        except urllib.error.URLError as e:
            print(f"Géo'DAE : {url} injoignable ({e.reason}), ressource suivante", file=sys.stderr)
    raise SystemExit("Géo'DAE : aucune ressource du jeu ne répond")


def csv_rows(src):
    """Each row of the CSV, a dict of strings."""
    head = src.readline()
    delim = ";" if head.count(";") > head.count(",") else ","
    yield from csv.DictReader(src, fieldnames=next(csv.reader([head], delimiter=delim)), delimiter=delim)


def as_csv(value):
    """A GeoJSON value as the CSV writes it: « t »/« f » for a boolean, "" for nothing."""
    return "t" if value is True else "f" if value is False else "" if value is None else str(value)


SKIP = re.compile(r"[\s,]*")


def json_rows(src, chunk=1 << 20):
    """Each feature's properties of the GeoJSON, as the CSV gives them, read in pieces: the file is over 200 MB."""
    dec = json.JSONDecoder()
    buf, start = "", None
    while start is None:
        piece = src.read(chunk)
        if not piece:
            return
        buf += piece
        i = buf.find('"features"')
        if i >= 0 and "[" in buf[i:]:
            start = buf.index("[", i) + 1
    pos = start
    while True:
        pos = SKIP.match(buf, pos).end()
        if buf.startswith("]", pos):
            return
        try:
            feature, end = dec.raw_decode(buf, pos)
        except json.JSONDecodeError:
            piece = src.read(chunk)
            if not piece:
                raise
            buf, pos = buf[pos:] + piece, 0
            continue
        yield {k: as_csv(v) for k, v in feature["properties"].items()}
        pos = end


def hours(text):
    """The OpenStreetMap-like hours in words, or "" when not said."""
    text = text.strip()
    # « Mo-Su off » is the form's default, with or without « PH off » (the bank holidays): not said, not « never ».
    if re.sub(r";\s*PH off\s*$", "", text).strip() in ("", "Mo-Su off"):
        return ""
    if text == "24/7":
        return "24 h/24, 7 j/7"
    out = []
    for part in text.split(";"):
        part = part.strip()
        m = re.match(r"^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:[-,](?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+(.+)$", part)
        if not m:
            continue
        days = re.sub(r"(Mo|Tu|We|Th|Fr|Sa|Su)", lambda d: DAYS[d.group(1)], m.group(1)).replace("-", " au ").replace(",", ", ")
        spans = m.group(2)
        out.append(f"{days} : {'fermé' if spans == 'off' else spans.replace('-', ' – ').replace(',', ', ')}")
    return "\u00a0; ".join(out)


def tidy(s):
    return re.sub(r"\s+", " ", s or "").strip()


PLACES = json.loads((ROOT / "src/places/gazetteer.json").read_text())["places"]
COS = math.cos(math.radians(21.1))


def commune_at(lon, lat):
    """The commune of the nearest place of the gazetteer, as src/places/resolve.ts does, and how far it is (km)."""
    best = min(PLACES, key=lambda p: ((p["lon"] - lon) * COS) ** 2 + (p["lat"] - lat) ** 2)
    return best["commune"], math.hypot((best["lon"] - lon) * COS, best["lat"] - lat) * 111.2


def name(r):
    """Without the serial number some operators append (« ADECCO - St Pierre - X25L969856 », « Hôtel de Ville - AF3-5A068723 »)."""
    n = re.sub(r"\s+-\s+[A-Z]{1,3}\d?-[A-Z0-9]*\d{5,}[A-Z0-9]*\s*$", "", tidy(r["c_nom"]))
    n = re.sub(r"\s+-\s+[A-Za-z0-9]*\d{5,}[A-Za-z0-9-]*\s*$", "", n)
    return n or tidy(r["c_expt_rais"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", help="the national file, already downloaded")
    ap.add_argument("--json", help="the national file as GeoJSON, already downloaded")
    ap.add_argument("--from-bundle", action="store_true", help="only the compact list, from src/dae/dae.json as it is")
    ap.add_argument("--verifier", type=int, metavar="ECART", help="write nothing: compare with src/dae/dae.json, fail past ECART devices added or gone")
    args = ap.parse_args()
    if args.from_bundle:
        compact(json.loads((ROOT / "src/dae/dae.json").read_text())["defibrillateurs"])
        return
    if args.csv:
        rows = csv_rows(open(args.csv, encoding="utf-8", newline=""))
    elif args.json:
        rows = json_rows(open(args.json, encoding="utf-8"))
    else:
        fmt, url, raw = national(json.load(opened(DATASET)))
        text = io.TextIOWrapper(raw, encoding="utf-8", newline="")
        rows = csv_rows(text) if fmt == "csv" else json_rows(text)
        print(f"Géo'DAE lu : {url}")
    out = devices(rows)
    if args.verifier is not None:
        sys.exit(verifier(out, args.verifier))
    write(out)


def devices(rows, bundled=None):
    """The devices of the island from the base's rows, sorted. A row without the hours' column (the GeoJSON) keeps the
    hours of the bundled list's device of the same name, place and address, when that key names one device only in each
    list: four devices of one operator side by side would otherwise take each other's hours."""
    out, without = [], 0
    for r in rows:
        try:
            lon, lat = float(r["c_long_coor1"]), float(r["c_lat_coor1"])
        except (ValueError, TypeError):
            continue
        if not (r["c_com_insee"].startswith("974") or (LON0 < lon < LON1 and LAT0 < lat < LAT1)):
            continue
        if r["c_doublon"] == "t" or r["c_dae_mobile"] == "t" or r["c_etat_fonct"] != "En fonctionnement":
            continue
        commune, km = commune_at(lon, lat)
        if km > 5:  # at sea, or a position typed wrong
            continue
        address = tidy(f"{r['c_adr_num']} {r['c_adr_voie']}")
        floor = tidy(r["c_acc_etg"])
        d = {
            "nom": name(r),
            "adresse": address,
            "commune": commune,
            "lon": round(lon, 5),
            "lat": round(lat, 5),
            "exterieur": r["c_acc"] == "Extérieur",
            "acces_libre": r["c_acc_lib"] == "t",
        }
        if tidy(r["c_acc_complt"]):
            d["emplacement"] = tidy(r["c_acc_complt"])[:160]
        if floor and floor not in ("0", "RDC"):
            d["etage"] = floor
        if "c_dispo_horaires" not in r:
            without += 1
            d["_horaires"] = True
        elif hours(r["c_dispo_horaires"]):
            d["horaires"] = hours(r["c_dispo_horaires"])
            # The operator by its SIREN, which one company keeps under several names; by its name without one.
            d["_lot"] = (tidy(r.get("c_expt_siren", "")) or tidy(r["c_expt_rais"]), d["horaires"])
        if tidy(r["c_expt_rais"]) and tidy(r["c_expt_rais"]).lower() != d["nom"].lower():
            d["exploitant"] = tidy(r["c_expt_rais"])
        out.append(d)
    lots = Counter(d["_lot"] for d in out if "_lot" in d)
    bulk = {k: n for k, n in lots.items() if n >= BULK}
    for d in out:
        if d.pop("_lot", None) in bulk:
            # The words set aside: the bundled list's hours are not taken back when they are the same filling, older.
            d["_horaires"] = d.pop("horaires")
            without += 1
    for (operator, said), n in sorted(bulk.items()):
        print(f"Géo'DAE : « {said} » donné par l'exploitant {operator or 'sans nom'} à {n} défibrillateurs, lu comme non dit")
    if without:
        if bundled is None:
            bundled = json.loads((ROOT / "src/dae/dae.json").read_text())
        old = Counter(same(b) for b in bundled["defibrillateurs"])
        new = Counter(same(d) for d in out)
        kept = {same(b): b["horaires"] for b in bundled["defibrillateurs"] if b.get("horaires")}
        carried = shared = 0
        for d in out:
            flag = d.pop("_horaires", False)
            if flag and same(d) in kept and kept[same(d)] != flag:
                if old[same(d)] == 1 and new[same(d)] == 1:
                    d["horaires"] = kept[same(d)]
                    carried += 1
                else:
                    shared += 1
        print(f"Géo'DAE sans les horaires : ceux de la liste du {bundled['construit']} repris pour {carried} défibrillateurs"
              + (f", pas pour {shared} qui partagent nom, lieu et adresse avec un autre" if shared else ""))
    out.sort(key=lambda d: (d["commune"], d["nom"]))
    return out


def key(d):
    """A device by its name and place, to about 10 m."""
    return d["nom"], round(d["lon"], 4), round(d["lat"], 4)


def same(d):
    """A device by its name, place and address: the key under which the GeoJSON takes back the bundled list's hours."""
    return *key(d), d["adresse"]


def write(out):
    target = ROOT / "src/dae/dae.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps({
        "construit": date.today().isoformat(),
        "attribution": "Géo'DAE, base nationale des défibrillateurs (ministère chargé de la santé), Licence Ouverte 2.0",
        "defibrillateurs": out,
    }, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{target.relative_to(ROOT)} : {len(out)} défibrillateurs, {target.stat().st_size // 1024} Ko")
    compact(out)


def _commun():
    """scripts/verifier.py, the checks shared by the build scripts (`python3 -I` does not put scripts/ on the path)."""
    spec = importlib.util.spec_from_file_location("verifier", Path(__file__).with_name("verifier.py"))
    v = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(v)
    return v


def verifier(out, ecart):
    """The bundled list against the national base of today, without writing: each device by its name and place. 1 (an aged list:
    a warning, the job stays green) when more than `ecart` were added or are gone."""
    bundled = json.loads((ROOT / "src/dae/dae.json").read_text())
    before, now = Counter(map(key, bundled["defibrillateurs"])), Counter(map(key, out))
    added, gone = now - before, before - now
    print(f"liste du {bundled['construit']} : {sum(before.values())} défibrillateurs ; Géo'DAE aujourd'hui : {sum(now.values())}, "
          f"{sum(added.values())} nouveaux, {sum(gone.values())} disparus")
    for k in list(added)[:20]:
        print(f"  nouveau : {k[0]} ({k[1]}, {k[2]})")
    for k in list(gone)[:20]:
        print(f"  disparu : {k[0]} ({k[1]}, {k[2]})")
    if sum(added.values()) + sum(gone.values()) > ecart:
        return _commun().vieillie("Défibrillateurs", "build-dae.py", "Géo'DAE", ecart=sum(added.values()) + sum(gone.values()),
                                   consigne=f"{sum(added.values()) + sum(gone.values())} écarts, seuil {ecart}. Lancer scripts/build-dae.py et proposer la PR.")
    return 0


def reach(d):
    """0 outside and open day and night, 1 open day and night, 2 free access or outside at the place's hours (outside
    is not « at any hour » without Géo'DAE's « 24/7 »), 3 reserved: as src/tools/dae.ts and ACCES (src/web/domains.ts)."""
    all_day = d.get("horaires") == "24 h/24, 7 j/7"
    return 0 if d["exterieur"] and all_day else 1 if all_day else 2 if d["acces_libre"] or d["exterieur"] else 3


def names(devices):
    """The names and floors as the tool and the list by commune write them (« FEAR - Saint-Paul », « 1er étage »): nomDae()
    and etage() of src/tools/dae.ts, through scripts/noms-dae.ts, so that the two lists of the page never part."""
    out = subprocess.run(["npx", "--no-install", "tsx", "scripts/noms-dae.ts"], cwd=ROOT, check=True, capture_output=True,
                         input=json.dumps([[d["nom"], d.get("etage", "")] for d in devices], ensure_ascii=False).encode()).stdout
    shown = json.loads(out)
    if len(shown) != len(devices):
        raise SystemExit("noms-dae.ts : pas autant de noms que d'appareils")
    return shown


def compact(devices):
    """[lat, lon, name, reach, address, commune's index, place, hours, floor], the empty ends left out; the name and the
    floor as the tool writes them."""
    communes = sorted({d["commune"] for d in devices})
    rows = []
    for d, (nom, floor) in zip(devices, names(devices)):
        r = [d["lat"], d["lon"], nom, reach(d), d["adresse"], communes.index(d["commune"]), d.get("emplacement", ""),
             d.get("horaires", "") if reach(d) >= 2 else "", floor]
        while r[-1] == "":
            r.pop()
        rows.append(r)
    body = json.dumps({"communes": communes, "d": rows}, ensure_ascii=False, separators=(",", ":")).encode()
    folder = ROOT / "public/dae"
    folder.mkdir(exist_ok=True)
    for old in folder.glob("dae.*.json"):
        old.unlink()
    name = f"dae.{hashlib.sha256(body).hexdigest()[:10]}.json"
    (folder / name).write_bytes(body)
    (ROOT / "src/dae/liste.json").write_text(json.dumps({"path": f"/dae/{name}"}) + "\n")
    print(f"public/dae/{name} : {len(body) // 1024} Ko")


if __name__ == "__main__":
    main()
