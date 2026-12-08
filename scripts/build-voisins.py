#!/usr/bin/env python3
"""Build src/traces/voisins.json: for each ONF trail of src/traces/traces.json, the other trails within 2 km of it.

What « Le parcours en détail » of a trail's page lists as the trails around it (src/web/parcours.ts). Their lines do not
change from one day to the next, their state does: the server takes the state of each from the ONF's map of the hour
(tools/sentiers.ts `repere`), and only the distances from here.

- The ONF's layer of trails (the one of src/providers/sentiers.ts), read once with its lines: the same request as
  scripts/build-traces.py, through its own functions (user agent, retries, --cache).
- Each trail's lines with a point about every 100 m; the distance between two trails is the shortest between their
  points (50 m at most off), in km with one decimal.
Usage: python3 -I scripts/build-voisins.py [--cache DIR]
  Run it after scripts/build-traces.py, whose trails it reads; about a minute, one request to the ONF.
"""
import importlib.util
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "traces" / "voisins.json"
RAYON_KM = 2
STEP_M = 100

spec = importlib.util.spec_from_file_location("build_traces", Path(__file__).parent / "build-traces.py")
bt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bt)


def sample(paths):
    out = []
    for p in paths:
        last = None
        for i, x in enumerate(p):
            if last is None or i == len(p) - 1 or bt.dist_m(last, x) >= STEP_M:
                out.append(x)
                last = x
    return out


def main():
    if "--cache" in sys.argv:
        bt.CACHE = Path(sys.argv[sys.argv.index("--cache") + 1])
        bt.CACHE.mkdir(parents=True, exist_ok=True)
    bundle = json.loads((ROOT / "src" / "traces" / "traces.json").read_text())["sentiers"]
    feats = bt.onf_trails()
    points = {}
    for nom, s in bundle.items():
        paths = [p for t in feats.values() if t["onf"] & set(s["onf"]) for p in t["paths"]]
        pts = sample(paths)
        if pts:
            points[s["slug"]] = pts
    pad = RAYON_KM / 100  # about 2 km in degrees here, with room
    boxes = {k: bt.bbox(v, pad) for k, v in points.items()}
    voisins = {}
    slugs = sorted(points)
    for i, a in enumerate(slugs):
        for b in slugs[i + 1:]:
            if not bt.overlaps(boxes[a], boxes[b]):
                continue
            d = min(bt.dist_m(p, q) for p in points[a] for q in points[b]) / 1000
            if d <= RAYON_KM:
                km = round(d, 1)
                voisins.setdefault(a, []).append([b, km])
                voisins.setdefault(b, []).append([a, km])
    for v in voisins.values():
        v.sort(key=lambda x: (x[1], x[0]))
    # Compact: the trails by their slug once, then for each, in the same order, its neighbours as a flat list of
    # « index in `sentiers`, distance in tenths of a km », the nearest first (about 40 Ko instead of 160 Ko by name).
    index = {k: i for i, k in enumerate(slugs)}
    OUT.write_text(json.dumps({
        "construit": date.today().isoformat(),
        "source": "ONF La Réunion, carte des sentiers (lignes), distances calculées par rundata.re",
        "rayon_km": RAYON_KM,
        "sentiers": slugs,
        "voisins": [[n for b, km in voisins.get(a, []) for n in (index[b], round(km * 10))] for a in slugs],
    }, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(points)} sentiers avec une ligne, {len(voisins)} avec au moins un voisin, {OUT.stat().st_size} octets")


if __name__ == "__main__":
    main()
