# Expected live matches

Written on 3 Dec, before the first engine run. Rough scores come from sim/scoring.py on the seed data, with subcategory = the post's category, as the engine will do. The "should go to" column is my judgement.

| Surplus (home) | Should go to (home) | Why | Rough score |
| --- | --- | --- | --- |
| Soap bars, 34 packs (Golden Age Home) | Soap bars need, 20 packs, urgent (Hope Children's Home) | same item, urgent need, 11.8 km | about 88 |
| Walking sticks, 16 pieces (Peaceful Years Home) | Walking sticks need, 37 pieces (Evergreen Elders Home) | same item, nearest home, 3.7 km | about 86 |
| Packed biscuits, 27 packs, expires 12 Dec (Sunrise Children's Home) | Packed biscuits need, 20 packs, urgent (Evergreen Elders Home) | same item, perishable, 15 km | about 68 |
| Winter blankets, 29 pieces (Golden Age Home) | Cotton bedsheets need, 3 pieces, urgent (Kindness Children's Home) | closest in purpose (bedding); the school uniforms need is nearer but a weaker fit | about 85 (school uniforms would score about 86, so the engine may prefer them) |
| Cooked meals, 6 meals, expires 17 Dec (Golden Age Home) | no good match expected | no home needs cooked food; the only food need is biscuits | none, or about 65 if the engine suggests biscuits |

## Surprises to look for

- The soap need at Hope Children's Home may be given to Sanitary pads (about 92) instead of Soap bars (about 88), because the engine compares categories, not item names.
- Wheelchairs and both Wheat flour posts have no same-item need, so any suggestion for them is category-only.
- Expiry has little effect on the seed: the expiry dates are more than 7 days away, so the expiry boost is zero.