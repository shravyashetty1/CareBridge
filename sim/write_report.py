"""Draft the Method and Results sections from the result files, so every number comes from a table.
Run from the sim folder (after experiment.py, perishability.py and sensitivity.py):
    python write_report.py
It writes ../docs/report/method_results.md. Read it, edit the wording, and check it before you submit.
"""
from datetime import date
from pathlib import Path

import pandas as pd

from generate import GenParams
from metrics import SimParams
from scoring import ScoringParams

RESULTS = Path(__file__).parent / "results"
OUT_FILE = Path(__file__).resolve().parent.parent / "docs" / "report" / "method_results.md"
ORDER = ["random", "greedy", "hungarian"]


def load(name: str):
    path = RESULTS / name
    return pd.read_csv(path) if path.exists() else None


def ms(series: pd.Series, digits: int) -> str:
    """Mean ± std as text."""
    return f"{series.mean():.{digits}f} ± {series.std():.{digits}f}"


def compare(df: pd.DataFrame, metric: str, a: str, b: str, higher_is_better: bool, phrase: str) -> str:
    """One sentence comparing method a with method b on the same seeds."""
    x = df[df.method == a].set_index("seed")[metric]
    y = df[df.method == b].set_index("seed")[metric]
    diff = (x - y).dropna()
    n = len(diff)
    a_higher, b_higher = int((diff > 1e-9).sum()), int((diff < -1e-9).sum())
    wins, losses = (a_higher, b_higher) if higher_is_better else (b_higher, a_higher)
    ties = n - wins - losses
    if wins >= 0.7 * n and wins >= 2 * losses:
        how = "a consistent pattern"
    elif wins > losses:
        how = "a slight tendency"
    elif wins == losses:
        how = "no tendency either way"
    else:
        how = "a tendency the other way"
    return (f"{a.capitalize()} {phrase} {b} in {wins} of {n} seeds and the reverse in {losses} "
            f"({ties} tied; mean difference {diff.mean():+.2f}), which is {how}.")


def method_section() -> str:
    g, s, sc = GenParams(), SimParams(), ScoringParams()
    n_posts = round(g.n_institutions * g.posts_per_home_per_week * g.weeks)
    return f"""## Method

**Simulated data.** We simulated {g.n_institutions} care homes placed at random within {g.radius_km:g} km of a city centre. Each home posted about {g.posts_per_home_per_week:g} items per week for {g.weeks} weeks, giving {n_posts} posts in total; {g.need_share:.0%} were needs and the rest surplus. Categories follow the project database (food with four subcategories, clothes, toys and books, school supplies, medical supplies, hygiene and mobility aids). Toys and school supplies were posted only by orphanages and mobility aids only by old-age homes. Food and medical surplus was perishable and expired {g.min_shelf_days} to {g.max_shelf_days} days after posting. All values are assumptions, listed in ASSUMPTIONS.md.

**Scoring.** A need and a surplus can only be paired if their categories match, both quantities are above zero, and the surplus will not expire before it can be delivered (at least {sc.min_delivery_hours:g} hours remain). Each possible pair then receives a score from 0 to 100 that combines category fit (weight {sc.w_c:g}), distance (weight {sc.w_d:g}, falling to zero at {sc.d_max_km:g} km), urgency (weight {sc.w_u:g}) and, for perishable items, expiry (weight {sc.w_e:g}, rising as the remaining time falls below {sc.horizon_hours:g} hours). For non-perishable items the other three weights are rescaled to add up to 1.

**Matching methods.** We compared three methods on the same data: random (compatible pairs taken in a random order), greedy (the highest-scoring remaining pair first) and the Hungarian algorithm (the arrangement with the best overall result, computed with SciPy's linear_sum_assignment). Matching ran once every {s.batch_hours:g} hours for {s.run_days} simulated days. Each need and surplus was used in at most one match, and a match delivered the smaller of the two quantities after a travel time of {s.minutes_per_km:g} minutes per km.

**Metrics.** Fulfilment rate is the share of all needed units that were delivered. Total distance is the sum of the distances of delivered matches. Expired units are surplus units that were never matched and expired, or that arrived after expiry. Every comparison uses the same random seeds for each method, and we compare methods seed by seed as well as by their averages.
"""


