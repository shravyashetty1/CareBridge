"""pytest tests for experiment.py and plots.py. Run with:  pytest -v"""
import tempfile
from pathlib import Path

import pandas as pd

from experiment import METRICS, run_experiment, summarise
from metrics import METHODS
from plots import _title, make_charts


def test_experiment_has_one_row_per_method_and_seed():
    df = run_experiment(seeds=[1, 2])
    assert len(df) == 2 * len(METHODS)
    assert list(df.columns) == ["method", "seed"] + METRICS


def test_experiment_is_repeatable():
    a = run_experiment(seeds=[1, 2])
    b = run_experiment(seeds=[1, 2])
    assert a.equals(b)


def test_all_methods_see_the_same_seeds():
    df = run_experiment(seeds=[1, 2, 3])
    for method in METHODS:
        assert list(df[df.method == method].seed) == [1, 2, 3]


def test_summary_has_mean_and_std_for_each_method():
    s = summarise(run_experiment(seeds=[1, 2, 3]))
    assert list(s.index) == list(METHODS)
    assert ("fulfilment_rate", "mean") in s.columns
    assert ("items_expired", "std") in s.columns


def test_charts_are_saved_as_png():
    df = run_experiment(seeds=[1, 2, 3])
    with tempfile.TemporaryDirectory() as folder:
        paths = make_charts(df, Path(folder))
        assert len(paths) == 3
        for p in paths:
            assert p.exists()
            assert p.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"     # the first bytes of every PNG file


def test_title_says_no_clear_difference_when_methods_are_close():
    close = pd.DataFrame({"mean": [0.58, 0.59, 0.59], "std": [0.07, 0.06, 0.07]},
                         index=["random", "greedy", "hungarian"])
    assert "No clear difference" in _title("fulfilment_rate", close)


def test_title_names_the_winner_when_the_gap_is_big():
    far = pd.DataFrame({"mean": [0.40, 0.55, 0.80], "std": [0.05, 0.05, 0.05]},
                       index=["random", "greedy", "hungarian"])
    assert _title("fulfilment_rate", far).startswith("hungarian fulfils the most need")



