


"""Print and save the mean and standard deviation table from results/experiment.csv.
Run from the sim folder (after python experiment.py):  python summary.py
Saves results/summary.csv (numbers) and results/summary.txt (text you can paste into the group)."""
from pathlib import Path

import pandas as pd

RESULTS = Path(__file__).parent / "results"
ORDER = ["random", "greedy", "hungarian"]
METRICS = ["fulfilment_rate", "total_distance_km", "items_expired"]


def make_summary(df: pd.DataFrame):
    """Return (numbers, text): numbers has mean and std columns, text has 'mean +/- std' cells."""
    stats = df.groupby("method")[METRICS].agg(["mean", "std"]).reindex(ORDER)
    numbers = stats.copy()
    numbers.columns = [f"{metric}_{stat}" for metric, stat in numbers.columns]
    text = pd.DataFrame(index=ORDER)
    for metric in METRICS:
        digits = 2 if metric == "fulfilment_rate" else 1
        text[metric] = [f"{stats[(metric, 'mean')][m]:.{digits}f} +/- {stats[(metric, 'std')][m]:.{digits}f}"
                        for m in ORDER]
    return numbers.round(4), text


def main():
    df = pd.read_csv(RESULTS / "experiment.csv")
    numbers, text = make_summary(df)
    runs = df.groupby("method").size().min()
    table = text.to_string()
    note = f"{runs} runs per method. Each cell is mean +/- std."
    numbers.to_csv(RESULTS / "summary.csv")
    (RESULTS / "summary.txt").write_text(table + "\n" + note + "\n")
    print(table)
    print(note)
    print(f"Saved {RESULTS / 'summary.csv'} and {RESULTS / 'summary.txt'}")


if __name__ == "__main__":
    main()