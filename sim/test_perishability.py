"""pytest tests for perishability.py and sensitivity.py. Run with:  pytest -v"""
import tempfile
from pathlib import Path

import pandas as pd
import pytest

import perishability as per
import sensitivity as sen
from metrics import METHODS
from scoring import ScoringParams


# ---- perishability ---------------------------------------------------------------------
def test_expiry_off_weights_by_hand():
    off = per.without_expiry(ScoringParams())
    assert off.w_e == 0.0
    assert off.w_c == pytest.approx(0.5)      # 0.4, 0.2 and 0.2 divided by their sum 0.8
    assert off.w_d == pytest.approx(0.25)
    assert off.w_u == pytest.approx(0.25)
    assert off.w_c + off.w_d + off.w_u == pytest.approx(1.0)
    assert off.d_max_km == ScoringParams().d_max_km                         # nothing else changes


def test_experiment_has_six_combinations_on_the_same_seeds():
    df = per.run_perishability(seeds=[1, 2, 3])
    assert len(df) == len(METHODS) * 2 * 3
    for setting in per.SETTINGS:
        for method in METHODS:
            part = df[(df.setting == setting) & (df.method == method)]
            assert list(part.seed) == [1, 2, 3]


def test_random_method_ignores_the_scores_so_expiry_setting_changes_nothing():
    df = per.run_perishability(seeds=[1, 2, 3], methods=("random",))
    on = df[df.setting == "expiry_on"].items_expired.tolist()
    off = df[df.setting == "expiry_off"].items_expired.tolist()
    assert on == off


def test_paired_effect_is_computed_by_hand():
    rows = []
    for method in METHODS:
        for seed, on, off in [(1, 10, 14), (2, 10, 10), (3, 10, 8)]:
            rows.append({"setting": "expiry_on", "method": method, "seed": seed, "items_expired": on})
            rows.append({"setting": "expiry_off", "method": method, "seed": seed, "items_expired": off})
    effect = per.paired_effect(pd.DataFrame(rows))
    row = effect.loc["hungarian"]
    assert row.mean_saved == pytest.approx((4 + 0 - 2) / 3)
    assert (row.seeds_on_better, row.seeds_off_better, row.seeds_tied) == (1, 1, 1)
    assert row.se_saved == pytest.approx(pd.Series([4, 0, -2]).std() / 3 ** 0.5)


def title_for(mean_saved, se_saved, better, worse):
    row = {"mean_expired_off": 100.0, "mean_expired_on": 100.0 - mean_saved, "n": 30, "seeds_tied": 0,
           "mean_saved": mean_saved, "se_saved": se_saved, "seeds_on_better": better, "seeds_off_better": worse}
    return per.chart_title(pd.DataFrame([row], index=pd.Index(["hungarian"], name="method")))


def test_chart_title_does_not_overclaim():
    assert "cut expired units by 10%" in title_for(10.0, 2.0, 20, 5)            # clear: 5 standard errors
    assert "may cut" in title_for(10.0, 8.0, 18, 8)                             # positive but uncertain
    assert "No clear effect" in title_for(1.0, 2.0, 10, 15)                     # more seeds went the other way


def test_perishability_chart_is_a_png():
    df = per.run_perishability(seeds=[1, 2])
    with tempfile.TemporaryDirectory() as folder:
        path = per.make_chart(df, Path(folder) / "chart.png")
        assert path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


# ---- sensitivity -------------------------------------------------------------------------
def test_sensitivity_has_one_row_per_setting_and_seed():
    df = sen.run_sensitivity(seeds=[1, 2], d_values=(10, 25), h_values=(72, 168))
    assert len(df) == 2 * 2 * 2
    assert set(df.d_max_km) == {10, 25}
    assert grid_shape(df) == (2, 2)


def grid_shape(df):
    return sen.grid(df, "fulfilment_rate").shape


def test_default_setting_matches_the_main_experiment():
    from metrics import run_once
    df = sen.run_sensitivity(seeds=[1], d_values=(25,), h_values=(168,))
    assert df.iloc[0].fulfilment_rate == run_once("hungarian", 1)["fulfilment_rate"]


def test_honest_sentences_say_when_differences_are_small():
    rows = []
    for d in (10, 25):
        for h in (72, 168):
            for seed, wobble in [(1, -0.2), (2, 0.2)]:
                rows.append({"d_max_km": d, "horizon_hours": h, "seed": seed,
                             "fulfilment_rate": 0.6 + wobble + 0.001 * d, "total_distance_km": 100,
                             "items_expired": 100 + 50 * wobble})
    text = sen.honest_sentences(pd.DataFrame(rows))
    assert "do not depend strongly" in text
    assert "ranged from" in text


def test_sensitivity_chart_is_a_png():
    df = sen.run_sensitivity(seeds=[1, 2], d_values=(10, 25), h_values=(72, 168))
    with tempfile.TemporaryDirectory() as folder:
        path = sen.make_chart(df, Path(folder) / "chart.png")
        assert path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
