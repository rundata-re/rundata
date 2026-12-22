#!/usr/bin/env python3
"""Build src/vie/collecte-civis.json: the days the bins are collected, street by street, in the South-West (CIVIS:
Saint-Pierre, Saint-Louis, Petite-Île, L'Étang-Salé, Les Avirons, Cilaos).

The CIVIS publishes no open data for it: its site « Calendrier de collecte » (PAGE) lists each commune's streets, then a
street's numbers, each range of numbers with its calendar, a PDF of the year. The site of an intercommunality is read like
a commune's (public data, read slowly, its source said with its link; withdrawn on request): one request a minute, under
the reader's name (user-agent.txt).

1. The streets (recherche_voie.php, an empty search for each of the six communes, by its postcode as the site's form gives
   it: 97410 is all Saint-Pierre, Ravine des Cabris too, 97450 all Saint-Louis), then each street's ranges of numbers
   (recherche_numero.php: « 2-316 et 9-239 », or « 0 » for the whole street) with a subscriber's id, then that id's
   calendar (recherche_calendrier.php: « A08 », its PDF calendriers<year>/A08.pdf). 26/11/2026: about 2,780 streets.
2. A street's name is the BAN's (Base adresse nationale, adresse.data.gouv.fr, Licence Ouverte, one file) when they
   differ only by accents, capitals, small words or word order; else the CIVIS's, in the same case as the others.
   A street of several calendars is given once per calendar: with its numbers (« Chemin Boissy, n° 2 à 316 et 9 à 239 »)
   when the site gives each calendar its ranges; else (two streets of the same name in two quarters, « 0 » each, or
   numbers the site wrote wrong, « 42005 ») with its calendar's sector, written in SECTEURS from the PDF's own quarters.
3. Each calendar's PDF: a page of twelve months, a cell a day, its number in text; the cell's background says the
   collection: green for the household waste (OM), yellow for the sorted waste (CS), grey for the bulky waste (EN), beige
   or brown for the garden waste (DV); a cell cut on its diagonal has two. The months are placed from their weekday headers
   (« Lun » … « Dim », or « Lu » … « Dim »), the days from their numbers, the first of each month checked against its weekday. Headers missing,
   a month without all its days, or a calendar with too few collections stop the script rather than write one it could
   not read.
4. The holidays (F) are the year's public holidays at La Réunion.

Usage: python3 -I scripts/build-collecte-civis.py [--cache DIR] [--annee AAAA]
  DIR: what was already read (adresses-974.csv.gz, voies-<postcode>.json, adresses.json: « postcode|street » → its
  [numbers, id], calendriers.json: id → calendar, pdf/<calendar>.pdf), kept there as it is read: the first run makes
  about 6,400 requests, four and a half days at one a minute. poppler-utils (pdftotext, pdftoppm), numpy and Pillow needed.
"""
import argparse
import csv
import gzip
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/vie/collecte-civis.json"
PAGE = "https://calendrier.collecte.civis.re/"
PDF = PAGE + "calendriers{year}/{name}.pdf"
BAN = "https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/adresses-974.csv.gz"
UA = (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()
CADENCE = 62
# The site's postcode of each commune, and the commune's INSEE code in the BAN (checked by its nom_commune, 26/11/2026).
COMMUNES = {"97410": ("97416", "Saint-Pierre"), "97450": ("97414", "Saint-Louis"), "97429": ("97405", "Petite-Île"),
            "97427": ("97404", "L'Étang-Salé"), "97425": ("97401", "Les Avirons"), "97413": ("97424", "Cilaos")}
EMPTY = {"DES", "DE", "DU", "LA", "LE", "LES", "D", "L", "ET", "AU", "AUX", "SAINT", "SAINTE"}
# The PDFs' colours, read in A01 at 110 dpi (26/11/2026), how far a pixel may be from them, and the part of the cell
# a colour must cover (a number's ink, a cell's edge, are less). The garden waste is beige in Saint-Pierre's PDFs and
# brown in the other communes' (read in CI02, 29/11/2026).
DPI = 110
COLOURS = {"OM": [(35, 161, 88)], "CS": [(255, 237, 0)], "EN": [(205, 205, 206)], "DV": [(215, 172, 109), (166, 98, 26)]}
DIST = {"OM": 40, "CS": 40, "EN": 16, "DV": 30}
SHARE = 0.12
JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]
# Saint-Pierre's PDFs head their columns « Lun Mar … », the other communes' « Lu Ma … » (29/11/2026).
SHORT = {"Lu": "Lun", "Ma": "Mar"}
# A street of several calendars without its numbers is said with its calendar's sector, written here from the PDF's
# quarters (its line under « SECTEUR … »), its places spelled as src/places/gazetteer.json spells them. A sector needed
# and missing stops the script, and so does one no street needs.
SECTEURS = {
    # Saint-Pierre (26/11/2026)
    "A01": "Pierrefonds, Le Syndicat, bas de Bois d'Olives",
    "A02": "Bois d'Olives, Ravine des Cabris, Ligne Cambrai, chemin Paul Legros",
    "A03": "chemin Le Normand, Mahavel, chemin Maurice Thorez, chemin Palama",
    "A04": "chemin Rideau, chemin Stéphane, chemin Champcourt, chemin Anaclet Bénard",
    "A07": "chemin Joseph Avril, bas de l'allée des Béliers, chemin Emmanuel Hoarau",
    "A08": "La Vallée, Ligne Paradis, Basse Terre centre et les Hauts, bas du chemin Diagonale",
    "A09": "chemin Recherchant, rue des Flamboyants, chemin Dijoux, chemin Sita",
    "A10": "Mon Caprice, Ligne des Bambous, La Concession, Condé",
    "A11": "Basse Terre les Bas, Les Casernes",
    "A14": "Ravine Blanche, boulevard Hubert Delisle",
    "A16": "hyper-centre, rue Marius et Ary Leblond",
    "A17": "front de mer, ville partie basse, Petit Boulevard",
    "A18": "Terre Sainte partie basse, Tanambo",
    "A20": "chemin Bassin Plat, Boissy",
    "A22": "Bassin 18",
    "A23": "Grands Bois",
    "A25": "Mont Vert les Bas, route Hubert Delisle, chemin Elly Fontaine",
    "A32": "La Cafrine, La Ravine des Cafres les Bas",
    "A34": "bas du chemin Badamier, La Balance",
    # Petite-Île (29/11/2026): « Platanes » is not in the gazetteer, written as the PDF writes it.
    "A26": "Piton Goyave, Piton Bloc, Platanes, Charrié",
    "A27": "rue de l'Ancienne Usine, Manapany-les-Hauts, Domaine du Relais",
}
# The abbreviations and slips of the intercommunalities' sites, written out before a name is compared or written (26/11/2026).
ABBR = {"RLE": "RUELLE", "CHE": "CHEMIN", "RTE": "ROUTE", "IMP": "IMPASSE", "AV": "AVENUE", "BD": "BOULEVARD", "MAL": "MARECHAL",
        "LOTISEMENT": "LOTISSEMENT", "LOT": "LOTISSEMENT", "DEGAULLE": "DE GAULLE", "ALEE": "ALLEE", "ALLE": "ALLEE",
        "BRTL": "BRETELLE", "CH": "CHEMIN"}
