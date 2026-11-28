"""Make three bar charts (mean +/- std over the runs) from results/experiment.csv.
Run from the sim folder (after python experiment.py):  python plots.py"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")                    # draw to files, no window needed
import matplotlib.pyplot as plt
import pandas as pd

RESULTS = Path(__file__).parent / "results"
ORDER = ["random", "greedy", "hungarian"]
COLOURS = {"random": "#8A8A8A", "greedy": "#E0A030", "hungarian": "#1D9E75"}   # same in every chart


def _title(metric, stats):
    """A short title that states the finding, written from the numbers.
    If the gap between methods is smaller than the spread (std), it says there is no clear winner."""
    means, spread = stats["mean"], stats["std"].max()
    low, high = means.min(), means.max()
    fmt = (lambda v: f"{v:.0%}") if metric == "fulfilment_rate" else (lambda v: f"{v:.0f}")
    if high - low < spread:
        return f"No clear difference between methods ({fmt(low)} to {fmt(high)})"
    if metric == "fulfilment_rate":
        best, worst = means.idxmax(), means.idxmin()
        return f"{best} fulfils the most need: {fmt(means[best])} vs {fmt(means[worst])} for {worst}"
    best = means.idxmin()
    if metric == "total_distance_km":
        return f"{best} travels the least: {fmt(means[best])} km in total"
    return f"{best} wastes the fewest units: {fmt(means[best])} expired"


CHARTS = [   # (column, y-axis label, file name)
    ("fulfilment_rate", "Share of need fulfilled (0 to 1)", "chart_fulfilment.png"),
    ("total_distance_km", "Total distance of matched pairs (km)", "chart_distance.png"),
    ("items_expired", "Surplus units expired (units)", "chart_expired.png"),
]


def make_charts(df: pd.DataFrame, out_dir: Path = RESULTS):
    """Save one PNG per metric (200 dpi) and return the file paths."""
    out_dir = Path(out_dir)
    out_dir.mkdir(exist_ok=True)
    runs = df.groupby("method").size().min()
    paths = []
    for metric, label, filename in CHARTS:
        stats = df.groupby("method")[metric].agg(["mean", "std"]).reindex(ORDER)
        fig, ax = plt.subplots(figsize=(8, 5))
        ax.bar(ORDER, stats["mean"], yerr=stats["std"], capsize=8,
               color=[COLOURS[m] for m in ORDER])
        ax.set_ylabel(label, fontsize=14)
        ax.set_title(_title(metric, stats), fontsize=14)
        ax.tick_params(labelsize=13)
        fig.text(0.5, 0.01, f"{runs} runs per method. Bars show mean, lines show +/- 1 std.",
                 ha="center", fontsize=11)
        fig.tight_layout(rect=(0, 0.04, 1, 1))
        path = out_dir / filename
        fig.savefig(path, dpi=200)
        plt.close(fig)
        paths.append(path)
    return paths


def main():
    df = pd.read_csv(RESULTS / "experiment.csv")
    for p in make_charts(df):
        print("Saved", p)


if __name__ == "__main__":
    main()
