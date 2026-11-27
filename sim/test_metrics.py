"""pytest tests for metrics.py on a tiny hand-made example. Run with:  pytest -v"""
from datetime import datetime, timedelta

import pytest

from generate import NeedPost, Scenario, SurplusPost
from matching import NeedItem, SurplusItem
from metrics import METHODS, Match, SimParams, compute_metrics, run_once, simulate
from scoring import Need, Surplus

START = datetime(2026, 12, 1)
END = START + timedelta(days=42)


def day(n):
    return START + timedelta(days=n)


def need(i, qty, posted=0):
    return NeedPost(NeedItem(i, 12.97, 77.59, Need("food", "rice_grains", qty, "urgent"), "A"), day(posted))


def surplus(i, qty, expires_day=None, posted=0, sub="rice_grains", cat="food"):
    exp = None if expires_day is None else day(expires_day)
    return SurplusPost(SurplusItem(i, 12.98, 77.60, Surplus(cat, sub, qty, exp), "B"), day(posted))


def match(n, s, delivered_day, km=3.0):
    return Match(n, s, 80.0, day(1), km, day(delivered_day))


def scenario():
    return Scenario(START, [], [need("n1", 10), need("n2", 20)],
                    [surplus("s1", 6, expires_day=5), surplus("s2", 50), surplus("s3", 8, expires_day=2)])


# ---- compute_metrics: every number checked by hand ----------------------------------------
def test_fulfilment_distance_and_expired_by_hand():
    m = compute_metrics(scenario(), [match("n1", "s1", 2, 3.0), match("n2", "s2", 2, 5.0)], END)
    assert m["fulfilment_rate"] == pytest.approx(26 / 30)   # min(10,6) + min(20,50) = 26 of 30
    assert m["total_distance_km"] == pytest.approx(8.0)
    assert m["items_expired"] == 8                          # s3 (8 units) was never matched and expired


def test_late_delivery_counts_as_expired_and_not_fulfilled():
    late = match("n1", "s1", 6, 3.0)                        # s1 expires day 5, delivered day 6
    m = compute_metrics(scenario(), [late], END)
    assert m["fulfilment_rate"] == 0
    assert m["total_distance_km"] == 0
    assert m["items_expired"] == 6 + 8                      # s1 late + s3 unmatched


def test_unmatched_surplus_that_has_not_expired_yet_is_not_counted():
    s = Scenario(START, [], [need("n1", 10)], [surplus("s1", 9, expires_day=60)])   # expires after the end
    assert compute_metrics(s, [], END)["items_expired"] == 0


def test_non_perishable_never_expires():
    s = Scenario(START, [], [need("n1", 10)], [surplus("s1", 9, sub="clothes", cat="clothes")])
    assert compute_metrics(s, [], END)["items_expired"] == 0


def test_no_needs_gives_zero_fulfilment():
    s = Scenario(START, [], [], [surplus("s1", 5)])
    assert compute_metrics(s, [], END)["fulfilment_rate"] == 0.0


# ---- simulate ---------------------------------------------------------------------------------
def tiny():
    return Scenario(START, [], [need("n1", 10, posted=0)], [surplus("s1", 10, expires_day=3, posted=0)])


def test_simulate_makes_one_match_at_first_batch():
    for method in METHODS:
        matches = simulate(tiny(), method, seed=1, sim=SimParams(run_days=3))
        assert len(matches) == 1
        assert (matches[0].need_id, matches[0].surplus_id) == ("n1", "s1")
        assert matches[0].matched_at == day(1)                # first daily batch
        expected_travel = timedelta(minutes=matches[0].distance_km * 4)
        assert matches[0].delivered_at == matches[0].matched_at + expected_travel


def test_simulate_never_uses_an_item_twice():
    from generate import generate
    sc = generate(2)
    for method in METHODS:
        matches = simulate(sc, method, seed=2)
        needs_used = [m.need_id for m in matches]
        surpluses_used = [m.surplus_id for m in matches]
        assert len(needs_used) == len(set(needs_used))
        assert len(surpluses_used) == len(set(surpluses_used))


def test_simulate_rejects_unknown_method():
    with pytest.raises(ValueError):
        simulate(tiny(), "magic")


# ---- run_once ---------------------------------------------------------------------------------
def test_run_once_returns_the_three_metrics():
    for method in METHODS:
        r = run_once(method, seed=1)
        assert set(r) == {"fulfilment_rate", "total_distance_km", "items_expired"}
        assert 0 <= r["fulfilment_rate"] <= 1
        assert r["total_distance_km"] >= 0
        assert r["items_expired"] >= 0


def test_run_once_same_seed_same_result():
    for method in METHODS:
        assert run_once(method, 3) == run_once(method, 3)