def results_section() -> str:
    parts = ["## Results\n"]

    exp = load("experiment.csv")
    if exp is None:
        parts.append("_Main experiment not available: run `python experiment.py` first._\n")
    else:
        runs = int(exp.groupby("method").size().min())
        rows = ["| Method | Fulfilment rate | Total distance (km) | Expired units |", "|---|---|---|---|"]
        for m in ORDER:
            d = exp[exp.method == m]
            rows.append(f"| {m} | {ms(d.fulfilment_rate, 2)} | {ms(d.total_distance_km, 1)} | {ms(d.items_expired, 1)} |")
        parts.append(f"**Main comparison.** Table 1 shows the mean ± standard deviation over {runs} runs per method.\n\n"
                     + "\n".join(rows) + f"\n\n*Table 1. {runs} runs per method (mean ± std).*\n")
        parts.append(compare(exp, "fulfilment_rate", "hungarian", "greedy", True, "fulfilled more need than")
                     + " " + compare(exp, "fulfilment_rate", "hungarian", "random", True, "fulfilled more need than")
                     + " " + compare(exp, "total_distance_km", "hungarian", "random", False,
                                     "travelled a shorter total distance than") + "\n")
        spread = exp.groupby("method").fulfilment_rate.std().max()
        gap = exp.groupby("method").fulfilment_rate.mean().agg(["max", "min"])
        if gap["max"] - gap["min"] < spread:
            parts.append("The difference in mean fulfilment between methods is smaller than the variation between "
                         "runs, so we cannot say that any method fulfils more need in this simulation.\n")

    per = load("perishability.csv")
    if per is None:
        parts.append("_Perishability experiment not available: run `python perishability.py` first._\n")
    else:
        runs = int(per.groupby(["method", "setting"]).size().min())
        rows = ["| Method | Expiry in scoring | Expired units | Fulfilment rate |", "|---|---|---|---|"]
        for m in ORDER:
            for setting, label in [("expiry_on", "on"), ("expiry_off", "off")]:
                d = per[(per.method == m) & (per.setting == setting)]
                rows.append(f"| {m} | {label} | {ms(d.items_expired, 1)} | {ms(d.fulfilment_rate, 2)} |")
        parts.append(f"**Expiry-aware scoring.** We repeated the experiment with the expiry weight set to zero "
                     f"(other weights rescaled), using {runs} seeds for every setting.\n\n" + "\n".join(rows)
                     + f"\n\n*Table 2. {runs} seeds per row (mean ± std).*\n")
        sentences = []
        for m in ("greedy", "hungarian"):
            on = per[(per.method == m) & (per.setting == "expiry_on")].set_index("seed")["items_expired"]
            off = per[(per.method == m) & (per.setting == "expiry_off")].set_index("seed")["items_expired"]
            diff = (off - on).dropna()
            se = diff.std() / len(diff) ** 0.5
            better, worse = int((diff > 0).sum()), int((diff < 0).sum())
            strength = "a clear" 
            if diff.mean() > 2 * se and better > worse:
                strength= "a clear beneficial" 
            elif diff.mean() < -2 * se and worse > better:
                strength="a clear harmful" 
            else: 
                strength= "an uncertain"
            sentences.append(f"For {m}, turning expiry off left {diff.mean():+.1f} units more expired per seed "
                             f"(standard error {se:.1f}; expiry-aware scoring was better in {better} of "
                             f"{len(diff)} seeds and worse in {worse}), which is {strength} effect.")
        parts.append(" ".join(sentences) + " The random method ignores scores, so its result does not change. "
                     "The standard deviations in Table 2 are large because the number of expired units varies "
                     "a lot between seeds; comparing the same seeds is what shows the effect.\n")

    sen = load("sensitivity.csv")
    if sen is None:
        parts.append("_Sensitivity analysis not available: run `python sensitivity.py` first._\n")
    else:
        f = sen.groupby(["d_max_km", "horizon_hours"]).fulfilment_rate.mean()
        e = sen.groupby(["d_max_km", "horizon_hours"]).items_expired.mean()
        fs = sen.groupby(["d_max_km", "horizon_hours"]).fulfilment_rate.std().mean()
        es = sen.groupby(["d_max_km", "horizon_hours"]).items_expired.std().mean()
        small = (f.max() - f.min() < fs) and (e.max() - e.min() < es)
        parts.append(f"**Sensitivity.** For the Hungarian method we varied the distance limit (D_max) over "
                     f"{', '.join(str(v) for v in sorted(sen.d_max_km.unique()))} km and the expiry horizon (H) over "
                     f"{', '.join(str(v) for v in sorted(sen.horizon_hours.unique()))} hours. Mean fulfilment ranged "
                     f"from {f.min():.3f} to {f.max():.3f} and mean expired units from {e.min():.1f} to {e.max():.1f}. "
                     + ("These differences are smaller than the variation between runs, so the results do not depend "
                        "strongly on these two parameters in this simulation.\n" if small else
                        "At least one of these differences is larger than the variation between runs, so these "
                        "parameters matter here; more seeds are needed to confirm this.\n"))

    parts.append("""**Limitations.** All data are simulated and every parameter is an assumption rather than a measurement. Matching is one-to-one, so a large surplus matched with a small need wastes the remainder. Distances are straight lines, not road distances, and needs never expire. The results therefore show how the methods compare under these assumptions, not how much food a real deployment would save.
""")
    return "\n".join(parts)


def build_report() -> str:
    header = (f"# Method and Results (draft)\n\n*Generated on {date.today().isoformat()} from the files in "
              f"sim/results. Every number comes from those files. Edit the wording and check it before submitting.*\n\n")
    return header + method_section() + "\n" + results_section()


def main():
    text = build_report()
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(text, encoding="utf-8")
    print(f"Saved {OUT_FILE} ({len(text.split())} words)")


if __name__ == "__main__":
    main()
