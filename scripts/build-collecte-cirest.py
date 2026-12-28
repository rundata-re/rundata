#!/usr/bin/env python3
"""Build src/vie/collecte-cirest.json: the days the bins are collected, street by street, in the East (CIREST).

The CIREST publishes no open data for it: its page « Collecte des déchets » (https://www.cirest.fr/collecte-des-dechets/)
answers a street typed in its form with the street's zone, and each zone has a PDF calendar of the year. The site of an
intercommunality is read like a commune's (public data, read slowly, its source said with its link; withdrawn on
request): one request a minute, under the reader's name (user-agent.txt).

1. The streets and their zone: since 28/12/2026 the page holds them all, commune by commune, in the JSON of its form
   (#cc-data: id, street, zone), and the form's answer for one street (POST commune=<folder>&rue=<id>) gives its zone's
   PDF and, for a commune on the new year, that year (« Votre calendrier 2027 »). The CIREST published 2027 commune by
   commune (Saint-André and Salazie first, under new file names; their 2026 PDFs taken down): a commune is built for
   --annee when every zone's answer says that year. Sainte-Rose's streets have zones in the form but no calendar was
   published for 2026: none is kept for them. Before 28/12/2026 the form's free text (POST road=<vowel>) listed the
   streets, the PDFs one a zone at calendriers_collecte/<commune>/<ZONE>.pdf (2026: 1,515 streets, 45 zones).
2. Each zone's PDF (two templates, six months a page, a row per day): a coloured square right of the weekday's letter
   for each collection, grey for the household waste (OM), yellow for the sorted waste (CS), green for the garden
   waste (DV), red for the bulky waste (EN). No text says it: the page is drawn (pdftoppm) and the colour read under
   each day's row (pdftotext -bbox gives the rows). A square is a block of one colour 10 pixels wide at least (the grey
   letters of a holiday's name are thinner). A day's letter that is not its weekday, or a month without all its days,
   stops the script rather than write a calendar it could not read. The dark blue of the electric appliances (picked up
   at a point, not collected at the door) is also the bar of a holiday in one template: left out.
3. The holidays (F) are the year's public holidays at La Réunion, as the calendars mark them.

Usage: python3 -I scripts/build-collecte-cirest.py --annee YYYY [--cache DIR]
  Writes src/vie/collecte-cirest-YYYY.json beside the year before (src/vie/collecte-jeux.ts lists both).
  DIR: answers already read (page.html, res-<commune>-<ZONE>.html, pdf/<commune>-<ZONE>.pdf), kept there when read;
  poppler-utils needed.
"""
import argparse
import html
import json
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/vie/collecte-cirest.json"
PAGE = "https://www.cirest.fr/collecte-des-dechets/"
UA = {"User-Agent": (Path(__file__).parent / "user-agent.txt").read_text(encoding="ascii").strip()}
CADENCE = 62
# The site's folder of each commune, and its prefix of zones (« SA » is Saint-André's, « SAL » Salazie's: longest first).
COMMUNES = {"saintandre": "Saint-André", "saintbenoit": "Saint-Benoît", "braspanon": "Bras-Panon", "palmistes": "La Plaine-des-Palmistes", "salazie": "Salazie"}
PREFIXES = [("SAL", "salazie"), ("SA", "saintandre"), ("SB", "saintbenoit"), ("BP", "braspanon"), ("PP", "palmistes")]
MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
WEEKDAYS = "LMMJVSD"
DPI = 150
RUN = 10
# Latin-9's « Œ » and « œ » where Latin-1 has « ¼ » and « ½ » (see street_name).
LATIN9 = str.maketrans({"\u00bc": "\u0152", "\u00bd": "\u0153"})
SMALL = {"de", "des", "du", "la", "le", "les", "et", "au", "aux", "sur", "en", "à", "jusqu'à", "jusqu'au"}
# The article the site writes last, between brackets (« CHEMIN OEILLETS (DES) »): put back after the street's kind.
ARTICLES = r"de la|de l'|des|du|de|la|le|les|l'|d'|à"
# The first word of a street's part between brackets that says where it is: written small after « , ».
WHERE = {"entre", "dans", "depuis", "de", "du", "à", "en", "face", "derrière", "intersection", "entrée", "ex", "vers", "près"}
_last = [0.0]