# « Leconte Delisle » is the poet Leconte de Lisle; « Hubert Delisle », the governor, keeps his name.
PHRASES = {"LECONTE DELISLE": "LECONTE DE LISLE"}
# Surnames written both ways at La Réunion, never given an accent the BAN does not write for that street: the list, and
# how many streets write each way, in collecte-noms-deux-graphies.json beside this script.
KEEP = set(json.loads((Path(__file__).parent / "collecte-noms-deux-graphies.json").read_text())["sans_accent"])
# Words whose accented spelling is in fewer than two of the island's streets (or none, « Oeillets »), seen without accent
# in the CASUD's names on 26/11/2026 (the same list for the CIVIS): the French spelling, a first name or a plant's.
MORE_ACCENTS = {"HELENE": "hélène", "THERESE": "thérèse", "EPINARDS": "épinards", "TROENES": "troènes", "BENOIT": "benoît",
                "FENELON": "fénelon", "OEILLETS": "œillets", "CASSEE": "cassée", "THESEE": "thésée", "PELEE": "pelée",
                "VENDEE": "vendée", "ONESIME": "onésime", "ETANGS": "étangs"}
# A word kept in capitals: a Roman number (« Jean XXIII », « Henri II ») or a road's number (« N3 », « D37 »).
CAPS = re.compile(r"^(?=[IVXLC]{2})M{0,3}(CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$|^[A-Z]{1,3}[0-9]+[A-Z]?$")
SMALL = {"à", "de", "des", "du", "la", "le", "les", "et", "au", "aux", "sur", "en", "d'", "l'"}
_last = [0.0]



