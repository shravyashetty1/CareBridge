// Fills Supabase with the fake CareBridge homes and posts from scripts/seed/out/*.json
//
//   npm run db:seed                 -> LOCAL Supabase only (the default)
//   npm run db:seed -- --dev-cloud  -> the shared DEV cloud project, only with Shraddha's OK
//
// It uses the service_role key, which bypasses every security rule, so the
// guard refuses any non-local URL unless --dev-cloud is given on purpose.
// It is safe to run again: homes and posts that already exist are skipped.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assertSafeSupabaseUrl } from '../lib/guard'
import type { Institution, Post } from './data'

// --- settings -------------------------------------------------------------
const envFile = join(__dirname, '..', '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const allowDevCloud = process.argv.includes('--dev-cloud')
const url = assertSafeSupabaseUrl(process.env.SUPABASE_URL, allowDevCloud)
const anonKey = process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const password = process.env.SEED_PASSWORD

if (!anonKey || !serviceKey || !password) {
  throw new Error(
    'scripts/.env needs SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and SEED_PASSWORD',
  )
}
if (password.length < 12) throw new Error('SEED_PASSWORD must be at least 12 characters')

const anon: string = anonKey
const seedPassword: string = password
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } }

// Homes at these positions in institutions.json stay "pending", so you can
// show that unverified homes only get drafts and never appear in Browse.
const STAY_PENDING = new Set([4, 7])

// Our seed units -> the units migration 006 allows.
const ALLOWED_UNITS = new Set(['kg', 'litres', 'pieces', 'packets', 'pairs', 'sets', 'boxes'])
const UNIT_MAP: Record<string, string> = {
  packs: 'packets',
  meals: 'pieces',
  books: 'pieces',
  kits: 'sets',
  tubes: 'pieces',
  rolls: 'pieces',
}
const DAY_MS = 86_400_000

interface Home {
  index: number
  seed: Institution
  email: string
  client: SupabaseClient
  dbId: string
  verified: boolean
}

function fail(message: string): never {
  console.error(`\nStopped: ${message}`)
  process.exit(1)
}

