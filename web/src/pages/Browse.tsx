import { useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../hooks/useSession'

type Kind = 'need' | 'surplus'
type Urgency = 'low' | 'medium' | 'urgent'
type KindFilter = 'both' | Kind

// Matches the columns returned by public.nearby_posts() (migration 006).
interface NearbyPost {
  post_id: string
  institution_id: string
  institution_name: string
  institution_type: 'orphanage' | 'old_age_home'
  kind: Kind
  category: string
  item: string
  quantity: number
  remaining_quantity: number
  unit: string
  urgency: Urgency
  expires_at: string | null
  distance_km: number
  created_at: string
}

interface Category {
  slug: string
  name: string
  parent_slug: string | null
}

interface Group {
  id: string
  name: string
  type: NearbyPost['institution_type']
  distance: number
  posts: NearbyPost[]
}

// Used when the browser location is denied. Central Bengaluru.
const DEFAULT_POINT = { lat: 12.9716, lng: 77.5946 }
const RADII = [5, 10, 25]

function Chip(props: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      onClick={props.onClick}
      className={
        'min-h-12 rounded-full border px-4 text-base font-medium ' +
        (props.active
          ? 'border-[#264d3a] bg-[#264d3a] text-white'
          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100')
      }
    >
      {props.children}
    </button>
  )
}

// Amber is used only for urgent, as in the style brief.
function UrgencyTag({ urgency }: { urgency: Urgency }) {
  const style =
    urgency === 'urgent'
      ? 'border-amber-400 bg-amber-100 text-amber-900'
      : 'border-stone-300 bg-stone-100 text-stone-700'
  const label = urgency === 'urgent' ? 'Urgent' : urgency === 'medium' ? 'Medium' : 'Low'
  return <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}>{label}</span>
}

function expiryLine(post: NearbyPost): string | null {
  if (!post.expires_at) return null
  const days = Math.ceil((new Date(post.expires_at).getTime() - Date.now()) / 86_400_000)
  if (post.kind === 'need') return `Needed by ${new Date(post.expires_at).toLocaleDateString()}`
  if (days <= 0) return 'Expires today'
  return days === 1 ? 'Expires in 1 day' : `Expires in ${days} days`
}

// Only shown while developing (npm run dev). Lets you test with a seeded login.
function DevSignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function signIn(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError(error.message)
  }

  return (
    <form onSubmit={signIn} className="mt-4 rounded-xl border border-dashed border-stone-400 p-4">
      <p className="text-sm font-medium text-stone-600">Dev sign-in (hidden on the live site)</p>
      <input
        className="mt-2 min-h-12 w-full rounded-lg border border-stone-300 px-3"
        placeholder="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <input
        className="mt-2 min-h-12 w-full rounded-lg border border-stone-300 px-3"
        placeholder="password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button type="submit" className="mt-2 min-h-12 rounded-lg bg-[#264d3a] px-4 font-semibold text-white">
        Sign in
      </button>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </form>
  )
}

