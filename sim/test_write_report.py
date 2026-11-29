"""pytest tests for write_report.py. Run with:  pytest -v"""
import tempfile
from pathlib import Path

import pandas as pd

import write_report as wr


def tiny_experiment():
    rows = []
    for method, rate, km, expired in [("random", 0.50, 900, 150), ("greedy", 0.60, 800, 120),
                                      ("hungarian", 0.70, 700, 100)]:
        for seed, wobble in [(1, -0.02), (2, 0.02)]:
            rows.append({"method": method, "seed": seed, "fulfilment_rate": rate + wobble,
                         "total_distance_km": km, "items_expired": expired})
    return pd.DataFrame(rows)


def test_ms_formats_mean_and_std():
    assert wr.ms(pd.Series([0.5, 0.7]), 2) == "0.60 ± 0.14"


def test_compare_counts_seeds_and_uses_careful_words():
    text = wr.compare(tiny_experiment(), "fulfilment_rate", "hungarian", "greedy", True, "fulfilled more need than")
    assert "consistent pattern" in text
    assert "in 2 of 2 seeds" in text
    assert "mean difference +0.10" in text


def test_compare_lower_is_better():
    text = wr.compare(tiny_experiment(), "total_distance_km", "hungarian", "random", False,
                      "travelled a shorter total distance than")
    assert "in 2 of 2 seeds" in text


def test_compare_says_when_nothing_differs():
    df = tiny_experiment()
    df.loc[df.method == "hungarian", "fulfilment_rate"] = df.loc[df.method == "greedy", "fulfilment_rate"].values
    text = wr.compare(df, "fulfilment_rate", "hungarian", "greedy", True, "fulfilled more need than")
    assert "no tendency either way" in text and "2 tied" in text


def test_method_section_uses_the_real_parameters():
    text = wr.method_section()
    assert "12 care homes" in text and "144 posts" in text
    assert "168 hours" in text and "4 minutes per km" in text


def test_report_numbers_come_from_the_csv_and_missing_files_are_flagged():
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        tiny_experiment().to_csv(folder / "experiment.csv", index=False)
        old = wr.RESULTS
        wr.RESULTS = folder
        try:
            text = wr.build_report()
        finally:
            wr.RESULTS = old
    assert "| hungarian | 0.70 ± 0.03 | 700.0 ± 0.0 | 100.0 ± 0.0 |" in text
    assert "Perishability experiment not available" in text
    assert "Sensitivity analysis not available" in text
    assert "Limitations" in text
