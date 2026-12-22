#!/usr/bin/env python3
"""Build src/vie/controle-technique.json: the prices of the vehicle inspection (contrôle technique) centres of La Réunion,
centre by centre, as each centre declares them to prix.conso.gouv.fr; for the block « Contrôle technique » of /carburants
and the tool annuaire_services_publics.

One dataset only, « prix-controle-technique » of the ministries of the Economy (DGCCRF), Licence Ouverte 2.0, as
data.gouv.fr lists it (https://www.data.gouv.fr/datasets/prix-des-controles-techniques). Its files are served from
data.economie.gouv.fr's export, which that portal's robots.txt keeps from robots: it is read with the owner's agreement
for this dataset alone, once a week at most (the Monday check, then this script by hand), with the source cited. Never
the portal's catalogue, nor any other of its datasets.
Read: one export, filtered on the département 974 (about 1 500 rows, 340 kB). Kept for each centre: its name, address,
phone, site and position as declared, and for each kind of vehicle and energy the price of the inspection and of the
re-inspection (lowest and highest), each with the day it applies from. A price is the centre's declaration: never said
as checked, and its day always beside it.
Usage: python3 -I scripts/build-controle-technique.py [--csv FILE] [--verifier SEUIL]
  (--csv: a local copy of the export; --verifier: write nothing, compare with src/vie/controle-technique.json and say the
  list aged past SEUIL prices added, gone or changed, the Monday check of .github/workflows/listes.yml)
"""
import argparse
import csv
import importlib.util
import io
import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/vie/controle-technique.json"
PAGE = "https://www.data.gouv.fr/datasets/prix-des-controles-techniques"
EXPORT = ("https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-controle-technique/exports/csv"
          "?refine=code_departement%3A974&use_labels=false")
UA = {"User-Agent": (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()}


def _commun():
    """scripts/verifier.py, the checks shared by the build scripts (`python3 -I` does not put scripts/ on the path)."""
    spec = importlib.util.spec_from_file_location("verifier", Path(__file__).with_name("verifier.py"))
    v = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(v)
    return v


def rows(text):
    """The export's rows of La Réunion; its header may come with one byte-order mark too many."""
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿")), delimiter=";")
    reader.fieldnames = [f.lstrip("﻿") for f in reader.fieldnames]
    return [r for r in reader if r["code_departement"] == "974"]


def read(local):
    if local:
        return rows(Path(local).read_text(encoding="utf-8"))
    with _commun().ouvrir(urllib.request.Request(EXPORT, headers=UA), timeout=300) as r:
        return rows(r.read().decode("utf-8"))


def euros(x):
    """« 89.0 » → 89, « 72.5 » → 72.5; None when empty."""
    if not (x or "").strip():
        return None
    f = float(x)
    return int(f) if f == int(f) else f


def tarif(r):
    """[vehicle id, energy id, inspection, its day, re-inspection lowest, highest, their day]."""
    return [int(r["cat_vehicule_id"]), int(r["cat_energie_id"]), euros(r["prix_visite"]), r["date_application_visite"][:10],
            euros(r["prix_contre_visite_mini"]), euros(r["prix_contre_visite_maxi"]), r["date_application_contre_visite"][:10]]


def build(data):
    vehicules, energies, centres = {}, {}, {}
    for r in data:
        vehicules[int(r["cat_vehicule_id"])] = " ".join(r["cat_vehicule_libelle"].split())
        energies[int(r["cat_energie_id"])] = " ".join(r["cat_energie_libelle"].split())
        c = centres.setdefault(r["cct_siret"], {
            "siret": r["cct_siret"],
            "nom": " ".join(r["cct_denomination"].split()),
            "adresse": " ".join(r["cct_adresse"].split()),
            "code_postal": r["cct_code_postal"],
            "localite": " ".join(r["cct_commune"].split()),
            **({"telephone": r["cct_tel"].strip()} if r["cct_tel"].strip() else {}),
            **({"site": r["cct_url"].strip()} if r["cct_url"].strip().startswith("https://") else {}),
            "lon": round(float(r["longitude"]), 5),
            "lat": round(float(r["latitude"]), 5),
            "maj": r["cct_update_date_time"][:10],
            "tarifs": [],
        })
        c["tarifs"].append(tarif(r))
    for c in centres.values():
        c["tarifs"].sort()
    return {
        "vehicules": {str(k): v for k, v in sorted(vehicules.items())},
        "energies": {str(k): v for k, v in sorted(energies.items())},
        "centres": sorted(centres.values(), key=lambda c: (c["localite"], c["nom"], c["siret"])),
    }


def plats(centres):
    return [{"siret": c["siret"], "nom": c["nom"], "t": tuple(t)} for c in centres for t in c["tarifs"]]


def verifier(seuil):
    """The day's prices against the bundled ones, price by price (see --verifier)."""
    v = _commun()
    bundled = json.loads(OUT.read_text(encoding="utf-8"))
    now = build(read(None))
    return v.ecarts("Prix du contrôle technique (DGCCRF)", plats(bundled["centres"]), plats(now["centres"]),
                    lambda r: (r["siret"], r["t"]), seuil, "build-controle-technique.py",
                    lambda r: f'{r["nom"]} ({r["siret"]}) : {list(r["t"])}')


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--csv", help="a local copy of the export")
    # Each price is one line: a centre that changes its prices moves a dozen lines (one by kind of vehicle and energy).
    p.add_argument("--verifier", type=int, metavar="SEUIL", help="write nothing: compare with the bundled list, fail past SEUIL prices added, gone or changed")
    a = p.parse_args()
    if a.verifier is not None:
        sys.exit(verifier(a.verifier))
    data = build(read(a.csv))
    OUT.write_text(json.dumps({
        "construit": date.today().isoformat(),
        "source": {"page": PAGE, "jeu": "prix-controle-technique"},
        **data,
    }, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    n = sum(len(c["tarifs"]) for c in data["centres"])
    print(f"{len(data['centres'])} centres, {n} tarifs → {OUT.relative_to(ROOT)} ({OUT.stat().st_size} octets)")


if __name__ == "__main__":
    main()
