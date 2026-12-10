import { useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../hooks/useSession'
import StatusBadge from '../components/StatusBadge'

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

const CATEGORY_ICONS: Record<string, string> = {
  food: 'restaurant',
  rice_grains: 'grain',
  cooked_food: 'dinner_dining',
  fruit_veg: 'nutrition',
  dairy: 'local_drink',
  clothes: 'checkroom',
  toys_books: 'toys',
  school_supplies: 'school',
  medical_supplies: 'medical_services',
  hygiene: 'sanitizer',
  mobility_aids: 'accessible',
  skills_teaching: 'co_present',
}

function categoryIcon(slug: string): string {
  return CATEGORY_ICONS[slug] ?? 'inventory_2'
}

function Chip(props: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      onClick={props.onClick}
      className={
        'min-h-[44px] shrink-0 rounded-full px-3.5 py-2 font-label-md text-label-md transition-colors cursor-pointer ' +
        (props.active
          ? 'bg-primary-container text-on-primary shadow-sm'
          : 'bg-surface-container-lowest text-on-surface-variant shadow-sm hover:bg-surface-container')
      }
    >
      {props.children}
    </button>
  )
}

// Tertiary/amber is used only for urgent posts.
function UrgencyTag({ urgency }: { urgency: Urgency }) {
  if (urgency === 'urgent') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1 font-label-sm text-label-sm text-on-tertiary-fixed">
        <span className="h-2 w-2 rounded-full bg-tertiary" aria-hidden="true" />
        Urgent
      </span>
    )
  }
  if (urgency === 'medium') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-highest px-3 py-1 font-label-sm text-label-sm text-primary">
        <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
        Medium
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-surface-container-high px-3 py-1 font-label-sm text-label-sm text-on-surface-variant">
      Low
    </span>
  )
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
    <form onSubmit={signIn} className="mt-space-md rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-space-md">
      <p className="font-label-sm text-label-sm text-on-surface-variant">Dev sign-in (hidden on the live site)</p>
      <input
        className="mt-space-sm min-h-[52px] w-full rounded-lg bg-surface-container-lowest px-space-md font-body-md text-body-md text-on-surface placeholder:text-outline shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
        placeholder="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <input
        className="mt-space-sm min-h-[52px] w-full rounded-lg bg-surface-container-lowest px-space-md font-body-md text-body-md text-on-surface placeholder:text-outline shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
        placeholder="password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button
        type="submit"
        className="mt-space-sm min-h-[52px] w-full rounded-xl bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary transition-colors cursor-pointer"
      >
        Sign in
      </button>
      {error && <p className="mt-space-sm font-body-sm text-body-sm text-error">{error}</p>}
    </form>
  )
}

