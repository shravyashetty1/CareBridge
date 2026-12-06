// supabase/functions/run-matching/scoring.ts
// CareBridge scoring v2 (item-aware): a line-by-line TypeScript copy of
// Shalini's sim/scoring.py. It must give the same score as the Python version
// for every case in sim/scoring_test_vectors_v2.json (checked by scoring.check.ts).
//
// What v2 adds to v1:
//   * Need and Surplus carry the typed item name and the unit.
//   * Different units -> filtered out (kg is never matched with packets).
//   * Category fit has three levels: same item 1.0, substitute 0.5, same parent only 0.25.
//
// The word lists live in item_words.json: an exact copy of sim/item_words.json
// (a deployed function can't read the sim folder). scoring.check.ts fails if
// the two copies ever differ.
//
// A (need, surplus) pair is first FILTERED by hard rules, then SCORED 0-100.
// Every number you might want to tune lives in ScoringParams, not in the code.
// No database, no network: safe to import anywhere.

import words from './item_words.json' with { type: 'json' }

export type Urgency = 'low' | 'medium' | 'urgent'

// Allowed urgency words and their values (factor U)
export const URGENCY_VALUES: Record<Urgency, number> = { low: 0.3, medium: 0.6, urgent: 1.0 }

export interface ScoringParams {
  w_c: number // weight: category fit
  w_d: number // weight: distance
  w_u: number // weight: urgency
  w_e: number // weight: expiry (perishables only)
  d_max_km: number // distance at which D becomes 0
  horizon_hours: number // expiry horizon (7 days)
  min_delivery_hours: number // surplus expiring sooner than this is never suggested
  same_parent_fit: number // C when only the parent category matches
  substitute_fit: number // C for the same subcategory but a different item
}

// Same defaults as sim/scoring.py (ScoringParams)
export const DEFAULT_PARAMS: ScoringParams = {
  w_c: 0.4,
  w_d: 0.2,
  w_u: 0.2,
  w_e: 0.2,
  d_max_km: 25,
  horizon_hours: 168,
  min_delivery_hours: 4,
  same_parent_fit: 0.25,
  substitute_fit: 0.5,
}

export interface Need {
  category: string // parent category, e.g. "food"
  subcategory: string // e.g. "rice"
  quantity: number
  urgency: string // "low" | "medium" | "urgent"
  item?: string // the typed name, e.g. "Wheat flour" (empty = not known)
  unit?: string // e.g. "kg"
}

export interface Surplus {
  category: string
  subcategory: string
  quantity: number
  expires_at: Date | null // null means non-perishable
  item?: string
  unit?: string
}

// ---- word lists (shared with the simulation) ------------------------------
const STOP_WORDS = new Set<string>(words.stop_words) // units, brands, describing words
const SYNONYMS: Record<string, string> = words.synonyms // word -> its standard word(s)

/**
 * Clean an item name into its words:
 * lowercase -> keep letter runs only (drops digits and punctuation) ->
 * drop stop words -> replace synonyms by their standard words.
 * 'Aashirvaad atta 5kg' -> ['wheat', 'flour']
 */
export function itemKey(name: string): string[] {
  const runs = name.toLowerCase().match(/[a-z]+/g) ?? []
  const cleaned: string[] = []
  for (const w of runs) {
    if (STOP_WORDS.has(w)) continue
    const std = Object.prototype.hasOwnProperty.call(SYNONYMS, w) ? SYNONYMS[w] : w
    cleaned.push(...std.split(/\s+/).filter(Boolean))
  }
  return cleaned
}

/**
 * True if the cleaned names share at least one word. If a name cleans down to
 * nothing, compare the raw names instead (two blank names count as the same).
 */
export function sameItem(a: string, b: string): boolean {
  const ka = new Set(itemKey(a))
  const kb = new Set(itemKey(b))
  if (ka.size === 0 || kb.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase()
  for (const w of ka) if (kb.has(w)) return true
  return false
}

/** Factor C. Returns null if the categories are incompatible. */
export function categoryFit(need: Need, surplus: Surplus, params: ScoringParams): number | null {
  if (need.category !== surplus.category) return null
  if (need.subcategory === surplus.subcategory) {
    if (sameItem(need.item ?? '', surplus.item ?? '')) return 1.0 // same item
    return params.substitute_fit // substitute: same subcategory, other item
  }
  return params.same_parent_fit // same parent only
}

/** Factor D: 1.0 at 0 km, falling to 0 at d_max_km (never below 0). */
export function distanceFactor(distanceKm: number, params: ScoringParams): number {
  return Math.max(0, 1 - distanceKm / params.d_max_km)
}

/** Factor U. Throws on an unknown word so typos are caught. */
export function urgencyFactor(urgency: string): number {
  const v = URGENCY_VALUES[urgency as Urgency]
  if (v === undefined) throw new Error(`Unknown urgency: ${urgency}`)
  return v
}

/** Factor E: 1.0 when about to expire, 0 when 'horizon' hours or more remain. */
export function expiryFactor(hoursLeft: number, params: ScoringParams): number {
  return 1 - Math.min(hoursLeft / params.horizon_hours, 1)
}

/** Return a score from 0 to 100, or null if the pair is filtered out. */
export function score(
  need: Need,
  surplus: Surplus,
  distanceKm: number,
  now: Date,
  params: ScoringParams = DEFAULT_PARAMS,
): number | null {
  // ---- Step 1: hard filters ---------------------------------------------
  if (need.quantity <= 0 || surplus.quantity <= 0) return null

  if ((need.unit ?? '') !== (surplus.unit ?? '')) return null // v2: kg is never matched with packets

  const c = categoryFit(need, surplus, params)
  if (c === null) return null

  let hoursLeft: number | null = null
  if (surplus.expires_at !== null) {
    hoursLeft = (surplus.expires_at.getTime() - now.getTime()) / 3_600_000
    if (hoursLeft < params.min_delivery_hours) return null // would expire before delivery
  }

  // ---- Step 2: the factors ----------------------------------------------
  const d = distanceFactor(distanceKm, params)
  const u = urgencyFactor(need.urgency)

  // ---- Step 3: combine with weights -------------------------------------
  let raw: number
  if (hoursLeft === null) {
    // Non-perishable: drop E and rescale the other weights to sum to 1
    const totalW = params.w_c + params.w_d + params.w_u
    raw = (params.w_c * c + params.w_d * d + params.w_u * u) / totalW
  } else {
    const e = expiryFactor(hoursLeft, params)
    raw = params.w_c * c + params.w_d * d + params.w_u * u + params.w_e * e
  }
  return 100 * raw
}

/** Straight-line distance in km between two points (haversine formula). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371 // Earth's radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}
