## Version 2 (5 Dec 2026): item-aware matching

Why: testing showed v1 compared categories only, so it offered rice for a wheat need and kg for packets.

Three levels for a pair of posts:
| Level | Rule | Category fit C |
| --- | --- | --- |
| Same item | same subcategory and the cleaned item names share a word | 1.0 |
| Substitute | same subcategory, different item | 0.5 (substitute_fit) |
| Same parent only | same parent category, different subcategory | 0.25 (same_parent_fit) |
| Never | different parent category, different units, quantity 0 or less, expiring in under 4 hours | filtered (null) |

New inputs: item (the typed name) and unit on both Need and Surplus.
Item names: lowercase, keep letter runs only (digits and punctuation vanish), drop stop words, apply synonyms; the word lists are in sim/item_words.json, which the engine copies.
If a name cleans down to nothing, the raw names are compared instead.
Parameters changed: same_parent_fit 0.5 -> 0.25; new substitute_fit = 0.5. min_delivery_hours = 4.0 (approved 4 Dec).
Test cases: sim/scoring_test_vectors_v2.json (21 cases, UTC times, includes boundary cases at exactly 4 h and 168 h).
Known limit: "share one word" means "wheat flour" and "rice flour" count as the same item.


## Scoring function v1 (owner: Shalini)

score = 100 * (w_c*C + w_d*D + w_u*U + w_e*E)

Filters (return None): categories differ | quantity <= 0 | surplus has hours_left < min_delivery_hours.

| Factor | Rule |
|---|---|
| C | 1.0 same subcategory, same_parent_fit (0.5) same parent category |
| D | max(0, 1 - distance_km / d_max_km) |
| U | low 0.3, medium 0.6, urgent 1.0 |
| E | 1 - min(hours_left / horizon_hours, 1), perishables only |

Non-perishable: drop E, divide w_c, w_d, w_u by (w_c + w_d + w_u).

Parameters (defaults): w_c=0.4, w_d=0.2, w_u=0.2, w_e=0.2, d_max_km=25,
horizon_hours=168, min_delivery_hours=4 (confirmed by the team on 4 Dec),
same_parent_fit=0.5.

Test vectors: sim/scoring_test_vectors.json. Tolerance 1e-6. Any other
implementation (TypeScript, week 4) must match every case.
