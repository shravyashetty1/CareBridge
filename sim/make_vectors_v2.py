"""Writes scoring_test_vectors_v2.json: shared test cases for the TypeScript engine.
Run from the sim folder:  python make_vectors_v2.py

Every case now has an item name and a unit on both sides. Times are UTC.
"""
import json
from datetime import datetime, timedelta, timezone

from scoring import Need, ScoringParams, Surplus, score

NOW = datetime(2026, 11, 6, 12, 0, 0, tzinfo=timezone.utc)
P = ScoringParams()

# need  = (category, subcategory, quantity, urgency, item, unit)
# surplus = (category, subcategory, quantity, item, unit)
# then: hours until the surplus expires (None = no expiry), distance_km
CASES = [
    # ---- the 12 v1 cases, with item and unit added (same on both sides) ----
    ("perishable_urgent_exact_10km", ("food", "rice", 10, "urgent", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 24, 10),
    ("perishable_expires_in_30_days", ("food", "rice", 10, "medium", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 720, 5),
    ("perishable_expires_tomorrow", ("food", "rice", 10, "medium", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 24, 5),
    ("non_perishable_same_parent", ("clothes", "blanket", 4, "urgent", "blanket", "pieces"), ("clothes", "jacket", 4, "jacket", "pieces"), None, 5),
    ("non_perishable_perfect", ("mobility_aids", "wheelchair", 1, "urgent", "wheelchair", "pieces"), ("mobility_aids", "wheelchair", 1, "wheelchair", "pieces"), None, 0),
    ("close_pair", ("food", "rice", 10, "low", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 48, 2),
    ("far_pair", ("food", "rice", 10, "low", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 48, 20),
    ("distance_beyond_d_max", ("hygiene", "soap", 5, "medium", "soap", "pieces"), ("hygiene", "soap", 5, "soap", "pieces"), None, 40),
    ("wrong_category_filtered", ("food", "rice", 10, "urgent", "rice", "kg"), ("clothes", "jacket", 10, "jacket", "kg"), None, 3),
    ("already_expired_filtered", ("food", "rice", 10, "urgent", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), -3, 3),
    ("expires_before_delivery_filtered", ("food", "rice", 10, "urgent", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 2, 3),
    ("zero_quantity_filtered", ("food", "rice", 10, "urgent", "rice", "kg"), ("food", "rice", 0, "rice", "kg"), 48, 3),
    # ---- boundary cases (exactly 4 hours and exactly 168 hours before expiry) ----
    ("expires_exactly_at_min_delivery", ("food", "rice", 10, "medium", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 4, 5),
    ("expires_exactly_at_horizon", ("food", "rice", 10, "medium", "rice", "kg"), ("food", "rice", 10, "rice", "kg"), 168, 5),
    # ---- new in v2 ----
    ("synonym_same_item", ("food", "rice_grains", 10, "medium", "wheat flour", "kg"), ("food", "rice_grains", 6, "Aashirvaad atta 5kg", "kg"), None, 5),
    ("substitute_same_subcategory", ("food", "rice_grains", 10, "medium", "wheat flour", "kg"), ("food", "rice_grains", 8, "rice", "kg"), None, 5),
    ("different_units_filtered", ("food", "rice_grains", 10, "medium", "wheat flour", "kg"), ("food", "rice_grains", 5, "packed biscuits", "packets"), None, 5),
    ("same_parent_different_sub", ("food", "rice_grains", 10, "medium", "rice", "kg"), ("food", "fruit_veg", 10, "apples", "kg"), None, 5),
    ("shared_main_word", ("hygiene", "hygiene", 10, "medium", "soap bars", "pieces"), ("hygiene", "hygiene", 10, "bath soap", "pieces"), None, 5),
    ("stop_words_only_differ", ("food", "rice_grains", 10, "medium", "rice 5 kg bag", "kg"), ("food", "rice_grains", 10, "rice", "kg"), None, 5),
    ("packed_biscuits_vs_packed_rice", ("food", "food", 10, "medium", "packed biscuits", "packets"), ("food", "food", 10, "packed rice", "packets"), None, 5),
]

vectors = []
for name, n, s, hours, km in CASES:
    need = Need(n[0], n[1], n[2], n[3], n[4], n[5])
    expires = None if hours is None else NOW + timedelta(hours=hours)
    surplus = Surplus(s[0], s[1], s[2], expires, s[3], s[4])
    result = score(need, surplus, km, NOW, P)
    vectors.append({
        "name": name,
        "now": NOW.isoformat(),
        "need": {"category": n[0], "subcategory": n[1], "quantity": n[2], "urgency": n[3],
                 "item": n[4], "unit": n[5]},
        "surplus": {"category": s[0], "subcategory": s[1], "quantity": s[2],
                    "expires_at": None if expires is None else expires.isoformat(),
                    "item": s[3], "unit": s[4]},
        "distance_km": km,
        "expected_score": None if result is None else round(result, 6),
    })

out = {
    "params": {"w_c": P.w_c, "w_d": P.w_d, "w_u": P.w_u, "w_e": P.w_e,
               "d_max_km": P.d_max_km, "horizon_hours": P.horizon_hours,
               "min_delivery_hours": P.min_delivery_hours,
               "same_parent_fit": P.same_parent_fit, "substitute_fit": P.substitute_fit},
    "tolerance": 1e-6,
    "cases": vectors,
}
with open("scoring_test_vectors_v2.json", "w") as f:
    json.dump(out, f, indent=2)
print(f"Wrote {len(vectors)} cases to scoring_test_vectors_v2.json")
