#!/usr/bin/env python3
"""Build src/traces/bouts.json: for each ONF trail of src/traces/traces.json, where its ends are and whether it loops.

What a trail's page says of its two ends (src/tools/bouts.ts): the ONF's layer draws each section in either direction and
names no trailhead, so nothing here is called a start. Their lines do not change from one day to the next, their state
does: the server takes each state from the ONF's map of the hour, and only names and distances from here.

- The ONF's layers of trails and forest roads (src/providers/sentiers.ts), read once at full resolution. Their lines are
  snapped: on 01/01/2027, 624 ends of trails lay exactly on another trail, 10 more within 20 m. Two lines join here when
  one's end is within JOINT_M of the other, never because they pass near each other: a cliff may lie between.
- `forme`, from the trail's own lines as a graph, spurs under EPERON_M left out: « boucle » (no free end, or both within
  BOUCLE_M), « raquette » (one free end, then a loop), « simple » (two free ends), « branches » (3 or 4), « autre »
  (pieces that do not touch, or a network): its ends are not given.
- At each end: the other ONF trails and forest roads within TOUCHE_M, and the nearest road named in OpenStreetMap within
  ROUTE_M (one request to Overpass). The place names come from the gazetteer, by the server.
- `retours`, for a « simple » one: the shortest way from one end to the other by the ONF's other trails and forest roads
  joined end to end, none « hors gestion ONF », none along the trail itself, RETOUR_KM at most with the trail. Two at
  most: whatever their state, and with those open today. Its climb with the trail, from the IGN. The server says one only
  when all it takes is open on the map of the hour.
Usage: python3 -I scripts/build-bouts.py [--cache DIR]
  Run it after scripts/build-traces.py, whose trails it reads; about 2 min, two requests to the ONF, one to Overpass, one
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
JOINT_M, EPERON_M, TROU_M, BOUCLE_M, TOUCHE_M, ROUTE_M, RETOUR_KM = 2, 60, 30, 60, 30, 100, 15
# A « raquette » has a loop worth the name: this long, and this share of the trail. A turning place of 90 m at the end of a
# forest track of 4 km is not one.
ANNEAU_M, ANNEAU_PART = 200, 0.2
# A stretch of a way back shorter than this is a junction, not a trail one takes: not named.
TRONCON_M = 60
RETOUR_MAX = 5
TRAVERSE_PART = 0.95
LAYER = "https://services1.arcgis.com/Y4HgaQpzkE7kenlE/arcgis/rest/services/Sentiers_La_Reunion_public/FeatureServer"
OSM = '[out:json][timeout:100];area["ISO3166-2"="FR-974"]->.a;way(area.a)[highway][~"^(name|ref)$"~"."];out tags geom;'
# What a car takes, or is walked to from one.
GENERIQUE = re.compile(r"(?:(?:route|chemin|piste|voie|parking|rue)(?: (?:forestière|forestier|communale|privée))?)?$", re.I)
ROUTES_OSM = {"trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "track"}

spec = importlib.util.spec_from_file_location("build_traces", Path(__file__).parent / "build-traces.py")
bt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bt)
dist = bt.dist_m


def layer(n, fields):
    q = urllib.parse.urlencode({"where": "1=1", "outFields": fields, "returnGeometry": "true", "outSR": "4326", "geometryPrecision": "6", "f": "json"})
    return bt.fetch(f"{LAYER}/{n}/query?{q}")["features"]


def paths(f):
    return [[(x[0], x[1]) for x in p] for p in (f.get("geometry") or {}).get("paths", []) if len(p) > 1]


def spaces(s):
    return re.sub(r"\s+", " ", s or "").strip()


class Line:
    def __init__(self, kind, name, points):
        self.kind, self.name, self.points = kind, name, points
        self.box = bt.bbox(points, 0.0015)

    def near(self, q):
        """How far q is from the line in m, and after which of its points; none when it is out of its box."""
        b = self.box
        if not (b[0] <= q[0] <= b[2] and b[1] <= q[1] <= b[3]):
            return None
        return min((bt.seg_dist_m(q, a, c), i) for i, (a, c) in enumerate(zip(self.points, self.points[1:])))


def along(q, a, b):
    k = math.cos(math.radians(q[1]))
    dx, dy = (b[0] - a[0]) * k, b[1] - a[1]
    n = dx * dx + dy * dy
    return 0 if not n else max(0, min(1, ((q[0] - a[0]) * k * dx + (q[1] - a[1]) * dy) / n))


def key(q):
    return round(q[0], 5), round(q[1], 5)


def graph(lines):
    """The lines as a graph: each point a node, the ends of every line put into those they lie on."""
    ends = {e for l in lines for e in (l.points[0], l.points[-1])}
    g = defaultdict(list)
    for l in lines:
        cuts = defaultdict(list)
        for q in ends:
            n = l.near(q)
            if n and n[0] <= JOINT_M:
                cuts[n[1]].append((along(q, l.points[n[1]], l.points[n[1] + 1]), q))
        pts = []
        for i, a in enumerate(l.points):
            pts += [a] + [q for _, q in sorted(cuts[i])]
        for a, b in zip(pts, pts[1:]):
            u, v = key(a), key(b)
            if u != v:
                w = dist(a, b)
                g[u].append((v, w, l))
                g[v].append((u, w, l))
    return g


def shape(sections):
    """(forme, free ends) of a trail from its own sections."""
    g = {u: {v: w for v, w, _ in vs} for u, vs in graph([Line("s", "", p) for p in sections]).items()}
    # Two pieces that stop short of each other are joined when they are within TROU_M.
    def parts():
        seen, out = set(), []
        for u in g:
            if u in seen:
                continue
            todo, c = [u], set()
            while todo:
                x = todo.pop()
                if x not in c:
                    c.add(x)
                    todo += g[x]
            seen |= c
            out.append(c)
        return out
    ps = parts()
    while len(ps) > 1:
        a = [(dist(u, v), u, v) for i, p in enumerate(ps) for q in ps[i + 1:] for u in p if len(g[u]) == 1 for v in q]
        best = min(a, default=(9e9, None, None))
        if best[0] > TROU_M:
            return "autre", []
        g[best[1]][best[2]] = g[best[2]][best[1]] = best[0]
        ps = parts()

    def spur(u):
        """From a free end to the first fork: its length and its points."""
        out, w, prev, x = [u], 0, None, u
        while True:
            nxt = [v for v in g[x] if v != prev]
            if (x != u and len(g[x]) != 2) or not nxt:
                return w, out, x
            prev, x = x, nxt[0]
            w += g[prev][x]
            out.append(x)
    while True:
        leaves = [u for u in g if len(g[u]) == 1]
        cut = sorted((spur(u) for u in leaves), key=lambda s: s[0]) if len(leaves) > 1 else []
        cut = [s for s in cut if s[0] < EPERON_M and len(g[s[2]]) > 2]
        if not cut:
            break
        for a in cut[0][1][:-1]:
            for b in g.pop(a):
                g.get(b, {}).pop(a, None)
    leaves = [u for u in g if len(g[u]) == 1]
    rank = sum(len(v) for v in g.values()) // 2 - len(g) + 1
    if len(leaves) == 2 and dist(*leaves) <= BOUCLE_M and bt.length_km(sections) * 1000 > 10 * BOUCLE_M:
        return "boucle", leaves[:1]
    if not leaves:
        return ("boucle", [key(sections[0][0])]) if rank == 1 else ("autre", [])
    if len(leaves) == 1:
        if rank != 1:
            return "autre", []
        w, stem, fork = spur(leaves[0])
        ring = set(g) - set(stem) | {fork}
        around = sum(x for u in ring for v, x in g[u].items() if v in ring) / 2
        if around >= ANNEAU_M and around >= (around + w) * ANNEAU_PART:
            return "raquette", leaves
        return "simple", [leaves[0], max(ring, key=lambda u: dist(u, leaves[0]))]
    return ("simple" if len(leaves) == 2 else "branches", leaves) if len(leaves) <= 4 else ("autre", [])


def across(sections, a, b):
    """The points of a trail from its end a to its end b, its sections joined as in shape(); none when they do not join."""
    g = {u: {v: w for v, w, _ in vs} for u, vs in graph([Line("s", "", p) for p in sections]).items()}
    loose = [u for u in g if len(g[u]) == 1 and u not in (a, b)]
    for u in loose:
        for v in g:
            if v not in g[u] and v != u and dist(u, v) <= TROU_M:
                g[u][v] = g[v][u] = dist(u, v)
    far, by, heap = {a: 0}, {}, [(0, a)]
    while heap:
        x, u = heapq.heappop(heap)
        if x > far[u]:
            continue
        for v, w in g[u].items():
            if x + w < far.get(v, math.inf):
                far[v], by[v] = x + w, u
                heapq.heappush(heap, (x + w, v))
    if b not in far:
        return None
    pts = [b]
    while pts[-1] != a:
        pts.append(by[pts[-1]])
    return pts[::-1]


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


def main():
    if "--cache" in sys.argv:
        bt.CACHE = Path(sys.argv[sys.argv.index("--cache") + 1])
        bt.CACHE.mkdir(parents=True, exist_ok=True)
    bundle = json.loads((ROOT / "src" / "traces" / "traces.json").read_text())["sentiers"]
    slug_of = {raw: s["slug"] for s in bundle.values() for raw in s["onf"]}
    trails, states = defaultdict(list), defaultdict(set)
    for f in layer(5, "WS_NomIti,WS_Statut"):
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
        forme, ends = shape(trails[s])
        km = bt.length_km(trails[s])
        row = {"forme": forme, "bouts": []}
        for q in ends:
            ts, rs, road = around(q, s)
            row["bouts"].append({"lon": q[0], "lat": q[1], **({"sentiers": ts} if ts else {}), **({"routes": rs} if rs else {}),
                                 **({"route_osm": [road[1], round(road[0])]} if road else {})})
        if forme == "simple":
            backs = []
            for no in (unknown, unknown | shut):
                r = way_back(net, ends[1], ends[0], s, RETOUR_KM * 1000 - km * 1000, no)
                if not r:
                    continue
                inner = [p for p in r[2] if min(dist(p, e) for e in ends) > 50]
                own = [Line("s", s, p) for p in trails[s]]
                on = sum(1 for p in inner if any((n := l.near(p)) and n[0] <= 15 for l in own))
                legs = [[k, n] for k, n, w in r[1] if w >= TRONCON_M] or [r[1][0][:2]]
                legs = [x for i, x in enumerate(legs) if not i or x != legs[i - 1]]
                if (inner and on > len(inner) * 0.1) or len(legs) > RETOUR_MAX:
                    continue
                # Every trail it takes, the short stretches too: each must be open for it to be said.
                back = {"km": round(km + r[0] / 1000, 1), "par": legs, "prend": sorted({(k, n) for k, n, _ in r[1]} - {tuple(x) for x in legs})}
                if back not in [b for b, _ in backs]:
                    backs.append((back, r[2]))
            own = across(trails[s], ends[0], ends[1]) if backs else None
            # A trail with a variant of its own is longer than one walk from end to end: no single loop to give a length to.
            # Kept as « variante », so that the page does not say that no way back was found.
            if own and bt.length_km([own]) < km * TRAVERSE_PART:
                row["variante"] = True
                backs = []
            climbs += [(b, own + p) for b, p in backs if own]
            if backs:
                row["retours"] = [b for b, _ in backs]
        out[s] = row
    # One request a loop: among other loops' points, the IGN gives the same point up to 14 m away, and one loop of 9.3 km
    # climbed from 630 to 820 m; alone, from 618 to 642 m in either direction (01/01/2027).
    for b, pts in climbs:
        b["dplus"] = round(bt.climb([bt.elevations_ign(pts)])[0], -1)
    # Compact, as src/traces/voisins.json: the trails and the forest roads by name once, then by their index (a road's is
    # -1 - index). A trail: [forme, its ends, its ways back]; an end: [lon, lat, what touches it, road of OpenStreetMap, metres];
    # a way back: [km, climb or null, what it takes in order, the short stretches it takes besides]. A 1 at the end: a way back was
    # found, not given because the trail has a variant.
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
        "sentiers": slugs,
        "routes": roadnames,
        "traces": [[out[s]["forme"], [end(b) for b in out[s]["bouts"]], [back(b) for b in out[s].get("retours", [])], *([1] if out[s].get("variante") else [])] for s in slugs],
    }, ensure_ascii=False, separators=(",", ":")) + "\n")
    count = defaultdict(int)
    for r in out.values():
        count[r["forme"]] += 1
    print(f"{len(out)} sentiers, {dict(count)}, {sum('retours' in r for r in out.values())} avec un retour, {OUT.stat().st_size} octets")


if __name__ == "__main__":
    main()
