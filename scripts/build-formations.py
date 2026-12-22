#!/usr/bin/env python3
"""Build src/vie/formations.json: the initial formations given in La Réunion (lycées, CFA, universities, schools), for
the question « où préparer tel diplôme » of the tool annuaire_services_publics.

One dataset only: the ONISEP's « Idéo-Actions de formation-La Réunion », ODbL (share alike: the list built from it is
under the same licence, and the ONISEP and the licence are named beside every answer), a zip holding one LHEO 2.3 XML
file (1.3 MB, 17.8 MB unzipped, about ten exports a year) on data.onisep.fr, which has no robots.txt. Read only once the
dataset is agreed. Its limits, said by the producer: apprenticeship is not in it (since September 2022), and its session
days are conventional (1 September to 30 June): never read nor said.
Read: the archive, whose actions are kept when their place of formation is in La Réunion (department 974). Kept for each
action: the formation's title, its level when given, the place's name, commune and UAI when given, and the formation's
page on onisep.fr. Never a ranking: the list is in alphabetical order, by commune then name.
The structure read (offres > formation > action > lieu-de-formation > coordonnees > adresse, the page in
resultats-attendus, the UAI in code-UAI-lieu-formation) is the archive's of 1 December 2026; it is read whatever its
namespace.
Usage: python3 -I scripts/build-formations.py [--xml FILE] [--verifier SEUIL]
  (--xml: a local copy of the archive, zip or XML; --verifier: write nothing, compare with src/vie/formations.json and say the list
  aged past SEUIL actions added or gone, the Monday check of .github/workflows/listes.yml)
"""
import argparse
import importlib.util
import io
import json
import sys
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/vie/formations.json"
PAGE = "https://www.data.gouv.fr/datasets/ideo-actions-de-formation-la-reunion"
ARCHIVE = "https://data.onisep.fr/api/v1/downloads/5fa50b6cb3876/5fa50b6cb3876.zip"
UA = {"User-Agent": (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()}
# The communes as the server spells them (src/places/insee.ts).
COMMUNES = [
    "Les Avirons", "Bras-Panon", "Entre-Deux", "L'Étang-Salé", "Petite-Île", "La Plaine-des-Palmistes", "Le Port",
    "La Possession", "Saint-André", "Saint-Benoît", "Saint-Denis", "Saint-Joseph", "Saint-Leu", "Saint-Louis", "Saint-Paul",
    "Saint-Pierre", "Saint-Philippe", "Sainte-Marie", "Sainte-Rose", "Sainte-Suzanne", "Salazie", "Le Tampon",
    "Les Trois-Bassins", "Cilaos",
]


def _commun():
    """scripts/verifier.py, the checks shared by the build scripts (`python3 -I` does not put scripts/ on the path)."""
    spec = importlib.util.spec_from_file_location("verifier", Path(__file__).with_name("verifier.py"))
    v = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(v)
    return v


def cle(nom):
    """« ST-DENIS », « Saint Denis », « SAINT-DENIS CEDEX » → « saint denis »: a commune's name as compared."""
    s = unicodedata.normalize("NFD", nom or "").encode("ascii", "ignore").decode().lower()
    s = " ".join(s.replace("-", " ").replace("'", " ").split())
    s = s.removesuffix(" cedex").strip()
    for court, long in (("st ", "saint "), ("ste ", "sainte ")):
        if s.startswith(court):
            s = long + s[len(court):]
    return s


PAR_CLE = {cle(c): c for c in COMMUNES}


def commune(ville):
    """The server's spelling of the archive's town, or None when it is not one of the 24 communes."""
    return PAR_CLE.get(cle(ville))


def local(el):
    """An element's name without its namespace."""
    return el.tag.rsplit("}", 1)[-1]


def enfant(el, *chemin):
    """The first descendant along `chemin` (names without namespace), or None."""
    for nom in chemin:
        if el is None:
            return None
        el = next((c for c in el if local(c) == nom), None)
    return el


def texte(el, *chemin):
    e = enfant(el, *chemin)
    return " ".join((e.text or "").split()) if e is not None else ""


# The archive's exit level (LHEO 2.3) is 10 + the level of the French national framework of certifications (CNC, 2019):
# 13 for a CAP, 14 for a bac, 17 for a master. 0 = no level: nothing is said.
NIVEAUX = {
    "12": "niveau 2", "13": "niveau 3 (CAP, BEP)", "14": "niveau 4 (bac)", "15": "niveau 5 (bac + 2)",
    "16": "niveau 6 (bac + 3)", "17": "niveau 7 (bac + 5)", "18": "niveau 8 (doctorat)",
}
FICHE = "https://www.onisep.fr/"


def actions(racine):
    """The archive's actions in La Réunion: [formation, level, place, commune, UAI, page], with the ones skipped counted.
    A place is in La Réunion by its department or INSEE code: its postcode can be a CEDEX or BP one (97821 Le Port)."""
    gardees, hors = [], 0
    for f in racine.iter():
        if local(f) != "formation":
            continue
        titre = texte(f, "intitule-formation")
        niveau = NIVEAUX.get(texte(f, "code-niveau-sortie"), "")
        # The ONISEP puts the formation's page on onisep.fr in resultats-attendus.
        fiche = texte(f, "resultats-attendus")
        fiche = fiche if fiche.startswith(FICHE) else ""
        for a in (c for c in f if local(c) == "action"):
            lieu = enfant(a, "lieu-de-formation")
            ad = enfant(lieu, "coordonnees", "adresse")
            dans_ile = texte(ad, "departement") == "974" or texte(ad, "code-INSEE-commune").startswith("974")
            if not dans_ile or not titre:
                continue
            ville = texte(ad, "ville")
            nom_commune = commune(ville)
            if not nom_commune:
                hors += 1
                print(f"commune inconnue, action écartée : {ville!r} ({texte(ad, 'codepostal')})", file=sys.stderr)
                continue
            gardees.append([titre, niveau, texte(ad, "denomination"), nom_commune,
                            texte(lieu, "code-UAI-lieu-formation", "code-UAI"), fiche])
    return gardees, hors


def racine(octets):
    """The LHEO tree of the archive's bytes: the zip's one XML file, or the XML itself."""
    if octets[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(octets)) as z:
            noms = [n for n in z.namelist() if n.lower().endswith(".xml")]
            if len(noms) != 1:
                sys.exit(f"archive : un seul fichier XML attendu, {len(noms)} trouvés")
            octets = z.read(noms[0])
    return ET.fromstring(octets)


def read(local_file):
    if local_file:
        return racine(Path(local_file).read_bytes())
    with _commun().ouvrir(urllib.request.Request(ARCHIVE, headers=UA), timeout=300) as r:
        return racine(r.read())


def build(racine):
    rows, hors = actions(racine)
    lieux = {}
    for titre, niveau, nom, com, uai, url in rows:
        l = lieux.setdefault((com, nom, uai), {"commune": com, "nom": nom, **({"uai": uai} if uai else {}), "formations": []})
        f = [titre, niveau, url]
        if f not in l["formations"]:
            l["formations"].append(f)
    for l in lieux.values():
        l["formations"].sort(key=lambda f: (cle(f[0]), f[1], f[2]))
    return sorted(lieux.values(), key=lambda l: (cle(l["commune"]), cle(l["nom"]), l.get("uai", ""))), hors


def plats(lieux):
    return [{"nom": l["nom"], "commune": l["commune"], "f": tuple(f)} for l in lieux for f in l["formations"]]


def verifier(seuil):
    """The day's actions against the bundled ones (see --verifier)."""
    v = _commun()
    bundled = json.loads(OUT.read_text(encoding="utf-8"))
    now, _ = build(read(None))
    return v.ecarts("Formations initiales (ONISEP)", plats(bundled["lieux"]), plats(now),
                    lambda r: (r["commune"], r["nom"], r["f"]), seuil, "build-formations.py",
                    lambda r: f'{r["f"][0]} : {r["nom"]}, {r["commune"]}')


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--xml", help="a local copy of the LHEO archive")
    # A lycée opening or closing a section moves a few lines each rentrée.
    p.add_argument("--verifier", type=int, metavar="SEUIL", help="write nothing: compare with the bundled list, fail past SEUIL actions added or gone")
    a = p.parse_args()
    if a.verifier is not None:
        sys.exit(verifier(a.verifier))
    lieux, hors = build(read(a.xml))
    OUT.write_text(json.dumps({
        "construit": date.today().isoformat(),
        "source": {"page": PAGE},
        "lieux": lieux,
    }, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    n = sum(len(l["formations"]) for l in lieux)
    print(f"{len(lieux)} lieux, {n} formations, {hors} écartées → {OUT.relative_to(ROOT)} ({OUT.stat().st_size} octets)")


if __name__ == "__main__":
    main()
