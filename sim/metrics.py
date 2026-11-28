"""Run a matching method over time and measure how good the result is.

Every batch_hours (default: daily) the method matches the needs and surpluses that are
still open. A matched pair is delivered after a travel time (default 4 minutes per km).
Three numbers come out: fulfilment_rate, total_distance_km and items_expired.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Dict, List

from generate import GenParams, Scenario, generate
from matching import greedy_match, haversine_km, hungarian_match, random_match
from scoring import ScoringParams

METHODS = ("random", "greedy", "hungarian")


@dataclass(frozen=True)
class SimParams:
    minutes_per_km: float = 4.0     # fixed travel time per km (assumed)
    batch_hours: float = 24.0       # how often matching runs
    run_days: int = 42              # 4 weeks of posts, then 2 more weeks to clear the backlog


@dataclass
class Match:
    need_id: str
    surplus_id: str
    score: float
    matched_at: datetime
    distance_km: float
    delivered_at: datetime


def _run_method(method, needs, surpluses, now, seed, scoring):
    if method == "random":
        return random_match(needs, surpluses, now, seed, scoring)
    if method == "greedy":
        return greedy_match(needs, surpluses, now, scoring)
    if method == "hungarian":
        return hungarian_match(needs, surpluses, now, scoring)
    raise ValueError(f"Unknown method: {method!r}")


def simulate(scenario: Scenario, method: str, seed: int = 0, sim: SimParams = SimParams(),
             scoring: ScoringParams = ScoringParams()) -> List[Match]:
    """Run one method over the whole period and return every match it made."""
    if method not in METHODS:
        raise ValueError(f"Unknown method: {method!r}")
    need_by_id = {p.item.id: p.item for p in scenario.needs}
    surplus_by_id = {p.item.id: p.item for p in scenario.surpluses}
    used_needs, used_surpluses, matches = set(), set(), []

    for k in range(1, int(sim.run_days * 24 / sim.batch_hours) + 1):
        now = scenario.start + timedelta(hours=sim.batch_hours * k)
        open_needs = [p.item for p in scenario.needs
                      if p.posted_at <= now and p.item.id not in used_needs]
        open_surpluses = [p.item for p in scenario.surpluses
                          if p.posted_at <= now and p.item.id not in used_surpluses
                          and (p.item.surplus.expires_at is None or p.item.surplus.expires_at > now)]
        if not open_needs or not open_surpluses:
            continue
        for need_id, surplus_id, sc in _run_method(method, open_needs, open_surpluses, now,
                                                   seed * 1000 + k, scoring):
            n, s = need_by_id[need_id], surplus_by_id[surplus_id]
            km = haversine_km(n.lat, n.lng, s.lat, s.lng)
            matches.append(Match(need_id, surplus_id, sc, now, km,
                                 now + timedelta(minutes=km * sim.minutes_per_km)))
            used_needs.add(need_id)
            used_surpluses.add(surplus_id)
    return matches


def compute_metrics(scenario: Scenario, matches: List[Match], end_time: datetime) -> Dict[str, float]:
    """Turn a list of matches into the three numbers."""
    needs = {p.item.id: p.item for p in scenario.needs}
    surpluses = {p.item.id: p.item for p in scenario.surpluses}
    match_of_surplus = {m.surplus_id: m for m in matches}

    matched_qty, distance = 0.0, 0.0
    for m in matches:
        n, s = needs[m.need_id], surpluses[m.surplus_id]
        expires = s.surplus.expires_at
        if expires is not None and m.delivered_at > expires:
            continue                                   # arrived too late: not delivered
        matched_qty += min(n.need.quantity, s.surplus.quantity)
        distance += m.distance_km

    items_expired = 0
    for sid, s in surpluses.items():
        expires = s.surplus.expires_at
        if expires is None:
            continue                                   # non-perishable never expires
        m = match_of_surplus.get(sid)
        if m is not None:
            if m.delivered_at > expires:
                items_expired += s.surplus.quantity    # matched, but expired before delivery
        elif expires <= end_time:
            items_expired += s.surplus.quantity        # never matched and expired

    total_need = sum(n.need.quantity for n in needs.values())
    return {
        "fulfilment_rate": matched_qty / total_need if total_need else 0.0,
        "total_distance_km": distance,
        "items_expired": items_expired,
    }


def run_once(method: str, seed: int, gen: GenParams = GenParams(), sim: SimParams = SimParams(),
             scoring: ScoringParams = ScoringParams()) -> Dict[str, float]:
    """Generate data for this seed, run one method, return the three metrics."""
    scenario = generate(seed, gen)
    matches = simulate(scenario, method, seed, sim, scoring)
    return compute_metrics(scenario, matches, scenario.start + timedelta(days=sim.run_days))