def out_file(year):
    """This year's file when it is the year of the file in place, else one of its own beside it (« -2027.json »): the
    year before stays until its 31st of December, both listed in src/vie/collecte-jeux.ts."""
    if OUT.exists() and json.loads(OUT.read_text(encoding="utf-8")).get("annee") == year:
        return OUT
    return OUT.with_name(f"{OUT.stem}-{year}.json")

def get(url, form=None):
    """One request (a POST of `form`, as the site's page sends it), CADENCE seconds after the one before."""
    time.sleep(max(0.0, _last[0] + CADENCE - time.time()))
    _last[0] = time.time()
    headers = {"User-Agent": UA}
    if form is not None:
        headers |= {"Content-Type": "application/x-www-form-urlencoded", "X-Requested-With": "XMLHttpRequest"}
    data = urllib.parse.urlencode(form).encode() if form is not None else None
    return urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=180).read()


def ascii_upper(s):
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().upper()


def expand(s):
    """The name with its abbreviations written out (ABBR), in capitals with no accent."""
    s = re.sub(r"[A-Z0-9]+", lambda m: ABBR.get(m.group(0), m.group(0)), ascii_upper(s))
    for a, b in PHRASES.items():
        s = re.sub(rf"\b{a}\b", b, s)
    return s


def name_key(s):
    """What two spellings of a street share: its words without accents, capitals, small words or order."""
    return tuple(sorted(w for w in re.findall(r"[A-Z0-9]+", expand(s)) if w not in EMPTY))


def street_name(s, accents):
    """« IMPASSE CORBEILLE D'OR » → « Impasse Corbeille d'Or »: the site writes some names in capitals, some not; all
    alike, the small words in lower case but the first. A word written with no accent gets the BAN's (`accents`: {ORCHIDEES:
    orchidées}); one the site wrote with accents keeps them; an abbreviation is written out. The curly apostrophe is
    straightened and joined to its word (« Rue D’ Anchain » → « Rue d'Anchain »)."""
    s = re.sub(r"\b([DdLl])' *", r"\1'", s.replace("’", "'"))

    def word(m):
        w = m.group(0)
        if ascii_upper(w) in ABBR:
            return " ".join(accents.get(x, x) for x in ABBR[ascii_upper(w)].split())
        return w if w != w.encode("ascii", "ignore").decode() else accents.get(w.upper(), w)
    s = re.sub(r"[^\W\d_]+", word, s)
    for a, b in PHRASES.items():
        s = re.sub(rf"\b{a}\b", b, s, flags=re.I)
    given = re.sub(r"\s+", " ", s).strip().split(" ")
    words = [w.lower() for w in given]
    out = []
    for i, w in enumerate(words):
        if CAPS.match(given[i]):
            out.append(given[i])
            continue
        if i and w in SMALL:
            out.append(w)
            continue
        m = re.match(r"^([dl]')(.+)$", w)
        if i and m:
            out.append(m.group(1) + m.group(2)[:1].upper() + m.group(2)[1:])
            continue
        out.append("-".join(p[:1].upper() + p[1:] for p in w.split("-")))
    return " ".join(out)


# A bracket's words that say which stretch, written small in a part (« Allée Hématites(partie Basse) » → « Allée
# Hématites, partie basse »); a bracket that starts with another word is a name, kept in its bracket with a capital
# (« Chemin Safer (grand Coude) » → « Chemin Safer (Grand Coude) »).
STRETCH = {"à", "au", "aux", "du", "de", "des", "la", "le", "les", "l'", "d'", "et", "en", "entre", "sur", "vers", "dans",
           "un", "une", "côté", "coté", "cote", "droit", "gauche", "partie", "bas", "haut", "basse", "haute", "petit",
           "impasse", "imp", "chemin", "ch", "rue", "rte", "route", "allée", "résidence", "ex", "ancien", "face",
           "jusqu'au", "jusqu'à", "partir", "finition", "sœurs", "soeurs", "terre", "près", "lotissement", "cité",
           "quartier"}
