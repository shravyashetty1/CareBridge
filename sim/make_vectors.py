"""Writes scoring_test_vectors.json: shared test cases for Shravya's TypeScript
version. Run from the sim folder:  python make_vectors.py"""
import json
from datetime import datetime, timedelta

from scoring import Need, ScoringParams, Surplus, score

NOW = datetime(2026, 11, 6, 12, 0, 0)
P = ScoringParams()

# (name, need fields, surplus fields, hours until expiry or None, distance_km)
CASES = [
    ("perishable_urgent_exact_10km", ("food", "rice", 10, "urgent"), ("food", "rice", 10), 24, 10),
    ("perishable_expires_in_30_days", ("food", "rice", 10, "medium"), ("food", "rice", 10), 720, 5),
    ("perishable_expires_tomorrow", ("food", "rice", 10, "medium"), ("food", "rice", 10), 24, 5),
    ("non_perishable_same_parent", ("clothes", "blanket", 4, "urgent"), ("clothes", "jacket", 4), None, 5),
    ("non_perishable_perfect", ("mobility_aids", "wheelchair", 1, "urgent"), ("mobility_aids", "wheelchair", 1), None, 0),
    ("close_pair", ("food", "rice", 10, "low"), ("food", "rice", 10), 48, 2),
    ("far_pair", ("food", "rice", 10, "low"), ("food", "rice", 10), 48, 20),
    ("distance_beyond_d_max", ("hygiene", "soap", 5, "medium"), ("hygiene", "soap", 5), None, 40),
    ("wrong_category_filtered", ("food", "rice", 10, "urgent"), ("clothes", "jacket", 10), None, 3),
    ("already_expired_filtered", ("food", "rice", 10, "urgent"), ("food", "rice", 10), -3, 3),
    ("expires_before_delivery_filtered", ("food", "rice", 10, "urgent"), ("food", "rice", 10), 2, 3),
    ("zero_quantity_filtered", ("food", "rice", 10, "urgent"), ("food", "rice", 0), 48, 3),
]

vectors = []
for name, n, s, hours, km in CASES:
    need = Need(*n)
    expires = None if hours is None else NOW + timedelta(hours=hours)
    surplus = Surplus(s[0], s[1], s[2], expires)
    result = score(need, surplus, km, NOW, P)
    vectors.append({
        "name": name,
        "now": NOW.isoformat(),
        "need": {"category": n[0], "subcategory": n[1], "quantity": n[2], "urgency": n[3]},
        "surplus": {"category": s[0], "subcategory": s[1], "quantity": s[2],
                    "expires_at": None if expires is None else expires.isoformat()},
        "distance_km": km,
        "expected_score": None if result is None else round(result, 6),
    })

out = {
    "params": {"w_c": P.w_c, "w_d": P.w_d, "w_u": P.w_u, "w_e": P.w_e,
               "d_max_km": P.d_max_km, "horizon_hours": P.horizon_hours,
               "min_delivery_hours": P.min_delivery_hours,
               "same_parent_fit": P.same_parent_fit},
    "tolerance": 1e-6,
    "cases": vectors,
}
with open("scoring_test_vectors.json", "w") as f:
    json.dump(out, f, indent=2)
print(f"Wrote {len(vectors)} cases to scoring_test_vectors.json")
