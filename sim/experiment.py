"""Run random, greedy and hungarian over 20 seeds and save the results.
Run from the sim folder:  python experiment.py"""
from pathlib import Path

import pandas as pd

from metrics import METHODS, run_once

SEEDS = list(range(1, 21))          # the same 20 seeds for every method
OUT_FILE = Path(__file__).parent / "results" / "experiment.csv"
METRICS = ["fulfilment_rate", "total_distance_km", "items_expired"]


def run_experiment(seeds=SEEDS, methods=METHODS) -> pd.DataFrame:
    rows = []
    for seed in seeds:
        for method in methods:
            rows.append({"method": method, "seed": seed, **run_once(method, seed)})
    return pd.DataFrame(rows)


def summarise(df: pd.DataFrame) -> pd.DataFrame:
    """Mean and standard deviation of each metric, one row per method."""
    return df.groupby("method")[METRICS].agg(["mean", "std"]).reindex(list(METHODS))


def main():
    df = run_experiment()
    OUT_FILE.parent.mkdir(exist_ok=True)
    df.to_csv(OUT_FILE, index=False)
    print(f"Saved {len(df)} rows to {OUT_FILE}")
    print(summarise(df).round(2).to_string())


if __name__ == "__main__":
    main()
