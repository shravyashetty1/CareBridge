// web/src/pages/MyPledges.tsx  (route "/my-pledges")
// Everything the signed-in donor has promised, newest first.

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import StatusBadge from '../components/StatusBadge'

type Row = {
  id: string
  need_item: string
  need_unit: string
  quantity: number
  status: string
  receiving_institution_name: string
  created_at: string
}

const ACTIVE = ['pledged', 'in_transit', 'delivered']

export default function MyPledges() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data: auth } = await supabase.auth.getUser()
      const user = auth.user
      if (!user) {
        navigate('/login?next=/my-pledges', { replace: true })
        return
      }
      const { data, error } = await supabase
        .from('pledges')
        .select('id, need_item, need_unit, quantity, status, receiving_institution_name, created_at')
        .eq('pledger_id', user.id)
        .order('created_at', { ascending: false })
      if (cancelled) return
      if (error) setError('Could not load your pledges. Please refresh the page.')
      else setRows((data ?? []) as Row[])
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [navigate])

  const active = rows.filter((r) => ACTIVE.includes(r.status))
  const past = rows.filter((r) => !ACTIVE.includes(r.status))

  const card = (r: Row) => (
    <li key={r.id}>
      <Link
        to={`/pledge/${r.id}`}
        className="w-full h-full p-space-md md:p-5 rounded-xl bg-surface-container-lowest shadow-sm md:border md:border-outline-variant flex items-center gap-space-md hover:bg-surface-container-low transition-colors"
      >
        <div className="w-10 h-10 md:w-12 md:h-12 rounded-lg bg-surface-container-high text-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined">volunteer_activism</span>
        </div>
        <div className="flex flex-col flex-1 min-w-0">
          <span className="font-label-lg text-label-lg text-on-surface truncate md:whitespace-normal md:line-clamp-2">
            {r.quantity} {r.need_unit} {r.need_item}
          </span>
          <span className="font-body-sm text-body-sm text-on-surface-variant truncate md:whitespace-normal md:line-clamp-2">
            {r.receiving_institution_name} · {new Date(r.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
          </span>
        </div>
        <StatusBadge status={r.status} />
      </Link>
    </li>
  )

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter md:max-w-[1200px] md:px-8 md:pt-10">
        <div className="flex flex-col w-full pb-8">
          <header className="flex items-center justify-between mt-space-sm mb-space-lg md:mt-0 md:mb-10">
            <div className="flex items-center gap-space-sm">
              <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-primary flex items-center justify-center text-on-primary shadow-sm">
                <span className="material-symbols-outlined text-title-md" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline-sm text-headline-sm md:font-headline-lg md:text-headline-lg text-on-surface">My pledges</span>
                <span className="font-label-sm text-label-sm md:font-body-md md:text-body-md text-on-surface-variant">What you've promised to bring</span>
              </div>
            </div>
            <Link
              to="/browse"
              className="flex items-center gap-1 px-space-md py-space-sm rounded-lg bg-surface-container-low text-primary font-label-md text-label-md md:px-5 md:py-3 md:font-label-lg md:text-label-lg"
            >
              <span className="material-symbols-outlined text-[18px]">explore</span>
              Browse
            </Link>
          </header>

          {loading ? (
            <div className="flex justify-center py-12">
              <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
            </div>
          ) : error ? (
            <p role="alert" className="p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">{error}</p>
          ) : rows.length === 0 ? (
            <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col items-center text-center gap-space-md md:max-w-[480px] md:mx-auto md:w-full md:p-space-xl">
              <div className="w-16 h-16 rounded-full bg-surface-container-high text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[32px]">volunteer_activism</span>
              </div>
              <div>
                <h2 className="font-title-md text-title-md text-on-surface">No pledges yet</h2>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Find something a home near you needs, and bring it yourself.</p>
              </div>
              <Link
                to="/browse"
                className="w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary transition-all flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined">explore</span>
                Browse needs
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-space-lg md:gap-10">
              {active.length > 0 && (
                <section className="flex flex-col gap-space-sm md:gap-4">
                  <h2 className="font-label-sm text-label-sm uppercase tracking-wider text-secondary">In progress</h2>
                  <ul className="flex flex-col gap-space-sm lg:grid lg:grid-cols-2 md:gap-4 lg:gap-5">{active.map(card)}</ul>
                </section>
              )}
              {past.length > 0 && (
                <section className="flex flex-col gap-space-sm md:gap-4">
                  <h2 className="font-label-sm text-label-sm uppercase tracking-wider text-secondary">Finished</h2>
                  <ul className="flex flex-col gap-space-sm lg:grid lg:grid-cols-2 md:gap-4 lg:gap-5">{past.map(card)}</ul>
                </section>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
