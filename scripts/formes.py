"""The shape of an ONF trail, from its own sections as a graph: where its ends are, how one walks it, how long it is.
Not run on its own: read by scripts/build-traces.py (length, `cas`) and scripts/build-bouts.py (ends, ways back), so that
both say the same trail. The ONF gives a trail's sections in no order, and draws some of them twice.

- `forme`, spurs under EPERON_M left out: « boucle » (no free end, or both within BOUCLE_M), « raquette » (one free end, then
  a loop), « simple » (two free ends), « branches » (3 or 4), « autre » (pieces that do not touch, or a network).
- `marche`: a « simple » trail's points from one end to the other, by the shortest of its sections.
- `cas`, what its figures leave out or count, for a trail in several sections (none for the others): « variante », a second
  way that leaves the walk and comes back to it further; « boucle », a loop on the way, back to where it left; « reseau »,
  branches or a network, no single walk; « raquette », a loop at its end, its way in counted once.
- `km`: the walk's length for a « simple » trail or one with a variant; else all its sections, each way drawn twice counted once.
"""
import heapq
import importlib.util
import math
from collections import defaultdict
from pathlib import Path

JOINT_M, EPERON_M, TROU_M, BOUCLE_M = 2, 60, 30, 60
# A « raquette » has a loop worth the name: this long, and this share of the trail. A turning place of 90 m at the end of a
# forest track of 4 km is not one.
ANNEAU_M, ANNEAU_PART = 150, 0.2
# Drawn twice: within this of a line already counted, for at least this long. No trail of one section comes that close to
# itself for that long, hairpins included (245 trails, 01/01/2027).
DOUBLE_M, DOUBLE_LONG_M, PAS_M = 8, 50, 5
# What a walk leaves out is a variant or a loop from this long; shorter, a spur.
ECART_M = 200

spec = importlib.util.spec_from_file_location("build_traces", Path(__file__).parent / "build-traces.py")
bt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bt)
dist = bt.dist_m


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


def off(sections, kept):
    """What the sections add to the lines of `kept`: their stretches, points every PAS_M, without those drawn there already."""
    kept, out = [Line("", "", p) for p in kept], []
    for s in sorted(sections, key=lambda s: -bt.length_km([s])):
        pts = [s[0]]
        for a, b in zip(s, s[1:]):
            n = max(1, round(dist(a, b) / PAS_M))
            pts += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
        on = [any((n := l.near(p)) and n[0] <= DOUBLE_M for l in kept) for p in pts]
        runs, i = [], 0
        while i < len(pts):
            j = i
            while j < len(pts) and on[j] == on[i]:
                j += 1
            # A short stretch beside a line is a crossing or a fork, not a way drawn twice.
            if not (on[i] and (bt.length_km([pts[i:j]]) * 1000 >= DOUBLE_LONG_M or (i == 0 and j == len(pts)))):
                if runs and runs[-1][1] == i:
                    runs[-1][1] = j
                else:
                    runs.append([i, j])
            i = j
        out += [r for r in (pts[max(0, i - 1):j + 1] for i, j in runs) if len(r) > 1]
        kept.append(Line("", "", s))
    return out


def mesure(sections):
    """{forme, bouts, km, marche?, cas?} of a trail: see the top of the file."""
    forme, ends = shape(sections)
    out = {"forme": forme, "bouts": ends, "km": bt.length_km(sections)}
    if len(sections) == 1:
        own = across(sections, *ends) if forme == "simple" else None
        return {**out, **({"marche": own} if own else {})}
    if forme != "simple":
        cas = {"raquette": "raquette", "branches": "reseau", "autre": "reseau"}.get(forme)
        return {**out, "km": bt.length_km(off(sections, [])), **({"cas": cas} if cas else {})}
    own = across(sections, *ends)
    if not own:
        return out
    rest = off(sections, [own])
    # The pieces of what is left that touch: one variant, one loop.
    groups = []
    for r in rest:
        near = [h for h in groups if any(dist(a, b) <= TROU_M for q in h for a in (r[0], r[-1]) for b in (q[0], q[-1]))]
        groups = [h for h in groups if h not in near] + [[r, *(q for h in near for q in h)]]
    cas, walk = None, Line("", "", own)
    for h in groups:
        if bt.length_km(h) * 1000 < ECART_M:
            continue
        at = [e for q in h for e in (q[0], q[-1]) if (n := walk.near(e)) and n[0] <= TROU_M]
        apart = max((dist(a, b) for a in at for b in at), default=0)
        cas = "variante" if apart > BOUCLE_M and cas != "boucle" else "boucle"
    return {**out, "km": bt.length_km([own]) + (bt.length_km(rest) if cas == "boucle" else 0), "marche": own, **({"cas": cas} if cas else {})}
