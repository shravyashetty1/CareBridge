

"""pytest tests for summary.py. Run with:  pytest -v"""
import pandas as pd

from summary import make_summary


def tiny_results():
    rows = []
    for method, rate in [("random", 0.5), ("greedy", 0.6), ("hungarian", 0.7)]:
        for seed, wobble in [(1, -0.1), (2, 0.1)]:
            rows.append({"method": method, "seed": seed, "fulfilment_rate": rate + wobble,
                         "total_distance_km": 100.0, "items_expired": 10})
    return pd.DataFrame(rows)


def test_summary_has_one_row_per_method_in_order():
    numbers, text = make_summary(tiny_results())
    assert list(numbers.index) == ["random", "greedy", "hungarian"]
    assert list(text.index) == ["random", "greedy", "hungarian"]


def test_summary_numbers_are_correct():
    numbers, text = make_summary(tiny_results())
    assert abs(numbers.loc["greedy", "fulfilment_rate_mean"] - 0.6) < 1e-9
    assert abs(numbers.loc["greedy", "fulfilment_rate_std"] - 0.1414) < 1e-3   # std of 0.5 and 0.7
    assert text.loc["hungarian", "items_expired"] == "10.0 +/- 0.0"
