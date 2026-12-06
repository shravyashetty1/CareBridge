// supabase/functions/run-matching/index.ts
// The CareBridge matching engine (greedy, scoring v2: item-aware).
//
// Called by the admin page's "Run matching" button:
//   supabase.functions.invoke('run-matching')
//
// Steps:
//   1. Make sure the caller is an admin (otherwise 403).
//   2. Read every open need and surplus of verified homes (matching_input).
//   3. Score every surplus x need pair from two different homes in the same
//      category family and the same unit, with Shalini's scoring v2 (scoring.ts).
//   4. Greedy: best score first, as long as both posts still have quantity left.
//   5. Save the chosen pairs as suggestions (save_matches), which skips pairs
//      that already exist.
//
// Keys: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are
// provided by Supabase to every Edge Function. Never write a key in this file.

import { createClient } from 'npm:@supabase/supabase-js@2'
import { DEFAULT_PARAMS, haversineKm, sameItem, score } from './scoring.ts'

// The browser calls this function from our site, so it must allow CORS.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// One row of matching_input() (migration 008)
interface InputRow {
  post_id: string
  institution_id: string
  kind: 'need' | 'surplus'
  category: string
  parent_category: string | null
  perishable: boolean
  item: string
  unit: string
  remaining: number | string
  urgency: string
  expires_at: string | null
  lat: number
  lng: number
}

interface Pair {
  surplus: InputRow
  need: InputRow
  distanceKm: number
  score: number
}

// The parent category: "food" for "rice", or the category itself when it has no parent.
const parentOf = (r: InputRow) => r.parent_category ?? r.category

// "2 days", "5 hours": how long until a surplus expires, in plain words.
function timeLeft(expiresAt: string, now: Date): string {
  const hours = (new Date(expiresAt).getTime() - now.getTime()) / 3_600_000
  if (hours < 36) {
    const h = Math.max(1, Math.round(hours))
    return `${h} hour${h === 1 ? '' : 's'}`
  }
  const d = Math.round(hours / 24)
  return `${d} days`
}

// One plain sentence explaining the suggestion, kept under the 300-character limit.
// A substitute (same kind, different item) says so first: "Rice instead of wheat flour: ..."
function reasonFor(p: Pair, now: Date): string {
  const what = p.surplus.item
  const expiry = p.surplus.expires_at ? `${what} expiring in ${timeLeft(p.surplus.expires_at, now)}` : `Spare ${what}`
  const main = `${expiry}; a home ${p.distanceKm.toFixed(1)} km away needs ${p.need.item} (${p.need.urgency})`
  const sentence = sameItem(p.need.item, p.surplus.item)
    ? main
    : `${p.surplus.item} instead of ${p.need.item.toLowerCase()}: ${main.charAt(0).toLowerCase()}${main.slice(1)}`
  return sentence.slice(0, 300)
}

Deno.serve(async (req: Request) => {
  // Browsers send an OPTIONS "preflight" request first.
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anonKey || !serviceKey) return json({ error: 'Server is missing its Supabase settings' }, 500)

    // ---- 1. Only admins ---------------------------------------------------
    // A client that acts as the caller, so is_admin() checks THEIR account.
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Please sign in' }, 401)

    const asCaller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    })
    const { data: isAdmin, error: adminError } = await asCaller.rpc('is_admin')
    if (adminError || isAdmin !== true) return json({ error: 'Only admins can run matching' }, 403)

    // ---- 2. Read open posts (service role: matching_input is not for users)
    const asService = createClient(url, serviceKey, { auth: { persistSession: false } })
    const { data: rows, error: inputError } = await asService.rpc('matching_input')
    if (inputError) return json({ error: `Could not read posts: ${inputError.message}` }, 500)

    const posts = (rows ?? []) as InputRow[]
    const surpluses = posts.filter((r) => r.kind === 'surplus' && Number(r.remaining) > 0)
    const needs = posts.filter((r) => r.kind === 'need' && Number(r.remaining) > 0)

    // ---- 3. Score every possible pair ------------------------------------
    const now = new Date()
    const pairs: Pair[] = []
    let considered = 0

    for (const s of surpluses) {
      for (const n of needs) {
        if (s.institution_id === n.institution_id) continue // a home never gives to itself
        if (parentOf(s) !== parentOf(n)) continue // different category family
        if (s.unit !== n.unit) continue // kg can't fill a need counted in packets
        considered++

        const distanceKm = haversineKm(s.lat, s.lng, n.lat, n.lng)
        const result = score(
          {
            category: parentOf(n),
            subcategory: n.category,
            quantity: Number(n.remaining),
            urgency: n.urgency,
            item: n.item,
            unit: n.unit,
          },
          {
            category: parentOf(s),
            subcategory: s.category,
            quantity: Number(s.remaining),
            expires_at: s.expires_at ? new Date(s.expires_at) : null,
            item: s.item,
            unit: s.unit,
          },
          distanceKm,
          now,
          DEFAULT_PARAMS,
        )
        if (result !== null) pairs.push({ surplus: s, need: n, distanceKm, score: result })
      }
    }

    // ---- 4. Greedy: best score first while both sides have quantity left -
    pairs.sort((a, b) => b.score - a.score)
    const surplusLeft = new Map(surpluses.map((s) => [s.post_id, Number(s.remaining)]))
    const needLeft = new Map(needs.map((n) => [n.post_id, Number(n.remaining)]))
    const chosen: Pair[] = []

    for (const p of pairs) {
      const sLeft = surplusLeft.get(p.surplus.post_id) ?? 0
      const nLeft = needLeft.get(p.need.post_id) ?? 0
      if (sLeft <= 0 || nLeft <= 0) continue
      const amount = Math.min(sLeft, nLeft)
      surplusLeft.set(p.surplus.post_id, sLeft - amount)
      needLeft.set(p.need.post_id, nLeft - amount)
      chosen.push(p)
    }

    // ---- 5. Save the suggestions -----------------------------------------
    let saved = 0
    if (chosen.length > 0) {
      const payload = chosen.map((p) => ({
        surplus_post_id: p.surplus.post_id,
        need_post_id: p.need.post_id,
        score: Math.round(p.score * 10) / 10,
        reason: reasonFor(p, now),
      }))
      const { data, error: saveError } = await asService.rpc('save_matches', { p_matches: payload })
      if (saveError) return json({ error: `Could not save matches: ${saveError.message}` }, 500)
      saved = Number(data ?? 0)
    }

    return json({ pairs_considered: considered, suggested: chosen.length, saved })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
})
