// Creates scripts/.env from your LOCAL Supabase (npx supabase start must be running).
//   node scripts/make-env.js
// It never prints a key. Re-running keeps your existing SEED_PASSWORD, because the
// seeded test logins were created with it.
const { execSync } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { randomBytes } = require('node:crypto')
const { join } = require('node:path')

const target = join(__dirname, '.env')

let output
try {
  output = execSync('npx supabase status -o env', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
} catch (err) {
  console.error('Could not read local Supabase. Is Docker open and `npx supabase start` finished?')
  process.exit(1)
}

// Lines look like KEY="value" (maybe with a Windows \r at the end).
const values = {}
for (const line of output.split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/)
  if (match) values[match[1]] = match[2]
}

const url = values.API_URL
const anon = values.PUBLISHABLE_KEY || values.ANON_KEY
const service = values.SECRET_KEY || values.SERVICE_ROLE_KEY

if (!url || !anon || !service) {
  console.error('Supabase did not report API_URL, a publishable key and a secret key.')
  process.exit(1)
}
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  console.error('API_URL is not a local address. This file is for LOCAL Supabase only.')
  process.exit(1)
}

// Keep the old password if there already is one.
let password = ''
if (existsSync(target)) {
  const old = readFileSync(target, 'utf8').match(/^SEED_PASSWORD=(.*)$/m)
  if (old && old[1].trim().length >= 12) password = old[1].trim()
}
if (!password) password = randomBytes(12).toString('base64url')

writeFileSync(
  target,
  `SUPABASE_URL=${url}\nSUPABASE_ANON_KEY=${anon}\nSUPABASE_SERVICE_ROLE_KEY=${service}\nSEED_PASSWORD=${password}\n`,
)

console.log('Wrote scripts/.env')
console.log(`  SUPABASE_URL: ${url}`)
console.log(`  SUPABASE_ANON_KEY: ${anon.length} characters (${anon.startsWith('sb_publishable_') ? 'publishable' : 'legacy anon'})`)
console.log(`  SUPABASE_SERVICE_ROLE_KEY: ${service.length} characters (${service.startsWith('sb_secret_') ? 'secret' : 'legacy service role'})`)
console.log(`  SEED_PASSWORD: ${password.length} characters`)