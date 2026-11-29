"""sim/run_on_seed.py
Runs random, greedy and hungarian matching on Shravya's seed data
(posts + institutions JSON) and prints a comparison table.

Usage (from the repo root):
    python sim/run_on_seed.py --posts seed/out/posts.json --institutions seed/out/institutions.json
"""
import argparse
import json
import math
import random
import statistics
from datetime import datetime

import numpy as np
from scipy.optimize import linear_sum_assignment

# ---------------------------------------------------------------- scoring
# Uses your real sim/scoring.py. Seed posts have no subcategory, so the item
# name stands in for it: same item = fit 1.0, same category only = 0.5.
from scoring import Need, Surplus, ScoringParams, score

PARAMS = ScoringParams()
H_HOURS = PARAMS.horizon_hours  # "expiring soon" = inside the expiry horizon


def pair_score(need, surplus, dist_km, now):
    n = Need(need["category"], need["item_name"].lower(), need["quantity"], need["urgency"])
    exp = parse(surplus["expires_at"]) if surplus["expires_at"] else None
    s = Surplus(surplus["category"], surplus["item_name"].lower(), surplus["quantity"], exp)
    return score(n, s, dist_km, now, PARAMS)


# ---------------------------------------------------------------- helpers
def parse(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def haversine_km(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(a))


def build_matrix(needs, surpluses, homes, now):
    """score[i][j] for need i and surplus j, or None if the pair is impossible."""
    m = []
    for n in needs:
        row = []
        for s in surpluses:
            if n["institution_id"] == s["institution_id"]:
                row.append(None)  # a home can't match itself
                continue
            a, b = homes[n["institution_id"]], homes[s["institution_id"]]
            d = haversine_km(a["lat"], a["lng"], b["lat"], b["lng"])
            row.append(pair_score(n, s, d, now))
        m.append(row)
    return m


# ---------------------------------------------------------------- matchers
# Each returns a list of (need_index, surplus_index) pairs, one-to-one.
def match_random(m, rng):
    used, pairs = set(), []
    order = list(range(len(m)))
    rng.shuffle(order)
    for i in order:
        options = [j for j, v in enumerate(m[i]) if v is not None and j not in used]
        if options:
            j = rng.choice(options)
            used.add(j)
            pairs.append((i, j))
    return pairs


def match_greedy(m):
    cands = sorted(((v, i, j) for i, r in enumerate(m) for j, v in enumerate(r) if v is not None),
                   reverse=True)
    used_i, used_j, pairs = set(), set(), []
    for _, i, j in cands:
        if i not in used_i and j not in used_j:
            used_i.add(i)
            used_j.add(j)
            pairs.append((i, j))
    return pairs


def match_hungarian(m):
    big = 1e6  # cost of an impossible pair
    cost = np.array([[-v if v is not None else big for v in row] for row in m])
    rows, cols = linear_sum_assignment(cost)
    return [(i, j) for i, j in zip(rows, cols) if m[i][j] is not None]


# ---------------------------------------------------------------- metrics
def metrics(pairs, m, needs, surpluses, now):
    total = sum(m[i][j] for i, j in pairs)
    units = sum(min(needs[i]["quantity"], surpluses[j]["quantity"]) for i, j in pairs)
    matched_s = {j for _, j in pairs}
    expiring_unmatched = 0  # perishable surplus due within H hours that found no home
    for j, s in enumerate(surpluses):
        if s["expires_at"] and j not in matched_s:
            hours = (parse(s["expires_at"]) - now).total_seconds() / 3600
            if 0 < hours <= H_HOURS:
                expiring_unmatched += 1
    return {"pairs": len(pairs), "total_score": total, "units": units,
            "expiring_unmatched": expiring_unmatched}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--posts", default="seed/out/posts.json")
    ap.add_argument("--institutions", default="seed/out/institutions.json")
    ap.add_argument("--seeds", type=int, default=30, help="runs for the random baseline")
    args = ap.parse_args()

    posts = json.load(open(args.posts))
    homes = {h["id"]: h for h in json.load(open(args.institutions))}
    needs = [p for p in posts if p["kind"] == "need"]
    surpluses = [p for p in posts if p["kind"] == "surplus"]
    now = max(parse(p["created_at"]) for p in posts)  # fixed "now" so runs repeat

    print(f"{len(needs)} needs, {len(surpluses)} surplus posts, {len(homes)} homes, now={now:%Y-%m-%d}")

    m = build_matrix(needs, surpluses, homes, now)
    results = {}
    runs = [metrics(match_random(m, random.Random(seed)), m, needs, surpluses, now)
            for seed in range(args.seeds)]
    results["random (mean)"] = {k: statistics.mean(r[k] for r in runs) for k in runs[0]}
    results["greedy"] = metrics(match_greedy(m), m, needs, surpluses, now)
    results["hungarian"] = metrics(match_hungarian(m), m, needs, surpluses, now)

    print(f"\n{'method':<16}{'pairs':>7}{'total score':>13}{'units moved':>13}{'expiring unmatched':>20}")
    for name, r in results.items():
        print(f"{name:<16}{r['pairs']:>7.1f}{r['total_score']:>13.1f}{r['units']:>13.1f}{r['expiring_unmatched']:>20.1f}")

    print("\nHungarian pairs:")
    for i, j in match_hungarian(m):
        n, s = needs[i], surpluses[j]
        print(f"  {s['item_name']} ({homes[s['institution_id']]['name']}) -> "
              f"{n['item_name']} ({homes[n['institution_id']]['name']})  score {m[i][j]:.1f}")


if __name__ == "__main__":
    main()