WRITTEN = {"imp": "impasse", "ch": "chemin", "rte": "route"}


def parts(name):
    """A source's brackets: one at the end that says a stretch becomes a part after « , », its common words small,
    « N°37 » as « n° 37 », « 244,chemin » as « 244, chemin »; any other is kept, spaced, with its first capital
    (« ( Jean ) » → « (Jean) »). Only the source's name: the parts this script writes are never changed."""
    def stretch_of(t):
        first = t.split(" ")[0].lower()
        return first in STRETCH or bool(re.match(r"^(n°|\d)", first))

    def bracket(m):
        inner = re.sub(r"\s+", " ", m.group(1)).strip()
        if not inner:
            return ""
        if not stretch_of(inner):
            return f" ({inner[:1].upper()}{inner[1:]})"
        words = [WRITTEN.get(w.lower(), w.lower()) if w.lower() in STRETCH else w for w in inner.split(" ")]
        t = re.sub(r"\b[Nn]°\s*(?=\d)", "n° ", " ".join(words))
        return f" ({re.sub(r',(?=[^\s\d])', ', ', t)})"
    name = re.sub(r"\s*\(([^()]*)\)", bracket, name).strip()
    m = re.match(r"^(.+?) \(([^()]*)\)$", name)
    return f"{m.group(1)}, {m.group(2)}" if m and stretch_of(m.group(2)) else name

def accentuate(name, accents):
    """A name's words spelled as in the island's street names (`accents`), written with no accent or a rarer one
    (« Espèrance »), their case kept: the BAN writes « Résidence les Camélias » and « Residence les Camelias »."""
    def word(m):
        w = m.group(0)
        a = accents.get(ascii_upper(w)) if len(w) > 2 else None
        if not a or w.lower() == a:
            return w
        return a.upper() if w.isupper() else a[:1].upper() + a[1:] if w[:1].isupper() else a
    return re.sub(r"[^\W\d_]+", word, name)


def holidays(year):
    """The public holidays at La Réunion (Easter by the Anonymous Gregorian algorithm)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, kk = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - kk) % 7
    m = (a + 11 * h + 22 * l) // 451
    easter = date(year, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)
    return sorted([date(year, 1, 1), easter + timedelta(1), date(year, 5, 1), date(year, 5, 8), easter + timedelta(39),
                   easter + timedelta(50), date(year, 7, 14), date(year, 8, 15), date(year, 11, 1), date(year, 11, 11),
                   date(year, 12, 20), date(year, 12, 25)])



def words(pdf):
    """The words of the PDF's first page, each with its centre and height, in points (pdftotext -bbox)."""
    out = subprocess.run(["pdftotext", "-f", "1", "-l", "1", "-bbox", str(pdf), "-"], capture_output=True, text=True, check=True).stdout
    found = []
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', out):
        x0, y0, x1, y1 = map(float, m.groups()[:4])
        found.append({"x": (x0 + x1) / 2, "y": (y0 + y1) / 2, "t": m.group(5)})
    return found


def place_key(text):
    """A commune's name as the PDFs' titles write it or not: capitals, no accent, hyphen or elided article (« L'Étang-Salé »,
    « ÉTANG SALÉ / SECTEUR ES01 », « SAINT-LOUIS - CILAOS / SECTEUR SLCI01 »)."""
    return " ".join(re.sub(r"\bL'", " ", ascii_upper(text)).replace("-", " ").replace("'", " ").split())


