# Method and Results (draft)

*Generated on 2026-11-29 from the files in sim/results. Every number comes from those files. Edit the wording and check it before submitting.*

## Method

**Simulated data.** We simulated 12 care homes placed at random within 15 km of a city centre. Each home posted about 3 items per week for 4 weeks, giving 144 posts in total; 50% were needs and the rest surplus. Categories follow the project database (food with four subcategories, clothes, toys and books, school supplies, medical supplies, hygiene and mobility aids). Toys and school supplies were posted only by orphanages and mobility aids only by old-age homes. Food and medical surplus was perishable and expired 1 to 14 days after posting. All values are assumptions, listed in ASSUMPTIONS.md.

**Scoring.** A need and a surplus can only be paired if their categories match, both quantities are above zero, and the surplus will not expire before it can be delivered (at least 4 hours remain). Each possible pair then receives a score from 0 to 100 that combines category fit (weight 0.4), distance (weight 0.2, falling to zero at 25 km), urgency (weight 0.2) and, for perishable items, expiry (weight 0.2, rising as the remaining time falls below 168 hours). For non-perishable items the other three weights are rescaled to add up to 1.

**Matching methods.** We compared three methods on the same data: random (compatible pairs taken in a random order), greedy (the highest-scoring remaining pair first) and the Hungarian algorithm (the arrangement with the best overall result, computed with SciPy's linear_sum_assignment). Matching ran once every 24 hours for 42 simulated days. Each need and surplus was used in at most one match, and a match delivered the smaller of the two quantities after a travel time of 4 minutes per km.

**Metrics.** Fulfilment rate is the share of all needed units that were delivered. Total distance is the sum of the distances of delivered matches. Expired units are surplus units that were never matched and expired, or that arrived after expiry. Every comparison uses the same random seeds for each method, and we compare methods seed by seed as well as by their averages.

## Results

**Main comparison.** Table 1 shows the mean ± standard deviation over 20 runs per method.

| Method | Fulfilment rate | Total distance (km) | Expired units |
|---|---|---|---|
| random | 0.58 ± 0.07 | 788.7 ± 103.7 | 136.0 ± 118.5 |
| greedy | 0.59 ± 0.06 | 686.4 ± 104.6 | 113.8 ± 101.7 |
| hungarian | 0.59 ± 0.07 | 681.9 ± 100.1 | 112.0 ± 100.4 |

*Table 1. 20 runs per method (mean ± std).*

Hungarian fulfilled more need than greedy in 9 of 20 seeds and the reverse in 9 (2 tied; mean difference +0.00), which is no tendency either way. Hungarian fulfilled more need than random in 13 of 20 seeds and the reverse in 7 (0 tied; mean difference +0.01), which is a slight tendency. Hungarian travelled a shorter total distance than random in 18 of 20 seeds and the reverse in 2 (0 tied; mean difference -106.78), which is a consistent pattern.

The difference in mean fulfilment between methods is smaller than the variation between runs, so we cannot say that any method fulfils more need in this simulation.

**Expiry-aware scoring.** We repeated the experiment with the expiry weight set to zero (other weights rescaled), using 30 seeds for every setting.

| Method | Expiry in scoring | Expired units | Fulfilment rate |
|---|---|---|---|
| random | on | 164.6 ± 135.0 | 0.57 ± 0.07 |
| random | off | 164.6 ± 135.0 | 0.57 ± 0.07 |
| greedy | on | 145.6 ± 134.6 | 0.58 ± 0.07 |
| greedy | off | 162.8 ± 130.9 | 0.58 ± 0.06 |
| hungarian | on | 144.1 ± 134.4 | 0.58 ± 0.07 |
| hungarian | off | 164.8 ± 132.2 | 0.57 ± 0.06 |

*Table 2. 30 seeds per row (mean ± std).*

For greedy, turning expiry off left +17.2 units more expired per seed (standard error 5.4; expiry-aware scoring was better in 18 of 30 seeds and worse in 4), which is a clear beneficial effect. For hungarian, turning expiry off left +20.7 units more expired per seed (standard error 5.5; expiry-aware scoring was better in 19 of 30 seeds and worse in 4), which is a clear beneficial effect. The random method ignores scores, so its result does not change. The standard deviations in Table 2 are large because the number of expired units varies a lot between seeds; comparing the same seeds is what shows the effect.

**Sensitivity.** For the Hungarian method we varied the distance limit (D_max) over 10, 25, 50 km and the expiry horizon (H) over 72, 168, 336 hours. Mean fulfilment ranged from 0.588 to 0.595 and mean expired units from 112.0 to 118.5. These differences are smaller than the variation between runs, so the results do not depend strongly on these two parameters in this simulation.

**Limitations.** All data are simulated and every parameter is an assumption rather than a measurement. Matching is one-to-one, so a large surplus matched with a small need wastes the remainder. Distances are straight lines, not road distances, and needs never expire. The results therefore show how the methods compare under these assumptions, not how much food a real deployment would save.
