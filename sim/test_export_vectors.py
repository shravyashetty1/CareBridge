"""pytest tests for export_vectors.py. Run with:  pytest -v"""
import json
import tempfile
from pathlib import Path

import pytest

from export_vectors import REQUIRED_COVERAGE, build_vectors, score_from_case, write_vectors


def test_at_least_12_cases_with_unique_names():
    cases = build_vectors()["cases"]
    assert len(cases) >= 12
    names = [c["name"] for c in cases]
    assert len(names) == len(set(names))


def test_every_required_kind_of_case_is_covered():
    covered = {tag for c in build_vectors()["cases"] for tag in c["covers"]}
    assert REQUIRED_COVERAGE <= covered


def test_expected_scores_match_a_fresh_calculation_from_the_json_fields():
    for case in build_vectors()["cases"]:
        fresh = score_from_case(case)
        if case["expected_score"] is None:
            assert fresh is None, case["name"]
        else:
            assert fresh == pytest.approx(case["expected_score"], abs=1e-6), case["name"]


def test_filtered_cases_have_null_scores_and_others_do_not():
    cases = {c["name"]: c for c in build_vectors()["cases"]}
    for name in ("already_expired", "expires_before_delivery", "wrong_category",
                 "zero_surplus_quantity", "zero_need_quantity"):
        assert cases[name]["expected_score"] is None
    assert cases["exactly_minimum_delivery_time"]["expected_score"] is not None   # 4 hours is allowed
    assert cases["perfect_match"]["expected_score"] == pytest.approx(100.0)


def test_comparisons_the_runbook_asks_for():
    s = {c["name"]: c["expected_score"] for c in build_vectors()["cases"]}
    assert s["expires_tomorrow"] > s["expires_in_30_days"]
    assert s["near_pair"] > s["far_pair"]
    assert s["urgency_urgent"] > s["urgency_medium"] > s["urgency_low"]
    assert s["same_subcategory"] > s["same_parent_only"]
    assert s["exactly_expiry_horizon"] == s["beyond_expiry_horizon"]    # both have E = 0


def test_dates_are_utc_text_and_file_round_trips():
    data = build_vectors()
    for case in data["cases"]:
        assert case["now"].endswith("Z")
        if case["surplus"]["expires_at"] is not None:
            assert case["surplus"]["expires_at"].endswith("Z")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "vectors.json"
        assert write_vectors(path) == len(data["cases"])
        assert json.loads(path.read_text(encoding="utf-8")) == data
