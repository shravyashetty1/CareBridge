// supabase/functions/run-matching/scoring.check.ts
// Checks that scoring.ts gives the same answers as Shalini's Python scoring v2,
// using every case in sim/scoring_test_vectors_v2.json, and that the engine's
// copy of item_words.json is identical to sim/item_words.json.
//
// Run from the CareBridge folder:
//   npx tsx supabase/functions/run-matching/scoring.check.ts
//
// This file is only for checking. It is not part of the deployed function.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { score, type ScoringParams } from './scoring.ts'

interface Side {
  category: string
  subcategory: string
  quantity: number
  item?: string
  unit?: string
}

interface Case {
  name: string
  now: string
  need: Side & { urgency: string }
  surplus: Side & { expires_at: string | null }
  distance_km: number
  expected_score: number | null
}

let failed = 0

// ---- 1. The word lists must be the same in both places ---------------------
const simWords = JSON.parse(readFileSync(join(process.cwd(), 'sim', 'item_words.json'), 'utf8'))
const engineWords = JSON.parse(
  readFileSync(join(process.cwd(), 'supabase', 'functions', 'run-matching', 'item_words.json'), 'utf8'),
)
const wordsMatch = JSON.stringify(simWords) === JSON.stringify(engineWords)
if (!wordsMatch) failed++
console.log(
  `${wordsMatch ? 'PASSED' : 'FAILED'}  item_words.json copy ${
    wordsMatch ? 'matches sim/' : 'differs from sim/: copy sim/item_words.json into supabase/functions/run-matching/'
  }`,
)

// ---- 2. Every scoring test case ---------------------------------------------
const vectors = JSON.parse(readFileSync(join(process.cwd(), 'sim', 'scoring_test_vectors_v2.json'), 'utf8')) as {
  params: ScoringParams
  tolerance: number
  cases: Case[]
}

for (const c of vectors.cases) {
  const got = score(
    c.need,
    {
      category: c.surplus.category,
      subcategory: c.surplus.subcategory,
      quantity: c.surplus.quantity,
      expires_at: c.surplus.expires_at ? new Date(c.surplus.expires_at) : null,
      item: c.surplus.item,
      unit: c.surplus.unit,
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

console.log(`\n${failed === 0 ? 'All checks passed' : `${failed} check(s) FAILED`} (${vectors.cases.length} cases + word list)`)
if (failed > 0) process.exit(1)
