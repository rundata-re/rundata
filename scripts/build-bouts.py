#!/usr/bin/env python3
"""Build src/traces/bouts.json: for each ONF trail of src/traces/traces.json, where its ends are and whether it loops.

What a trail's page says of its two ends (src/tools/bouts.ts): the ONF's layer draws each section in either direction and
names no trailhead, so nothing here is called a start. Their lines do not change from one day to the next, their state
does: the server takes each state from the ONF's map of the hour, and only names and distances from here.

- The ONF's layers of trails and forest roads (src/providers/sentiers.ts), read once at full resolution. Their lines are
  snapped: on 01/01/2027, 624 ends of trails lay exactly on another trail, 10 more within 20 m. Two lines join here when
  one's end is within JOINT_M (formes.py) of the other, never because they pass near each other: a cliff may lie between.
- `forme` and the ends: scripts/formes.py, as the trail's length in traces.json.
- At each end: the other ONF trails and forest roads within TOUCHE_M, and the nearest road named in OpenStreetMap within
  ROUTE_M (one request to Overpass). The place names come from the gazetteer, by the server.
- `retours`, for a « simple » one: the shortest way from one end to the other by the ONF's other trails and forest roads
  joined end to end, none « hors gestion ONF », none along the trail itself, RETOUR_KM at most with the trail's own walk
  from end to end, the shortest when it has a variant; none looked for when it has a loop on its way. Two at
  most: whatever their state, and with those open today. Its climb with the trail, from the IGN. The server says one only
  when all it takes is open on the map of the hour.
- `recouvrements`: where a section of one trail is drawn on another trail, within RECOUVRE_M of it for RECOUVRE_LONG_M at
  least (a crossing is shorter). The ONF closes a section under one name and leaves the other open: on 01/01/2027, « La
  Nouvelle - Maison Laclos par PR », closed, lay on 896 m of « La Nouvelle - Maison Laclos ». The server closes that part
  of the second when the map of the hour closes the first (src/traces/recouvrements.ts). With the hikes that follow it.
Usage: python3 -I scripts/build-bouts.py [--cache DIR]
  Run it after scripts/build-traces.py, whose trails it reads; about 3 min, two requests to the ONF, one to Overpass, one
  to the IGN per way back.
"""
import heapq
import importlib.util
import json
import math
import re
import sys
import urllib.parse
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "traces" / "bouts.json"
TOUCHE_M, ROUTE_M, RETOUR_KM = 30, 100, 15
RECOUVRE_M, RECOUVRE_LONG_M, PAS_M = 8, 50, 4
# OpenStreetMap's lines are not the ONF's: a hike follows a stretch from this close, for this long.
SUIT_M, SUIT_LONG_M = 15, 100
# A stretch of a way back shorter than this is a junction, not a trail one takes: not named.
TRONCON_M = 60
RETOUR_MAX = 5
LAYER = "https://services1.arcgis.com/Y4HgaQpzkE7kenlE/arcgis/rest/services/Sentiers_La_Reunion_public/FeatureServer"
OSM = '[out:json][timeout:100];area["ISO3166-2"="FR-974"]->.a;way(area.a)[highway][~"^(name|ref)$"~"."];out tags geom;'
# What a car takes, or is walked to from one.
GENERIQUE = re.compile(r"(?:(?:route|chemin|piste|voie|parking|rue)(?: (?:forestière|forestier|communale|privée))?)?$", re.I)
ROUTES_OSM = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "track"}

spec = importlib.util.spec_from_file_location("formes", Path(__file__).parent / "formes.py")
fo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fo)
bt, dist, key, graph, Line = fo.bt, fo.dist, fo.key, fo.graph, fo.Line


def layer(n, fields):
    q = urllib.parse.urlencode({"where": "1=1", "outFields": fields, "returnGeometry": "true", "outSR": "4326", "geometryPrecision": "6", "f": "json"})
    return bt.fetch(f"{LAYER}/{n}/query?{q}")["features"]


def paths(f):
    return [[(x[0], x[1]) for x in p] for p in (f.get("geometry") or {}).get("paths", []) if len(p) > 1]


def spaces(s):
    return re.sub(r"\s+", " ", s or "").strip()