export default function Browse() {
  const { user, loading: sessionLoading } = useSession()

  const [point, setPoint] = useState(DEFAULT_POINT)
  const [usingDefault, setUsingDefault] = useState(false)
  const [kind, setKind] = useState<KindFilter>('both')
  const [category, setCategory] = useState('')
  const [radius, setRadius] = useState(10)
  const [search, setSearch] = useState('')

  const [categories, setCategories] = useState<Category[]>([])
  const [posts, setPosts] = useState<NearbyPost[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  // 1. Ask the browser for the location. If it is denied, use the default point.
  useEffect(() => {
    if (!navigator.geolocation) {
      setUsingDefault(true)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setUsingDefault(true),
      { timeout: 8000 },
    )
  }, [])

  // 2. Load the category chips once the user is signed in.
  useEffect(() => {
    if (!user) return
    supabase
      .from('categories')
      .select('slug, name, parent_slug, sort_order')
      .order('sort_order')
      .then(({ data }) => setCategories((data as Category[] | null) ?? []))
  }, [user])

  // 3. Load posts whenever the location or a filter changes.
  useEffect(() => {
    if (!user) return
    let cancelled = false
    setLoading(true)
    setError(null)
    supabase
      .rpc('nearby_posts', {
        p_lat: point.lat,
        p_lng: point.lng,
        p_radius_km: radius,
        p_kind: kind === 'both' ? null : kind,
        p_category: category || null,
      })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setPosts((data as NearbyPost[] | null) ?? [])
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user, point, kind, category, radius, reload])

  // Group posts by home, keeping the nearest-first order from the database.
  const groups = useMemo(() => {
    const q = search.trim().toLowerCase()
    const map = new Map<string, Group>()
    for (const p of posts) {
      if (q && !p.item.toLowerCase().includes(q) && !p.institution_name.toLowerCase().includes(q)) continue
      let g = map.get(p.institution_id)
      if (!g) {
        g = { id: p.institution_id, name: p.institution_name, type: p.institution_type, distance: p.distance_km, posts: [] }
        map.set(p.institution_id, g)
      }
      g.posts.push(p)
    }
    return [...map.values()]
  }, [posts, search])

  const topCategories = categories.filter((c) => c.parent_slug === null)

  return (
    <main className="min-h-screen bg-[#f6f2e7] pb-12">
      <div className="mx-auto max-w-3xl px-4 pt-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-[#264d3a]/70">Verified care homes</p>
            <h1 className="mt-1 text-3xl font-semibold text-[#264d3a]">Every need deserves a helping hand.</h1>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="min-h-12 shrink-0 rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700"
            >
              Sign out
            </button>
          )}
        </div>
        <p className="mt-2 text-stone-700">
          Find what nearby homes need and what they have extra. Items only, never money.
        </p>
        <p className="mt-1 text-sm text-stone-600">
          {usingDefault
            ? 'Location is off, so showing results near central Bengaluru.'
            : 'Showing results near you.'}
        </p>

        {sessionLoading ? (
          <p className="mt-6 text-stone-600">Checking your session...</p>
        ) : !user ? (
          <div className="mt-6 rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-stone-700">Log in to see what is needed nearby.</p>
            <Link
              to="/login?next=/browse"
              className="mt-3 inline-flex min-h-12 items-center rounded-xl bg-[#264d3a] px-5 font-semibold text-white"
            >
              Log in
            </Link>
            {import.meta.env.DEV && <DevSignIn />}
          </div>
        ) : (
          <>
            <section className="mt-5 rounded-2xl bg-white p-4 shadow-sm" aria-label="Filters">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by home or item, e.g. rice, blankets"
                className="min-h-12 w-full rounded-xl border border-stone-300 px-4 text-base"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <Chip active={kind === 'both'} onClick={() => setKind('both')}>All</Chip>
                <Chip active={kind === 'need'} onClick={() => setKind('need')}>Needs</Chip>
                <Chip active={kind === 'surplus'} onClick={() => setKind('surplus')}>Extra</Chip>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Chip active={category === ''} onClick={() => setCategory('')}>Any item</Chip>
                {topCategories.map((c) => (
                  <Chip key={c.slug} active={category === c.slug} onClick={() => setCategory(c.slug)}>
                    {c.name}
                  </Chip>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {RADII.map((r) => (
                  <Chip key={r} active={radius === r} onClick={() => setRadius(r)}>
                    {r} km
                  </Chip>
                ))}
              </div>
            </section>

            <section className="mt-6 space-y-4" aria-live="polite">
              {loading && <p className="text-stone-600">Loading...</p>}

              {error && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-4">
                  <p className="text-red-800">Could not load posts: {error}</p>
                  <button
                    type="button"
                    onClick={() => setReload((n) => n + 1)}
                    className="mt-2 min-h-12 rounded-lg bg-[#264d3a] px-4 font-semibold text-white"
                  >
                    Try again
                  </button>
                </div>
              )}

              {!loading && !error && groups.length === 0 && (
                <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-stone-700">
                  Nothing needed nearby right now.
                </p>
              )}

              {!error &&
                groups.map((g) => (
                  <article key={g.id} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-stone-900">{g.name}</h2>
                      <span className="rounded-full border border-[#264d3a]/30 bg-[#e3ece4] px-3 py-0.5 text-sm font-medium text-[#264d3a]">
                        Verified
                      </span>
                      <span className="rounded-full border border-stone-300 px-3 py-0.5 text-sm text-stone-700">
                        {g.type === 'orphanage' ? "Children's home" : 'Senior care'}
                      </span>
                      <span className="ml-auto text-sm text-stone-600">{g.distance} km away</span>
                    </div>

                    <ul className="mt-3 divide-y divide-stone-200">
                      {g.posts.map((p) => {
                        const expiry = expiryLine(p)
                        return (
                          <li key={p.post_id} className="flex flex-wrap items-center gap-3 py-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-stone-900">
                                <span className="font-medium">{p.kind === 'need' ? 'Needs: ' : 'Has extra: '}</span>
                                {p.item}, {p.remaining_quantity} {p.unit}
{p.remaining_quantity < p.quantity && (
  <span className="text-stone-500"> (of {p.quantity})</span>
)}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-600">
                                <UrgencyTag urgency={p.urgency} />
                                {expiry && <span>{expiry}</span>}
                              </div>
                            </div>
                            {p.kind === 'need' && (
                              <Link
                                to={`/pledge/new?post=${p.post_id}`}
                                className="inline-flex min-h-12 items-center rounded-xl bg-[#264d3a] px-4 text-base font-semibold text-white hover:bg-[#1e3d2e]"
                              >
                                I can give this
                              </Link>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </article>
                ))}
            </section>
          </>
        )}
      </div>
    </main>
  )
}