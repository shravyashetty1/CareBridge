


"""Runs all three methods on the same small hand-made list and prints the pairs.
Run from the sim folder:  python run_matching_demo.py"""
from datetime import datetime, timedelta

from matching import (NeedItem, SurplusItem, greedy_match, hungarian_match,
                      random_match, total_score)
from scoring import Need, Surplus

NOW = datetime(2026, 11, 26, 12, 0, 0)
hours = lambda h: NOW + timedelta(hours=h)

# 3 needs (id, lat, lng, Need) and 3 surpluses, all near one made-up city centre
needs = [
    NeedItem("need-1", 12.97, 77.59, Need("food", "rice_grains", 20, "urgent")),
    NeedItem("need-2", 12.99, 77.62, Need("food", "rice_grains", 10, "low")),
    NeedItem("need-3", 12.95, 77.57, Need("clothes", "blanket", 5, "medium")),
]
surpluses = [
    Surplus("food", "rice_grains", 15, hours(48)),
    Surplus("food", "fruit_veg", 8, hours(24)),
    Surplus("clothes", "blanket", 6, None),
]
surplus_items = [
    SurplusItem("surplus-A", 12.98, 77.60, surpluses[0]),
    SurplusItem("surplus-B", 12.96, 77.58, surpluses[1]),
    SurplusItem("surplus-C", 12.94, 77.56, surpluses[2]),
]

for name, pairs in [
    ("Random (seed 1)", random_match(needs, surplus_items, NOW, seed=1)),
    ("Greedy", greedy_match(needs, surplus_items, NOW)),
    ("Hungarian", hungarian_match(needs, surplus_items, NOW)),
]:
    print(f"{name}: total {total_score(pairs):.1f}")
    for need_id, surplus_id, sc in pairs:
        print(f"   {need_id} <- {surplus_id}   score {sc:.1f}")
Displaying DOC-20261127-WA0002.py.