export default function Browse() {
  const { user, loading: sessionLoading } = useSession()

  const [point, setPoint] = useState(DEFAULT_POINT)
  const [usingDefault, setUsingDefault] = useState(false)
  const [kind, setKind] = useState<KindFilter>('need')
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
    <div className="min-h-screen bg-surface text-on-surface font-body-md text-body-md flex flex-col overflow-x-hidden">
      <header className="md:hidden sticky top-0 z-40 bg-surface/85 backdrop-blur-xl shadow-sm pt-safe">
        <div className="mx-auto flex min-h-16 max-w-[480px] items-center justify-between gap-space-sm px-gutter py-space-xs">
          <div className="flex items-center gap-space-sm min-w-0">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary-container text-on-primary shadow-sm">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">volunteer_activism</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-headline-sm text-headline-sm leading-tight tracking-tight text-primary">CareBridge</span>
              <span className="font-label-sm text-label-sm leading-none text-on-surface-variant">Verified care homes</span>
            </div>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="min-h-[52px] flex-shrink-0 rounded-xl bg-surface-container-lowest px-space-md font-label-md text-label-md text-on-surface shadow-sm hover:bg-surface-container transition-colors cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col bg-surface px-gutter pt-space-md pb-space-xl md:max-w-[1200px] md:px-8 md:pt-10 md:pb-12">
        <div className="lg:flex lg:items-start lg:justify-between lg:gap-6">
        <div>
          <h1 className="font-headline-md text-headline-md md:font-headline-lg md:text-headline-lg text-on-surface tracking-tight">
            Every need deserves a helping hand.
          </h1>
          <p className="mt-space-xs font-body-sm text-body-sm md:font-body-md md:text-body-md text-on-surface-variant">
            Find what nearby homes need and what they have extra. Items only, never money.
          </p>
        </div>

        {/* Location status bar */}
        <div className="mt-space-md rounded-xl bg-surface-container-low p-space-md shadow-sm md:mt-6 lg:mt-0 lg:w-[340px] lg:shrink-0 md:bg-surface-container-lowest md:border md:border-outline-variant">
          <div className="flex items-center gap-space-sm min-w-0">
            <span className="material-symbols-outlined flex-shrink-0 text-[20px] text-primary" aria-hidden="true">near_me</span>
            <div className="flex flex-col min-w-0">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">Area</span>
              <span className="font-label-md text-label-md text-on-surface break-words">
                {usingDefault
                  ? 'Location is off, so showing results near central Bengaluru.'
                  : 'Showing results near you.'}
              </span>
            </div>
          </div>
        </div>
        </div>

        {sessionLoading ? (
          <p className="mt-space-lg font-body-md text-body-md text-on-surface-variant">Checking your session...</p>
        ) : !user ? (
          <div className="mt-space-lg rounded-2xl bg-surface-container-lowest p-space-md shadow-sm md:max-w-[480px]">
            <p className="font-body-md text-body-md text-on-surface-variant">Log in to see what is needed nearby.</p>
            <Link
              to="/login?next=/browse"
              className="mt-space-md inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary transition-colors"
            >
              Log in
            </Link>
            {import.meta.env.DEV && <DevSignIn />}
          </div>
        ) : (
          <>
            <section className="mt-space-md flex min-w-0 flex-col gap-space-sm md:mt-8 md:gap-4 md:p-5 md:rounded-xl md:bg-surface-container-lowest md:border md:border-outline-variant md:shadow-sm" aria-label="Filters">
              <div className="flex items-center gap-space-sm">
                <div className="relative min-w-0 flex-1">
                  <span
                    className="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-outline"
                    aria-hidden="true"
                  >
                    search
                  </span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by home or item, e.g. rice, blankets"
                    className="min-h-[52px] w-full rounded-xl bg-surface-container-lowest pl-10 pr-space-md font-body-md text-body-md text-on-surface placeholder:text-outline shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div className="flex flex-shrink-0 items-center rounded-xl bg-surface-container p-1 shadow-sm">
                  <button
                    type="button"
                    aria-pressed={kind === 'need'}
                    onClick={() => setKind('need')}
                    className={
                      'min-h-[44px] rounded-lg px-3 font-label-sm text-label-sm transition-all cursor-pointer ' +
                      (kind === 'need'
                        ? 'bg-surface-container-lowest text-primary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface')
                    }
                  >
                    Needs
                  </button>
                  <button
                    type="button"
                    aria-pressed={kind === 'surplus'}
                    onClick={() => setKind('surplus')}
                    className={
                      'min-h-[44px] rounded-lg px-3 font-label-sm text-label-sm transition-all cursor-pointer ' +
                      (kind === 'surplus'
                        ? 'bg-surface-container-lowest text-primary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface')
                    }
                  >
                    Extra
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-space-sm lg:flex-row lg:items-start lg:justify-between lg:gap-6">
              <div className="flex gap-space-sm overflow-x-auto pb-1 -mx-gutter px-gutter [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible md:mx-0 md:px-0 md:pb-0">
                <Chip active={category === ''} onClick={() => setCategory('')}>Any item</Chip>
                {topCategories.map((c) => (
                  <Chip key={c.slug} active={category === c.slug} onClick={() => setCategory(c.slug)}>
                    {c.name}
                  </Chip>
                ))}
              </div>

              <div className="flex gap-space-sm overflow-x-auto pb-1 -mx-gutter px-gutter [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:overflow-visible md:mx-0 md:px-0 md:pb-0 lg:shrink-0">
                {RADII.map((r) => (
                  <Chip key={r} active={radius === r} onClick={() => setRadius(r)}>
                    {r} km
                  </Chip>
                ))}
              </div>
              </div>
            </section>

            <section className="mt-space-lg flex flex-col gap-space-md md:mt-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5" aria-live="polite">
              {loading && (
                <p className="font-body-md text-body-md text-on-surface-variant lg:col-span-full">Loading...</p>
              )}

              {error && (
                <div className="rounded-2xl bg-error-container p-space-md text-on-error-container shadow-sm lg:col-span-full">
                  <p className="font-body-md text-body-md">Could not load posts: {error}</p>
                  <button
                    type="button"
                    onClick={() => setReload((n) => n + 1)}
                    className="mt-space-sm min-h-[52px] w-full rounded-xl bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary transition-colors cursor-pointer"
                  >
                    Try again
                  </button>
                </div>
              )}

              {!loading && !error && groups.length === 0 && (
                <div className="flex flex-col items-center rounded-2xl bg-surface-container-lowest p-space-xl text-center shadow-sm lg:col-span-full">
                  <div className="mb-space-md flex h-16 w-16 items-center justify-center rounded-full bg-surface-container text-primary">
                    <span className="material-symbols-outlined text-[36px]" aria-hidden="true">task_alt</span>
                  </div>
                  <p className="font-headline-sm text-headline-sm text-on-surface">
                    Nothing needed nearby right now.
                  </p>
                </div>
              )}

              {!error &&
                groups.map((g) => (
                  <article
                    key={g.id}
                    className="flex flex-col gap-space-md rounded-2xl bg-surface-container-lowest p-space-md shadow-sm md:p-6 md:border md:border-outline-variant"
                  >
                    <div className="flex items-start justify-between gap-space-sm">
                      <div className="flex items-start gap-space-sm min-w-0">
                        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
                          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                            {g.type === 'orphanage' ? 'child_care' : 'elderly'}
                          </span>
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h2 className="font-label-lg text-label-lg text-on-surface break-words">{g.name}</h2>
                            <StatusBadge status="verified_docs" />
                          </div>
                          <span className="mt-0.5 font-label-sm text-label-sm text-on-surface-variant">
                            {g.type === 'orphanage' ? "Children's home" : 'Senior care'}
                          </span>
                        </div>
                      </div>
                      <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-surface-container px-2.5 py-1 font-label-sm text-label-sm text-primary">
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">pin_drop</span>
                        {g.distance} km away
                      </span>
                    </div>

                    <ul className="divide-y divide-outline-variant/40">
                      {g.posts.map((p) => {
                        const expiry = expiryLine(p)
                        return (
                          <li key={p.post_id} className="flex flex-col gap-space-sm py-space-md first:pt-0 last:pb-0">
                            <div className="flex items-start gap-space-sm">
                              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-surface-container text-primary">
                                <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                                  {categoryIcon(p.category)}
                                </span>
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="font-label-sm text-label-sm text-on-surface-variant">
                                  {p.kind === 'need' ? 'Needs:' : 'Has extra:'}
                                </span>
                                <h3 className="font-title-md text-title-md text-on-surface leading-snug break-words">
                                  {p.item}
                                </h3>
                                <p className="mt-0.5 font-label-md text-label-md text-primary">
                                  {p.remaining_quantity} {p.unit}
                                  {p.remaining_quantity < p.quantity && (
                                    <span className="font-body-sm text-body-sm text-on-surface-variant"> (of {p.quantity})</span>
                                  )}
                                </p>
                                <div className="mt-space-sm flex flex-wrap items-center gap-space-sm">
                                  <UrgencyTag urgency={p.urgency} />
                                  {expiry && (
                                    <span className="font-body-sm text-body-sm text-on-surface-variant">{expiry}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                            {p.kind === 'need' && (
                              <Link
                                to={`/pledge/new?post=${p.post_id}&left=${p.remaining_quantity}&home=${encodeURIComponent(p.institution_name)}&km=${p.distance_km}`}
                                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary active:scale-[0.98] transition-all"
                              >
                                <span
                                  className="material-symbols-outlined text-[20px]"
                                  style={{ fontVariationSettings: "'FILL' 1" }}
                                  aria-hidden="true"
                                >
                                  volunteer_activism
                                </span>
                                <span>I can give this</span>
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
      </main>
    </div>
  )
}