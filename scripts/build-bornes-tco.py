#!/usr/bin/env python3
"""Build src/vie/bornes-tco.json: the TCO's points of voluntary drop-off (bornes d'apport volontaire), bundled.

From the TCO's open data (data.tco.re, « Géolocalisation des Bornes à apport Volontaire du Territoire de l'Ouest »,
Licence Ouverte): each point with its street, the TCO's own landmark (« devant le snack… », kept as written, often in
capitals), its district, its commune, its position and its number of bins. The dataset does not say which waste each
bin takes (glass, packaging or textile): neither does this file.

Two requests in all, a minute apart: the dataset's card (its modification date), then the whole dataset in one export.
data.tco.re first, then the same portal under its Opendatasoft name when the first does not answer (as
src/providers/tco.ts). `--cache DIR` builds offline from those two answers saved as `fiche.json` and `export.json`.
Usage: python3 -I scripts/build-bornes-tco.py [--cache DIR]
"""
import argparse
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/vie/bornes-tco.json"
DATASET = "geolocalisation-des-bornes-a-apport-volontaire-du-tco"
HOSTS = ["https://data.tco.re", "https://tco-lareunion.opendatasoft.com"]
FICHE = f"/api/explore/v2.1/catalog/datasets/{DATASET}"
EXPORT = f"{FICHE}/exports/json?select=idpav,nomvoie,complt_loc,libcommune,libquartie,nbbav,geo_point_2d"
UA = {"User-Agent": (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()}
# The communes as the server spells them (src/places/insee.ts).
COMMUNES = {"Saint-Paul": "Saint-Paul", "Le Port": "Le Port", "Saint-Leu": "Saint-Leu", "La Possession": "La Possession", "Trois Bassins": "Les Trois-Bassins", "Trois-Bassins": "Les Trois-Bassins"}
# The West, its whole width: a point outside is a mistake of position.
LON, LAT = (55.20, 55.50), (-21.30, -20.85)


def get(path):
    """The answer of the first host that gives one; a stop when none does."""
    last = None
    for h in HOSTS:
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(h + path, headers=UA), timeout=120))
        except Exception as e:  # a name gone from the DNS, a refusal, a broken answer: the next host
            last = e
    sys.exit(f"bornes : aucun nom du portail n'a répondu ({last})")


def tidy(s):
    """Spaces as written once, none at the ends; None when empty."""
    s = re.sub(r"\s+", " ", (s or "").replace("’", "'")).strip()
    return s or None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    if args.cache:
        fiche = json.loads((args.cache / "fiche.json").read_text(encoding="utf-8"))
        rows = json.loads((args.cache / "export.json").read_text(encoding="utf-8"))
    else:
        fiche = get(FICHE)
        time.sleep(62)
        rows = get(EXPORT)
    modified = fiche["metas"]["default"]["modified"][:10]
    points = []
    for r in rows:
        commune = COMMUNES.get((r.get("libcommune") or "").strip())
        if not commune:
            sys.exit(f"bornes : commune inconnue {r.get('libcommune')!r} ({r.get('idpav')})")
        g = r.get("geo_point_2d") or {}
        lon, lat = g.get("lon"), g.get("lat")
        if not (isinstance(lon, (int, float)) and isinstance(lat, (int, float)) and LON[0] < lon < LON[1] and LAT[0] < lat < LAT[1]):
            sys.exit(f"bornes : position hors de l'Ouest ({r.get('idpav')}, {lon}, {lat})")
        n = int(r.get("nbbav") or 0)
        if not 1 <= n <= 20:
            sys.exit(f"bornes : nombre de bornes {r.get('nbbav')!r} ({r.get('idpav')})")
        rue = tidy(r.get("nomvoie"))
        points.append([r["idpav"], rue, tidy(r.get("complt_loc")), tidy(r.get("libquartie")), commune, n, round(lon, 6), round(lat, 6)])
    if len(points) < 500 or len({p[0] for p in points}) != len(points):
        sys.exit(f"bornes : {len(points)} points, ou des identifiants en double : rien d'écrit")
    points.sort(key=lambda p: (p[4], p[3] or "￿", p[1] or "", p[0]))
    out = {"mis_a_jour": modified, "champs": ["id", "rue", "repere", "quartier", "commune", "bornes", "lon", "lat"], "points": points}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)} : {len(points)} points, {sum(p[5] for p in points)} bornes, fiche du {modified}")


if __name__ == "__main__":
    main()
