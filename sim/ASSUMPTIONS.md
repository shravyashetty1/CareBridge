# Simulation assumptions (sim/)
Judges will ask where every number came from. Fill in the last column from your visit
notes: write **Observed** (you measured or saw it at the orphanage) or **Assumed** (you guessed).
Everything below starts as **Assumed**. Change a row only when you have a real observation.
## Data generator (`generate.py`, `GenParams`)
| Parameter | Value | Why | Observed or assumed? |
|---|---|---|---|
| Number of care homes | 12 | Small city area | Assumed |
| Area radius | 15 km | One city | Assumed |
| City centre | 12.9716, 77.5946 | Placeholder, replace with our city | Assumed |
| Weeks of posts | 4 | Runbook | Assumed |
| Posts per home per week | 3 | Guess | Assumed |
| Share of posts that are needs | 50% | Guess | Assumed |
| Share of homes that are orphanages | 50% | Guess | Assumed |
| Urgency mix (low / medium / urgent) | 40% / 40% / 20% | Guess | Assumed |
| Quantity per post | 5 to 50 units | Guess | Assumed |
| Perishable surplus shelf life | 1 to 14 days after posting | Runbook | Assumed |
| Perishable categories | rice_grains, cooked_food, fruit_veg, dairy, medical_supplies | Runbook | Assumed |
| Toys and school supplies | orphanages only | Matches database rule | Assumed |
| Mobility aids | old-age homes only | Matches database rule | Assumed |
| Food share of all posts | about 40% (4 of 10 catalogue entries) | Guess | Assumed |
## Matching simulation (`metrics.py`, `SimParams`)
| Parameter | Value | Why | Observed or assumed? |
|---|---|---|---|
| Matching runs | once a day (24 h batches) | Simple | Assumed |
| Days simulated | 42 (4 weeks of posts, 2 weeks to clear the backlog) | So late surplus can still expire | Assumed |
| Travel time | 4 minutes per km | Runbook default | Assumed |
| Distance | straight line (haversine), not road distance | Simple | Assumed |
| One match per item | a need and a surplus are used up by one match | Matching code is one-to-one | Assumed |
| Matched quantity | the smaller of need and surplus; any leftover is lost | Simple | Assumed |
| Needs never expire | a need stays open until matched | Needs have no expiry in the data | Assumed |
| Random method | new random order every batch, seeded | Reproducible | Assumed |
| Seeds | 1 to 20, the same for every method | Fair comparison | Assumed |
## Scoring (`scoring.py`, `ScoringParams`)
| Parameter | Value | Why | Observed or assumed? |
|---|---|---|---|
| Weights C / D / U / E | 0.4 / 0.2 / 0.2 / 0.2 | Runbook starting weights | Assumed |
| Distance limit D_max | 25 km | Runbook | Assumed |
| Expiry horizon H | 168 hours (7 days) | Runbook | Assumed |
| Minimum delivery time | 4 hours | Team to confirm | Assumed |
| Same parent category fit | 0.5 | Runbook | Assumed |
| Urgency values | low 0.3, medium 0.6, urgent 1.0 | Runbook | Assumed |
## Metrics
| Metric | Definition |
|---|---|
| fulfilment_rate | Matched quantity (smaller of need and surplus, only if delivered before expiry) divided by total need quantity |
| total_distance_km | Sum of distances of matched pairs that were delivered |
| items_expired | Units of perishable surplus that were never matched and expired, plus units matched but delivered after expiry |
## Known limits (say these before a judge does)
- All inputs are assumptions until we replace them with observations from the pilot home.
- Matching ignores partial quantities: a big surplus matched with a small need wastes the rest.
- Straight-line distance understates real road distance.

## Perishability experiment (perishability.py)

| Item | Value | Observed or assumed? |
|---|---|---|
| Expiry ON | normal weights: C 0.4, D 0.2, U 0.2, E 0.2 | Assumed |
| Expiry OFF | expiry weight 0, the other three rescaled to sum to 1: C 0.5, D 0.25, U 0.25 | Assumed |
| Seeds | 1 to 30, the same for every setting and method | Assumed |
| Hard filters | the filters (category, quantity, at least 4 hours left) stay ON in both settings; only the expiry weight changes | Assumed |
| Random method | ignores scores, so its result must not change between ON and OFF (used as a check) | n/a |
| How we compare | same seed, expired units with expiry OFF minus ON; standard error = std of the differences / square root of the number of seeds | n/a |

## Sensitivity analysis (sensitivity.py)

| Item | Value | Observed or assumed? |
|---|---|---|
| Method | hungarian only | Assumed |
| D_max values | 10, 25, 50 km | Assumed |
| Expiry horizon H values | 72, 168, 336 hours | Assumed |
| Seeds | 1 to 20 per setting | Assumed |

## Report draft (write_report.py)
Every number in docs/report/method_results.md is copied from the CSV files in sim/results. The wording around the numbers is generated from simple rules (for example "a consistent pattern" only if one method wins in at least 70% of seeds). Check and edit it before submitting.



## Perishability experiment (perishability.py)

| Item | Value | Observed or assumed? |
|---|---|---|
| Expiry ON | normal weights: C 0.4, D 0.2, U 0.2, E 0.2 | Assumed |
| Expiry OFF | expiry weight 0, the other three rescaled to sum to 1: C 0.5, D 0.25, U 0.25 | Assumed |
| Seeds | 1 to 30, the same for every setting and method | Assumed |
| Hard filters | the filters (category, quantity, at least 4 hours left) stay ON in both settings; only the expiry weight changes | Assumed |
| Random method | ignores scores, so its result must not change between ON and OFF (used as a check) | n/a |
| How we compare | same seed, expired units with expiry OFF minus ON; standard error = std of the differences / square root of the number of seeds | n/a |

## Sensitivity analysis (sensitivity.py)

| Item | Value | Observed or assumed? |
|---|---|---|
| Method | hungarian only | Assumed |
| D_max values | 10, 25, 50 km | Assumed |
| Expiry horizon H values | 72, 168, 336 hours | Assumed |
| Seeds | 1 to 20 per setting | Assumed |

## Report draft (write_report.py)
Every number in docs/report/method_results.md is copied from the CSV files in sim/results. The wording around the numbers is generated from simple rules (for example "a consistent pattern" only if one method wins in at least 70% of seeds). Check and edit it before submitting.

