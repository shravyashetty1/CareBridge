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
horizon_hours=168, min_delivery_hours=4 (ASSUMPTION, to be approved Thursday),
same_parent_fit=0.5.

Test vectors: sim/scoring_test_vectors.json. Tolerance 1e-6. Any other
implementation (TypeScript, week 4) must match every case.
