"""sim/test_run_on_seed.py  -  run with:  pytest sim/test_run_on_seed.py -v"""
import json
import sys
from datetime import datetime, timedelta, timezone

import pytest

import run_on_seed as r

NOW = datetime(2026, 11, 26, tzinfo=timezone.utc)


def post(kind, category="food", item="rice", qty=10, urgency="medium", hours=None, home="A"):
    """Tiny helper: build one fake post like the ones in the seed JSON."""
    exp = (NOW + timedelta(hours=hours)).isoformat() if hours is not None else None
    return {"institution_id": home, "kind": kind, "category": category,
            "item_name": item, "quantity": qty, "urgency": urgency, "expires_at": exp}


# ---- distance --------------------------------------------------------------
def test_haversine_same_point_is_zero():
    assert r.haversine_km(12.9, 77.5, 12.9, 77.5) == 0


def test_haversine_one_degree_of_latitude_is_about_111_km():
    assert r.haversine_km(12.0, 77.5, 13.0, 77.5) == pytest.approx(111.2, abs=0.5)


# ---- scoring wrapper (does it feed your real scoring.py correctly?) --------
def test_same_item_scores_higher_than_same_category_only():
    need = post("need", item="rice")
    same = r.pair_score(need, post("surplus", item="rice"), 5, NOW)
    other = r.pair_score(need, post("surplus", item="wheat flour"), 5, NOW)
    assert same > other


def test_different_category_is_impossible():
    assert r.pair_score(post("need", category="food"), post("surplus", category="clothes"), 5, NOW) is None


def test_expired_surplus_is_impossible():
    assert r.pair_score(post("need"), post("surplus", hours=-5), 5, NOW) is None


# ---- score table -----------------------------------------------------------
def test_a_home_cannot_match_itself():
    homes = {"A": {"lat": 12.9, "lng": 77.5}, "B": {"lat": 12.95, "lng": 77.5}}
    needs = [post("need", home="A")]
    surpluses = [post("surplus", home="A"), post("surplus", home="B")]
    m = r.build_matrix(needs, surpluses, homes, NOW)
    assert m[0][0] is None and m[0][1] is not None


# ---- the three matchers ----------------------------------------------------
TWO_BY_TWO = [[90, 85], [80, 10]]  # the runbook example: greedy 100, Hungarian 165


def total(m, pairs):
    return sum(m[i][j] for i, j in pairs)


def test_hungarian_beats_greedy_on_the_2x2_case():
    assert total(TWO_BY_TWO, r.match_greedy(TWO_BY_TWO)) == 100
    assert total(TWO_BY_TWO, r.match_hungarian(TWO_BY_TWO)) == 165


@pytest.mark.parametrize("matcher", [r.match_greedy, r.match_hungarian])
def test_impossible_pairs_are_never_matched(matcher):
    m = [[None, 50], [None, None]]  # need 1 has nothing possible
    assert matcher(m) == [(0, 1)]


def test_random_is_one_to_one_and_repeatable():
    import random
    m = [[60, 70, None], [80, None, 50], [None, 40, 90]]
    for seed in range(20):
        pairs = r.match_random(m, random.Random(seed))
        assert len({i for i, _ in pairs}) == len(pairs)   # each need used once
        assert len({j for _, j in pairs}) == len(pairs)   # each surplus used once
        assert all(m[i][j] is not None for i, j in pairs)
    assert r.match_random(m, random.Random(1)) == r.match_random(m, random.Random(1))


# ---- metrics ---------------------------------------------------------------
def test_metrics_counts_unmatched_surplus_that_is_expiring_soon():
    needs = [post("need")]
    surpluses = [post("surplus", hours=48), post("surplus", hours=48)]
    m = [[70, 60]]
    one_match = r.metrics([(0, 0)], m, needs, surpluses, NOW)
    assert one_match["expiring_unmatched"] == 1   # the second surplus found no home
    assert one_match["units"] == 10 and one_match["pairs"] == 1


# ---- whole script on a tiny file -------------------------------------------
def test_main_runs_end_to_end(tmp_path, monkeypatch, capsys):
    homes = [{"id": "A", "name": "Home A", "lat": 12.9, "lng": 77.5},
             {"id": "B", "name": "Home B", "lat": 12.95, "lng": 77.5}]
    posts = [dict(post("surplus", home="A", hours=72), item_name="Rice", created_at=NOW.isoformat()),
             dict(post("need", home="B"), item_name="Rice", created_at=NOW.isoformat())]
    (tmp_path / "posts.json").write_text(json.dumps(posts))
    (tmp_path / "inst.json").write_text(json.dumps(homes))
    monkeypatch.setattr(sys, "argv", ["run_on_seed.py", "--posts", str(tmp_path / "posts.json"),
                                      "--institutions", str(tmp_path / "inst.json")])
    r.main()
    out = capsys.readouterr().out
    assert "hungarian" in out and "Rice (Home A) -> Rice (Home B)" in out