def way_back(g, a, b, me, limit, no):
    """The shortest way from a to b off the trail `me` and the trails of `no`: metres, [kind, name, metres] and points."""
    far, by, heap = {a: 0}, {}, [(0, a)]
    while heap:
        x, u = heapq.heappop(heap)
        if x > far[u]:
            continue
        if u == b or x > limit:
            break
        for v, w, l in g.get(u, []):
            if l.name == me or (l.kind, l.name) in no:
                continue
            if x + w < far.get(v, math.inf):
                far[v] = x + w
                by[v] = (u, l, w)
                heapq.heappush(heap, (x + w, v))
    if b not in by or far[b] > limit:
        return None
    legs, pts, u = [], [b], b
    while u != a:
        u, l, w = by[u]
        pts.append(u)
        if legs and legs[-1][1] == l.name and legs[-1][0] == l.kind:
            legs[-1][2] += w
        else:
            legs.append([l.kind, l.name, w])
    return far[b], legs[::-1], pts[::-1]


def plan(points):
    """Points every PAS_M along a line, in metres on a local plane."""
    k = math.cos(math.radians(21.1)) * 111_320
    q = [((x - 55.5) * k, (y + 21.1) * 110_574) for x, y in points]
    out = [(q[0], points[0])]
    for i, (a, b) in enumerate(zip(q, q[1:])):
        n = max(1, round(math.dist(a, b) / PAS_M))
        for j in range(1, n + 1):
            out.append(((a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n),
                        (points[i][0] + (points[i + 1][0] - points[i][0]) * j / n, points[i][1] + (points[i + 1][1] - points[i][1]) * j / n)))
    return out