function readJson<T>(name: string): T {
  const file = join(__dirname, 'out', name)
  if (!existsSync(file)) fail(`${name} not found. Run: npm run seed:json`)
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

async function main() {
  const host = new URL(url).hostname
  const isLocal = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)

  if (!isLocal) {
    // Cloud run: make the person type the project host, so it cannot be an accident.
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const typed = await rl.question(`This will write fake data to ${host}. Type that host to continue: `)
    rl.close()
    if (typed.trim() !== host) fail('Host did not match, nothing was changed.')
  }

  const institutions = readJson<Institution[]>('institutions.json')
  const posts = readJson<Post[]>('posts.json')
  const admin = createClient(url, serviceKey as string, clientOptions)

  // 1. Create each home's login, sign in as that home, and register the institution.
  const homes: Home[] = []
  for (const [index, seed] of institutions.entries()) {
    const email = `home${index + 1}@carebridge.test`

    const created = await admin.auth.admin.createUser({
      email,
      password: seedPassword,
      email_confirm: true,
      user_metadata: { display_name: seed.contact_name },
    })
    if (created.error && !/already|exists/i.test(created.error.message)) {
      fail(`could not create ${email}: ${created.error.message}`)
    }

    const client = createClient(url, anon, clientOptions)
    const signedIn = await client.auth.signInWithPassword({ email, password: seedPassword })
    if (signedIn.error) {
      fail(`could not sign in as ${email}: ${signedIn.error.message} (is SEED_PASSWORD the same as the first run?)`)
    }

    const existing = await client.rpc('my_institution_id')
    let dbId = existing.data as string | null
    if (!dbId) {
      const registered = await client.rpc('register_institution', {
        p_name: seed.name,
        p_type: seed.type,
        p_address: seed.address,
        p_lat: seed.lat,
        p_lng: seed.lng,
        p_phone: seed.contact_phone,
        p_contact_person: seed.contact_name,
      })
      if (registered.error) fail(`register_institution for ${seed.name}: ${registered.error.message}`)
      dbId = registered.data as string
      console.log(`Registered ${seed.name}`)
    } else {
      console.log(`Already registered: ${seed.name}`)
    }

    homes.push({ index, seed, email, client, dbId, verified: false })
  }

  // 2. Mark most homes as verified (the admin step, done with the service role).
  const toVerify = homes.filter((h) => !STAY_PENDING.has(h.index))
  const current = await admin
    .from('institutions')
    .select('id, status')
    .in('id', toVerify.map((h) => h.dbId))
  if (current.error) fail(`could not read institutions: ${current.error.message}`)

  const stillPending = (current.data ?? []).filter((r) => r.status === 'pending').map((r) => r.id as string)
  if (stillPending.length > 0) {
    const updated = await admin.from('institutions').update({ status: 'verified_docs' }).in('id', stillPending)
    if (updated.error) {
      const ids = stillPending.map((id) => `'${id}'`).join(', ')
      console.error(`\nThe database does not let the service role change status: ${updated.error.message}`)
      console.error('Run this in Supabase Studio, SQL Editor, then run npm run db:seed again:\n')
      console.error(`update public.institutions set status = 'verified_docs' where id in (${ids});\n`)
      process.exit(1)
    }
  }

  const after = await admin.from('institutions').select('id, status').in('id', homes.map((h) => h.dbId))
  if (after.error) fail(`could not re-read institutions: ${after.error.message}`)
  const statusById = new Map((after.data ?? []).map((r) => [r.id as string, r.status as string]))
  for (const h of homes) h.verified = ['verified_docs', 'verified_visited', 'trusted'].includes(statusById.get(h.dbId) ?? '')

  // 3. Insert each home's posts, signed in as that home.
  const catRes = await homes[0].client.from('categories').select('slug, perishable, applies_to')
  if (catRes.error) fail(`could not read categories: ${catRes.error.message}`)
  const cats = new Map((catRes.data ?? []).map((c) => [c.slug as string, c]))

  let inserted = 0
  let skipped = 0
  for (const home of homes) {
    const have = await home.client
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('institution_id', home.dbId)
    if ((have.count ?? 0) > 0) {
      console.log(`Posts already exist for ${home.seed.name}, skipping`)
      continue
    }

    const rows = []
    for (const p of posts.filter((x) => x.institution_id === home.seed.id)) {
      const cat = cats.get(p.category)
      // The database rejects categories that do not apply to this type of home.
      if (!cat || (cat.applies_to !== 'both' && cat.applies_to !== home.seed.type)) {
        skipped++
        continue
      }

      const unit = ALLOWED_UNITS.has(p.unit) ? p.unit : (UNIT_MAP[p.unit] ?? 'pieces')

      // Perishable surplus needs a future expiry. A need's date is optional.
      let expires_at = p.expires_at
      const hasFutureDate = expires_at !== null && new Date(expires_at).getTime() > Date.now()
      if (cat.perishable && p.kind === 'surplus' && !hasFutureDate) {
        expires_at = new Date(Date.now() + 30 * DAY_MS).toISOString()
      } else if (p.kind === 'need' && !hasFutureDate) {
        expires_at = null
      }

      rows.push({
        institution_id: home.dbId,
        kind: p.kind,
        category: p.category,
        item: p.item_name,
        quantity: p.quantity,
        unit,
        urgency: p.urgency,
        expires_at,
        status: home.verified ? 'open' : 'draft', // unverified homes can only save drafts
      })
    }

    if (rows.length === 0) continue
    const result = await home.client.from('posts').insert(rows)
    if (result.error) fail(`posts for ${home.seed.name}: ${result.error.message}`)
    inserted += rows.length
  }

  // 4. Summary. Passwords and keys are never printed.
  console.log('\nTest logins (password = SEED_PASSWORD in scripts/.env):')
  console.table(
    homes.map((h) => ({
      email: h.email,
      home: h.seed.name,
      type: h.seed.type,
      status: statusById.get(h.dbId),
    })),
  )
  console.log(`Posts inserted: ${inserted}, skipped (category not allowed for that home): ${skipped}`)
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))