def out_file(year):
    """This year's file when it is the year of the file in place, else one of its own beside it (« -2027.json »): the
    year before stays until its 31st of December, both listed in src/vie/collecte-jeux.ts."""
    if OUT.exists() and json.loads(OUT.read_text(encoding="utf-8")).get("annee") == year:
        return OUT
    return OUT.with_name(f"{OUT.stem}-{year}.json")

def get(url, data=None):
    """One request, CADENCE seconds after the one before."""
    time.sleep(max(0.0, _last[0] + CADENCE - time.time()))
    _last[0] = time.time()
    req = urllib.request.Request(url, data=data, headers={**UA, **({"Content-Type": "application/x-www-form-urlencoded"} if data else {})})
    return urllib.request.urlopen(req, timeout=180).read()


def kind(r, g, b):
    """The collection of a colour of the legend, or None (background, text, the bars of Sundays and holidays)."""
    if abs(r - g) < 14 and abs(g - b) < 14 and 95 <= r <= 150:
        return "OM"
    if r > 220 and g > 200 and b < 90:
        return "CS"
    if g > 120 and r < 120 and b < 110 and g - r > 50:
        return "DV"
    if r > 170 and g < 80 and b < 80:
        return "EN"
    return None


def page_days(pdf, n, year):
    """{date: {kind}} of one page of a calendar."""
    xml = subprocess.run(["pdftotext", "-f", str(n), "-l", str(n), "-bbox", str(pdf), "-"], check=True, capture_output=True, text=True).stdout
    w = [(float(a), float(b), float(c), float(d), html.unescape(t)) for a, b, c, d, t in
         re.findall(r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<', xml)]
    ppm = subprocess.run(["pdftoppm", "-f", str(n), "-l", str(n), "-r", str(DPI), str(pdf)], check=True, capture_output=True).stdout
    head = ppm.split(b"\n", 3)
    width = int(head[1].split()[0])
    px = head[3]
    k = DPI / 72
    months = [m for _, m in sorted(((t[0] + t[2]) / 2, MOIS.index(t[4].capitalize()) + 1) for t in w if t[4].capitalize() in MOIS)]
    letter = lambda a: next((b for b in w if len(b[4]) == 1 and b[4] in WEEKDAYS and abs(b[1] - a[1]) < 2 and 0 < b[0] - a[2] < 12), None)
    rows = [(a, letter(a)) for a in w if re.fullmatch(r"\d{1,2}", a[4])]
    rows = [(a, b) for a, b in rows if b]
    # The columns from the day numbers themselves (a title is not centred on its column).
    lefts = []
    for x0 in sorted(a[0] for a, _ in rows):
        if not lefts or x0 - lefts[-1] > 30:
            lefts.append(x0)
    if len(lefts) != 6 or len(months) != 6:
        raise ValueError(f"{pdf.name} page {n} : {len(lefts)} colonnes de jours, {len(months)} mois")
    step = (lefts[-1] - lefts[0]) / 5
    edges = lefts + [lefts[-1] + step]
    out = {}
    for a, b in rows:
        col = max(i for i, x0 in enumerate(lefts) if x0 - 3 <= a[0])
        when = date(year, months[col], int(a[4]))
        if b[4] != WEEKDAYS[when.weekday()]:
            raise ValueError(f"{pdf.name} : {when} lu « {b[4]} »")
        seen = Counter()
        # Right of the letter, short of the week's number at the column's right.
        for dy in (-1.5, 0, 1.5):
            y = int(((a[1] + a[3]) / 2 + dy) * k)
            run, prev = 0, None
            for x in range(int((b[2] + 3) * k), int((edges[col + 1] - 0.14 * step) * k)):
                i = (y * width + x) * 3
                c = kind(px[i], px[i + 1], px[i + 2])
                run = run + 1 if c and c == prev else (1 if c else 0)
                prev = c
                if c:
                    seen[c] = max(seen[c], run)
        out[when] = {c for c, r in seen.items() if r >= RUN}
    for m in months:
        n_days = (date(year + (m == 12), m % 12 + 1, 1) - date(year, m, 1)).days
        if sorted(d.day for d in out if d.month == m) != list(range(1, n_days + 1)):
            raise ValueError(f"{pdf.name} : mois {m} incomplet")
    return out


def calendar(pdf, year):
    days = {**page_days(pdf, 1, year), **page_days(pdf, 2, year)}
    if len(days) != (date(year + 1, 1, 1) - date(year, 1, 1)).days:
        raise ValueError(f"{pdf.name} : {len(days)} jours lus")
    res = {}
    for d, kinds in days.items():
        for c in kinds:
            res.setdefault(c, []).append(d.timetuple().tm_yday)
    return {c: sorted(v) for c, v in sorted(res.items())}


def holidays(year):
    """The public holidays at La Réunion, as day numbers of the year (Easter by the Anonymous Gregorian algorithm)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, kk = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - kk) % 7
    m = (a + 11 * h + 22 * l) // 451
    easter = date(year, (h + l - 7 * m + 114) // 31, (h + l - 7 * m + 114) % 31 + 1)
    days = [date(year, 1, 1), easter + timedelta(1), date(year, 5, 1), date(year, 5, 8), easter + timedelta(39), easter + timedelta(50),
            date(year, 7, 14), date(year, 8, 15), date(year, 11, 1), date(year, 11, 11), date(year, 12, 20), date(year, 12, 25)]
    return sorted(x.timetuple().tm_yday for x in days)


def street_name(s):
    """« ALLÉE BOIS NOIRS » → « Allée Bois Noirs », the small words in lower case but the first.

    A few names hold their « Œ » in Latin-9 (ISO-8859-15), which the page's UTF-8 shows as « ¼ » (24/11/2026:
    « CHEMIN ¼ILLETS », « C¼UR DE VILLE »): put back, so that the name is right and « œillets » finds it.

    The article the site writes between brackets goes back after the street's kind, the first word (24/11/2026:
    123 streets, « CHEMIN ¼ILLETS (DES) », « CHEMIN ALOES (DE L') »): « Chemin des Œillets », found by « chemin des
    œillets ». The 2027 form (28/12/2026) also writes it before a part (« Chemin Butor (du) (Chemin Belzor…) »), in the
    middle (« Lotissement(la) Mussadière »), unbracketed before one (« Chemin Centre du (entre… ) »), and the part of a
    street between brackets: that part goes after « , », its first word small when it says where (« Chemin du Centre,
    entre Chemin Brunet et Avenue Mascareignes »)."""
    s = re.sub(r"\s+", " ", s.translate(LATIN9)).strip()
    s = re.sub(r"\s*\(\s*", " (", s)
    s = re.sub(r"\s+\)", ")", s)
    if s.count("(") > s.count(")"):
        s += ")"  # one bracket the site left open
    art = None
    m = re.search(r" \((" + ARTICLES + r")\)(?= |$)", s, re.I)
    if m:
        art, s = m.group(1), (s[: m.start()] + s[m.end():]).strip()
    part = None
    m = re.match(r"^(.+?) \(([^()]*)\)$", s)
    if m:
        s, part = m.group(1), m.group(2).strip()
        if not art:
            m = re.match(r"^(\S+ .+?) (" + ARTICLES + r")$", s, re.I)
            if m:
                s, art = m.group(1), m.group(2)
    name = cap(s)
    if art and art.lower() != "à":  # « Route Roche à Jacquot (à) »: already in the name
        art = art.lower()
        kind, _, rest = name.partition(" ")
        name = f"{kind} {art}{'' if art.endswith(chr(39)) else ' '}{rest}"
    if part:
        words = cap(re.sub(r"\b[Cc]h\b\.?\s*", "chemin ", part)).split(" ")
        if words[0].lower() in WHERE:
            words[0] = words[0].lower()
        name = f"{name}, {' '.join(words)}"
    return name


def cap(s):
    """Each word with its first capital, the small words in lower case but the first."""
    words = s.lower().split(" ")
    return " ".join(w if i and w in SMALL else "-".join(p[:1].upper() + p[1:] for p in w.split("-")) for i, w in enumerate(words)).replace("D'", "d'").replace("L'", "l'")


def form_streets(body):
    """{folder: [(id, street, zone)]} from the JSON the page holds for its form (#cc-data, since 28/12/2026)."""
    m = re.search(r'id="cc-data"[^>]*>(.*?)</script>', body, re.S)
    if not m:
        raise ValueError("bloc cc-data absent de la page : formulaire changé")
    return {folder: [(r["id"], r["adresse"], r["zone"]) for r in rows] for folder, rows in json.loads(m.group(1)).items()}


def zone_answer(body):
    """(PDF address, year) of the form's answer for one street: the year its title says (« Votre calendrier 2027 »), or
    None when it says none (the communes still on the year before, 28/12/2026)."""
    i = body.find('class="cc-results"')
    part = body[i:i + 20000] if i >= 0 else ""
    pdfs = sorted(set(re.findall(r'href="([^"]+\.pdf)"', part)))
    if len(pdfs) != 1:
        raise ValueError(f"réponse du formulaire : {len(pdfs)} PDF")
    year = re.search(r"Votre calendrier (20\d\d)", html.unescape(re.sub(r"<[^>]+>", " ", part)))
    return html.unescape(pdfs[0]), int(year.group(1)) if year else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--annee", type=int, required=True, help="the year to build: only the communes whose calendars of that year are out")
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    cache = args.cache
    if cache:
        (cache / "pdf").mkdir(parents=True, exist_ok=True)

    def cached(name, fetch):
        local = cache / name if cache else None
        if local and local.exists():
            return local.read_bytes()
        body = fetch()
        if local:
            local.write_bytes(body)
        return body

    page = cached("page.html", lambda: get(PAGE)).decode("utf-8", "replace")
    listed = form_streets(page)
    # One answer of the form per zone (its first street): the zone's PDF and the year it says. A commune whose first zone
    # says another year is not asked further (one request instead of one a zone).
    zones = {}
    for folder, rows in listed.items():
        if folder not in COMMUNES:
            continue  # Sainte-Rose: no calendar published in 2026, none read
        for zone in sorted({z for _, _, z in rows}):
            sid = next(i for i, _, z in rows if z == zone)
            body = cached(f"res-{folder}-{zone}.html", lambda: get(PAGE, urllib.parse.urlencode({"commune": folder, "rue": sid, "road": "", "searchZone": "Rechercher"}).encode()))
            zones[(folder, zone)] = zone_answer(body.decode("utf-8", "replace"))
            if zones[(folder, zone)][1] != args.annee:
                break
    # A commune is built for the year when all its zones say it, none of it when none does; between the two, stop.
    kept = []
    for folder in COMMUNES:
        said = [y for (f, _), (_, y) in zones.items() if f == folder]
        if said and all(y == args.annee for y in said):
            kept.append(folder)
        elif any(y == args.annee for y in said):
            raise ValueError(f"{folder} : {args.annee} pour une partie des zones seulement")
    if not kept:
        raise ValueError(f"aucune commune n'a ses calendriers {args.annee}")
    keys = sorted(k for k in zones if k[0] in kept)
    files = {}
    for folder, zone in keys:
        url = zones[(folder, zone)][0]
        body = cached(f"pdf/{folder}-{zone}.pdf", lambda: get(urllib.parse.quote(url, safe=":/%")))
        local = cache / "pdf" / f"{folder}-{zone}.pdf" if cache else Path("/tmp") / f"cirest-{folder}-{zone}.pdf"
        local.write_bytes(body)
        files[(folder, zone)] = (url, local)
    # The year said by the form, checked by each day's weekday letter in calendar() (another year stops it).
    calendars = [{"code": zone, "pdf": files[(folder, zone)][0], **calendar(files[(folder, zone)][1], args.annee), "F": holidays(args.annee)} for folder, zone in keys]
    index = {k: i for i, k in enumerate(keys)}
    streets = {}
    for folder, rows in listed.items():
        for _, name, zone in rows:
            # The zone's own commune, by its prefix: one street of Saint-André's zone SA11 was listed under Salazie (24/11/2026).
            own = next((f for p, f in PREFIXES if zone.startswith(p)), None)
            if own in kept:
                streets[(street_name(html.unescape(name)), COMMUNES[own])] = (own, zone)
    voies = sorted([name, commune, index[fz]] for (name, commune), fz in streets.items())
    out = {
        "source": PAGE,
        "mis_a_jour": date.today().isoformat(),
        "annee": args.annee,
        "calendriers": calendars,
        "voies": voies,
    }
    out_path = out_file(args.annee)
    out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{out_path.relative_to(ROOT)} : {len(calendars)} calendriers, {len(voies)} voies, {args.annee} ({', '.join(COMMUNES[f] for f in kept)})", file=sys.stderr)


if __name__ == "__main__":
    main()
