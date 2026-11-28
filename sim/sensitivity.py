"""How much do the results change if we change D_max and the expiry horizon H? (hungarian only)
Run from the sim folder:  python sensitivity.py"""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

from metrics import run_once
from scoring import ScoringParams

D_MAX_VALUES = (10, 25, 50)          # km
HORIZON_VALUES = (72, 168, 336)      # hours
SEEDS = list(range(1, 21))
RESULTS = Path(__file__).parent / "results"


def run_sensitivity(seeds=SEEDS, d_values=D_MAX_VALUES, h_values=HORIZON_VALUES) -> pd.DataFrame:
    rows = []
    for d_max in d_values:
        for horizon in h_values:
            params = ScoringParams(d_max_km=d_max, horizon_hours=horizon)
            for seed in seeds:
                rows.append({"d_max_km": d_max, "horizon_hours": horizon, "seed": seed,
                             **run_once("hungarian", seed, scoring=params)})
    return pd.DataFrame(rows)


def grid(df: pd.DataFrame, metric: str, stat: str = "mean") -> pd.DataFrame:
    """Rows = D_max, columns = H."""
    return df.pivot_table(index="d_max_km", columns="horizon_hours", values=metric, aggfunc=stat)


def honest_sentences(df: pd.DataFrame) -> str:
    """Two sentences that only say what the numbers support."""
    f_mean, f_std = grid(df, "fulfilment_rate"), grid(df, "fulfilment_rate", "std")
    e_mean, e_std = grid(df, "items_expired"), grid(df, "items_expired", "std")
    f_range = f_mean.values.max() - f_mean.values.min()
    e_range = e_mean.values.max() - e_mean.values.min()
    first = (f"Across the {f_mean.size} settings, mean fulfilment ranged from {f_mean.values.min():.3f} to "
             f"{f_mean.values.max():.3f} and mean expired units from {e_mean.values.min():.1f} to "
             f"{e_mean.values.max():.1f}.")
    if f_range < f_std.values.mean() and e_range < e_std.values.mean():
        second = ("These differences are smaller than the run-to-run variation (std about "
                  f"{f_std.values.mean():.3f} and {e_std.values.mean():.1f}), so in this simulation "
                  "hungarian's results do not depend strongly on D_max or H.")
    else:
        second = ("At least one of these differences is larger than the run-to-run variation, so D_max or H "
                  "matters here, but this should be confirmed with more seeds before we claim it.")
    return first + " " + second


def chart_title(df: pd.DataFrame) -> str:
    f_mean, f_std = grid(df, "fulfilment_rate"), grid(df, "fulfilment_rate", "std")
    e_mean, e_std = grid(df, "items_expired"), grid(df, "items_expired", "std")
    if (f_mean.values.max() - f_mean.values.min() < f_std.values.mean()
            and e_mean.values.max() - e_mean.values.min() < e_std.values.mean()):
        return "Results barely change with D_max and the expiry horizon"
    return "Results change with D_max and the expiry horizon"


def make_chart(df: pd.DataFrame, out_path: Path) -> Path:
    fig, axes = plt.subplots(1, 2, figsize=(11, 5))
    for ax, metric, label, fmt in [(axes[0], "fulfilment_rate", "Share of need fulfilled", "{:.3f}"),
                                   (axes[1], "items_expired", "Surplus units expired", "{:.1f}")]:
        table = grid(df, metric)
        image = ax.imshow(table.values, cmap="YlGn" if metric == "fulfilment_rate" else "YlOrRd_r")
        ax.set_xticks(range(len(table.columns)))
        ax.set_xticklabels(table.columns, fontsize=12)
        ax.set_yticks(range(len(table.index)))
        ax.set_yticklabels(table.index, fontsize=12)
        ax.set_xlabel("Expiry horizon H (hours)", fontsize=13)
        ax.set_ylabel("Distance limit D_max (km)", fontsize=13)
        ax.set_title(label, fontsize=13)
        for i in range(table.shape[0]):
            for j in range(table.shape[1]):
                ax.text(j, i, fmt.format(table.values[i, j]), ha="center", va="center", fontsize=12)
        fig.colorbar(image, ax=ax, shrink=0.8)
    runs = int(df.groupby(["d_max_km", "horizon_hours"]).size().min())
    fig.suptitle(chart_title(df), fontsize=14)
    fig.text(0.5, 0.01, f"hungarian only, mean of {runs} seeds per cell", ha="center", fontsize=11)
    fig.tight_layout(rect=(0, 0.04, 1, 0.94))
    fig.savefig(out_path, dpi=200)
    plt.close(fig)
    return Path(out_path)


def main():
    df = run_sensitivity()
    RESULTS.mkdir(exist_ok=True)
    df.to_csv(RESULTS / "sensitivity.csv", index=False)
    print(f"Saved {len(df)} rows to {RESULTS / 'sensitivity.csv'}")
    for metric in ("fulfilment_rate", "items_expired"):
        print(f"\nMean {metric} (rows = D_max km, columns = H hours):")
        print(grid(df, metric).round(3).to_string())
    print("\n" + honest_sentences(df))
    print("Saved", make_chart(df, RESULTS / "chart_sensitivity.png"))


if __name__ == "__main__":
    main()
