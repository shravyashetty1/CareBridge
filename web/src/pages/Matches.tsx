// web/src/pages/Matches.tsx (route "/matches")
// Suggested surplus-to-need matches for a signed-in care home.

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatQtyUnit } from '../lib/formatQty'
import StatusBadge from '../components/StatusBadge'

type MatchRow = {
  match_id: string
  my_side: 'giver' | 'receiver'
  surplus_post_id: string
  surplus_item: string
  surplus_unit: string
  surplus_available: number
  need_post_id: string
  need_item: string
  need_unit: string
  need_remaining: number
  need_urgency: 'low' | 'medium' | 'urgent'
  other_institution_name: string
  distance_km: number | null
  score: number | null
  reason: string | null
  source: 'engine' | 'request'
  status: 'suggested' | 'accepted' | 'declined'
  pledge_id: string | null
  created_at: string
}

function friendlyError(message?: string | null): string {
  if (!message) return 'Something went wrong. Please try again.'
  const lower = message.toLowerCase()
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Could not reach the server. Please check your connection and try again.'
  }
  if (lower.includes('jwt') || lower.includes('not authenticated')) {
    return 'Your session expired. Please sign in again.'
  }
  return message
}

export default function Matches() {
  const navigate = useNavigate()
  const [matches, setMatches] = useState<MatchRow[]>([])
  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState<string | null>(null)
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({})
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({})
  const [confirmDeclineId, setConfirmDeclineId] = useState<string | null>(null)
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null)

  const loadMatches = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_matches')
    if (error) {
      setPageError(friendlyError(error.message))
      return
    }
    setPageError(null)
    setMatches((data ?? []) as MatchRow[])
  }, [])

  useEffect(() => {
    let cancelled = false
    async function init() {
      const { data: auth, error: authErr } = await supabase.auth.getUser()
      if (cancelled) return
      if (authErr || !auth.user) {
        navigate('/login?next=/matches', { replace: true })
        return
      }

      const { data: instId, error: instErr } = await supabase.rpc('my_institution_id')
      if (cancelled) return
      if (instErr) {
        setPageError(friendlyError(instErr.message))
        setLoading(false)
        return
      }
      if (!instId) {
        navigate('/browse', { replace: true })
        return
      }

      await loadMatches()
      if (!cancelled) setLoading(false)
    }
    init()
    return () => {
      cancelled = true
    }
  }, [navigate, loadMatches])

  function unitsMatch(m: MatchRow): boolean {
    return m.surplus_unit.trim().toLowerCase() === m.need_unit.trim().toLowerCase()
  }

  function maxWhole(m: MatchRow): number {
    if (!unitsMatch(m)) return 0
    return Math.floor(Math.min(Number(m.surplus_available), Number(m.need_remaining)))
  }

  function getQty(m: MatchRow): number {
    const max = maxWhole(m)
    if (max < 1) return 0
    const raw = qtyInputs[m.match_id]
    const parsed = raw !== undefined ? parseInt(raw, 10) : 1
    if (!Number.isFinite(parsed) || parsed < 1) return 1
    return Math.min(max, parsed)
  }

  function stepQty(m: MatchRow, delta: number) {
    const max = maxWhole(m)
    if (max < 1) return
    const next = Math.min(max, Math.max(1, getQty(m) + delta))
    setQtyInputs((prev) => ({ ...prev, [m.match_id]: String(next) }))
  }

  async function handleAccept(m: MatchRow) {
    const quantity = getQty(m)
    if (quantity < 1) return
    setBusyMatchId(m.match_id)
    setCardErrors((prev) => {
      const next = { ...prev }
      delete next[m.match_id]
      return next
    })

    const { data: pledgeId, error } = await supabase.rpc('accept_match', {
      p_match_id: m.match_id,
      p_quantity: quantity,
    })

    setBusyMatchId(null)
    if (error || !pledgeId) {
      setCardErrors((prev) => ({
        ...prev,
        [m.match_id]: friendlyError(error?.message),
      }))
      return
    }
    navigate(`/pledge/${pledgeId as string}`)
  }

  async function handleDecline(m: MatchRow) {
    setBusyMatchId(m.match_id)
    setCardErrors((prev) => {
      const next = { ...prev }
      delete next[m.match_id]
      return next
    })

    const { error } = await supabase.rpc('decline_match', {
      p_match_id: m.match_id,
    })

    setBusyMatchId(null)
    if (error) {
      setCardErrors((prev) => ({
        ...prev,
        [m.match_id]: friendlyError(error.message),
      }))
      return
    }
    setConfirmDeclineId(null)
    await loadMatches()
  }

  const suggested = matches.filter((m) => m.status === 'suggested')
  const done = matches.filter((m) => m.status === 'accepted' || m.status === 'declined')
  const anyBusy = busyMatchId !== null

  const renderCard = (m: MatchRow) => {
    const isGiver = m.my_side === 'giver'
    const myLabel = isGiver ? 'Your surplus' : 'Your need'
    const myItem = isGiver ? m.surplus_item : m.need_item
    const mySub = isGiver
      ? `${formatQtyUnit(m.surplus_available, m.surplus_unit)} available`
      : `${formatQtyUnit(m.need_remaining, m.need_unit)} needed`

    const theirLabel = isGiver ? 'Their need:' : 'Their surplus:'
    const theirItem = isGiver ? m.need_item : m.surplus_item
    const theirSub = isGiver
      ? `${formatQtyUnit(m.need_remaining, m.need_unit)} needed`
      : `${formatQtyUnit(m.surplus_available, m.surplus_unit)} available`

    const unitsSame = unitsMatch(m)
    const isSubstitute = m.surplus_item.trim().toLowerCase() !== m.need_item.trim().toLowerCase()
    const urgencyBadge =
      m.need_urgency === 'urgent' ? (
        <span className="bg-tertiary-container text-on-tertiary-container font-label-sm text-label-sm px-2 py-0.5 rounded-full">
          Urgent
        </span>
      ) : null

    const maxQty = maxWhole(m)
    const qty = getQty(m)
    const inputValue = qtyInputs[m.match_id] ?? String(qty)
    const cardError = cardErrors[m.match_id]
    const isConfirmingDecline = confirmDeclineId === m.match_id

    return (
      <article
        key={m.match_id}
        className="bg-surface-container-lowest rounded-2xl p-4 shadow-sm flex flex-col gap-3.5 transition-all md:p-6 md:border md:border-outline-variant"
      >
        {/* My item, StatusBadge & score chip */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col min-w-0">
            <span className="text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wide">
              {myLabel}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-title-md text-title-md text-on-surface font-semibold break-words">
                {myItem}
              </h3>
              {!isGiver && urgencyBadge}
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
              {mySub}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <StatusBadge status={m.status} />
            {m.score !== null && m.score !== undefined && (
              <span className="bg-surface-container-low text-primary font-label-sm text-label-sm px-2.5 py-1 rounded-full font-semibold">
                {Math.round(Number(m.score))}% match
              </span>
            )}
          </div>
        </div>

        {/* Other home & their item */}
        <div className="bg-surface-container-low rounded-xl p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                <span
                  className="material-symbols-outlined text-[18px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  shield
                </span>
              </div>
              <span className="font-label-lg text-label-lg text-on-surface truncate">
                {m.other_institution_name}
              </span>
            </div>
            {m.distance_km !== null && m.distance_km !== undefined && (
              <div className="flex items-center gap-1 text-on-surface-variant font-label-md text-label-md shrink-0">
                <span className="material-symbols-outlined text-[16px] text-secondary">
                  location_on
                </span>
                <span>{m.distance_km} km</span>
              </div>
            )}
          </div>

          <div className="pt-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                {theirLabel}
              </span>
              {isGiver && urgencyBadge}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-body-md text-body-md text-on-surface font-medium break-words">
                {theirItem} · {theirSub}
              </p>
              {isSubstitute && (
                <span className="bg-secondary-container text-on-secondary-container font-label-sm text-label-sm px-2 py-0.5 rounded-full">
                  Substitute
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Reason sentence */}
        {m.reason && (
          <div className="bg-surface-container rounded-xl p-3 flex items-start gap-2.5">
            <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">
              auto_awesome
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-label-sm text-label-sm text-primary uppercase font-bold tracking-wider">
                Why this match
              </span>
              <p className="font-body-sm text-body-sm text-on-surface leading-snug break-words">
                {m.reason}
              </p>
            </div>
          </div>
        )}

        {/* Card-level error */}
        {cardError && (
          <p className="p-3 rounded-xl bg-error-container text-on-error-container font-body-sm text-body-sm">
            {cardError}
          </p>
        )}

        {/* Giver actions when suggested */}
        {isGiver && m.status === 'suggested' && (
          <div className="flex flex-col gap-2.5 pt-1">
            {!unitsSame ? (
              <p className="p-3 rounded-xl bg-surface-container-low text-on-surface-variant font-body-sm text-body-sm">
                Units differ, so this can&apos;t be matched
              </p>
            ) : maxQty < 1 ? (
              <p className="p-3 rounded-xl bg-surface-container-low text-on-surface-variant font-body-sm text-body-sm">
                Not enough left to accept.
              </p>
            ) : (
              <>
                <div className="bg-surface-container-low rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="flex flex-col min-w-0">
                    <span className="font-label-md text-label-md text-on-surface">
                      Quantity to give
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      1 to {formatQtyUnit(maxQty, m.surplus_unit)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={anyBusy || qty <= 1}
                      onClick={() => stepQty(m, -1)}
                      className="w-[52px] h-[52px] rounded-xl bg-surface-container-lowest text-primary font-label-lg flex items-center justify-center shadow-sm disabled:opacity-40"
                    >
                      <span className="material-symbols-outlined">remove</span>
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Quantity to give"
                      disabled={anyBusy}
                      value={inputValue}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '')
                        setQtyInputs((prev) => ({ ...prev, [m.match_id]: v }))
                      }}
                      onBlur={() => {
                        setQtyInputs((prev) => ({ ...prev, [m.match_id]: String(getQty(m)) }))
                      }}
                      className="w-14 h-[52px] text-center rounded-xl bg-surface-container-lowest font-title-md text-title-md text-on-surface focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      disabled={anyBusy || qty >= maxQty}
                      onClick={() => stepQty(m, 1)}
                      className="w-[52px] h-[52px] rounded-xl bg-surface-container-lowest text-primary font-label-lg flex items-center justify-center shadow-sm disabled:opacity-40"
                    >
                      <span className="material-symbols-outlined">add</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={anyBusy}
                  onClick={() => handleAccept(m)}
                  className="w-full h-[52px] bg-primary-container text-on-primary rounded-xl font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[20px]">handshake</span>
                  {busyMatchId === m.match_id ? 'Accepting...' : 'Accept and give'}
                </button>
              </>
            )}

            {isConfirmingDecline ? (
              <div className="bg-surface-container-low rounded-xl p-3 flex flex-col gap-2">
                <p className="font-label-md text-label-md text-on-surface text-center">
                  Are you sure?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => setConfirmDeclineId(null)}
                    className="flex-1 h-[52px] bg-surface-container-lowest text-on-surface-variant rounded-xl font-label-md text-label-md flex items-center justify-center disabled:opacity-50"
                  >
                    Keep it
                  </button>
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => handleDecline(m)}
                    className="flex-1 h-[52px] bg-error-container text-on-error-container rounded-xl font-label-md text-label-md flex items-center justify-center disabled:opacity-50"
                  >
                    {busyMatchId === m.match_id ? 'Declining...' : 'Yes, not now'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => setConfirmDeclineId(m.match_id)}
                className="w-full h-[52px] bg-surface-container-low text-secondary rounded-xl font-label-md text-label-md flex items-center justify-center hover:bg-surface-container transition-colors disabled:opacity-50"
              >
                Not now
              </button>
            )}
          </div>
        )}

        {/* Receiver state when suggested */}
        {!isGiver && m.status === 'suggested' && (
          <div className="bg-surface-container-low rounded-xl p-3 flex items-center gap-2 text-on-surface-variant font-body-sm text-body-sm">
            <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
              hourglass_top
            </span>
            <span className="min-w-0 break-words">
              Waiting for {m.other_institution_name} to accept
            </span>
          </div>
        )}

        {/* Accepted match delivery tracking link */}
        {m.status === 'accepted' && m.pledge_id && (
          <Link
            to={`/pledge/${m.pledge_id}`}
            className="w-full h-[52px] bg-primary-container text-on-primary rounded-xl font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm"
          >
            <span className="material-symbols-outlined text-[20px]">local_shipping</span>
            Track this delivery
          </Link>
        )}
      </article>
    )
  }

  return (
    <div className="bg-surface text-on-surface antialiased flex flex-col min-h-screen overflow-x-hidden">
      <header className="md:hidden sticky top-0 z-30 bg-surface/85 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] pt-safe">
        <div className="h-16 max-w-[480px] mx-auto px-gutter flex items-center justify-between">
          <div className="flex items-center gap-space-sm min-w-0">
            <button
              type="button"
              aria-label="Go back"
              disabled={anyBusy}
              onClick={() => navigate(-1)}
              className="w-11 h-[52px] -ml-2 flex items-center justify-center rounded-full text-on-surface-variant hover:text-primary transition-colors shrink-0 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[24px]">arrow_back</span>
            </button>
            <div className="flex flex-col min-w-0">
              <span className="text-primary font-headline-sm text-headline-sm leading-tight tracking-tight truncate">
                CareBridge
              </span>
              <span className="text-on-surface-variant font-label-sm text-label-sm leading-none truncate">
                Suggested Matches
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col relative w-full max-w-[480px] mx-auto px-gutter pt-4 pb-safe bg-surface md:max-w-[1200px] md:px-8 md:pt-10">
        <div className="flex flex-col w-full pb-8 gap-5 md:gap-8">
          {/* Tablet/laptop title (phones show it in the top bar) */}
          <div className="hidden md:block">
            <h1 className="font-headline-lg text-headline-lg text-on-surface">Suggested Matches</h1>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Review surplus and need matches with nearby care homes.
            </p>
          </div>
          {pageError && (
            <div className="p-4 rounded-xl bg-error-container text-on-error-container font-body-sm text-body-sm flex flex-col gap-3">
              <p>{pageError}</p>
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => {
                  setLoading(true)
                  loadMatches().finally(() => setLoading(false))
                }}
                className="w-full h-[52px] rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-label-md flex items-center justify-center disabled:opacity-50"
              >
                Try again
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-12">
              <span className="material-symbols-outlined animate-spin text-primary text-headline-md">
                progress_activity
              </span>
            </div>
          ) : matches.length === 0 ? (
            <div className="flex flex-col items-center text-center py-8 px-4 bg-surface-container-lowest rounded-2xl shadow-sm md:max-w-[480px] md:w-full md:mx-auto">
              <div className="w-20 h-20 rounded-full bg-surface-container-low flex items-center justify-center text-primary mb-4 shadow-sm">
                <span className="material-symbols-outlined text-[44px]">volunteer_activism</span>
              </div>
              <h1 className="font-headline-sm text-headline-sm text-on-surface font-semibold mb-2">
                Suggested matches
              </h1>
              <p className="font-body-md text-body-md text-on-surface-variant max-w-[320px] mb-6">
                No suggestions yet. They appear after the next matching run.
              </p>
              <Link
                to="/my-posts"
                className="w-full max-w-[320px] h-[52px] bg-primary text-on-primary rounded-xl font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm"
              >
                <span className="material-symbols-outlined text-[20px]">inventory_2</span>
                Go to my posts
              </Link>
            </div>
          ) : (
            <>
              <section className="flex flex-col gap-4">
                <h2 className="font-headline-sm text-headline-sm text-on-surface tracking-tight">
                  Suggested
                </h2>
                {suggested.length === 0 ? (
                  <div className="flex flex-col items-center text-center py-6 px-4 bg-surface-container-lowest rounded-2xl shadow-sm gap-4 md:max-w-[480px]">
                    <p className="font-body-md text-body-md text-on-surface-variant">
                      No suggestions yet. They appear after the next matching run.
                    </p>
                    <Link
                      to="/my-posts"
                      className="w-full max-w-[320px] h-[52px] bg-primary text-on-primary rounded-xl font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm"
                    >
                      <span className="material-symbols-outlined text-[20px]">inventory_2</span>
                      Go to my posts
                    </Link>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">{suggested.map(renderCard)}</div>
                )}
              </section>

              <section className="flex flex-col gap-4">
                <h2 className="font-headline-sm text-headline-sm text-on-surface tracking-tight">
                  Done
                </h2>
                {done.length === 0 ? (
                  <p className="p-4 rounded-2xl bg-surface-container-lowest shadow-sm font-body-sm text-body-sm text-on-surface-variant md:max-w-[480px]">
                    No accepted or declined matches yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">{done.map(renderCard)}</div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
