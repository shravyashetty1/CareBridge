"""The perishability experiment: does expiry-aware scoring waste less food?

Every method (random, greedy, hungarian) runs twice on the same seeds:
  expiry_on  = the normal weights (expiry counts 20%)
  expiry_off = expiry weight 0, the other three weights rescaled to add up to 1
Run from the sim folder:  python perishability.py
"""
from dataclasses import replace
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

from metrics import METHODS, run_once
from scoring import ScoringParams

SEEDS = list(range(1, 31))          # 30 seeds, the same for every setting
RESULTS = Path(__file__).parent / "results"
SETTINGS = ("expiry_on", "expiry_off")
COLOURS = {"expiry_on": "#1D9E75", "expiry_off": "#8A8A8A"}


def without_expiry(params: ScoringParams) -> ScoringParams:
    """Same settings, but expiry weight 0 and the other three weights rescaled to sum to 1."""
    total = params.w_c + params.w_d + params.w_u
    return replace(params, w_c=params.w_c / total, w_d=params.w_d / total,
                   w_u=params.w_u / total, w_e=0.0)


def run_perishability(seeds=SEEDS, methods=METHODS) -> pd.DataFrame:
    on = ScoringParams()
    settings = {"expiry_on": on, "expiry_off": without_expiry(on)}
    rows = []
    for setting, params in settings.items():
        for method in methods:
            for seed in seeds:
                rows.append({"setting": setting, "method": method, "seed": seed,
                             **run_once(method, seed, scoring=params)})
    return pd.DataFrame(rows)


def summarise(df: pd.DataFrame) -> pd.DataFrame:
    """Mean and std of items_expired and fulfilment_rate for all six combinations."""
    table = df.groupby(["method", "setting"])[["items_expired", "fulfilment_rate"]].agg(["mean", "std"])
    order = [(m, s) for m in METHODS for s in SETTINGS if (m, s) in table.index]
    return table.loc[order]


def paired_effect(df: pd.DataFrame) -> pd.DataFrame:
    """Per method, on the same seeds: expired units with expiry off minus on (positive = expiry-aware is better)."""
    rows = []
    for method in METHODS:
        part = df[df.method == method]
        on = part[part.setting == "expiry_on"].set_index("seed")["items_expired"]
        off = part[part.setting == "expiry_off"].set_index("seed")["items_expired"]
        diff = (off - on).dropna()
        n = len(diff)
        rows.append({"method": method, "mean_expired_off": off.mean(), "mean_expired_on": on.mean(),
                     "mean_saved": diff.mean(), "se_saved": diff.std() / n ** 0.5 if n > 1 else 0.0,
                     "seeds_on_better": int((diff > 0).sum()), "seeds_off_better": int((diff < 0).sum()),
                     "seeds_tied": int((diff == 0).sum()), "n": n})
    return pd.DataFrame(rows).set_index("method")


def chart_title(effect: pd.DataFrame) -> str:
    """A title that states the finding, using hungarian (the main method) and the same-seed comparison.
    'cut' only if the saving is more than 2 standard errors; a smaller saving is called uncertain."""
    row = effect.loc["hungarian"]
    better, worse, n = int(row.seeds_on_better), int(row.seeds_off_better), int(row.n)
    pct = 100 * row.mean_saved / row.mean_expired_off if row.mean_expired_off else 0
    if row.mean_saved > 2 * row.se_saved and better > worse:
        return (f"Expiry-aware scoring cut expired units by {pct:.0f}% for hungarian "
                f"(better in {better} of {n} seeds)")
    if row.mean_saved > 0 and better > worse:
        return f"Expiry-aware scoring may cut expired units by {pct:.0f}% for hungarian, but it is uncertain"
    return "No clear effect of expiry-aware scoring on expired units"


def make_chart(df: pd.DataFrame, out_path: Path) -> Path:
    stats = df.groupby(["method", "setting"])["items_expired"].agg(["mean", "std"])
    effect = paired_effect(df)
    fig, (ax, ax2) = plt.subplots(1, 2, figsize=(12, 5.5), gridspec_kw={"width_ratios": [1.5, 1]})
    width = 0.36
    for k, setting in enumerate(SETTINGS):
        xs = [i + (k - 0.5) * width for i in range(len(METHODS))]
        ax.bar(xs, [stats.loc[(m, setting), "mean"] for m in METHODS], width,
               yerr=[stats.loc[(m, setting), "std"] for m in METHODS], capsize=6,
               color=COLOURS[setting], label=setting.replace("_", " "))
    ax.set_xticks(range(len(METHODS)))
    ax.set_xticklabels(METHODS)
    ax.set_ylabel("Surplus units expired (units)", fontsize=13)
    ax.set_title("Expired units (mean, bars show std)", fontsize=12)
    ax.tick_params(labelsize=12)
    ax.legend(fontsize=11, loc="upper center", bbox_to_anchor=(0.5, -0.08), ncol=2)
    ax2.bar(METHODS, effect["mean_saved"], yerr=effect["se_saved"], capsize=6,
            color=[COLOURS["expiry_on"]] * len(METHODS))
    ax2.axhline(0, color="black", linewidth=1)
    ax2.set_ylabel("Units saved per seed (off minus on)", fontsize=13)
    ax2.set_title("Same seeds compared (bars show std error)", fontsize=12)
    ax2.tick_params(labelsize=12)
    fig.suptitle(chart_title(effect), fontsize=14)
    runs = int(df.groupby(["method", "setting"]).size().min())
    fig.text(0.5, 0.01, f"{runs} seeds, the same seeds for every bar.", ha="center", fontsize=11)
    fig.tight_layout(rect=(0, 0.04, 1, 0.94))
    fig.savefig(out_path, dpi=200)
    plt.close(fig)
    return Path(out_path)


def main():
    df = run_perishability()
    RESULTS.mkdir(exist_ok=True)
    df.to_csv(RESULTS / "perishability.csv", index=False)
    print(f"Saved {len(df)} rows to {RESULTS / 'perishability.csv'}")
    print("\nMean and std over the seeds (six combinations):")
    print(summarise(df).round(2).to_string())
    print("\nSame seeds, expiry off minus expiry on (positive = expiry-aware wastes less):")
    print(paired_effect(df).round(2).to_string())
    print("Saved", make_chart(df, RESULTS / "chart_perishability.png"))


if __name__ == "__main__":
    main()
