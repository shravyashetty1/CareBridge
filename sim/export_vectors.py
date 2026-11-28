"""Writes scoring_test_vectors.json: test cases for the TypeScript version of scoring.py.
Run from the sim folder:  python export_vectors.py

Rules for whoever reads the file (Shravya):
  - every date is UTC text like 2026-11-06T12:00:00Z
  - "expires_at": null means a non-perishable item
  - "expected_score": null means the pair is filtered out (score() returns None)
"""
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from scoring import Need, ScoringParams, Surplus, score

OUT_FILE = Path(__file__).parent / "scoring_test_vectors.json"
NOW = datetime(2026, 11, 6, 12, 0, 0, tzinfo=timezone.utc)
PARAMS = ScoringParams()
TOLERANCE = 1e-6

# name, what it covers, need (category, subcategory, quantity, urgency),
# surplus (category, subcategory, quantity), hours until expiry (None = no expiry), distance_km
CASES = [
    ("same_subcategory", ["same_subcategory"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 48, 5),
    ("same_parent_only", ["same_parent"],
     ("food", "rice_grains", 10, "medium"), ("food", "dairy", 10), 48, 5),
    ("near_pair", ["near"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 48, 2),
    ("far_pair", ["far"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 48, 20),
    ("urgency_low", ["urgency_low"],
     ("food", "rice_grains", 10, "low"), ("food", "rice_grains", 10), 48, 5),
    ("urgency_medium", ["urgency_medium"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 48, 5),
    ("urgency_urgent", ["urgency_urgent"],
     ("food", "rice_grains", 10, "urgent"), ("food", "rice_grains", 10), 48, 5),
    ("expires_tomorrow", ["perishable_soon"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 24, 5),
    ("expires_in_30_days", ["perishable_later"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 720, 5),
    ("already_expired", ["expired", "filtered"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), -3, 5),
    ("expires_before_delivery", ["filtered"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 2, 5),
    ("exactly_minimum_delivery_time", ["boundary"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 4, 5),
    ("exactly_expiry_horizon", ["boundary"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 168, 5),
    ("beyond_expiry_horizon", ["perishable_later"],
     ("food", "rice_grains", 10, "medium"), ("food", "rice_grains", 10), 400, 5),
    ("non_perishable_same_subcategory", ["non_perishable"],
     ("clothes", "blanket", 4, "medium"), ("clothes", "blanket", 4), None, 5),
    ("non_perishable_same_parent", ["non_perishable", "same_parent"],
     ("clothes", "blanket", 4, "urgent"), ("clothes", "jacket", 4), None, 5),
    ("perfect_match", ["non_perishable"],
     ("mobility_aids", "mobility_aids", 1, "urgent"), ("mobility_aids", "mobility_aids", 1), None, 0),
    ("wrong_category", ["wrong_category", "filtered"],
     ("food", "rice_grains", 10, "urgent"), ("clothes", "blanket", 10), None, 3),
    ("zero_surplus_quantity", ["filtered"],
     ("food", "rice_grains", 10, "urgent"), ("food", "rice_grains", 0), 48, 3),
    ("zero_need_quantity", ["filtered"],
     ("food", "rice_grains", 0, "urgent"), ("food", "rice_grains", 10), 48, 3),
    ("exactly_distance_limit", ["boundary", "far"],
     ("hygiene", "hygiene", 5, "medium"), ("hygiene", "hygiene", 5), None, 25),
    ("beyond_distance_limit", ["far"],
     ("hygiene", "hygiene", 5, "medium"), ("hygiene", "hygiene", 5), None, 40),
]

REQUIRED_COVERAGE = {"same_subcategory", "same_parent", "near", "far", "urgency_low", "urgency_medium",
                     "urgency_urgent", "perishable_soon", "perishable_later", "expired",
                     "non_perishable", "wrong_category"}


def iso(when):
    """UTC date as text with a Z at the end, easy for JavaScript to read."""
    return None if when is None else when.isoformat().replace("+00:00", "Z")


def score_from_case(case: dict):
    """Rebuild the objects from the plain JSON dictionary and score them (a round-trip check)."""
    now = datetime.fromisoformat(case["now"].replace("Z", "+00:00"))
    expires = case["surplus"]["expires_at"]
    expires = None if expires is None else datetime.fromisoformat(expires.replace("Z", "+00:00"))
    need = Need(**case["need"])
    surplus = Surplus(case["surplus"]["category"], case["surplus"]["subcategory"],
                      case["surplus"]["quantity"], expires)
    return score(need, surplus, case["distance_km"], now, PARAMS)


def build_vectors() -> dict:
    cases = []
    for name, covers, n, s, hours, km in CASES:
        expires = None if hours is None else NOW + timedelta(hours=hours)
        result = score(Need(*n), Surplus(s[0], s[1], s[2], expires), km, NOW, PARAMS)
        cases.append({
            "name": name,
            "covers": covers,
            "now": iso(NOW),
            "need": {"category": n[0], "subcategory": n[1], "quantity": n[2], "urgency": n[3]},
            "surplus": {"category": s[0], "subcategory": s[1], "quantity": s[2], "expires_at": iso(expires)},
            "distance_km": km,
            "expected_score": None if result is None else round(result, 8),
        })
    return {
        "notes": "Dates are UTC (Z). expires_at null = non-perishable. expected_score null = pair filtered out.",
        "params": {"w_c": PARAMS.w_c, "w_d": PARAMS.w_d, "w_u": PARAMS.w_u, "w_e": PARAMS.w_e,
                   "d_max_km": PARAMS.d_max_km, "horizon_hours": PARAMS.horizon_hours,
                   "min_delivery_hours": PARAMS.min_delivery_hours, "same_parent_fit": PARAMS.same_parent_fit},
        "tolerance": TOLERANCE,
        "cases": cases,
    }


def write_vectors(path: Path = OUT_FILE) -> int:
    data = build_vectors()
    Path(path).write_text(json.dumps(data, indent=2), encoding="utf-8")
    return len(data["cases"])


if __name__ == "__main__":
    print(f"Wrote {write_vectors()} cases to {OUT_FILE}")