def suites(line, other, near_m, long_m):
    """The stretches of `line` (plan()) within near_m of `other`, long_m at least each: [(metres, its points)]."""
    cells = defaultdict(list)
    for q, _ in other:
        cells[int(q[0] // near_m), int(q[1] // near_m)].append(q)
    out, run = [], []
    for q, p in [*line, (None, None)]:
        if q and any(math.dist(q, o) <= near_m for i in (-1, 0, 1) for j in (-1, 0, 1) for o in cells.get((int(q[0] // near_m) + i, int(q[1] // near_m) + j), ())):
            run.append((q, p))
            continue
        m = sum(math.dist(a[0], b[0]) for a, b in zip(run, run[1:]))
        if m >= long_m:
            out.append((m, [p for _, p in run]))
        run = []
    return out


def portions(sections, over):
    """
    Per trail drawn in several sections, its course cut where the sections lying within RECOUVRE_M change: {name: {"t":
    [[metres] or [metres, other trail]], "p": [[metres, index in t, ...] or [0], a break]}}. A stretch drawn twice is counted
    once. The server adds up, with the states of the hour, what no open nor closed section covers (providers/sentiers.ts).
    """
    own = defaultdict(list)
    for n, long, p in sections:
        own[n].append((long, plan(p)))
    out = {}
    for n, mine in own.items():
        others = {(r["par"], r["long"]) for r in over if r["sur"] == n}
        keys = [[long] for long in dict.fromkeys(long for long, _ in mine)]
        if len(keys) < 2:
            continue
        keys += [[long, par] for par, long in sorted(others)]
        cells = defaultdict(list)
        def put(line, k, i):
            for q, _ in line:
                cells[int(q[0] // RECOUVRE_M), int(q[1] // RECOUVRE_M)].append((q, k, i))
        for i, (long, line) in enumerate(mine):
            put(line, keys.index([long]), i)
        for par, long in others:
            for l, line in own[par]:
                if l == long:
                    put(line, keys.index([long, par]), -1)
        parts = []
        for i, (long, line) in enumerate(mine):
            parts.append([0])
            before, last = None, None
            for q, _ in line:
                c = (int(q[0] // RECOUVRE_M), int(q[1] // RECOUVRE_M))
                hit = [(k, j) for a in (-1, 0, 1) for b in (-1, 0, 1) for o, k, j in cells.get((c[0] + a, c[1] + b), ()) if math.dist(q, o) <= RECOUVRE_M]
                seen = any(0 <= j < i for _, j in hit)
                now = None if seen else tuple(sorted({k for k, _ in hit}))
                if last is not None:
                    if now is None:
                        if parts[-1] != [0]:
                            parts.append([0])
                    elif now == before and parts[-1] != [0]:
                        parts[-1][0] += math.dist(q, last)
                    else:
                        parts.append([math.dist(q, last), *now])
                before, last = now, q
        flat = [[round(p[0]), *p[1:]] for p in parts]
        out[n] = {"t": keys, "p": [p for i, p in enumerate(flat) if p != [0] or (0 < i < len(flat) - 1 and flat[i - 1] != [0])]}
    return out


def recouvrements(sections, hikes):
    """[{par, long, sur, m, ligne, suivi}]: the section `par` of `long` metres (the ONF's own length) lies on `m` metres of the trail `sur`."""
    lines = [(n, km, plan(p), bt.bbox(p, 0.0002)) for n, km, p in sections]
    found = {}
    for n, km, x, bx in lines:
        for other, _, y, by in lines:
            if n == other or not bt.overlaps(bx, by):
                continue
            for m, pts in suites(x, y, RECOUVRE_M, RECOUVRE_LONG_M):
                r = found.setdefault((n, km, other), [])
                # The other trail may draw it twice: once is enough.
                if not any(len(suites(plan(pts), plan(had), RECOUVRE_M, m * 0.9)) for _, had in r):
                    r.append((m, pts))
    out = []
    for (n, km, other), parts in sorted(found.items()):
        for m, pts in parts:
            suivi = [s for s, pieces in hikes.items() if any(suites(plan(pts), plan(p), SUIT_M, SUIT_LONG_M) for p in pieces if len(p) > 1 and bt.overlaps(bt.bbox(p, 0.0005), bt.bbox(pts, 0)))]
            out.append({"par": n, "long": km, "sur": other, "m": round(m), "ligne": bt.encode(bt.simplify(pts, 2)), "suivi": suivi})
    return out


def decode(s):
    out, i, at = [], 0, [0, 0]
    while i < len(s):
        for k in (0, 1):
            shift = v = 0
            while True:
                b = ord(s[i]) - 63
                i += 1
                v |= (b & 31) << shift
                shift += 5
                if b < 32:
                    break
            at[k] += ~(v >> 1) if v & 1 else v >> 1
        out.append((at[1] / 1e5, at[0] / 1e5))
    return out


def main():
    if "--cache" in sys.argv:
        bt.CACHE = Path(sys.argv[sys.argv.index("--cache") + 1])
        bt.CACHE.mkdir(parents=True, exist_ok=True)
    traces = json.loads((ROOT / "src" / "traces" / "traces.json").read_text())
    bundle = traces["sentiers"]
    slug_of = {raw: s["slug"] for s in bundle.values() for raw in s["onf"]}
    trails, states, sections, closed = defaultdict(list), defaultdict(set), [], set()
    for f in layer(5, "WS_NomIti,WS_Statut,WS_LongM"):
        a = f["attributes"]
        n = bt.clean_name(a["WS_NomIti"] or "")
        if n:
            # Its length as the ONF gives it: which section of its trail it is, on the map of the hour.
            km = math.floor((a["WS_LongM"] or 0) + 0.5)
            sections += [(n, km, p) for p in paths(f)]
            if "ferm" in (a["WS_Statut"] or "").lower():
                closed.add((n, km))
        s = slug_of.get((f["attributes"]["WS_NomIti"] or "").strip())
        if s:
            trails[s] += paths(f)
            states[s].add((f["attributes"]["WS_Statut"] or "").lower())
    roads, shut_roads = defaultdict(list), set()
    for f in layer(4, "WR_NomRF,WR_Circ"):
        n = spaces(f["attributes"]["WR_NomRF"])
        if n:
            roads[n] += paths(f)
            if "interdit" in (f["attributes"]["WR_Circ"] or "").lower():
                shut_roads.add(n)
    osm = []
    for e in bt.fetch(bt.OVERPASS, urllib.parse.urlencode({"data": OSM}).encode())["elements"]:
        t = e["tags"]
        # Its name, never its number alone: « Route Forestière », « N 2 » say no place.
        if e["type"] == "way" and t.get("highway") in ROUTES_OSM and not GENERIQUE.match(spaces(t.get("name"))) and len(e["geometry"]) > 1:
            osm.append(Line("o", spaces(t["name"]), [(p["lon"], p["lat"]) for p in e["geometry"]]))
    lines = [Line("s", s, p) for s, ps in trails.items() for p in ps] + [Line("r", n, p) for n, ps in roads.items() for p in ps]
    # A forest road the ONF's layer of trails gives too, under the same name: the trail has its page and its state.
    names = {s["slug"]: n for n, s in bundle.items()}
    twins = {n for n in roads if n in bundle}
    net = graph([l for l in lines if not (l.kind == "r" and l.name in twins)])
    unknown = {("s", s) for s, v in states.items() if any("ouvert" not in x and "ferm" not in x for x in v)}
    shut = {("s", s) for s, v in states.items() if any("ferm" in x for x in v)} | {("r", n) for n in shut_roads}

    over = recouvrements(sections, {r["slug"]: [decode(l) for l in r["lignes"]] for r in traces["randonnees"]})
    # A trail with a closed section drawn on it is no way back.
    shut |= {("s", bundle[r["sur"]]["slug"]) for r in over if (r["par"], r["long"]) in closed and r["sur"] in bundle}

    def around(q, me):
        got = {}
        for l in lines:
            if (l.kind == "s" and l.name == me) or (l.kind == "r" and (l.name in twins or l.name == names[me])):
                continue
            n = l.near(q)
            if n and n[0] <= TOUCHE_M:
                got[l.kind, l.name] = min(n[0], got.get((l.kind, l.name), math.inf))
        found = sorted(got, key=lambda k: (got[k], k))
        near = min(((n[0], l.name) for l in osm for n in [l.near(q)] if n and n[0] <= ROUTE_M), default=None)
        return [n for k, n in found if k == "s"], [n for k, n in found if k == "r"], near

    out, climbs = {}, []
    for s in sorted(trails):
        f = fo.mesure(trails[s])
        forme, ends, own = f["forme"], f["bouts"], f.get("marche")
        row = {"forme": forme, "bouts": []}
        for q in ends:
            ts, rs, road = around(q, s)
            row["bouts"].append({"lon": q[0], "lat": q[1], **({"sentiers": ts} if ts else {}), **({"routes": rs} if rs else {}),
                                 **({"route_osm": [road[1], round(road[0])]} if road else {})})
        if own and f.get("cas") != "boucle":
            km = bt.length_km([own])
            backs = []
            for no in (unknown, unknown | shut):
                r = way_back(net, ends[1], ends[0], s, RETOUR_KM * 1000 - km * 1000, no)
                if not r:
                    continue
                inner = [p for p in r[2] if min(dist(p, e) for e in ends) > 50]
                mine = [Line("s", s, p) for p in trails[s]]
                on = sum(1 for p in inner if any((n := l.near(p)) and n[0] <= 15 for l in mine))
                legs = [[k, n] for k, n, w in r[1] if w >= TRONCON_M] or [r[1][0][:2]]
                legs = [x for i, x in enumerate(legs) if not i or x != legs[i - 1]]
                if (inner and on > len(inner) * 0.1) or len(legs) > RETOUR_MAX:
                    continue
                # Every trail it takes, the short stretches too: each must be open for it to be said.
                back = {"km": round(km + r[0] / 1000, 1), "par": legs, "prend": sorted({(k, n) for k, n, _ in r[1]} - {tuple(x) for x in legs})}
                if back not in [b for b, _ in backs]:
                    backs.append((back, r[2]))
            climbs += [(b, own + p) for b, p in backs]
            if backs:
                row["retours"] = [b for b, _ in backs]
        out[s] = row
    # One request a loop: among other loops' points, the IGN gives the same point up to 14 m away, and one loop of 9.3 km
    # climbed from 630 to 820 m; alone, from 618 to 642 m in either direction (01/01/2027).
    for b, pts in climbs:
        b["dplus"] = round(bt.climb([bt.elevations_ign(pts)])[0], -1)
    # Compact, as src/traces/voisins.json: the trails and the forest roads by name once, then by their index (a road's is
    # -1 - index). A trail: [forme, its ends, its ways back]; an end: [lon, lat, what touches it, road of OpenStreetMap, metres];
    # a way back: [km, climb or null, what it takes in order, the short stretches it takes besides].
    slugs = sorted(out)
    roadnames = sorted({n for r in out.values() for b in r["bouts"] for n in b.get("routes", [])}
                       | {n for r in out.values() for b in r.get("retours", []) for k, n in [*b["par"], *b["prend"]] if k == "r"})
    at = {**{("s", n): i for i, n in enumerate(slugs)}, **{("r", n): -1 - i for i, n in enumerate(roadnames)}}
    def end(b):
        return [b["lon"], b["lat"], [at["s", n] for n in b.get("sentiers", [])] + [at["r", n] for n in b.get("routes", [])], *b.get("route_osm", [])]
    def back(b):
        return [b["km"], b.get("dplus"), [at[k, n] for k, n in b["par"]], [at[k, n] for k, n in b["prend"]]]
    OUT.write_text(json.dumps({
        "construit": date.today().isoformat(),
        "source": "ONF La Réunion, carte des sentiers et des routes forestières (lignes)\u00a0; routes nommées : © les contributeurs d'OpenStreetMap (ODbL)\u00a0; altitudes : IGN. Calculs de rundata.re",
        "recouvrements": over,
        "portions": portions(sections, over),
        "sentiers": slugs,
        "routes": roadnames,
        "traces": [[out[s]["forme"], [end(b) for b in out[s]["bouts"]], [back(b) for b in out[s].get("retours", [])]] for s in slugs],
    }, ensure_ascii=False, separators=(",", ":")) + "\n")
    count = defaultdict(int)
    for r in out.values():
        count[r["forme"]] += 1
    print(f"{len(out)} sentiers, {dict(count)}, {sum('retours' in r for r in out.values())} avec un retour, {OUT.stat().st_size} octets")


if __name__ == "__main__":
    main()
