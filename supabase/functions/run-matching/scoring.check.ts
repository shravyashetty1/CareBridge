// supabase/functions/run-matching/scoring.check.ts
// Checks that scoring.ts gives the same answers as Shalini's Python scoring,
// using every case in sim/scoring_test_vectors.json.
//
// Run from the CareBridge folder:
//   npx tsx supabase/functions/run-matching/scoring.check.ts
//
// This file is only for checking. It is not part of the deployed function.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { score, type ScoringParams } from './scoring.ts'

interface Case {
  name: string
  now: string
  need: { category: string; subcategory: string; quantity: number; urgency: string }
  surplus: { category: string; subcategory: string; quantity: number; expires_at: string | null }
  distance_km: number
  expected_score: number | null
}

const file = join(process.cwd(), 'sim', 'scoring_test_vectors.json')
const vectors = JSON.parse(readFileSync(file, 'utf8')) as {
  params: ScoringParams
  tolerance: number
  cases: Case[]
}

let failed = 0
for (const c of vectors.cases) {
  const got = score(
    c.need,
    {
      category: c.surplus.category,
      subcategory: c.surplus.subcategory,
      quantity: c.surplus.quantity,
      expires_at: c.surplus.expires_at ? new Date(c.surplus.expires_at) : null,
    },
    c.distance_km,
    new Date(c.now),
    vectors.params,
  )

  const ok =
    c.expected_score === null
      ? got === null
      : got !== null && Math.abs(got - c.expected_score) <= vectors.tolerance

  if (!ok) failed++
  console.log(`${ok ? 'PASSED' : 'FAILED'}  ${c.name}  expected ${c.expected_score}  got ${got}`)
}

console.log(`\n${vectors.cases.length - failed} of ${vectors.cases.length} cases passed`)
if (failed > 0) process.exit(1)