def calendar(pdf, year, name):
    """{OM, CS, DV, EN: the days of the year, 1 for 1 January} of a calendar's PDF (point 3 above)."""
    w = [{**m, "t": SHORT.get(m["t"], m["t"])} for m in words(pdf)]
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["pdftoppm", "-r", str(DPI), "-png", "-f", "1", "-l", "1", "-singlefile", str(pdf), os.path.join(t, "p")], check=True)
        im = np.asarray(Image.open(os.path.join(t, "p.png")).convert("RGB")).astype(int)
    k = DPI / 72
    mondays = sorted((m for m in w if m["t"] == "Lun"), key=lambda m: m["y"])
    if len(mondays) != 12:
        raise ValueError(f"{name} : {len(mondays)} en-têtes « Lun »")
    # Three rows of four months: the « Lun » within 40 points of height of each other (November sits a little higher).
    rows, row = [], [mondays[0]]
    for m in mondays[1:]:
        if m["y"] - row[0]["y"] < 40:
            row.append(m)
        else:
            rows.append(row)
            row = [m]
    rows.append(row)
    if [len(r) for r in rows] != [4, 4, 4]:
        raise ValueError(f"{name} : rangées de mois {[len(r) for r in rows]}")
    numbers = [m for m in w if m["t"].isdigit() and len(m["t"]) <= 2]
    days = {c: [] for c in COLOURS}
    for month, monday in enumerate((m for r in rows for m in sorted(r, key=lambda m: m["x"])), 1):
        heads = sorted((m for m in w if abs(m["y"] - monday["y"]) < 2 and 0 <= m["x"] - monday["x"] < 150 and m["t"] in JOURS),
                       key=lambda m: m["x"])[:7]
        if [m["t"] for m in heads] != JOURS:
            raise ValueError(f"{name}, mois {month} : en-têtes {[m['t'] for m in heads]}")
        cols = [m["x"] for m in heads]
        step_x = (cols[-1] - cols[0]) / 6
        # The numbers under the headers, in a column, on six lines at most (about 17.5 points each).
        cells = [m for m in numbers if 4 < m["y"] - monday["y"] < 6.6 * 17.5 and min(abs(m["x"] - c) for c in cols) < step_x / 3]
        lines = sorted({round(m["y"]) for m in cells})
        grid = sorted(cells, key=lambda m: (round(m["y"]) // 4, m["x"]))
        # The month's days: from its first « 1 », 1, 2, 3… to its last (the neighbouring months' days are before and after).
        last = ((date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)) - timedelta(1)).day
        first = next((i for i, m in enumerate(grid) if m["t"] == "1"), None)
        run = grid[first:first + last] if first is not None else []
        if [int(m["t"]) for m in run] != list(range(1, last + 1)):
            raise ValueError(f"{name}, mois {month} : jours {[m['t'] for m in run][:40]}")
        if min(range(7), key=lambda c: abs(cols[c] - run[0]["x"])) != date(year, month, 1).weekday():
            raise ValueError(f"{name}, mois {month} : le 1er n'est pas dans la colonne de son jour")
        step_y = (lines[-1] - lines[0]) / (len(lines) - 1) if len(lines) > 1 else 17
        for m in run:
            x0, x1 = int((m["x"] - step_x * 0.42) * k), int((m["x"] + step_x * 0.42) * k)
            y0, y1 = int((m["y"] - step_y * 0.42) * k), int((m["y"] + step_y * 0.42) * k)
            cell = im[y0:y1, x0:x1].reshape(-1, 3)
            for c, rgbs in COLOURS.items():
                if any((np.sqrt(((cell - rgb) ** 2).sum(1)) < DIST[c]).mean() >= SHARE for rgb in rgbs):
                    days[c].append(date(year, month, int(m["t"])).timetuple().tm_yday)
    # Too few collections: a calendar read wrong (29/11/2026: 52 to 105 OM, 26 or 27 CS, 25 to 27 EN, 18 to 24 DV).
    if len(days["OM"]) < 50 or len(days["CS"]) < 24:
        raise ValueError(f"{name} : {len(days['OM'])} OM, {len(days['CS'])} CS")
    return {c: sorted(v) for c, v in days.items() if v}


def title(pdf):
    """The PDF's « SAINT PIERRE / SECTEUR A01 », and the line of quarters under it."""
    t = subprocess.run(["pdftotext", "-f", "1", "-l", "1", "-layout", str(pdf), "-"], capture_output=True, text=True, check=True).stdout
    lines = [x.strip() for x in t.splitlines() if x.strip()]
    i = next((i for i, x in enumerate(lines) if "SECTEUR" in x), None)
    if i is None:
        return "", ""
    # ESSL01 (29/11/2026): its communes on the line above, its quarters after the sector on the same line.
    head = re.match(r"^SECTEUR\s+(\S+)\s*(.*)$", lines[i])
    if head and i > 0:
        return f"{lines[i - 1]} / SECTEUR {head.group(1)}", head.group(2)
    quarters = re.sub(r"^\d{4}\s+", "", lines[i + 1]) if i + 1 < len(lines) else ""
    return re.sub(r"^.*?(\S[^/]*/\s*SECTEUR\s+\S+)$", r"\1", lines[i]), quarters


# A range of numbers as the site writes it: « 2-316 », « 45 », « 1 -11 »; « 0 » is the whole street. A number of five
# figures is a range the site's table turned into a date (« 42005 »): not a number.
RANGE = re.compile(r"^(\d{1,4})(?:\s*-\s*(\d{1,4}))?$")


def numbers(given):
    """« 2-316 et 9-239 » → « 2 à 316 et 9 à 239 »; None for « 0 » or what is not ranges."""
    pieces = [p.strip() for p in given.split(" et ")]
    found = [RANGE.match(p) for p in pieces]
    if not all(found) or given.strip() == "0":
        return None
    return " et ".join(f"{int(m.group(1))} à {int(m.group(2))}" if m.group(2) and m.group(1) != m.group(2) else str(int(m.group(1)))
                       for m in found)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    # The year of the calendars read: next year's can be out in December (read its year on a PDF first).
    ap.add_argument("--annee", type=int, default=date.today().year)
    args = ap.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp(prefix="civis-"))
    (cache / "pdf").mkdir(parents=True, exist_ok=True)

    ban = cache / "adresses-974.csv.gz"
    if not ban.exists():
        ban.write_bytes(get(BAN))
    insee = {code: commune for code, commune in COMMUNES.values()}
    ban_names, island = {}, {}
    for r in csv.DictReader(gzip.open(ban, "rt", encoding="utf-8"), delimiter=";"):
        island.setdefault(r["nom_voie"], r["code_insee"])
        if r["code_insee"] in insee:
            by = ban_names.setdefault((insee[r["code_insee"]], name_key(r["nom_voie"])), {})
            by[r["nom_voie"]] = by.get(r["nom_voie"], 0) + 1
    # A word's accents: its accented spelling in the island's street names (all the BAN of La Réunion, a street counted
    # once): the accented spelling of two streets at least and two thirds of the accented ones.
    forms = {}
    for street in island:
        for w in re.findall(r"[^\W\d_]+", street):
            f = forms.setdefault(ascii_upper(w), {})
            f[w.lower()] = f.get(w.lower(), 0) + 1
    accents = {}
    for w, f in forms.items():
        acc = {x: n for x, n in f.items() if x != x.encode("ascii", "ignore").decode()}
        if acc and w not in KEEP:
            best = max(acc, key=acc.get)
            if acc[best] >= 2 and acc[best] * 3 >= 2 * sum(acc.values()):
                accents[w] = best
    accents.update(MORE_ACCENTS)

    def kept(file, default):
        return json.loads((cache / file).read_text()) if (cache / file).exists() else default

    def keep(file, value):
        (cache / f"{file}.tmp").write_text(json.dumps(value, ensure_ascii=False))
        os.replace(cache / f"{file}.tmp", cache / file)

    addresses, calendars_of = kept("adresses.json", {}), kept("calendriers.json", {})
    for cp in COMMUNES:
        file = f"voies-{cp}.json"
        if not (cache / file).exists():
            keep(file, json.loads(get(PAGE + "recherche_voie.php", {"q": "", "c": cp})))
        listed = kept(file, None)
        if listed["incomplete_results"] or listed["total_count"] != len(listed["items"]):
            raise ValueError(f"{cp} : liste des voies incomplète")
        for item in listed["items"]:
            key = f"{cp}|{item['id']}"
            if key not in addresses:
                got = json.loads(get(PAGE + "recherche_numero.php", {"term": item["id"], "code_postal": cp}))
                addresses[key] = [[x["numero"], str(x["id_abonne"])] for x in (got.values() if isinstance(got, dict) else got)]
                keep("adresses.json", addresses)
            for _, subscriber in addresses[key]:
                if subscriber != "0" and subscriber not in calendars_of:
                    calendars_of[subscriber] = get(PAGE + "recherche_calendrier.php", {"id": subscriber}).decode().strip()
                    keep("calendriers.json", calendars_of)
    bad = {c for c in calendars_of.values() if not re.fullmatch(r"[A-Z0-9_]+", c)}
    if bad:
        raise ValueError(f"calendriers illisibles : {sorted(bad)[:5]}")

    # Each calendar's PDF, kept in DIR/pdf; one the site no longer has (404) is listed in DIR/pdf/absents.json, its
    # streets left out, so that the build runs offline.
    year = args.annee
    gone = set(kept("pdf/absents.json", []))
    days, titles = {}, {}
    for name in sorted(set(calendars_of.values()) - gone):
        local = cache / "pdf" / f"{name}.pdf"
        if not local.exists():
            try:
                body = get(PDF.format(year=year, name=name))
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                gone.add(name)
                continue
            if not body.startswith(b"%PDF"):
                raise ValueError(f"{name} : pas un PDF")
            local.write_bytes(body)
        days[name] = calendar(local, year, name)
        titles[name] = title(local)
    keep("pdf/absents.json", sorted(gone))

    streets = {}
    for key, ranges in addresses.items():
        cp, given = key.split("|", 1)
        commune = COMMUNES[cp][1]
        # The BAN's spelling; of two, the one with accents, then the one of more addresses.
        found = ban_names.get((commune, name_key(given)))
        source = max(found, key=lambda n: (sum(not ch.isascii() for ch in n), found[n])) if found else given
        # A departmental road's number in capitals (« Chemin CD 28 de la Ravine des Cabris »).
        name = re.sub(r"\b(Cd|Rn|Rd) (?=\d)", lambda m: m.group(1).upper() + " ", parts(accentuate(street_name(source, accents), accents)))
        for given_numbers, subscriber in ranges:
            cal = calendars_of.get(subscriber)
            if cal in days:
                # The PDF says its commune: a whole street on another commune's calendar is a slip, not a guess to make.
                # A few numbers of a street on the border are given the neighbouring commune's round (29/11/2026: « Route
                # du Zoo » n° 15 of L'Étang-Salé on AV01, n° 28 of a Saint-Louis street on ESAV03): the site says so.
                if place_key(commune) not in place_key(titles[cal][0]) and not numbers(given_numbers):
                    raise ValueError(f"{name} ({commune}) sur le calendrier {cal} : {titles[cal][0]}")
                streets.setdefault((name, commune), {}).setdefault(cal, []).append(numbers(given_numbers))
    named, used, missing = {}, set(), set()
    for (name, commune), by_cal in streets.items():
        with_numbers = len(by_cal) > 1 and all(n for ns in by_cal.values() for n in ns)
        for cal, ns in sorted(by_cal.items()):
            label = name
            if with_numbers:
                label = f"{name}, n° {', '.join(dict.fromkeys(ns))}"
            elif len(by_cal) > 1:
                if cal not in SECTEURS:
                    missing.add(f"{cal} ({name}, {commune} ; {titles[cal][1]})")
                    continue
                used.add(cal)
                label = f"{name}, secteur {SECTEURS[cal]}"
            if (label, commune) in named:
                raise ValueError(f"{label} ({commune}) : deux calendriers sous le même nom")
            named[(label, commune)] = cal
    if missing or SECTEURS.keys() - used:
        raise ValueError(f"SECTEURS : à écrire {sorted(missing)}, inutiles {sorted(SECTEURS.keys() - used)}")
    names = sorted(set(named.values()))
    holidays_days = [d.timetuple().tm_yday for d in holidays(year)]
    calendars = [{"code": n, "pdf": PDF.format(year=year, name=n), **days[n], "F": holidays_days} for n in names]
    index = {n: i for i, n in enumerate(names)}
    voies = sorted([name, commune, index[c]] for (name, commune), c in named.items())
    out = {"source": PAGE, "mis_a_jour": date.today().isoformat(), "annee": year, "calendriers": calendars, "voies": voies}
    out_path = out_file(year)
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{out_path.relative_to(ROOT)} : {len(voies)} voies, {len(calendars)} calendriers ; {len(gone)} PDF absents", file=sys.stderr)


if __name__ == "__main__":
    main()
