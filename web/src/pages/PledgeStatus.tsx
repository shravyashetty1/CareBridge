// web/src/pages/PledgeStatus.tsx  (route "/pledge/:id")
// One pledge, seen by the donor (pledger) or by the receiving home.
// Every change goes through transition_pledge(), which enforces who may do what.

import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import StatusBadge from '../components/StatusBadge'
import LocationPreview from '../components/LocationPreview'

type Pledge = {
  id: string
  need_item: string
  need_unit: string
  quantity: number
  status: 'pledged' | 'in_transit' | 'delivered' | 'confirmed' | 'disputed' | 'cancelled'
  receiving_institution_name: string
  pledger_name: string | null
  dispute_reason: string | null
  pledger_id: string
  receiving_institution_id: string
  created_at: string
}

type Contact = {
  institution_name: string
  contact_person: string
  contact_phone: string
  address: string
  lat?: number | null // from migration 013
  lng?: number | null
}

type Action = 'start' | 'deliver' | 'cancel' | 'confirm' | 'dispute'

const STEPS = [
  { key: 'pledged', label: 'Pledged', icon: 'handshake' },
  { key: 'in_transit', label: 'On the way', icon: 'local_shipping' },
  { key: 'delivered', label: 'Delivered', icon: 'inventory_2' },
  { key: 'confirmed', label: 'Confirmed', icon: 'verified' },
] as const

function stepIndex(status: Pledge['status']) {
  if (status === 'disputed') return 2 // stopped at "Delivered"
  return STEPS.findIndex((s) => s.key === status)
}

export default function PledgeStatus() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()

  const [pledge, setPledge] = useState<Pledge | null>(null)
  const [contact, setContact] = useState<Contact | null>(null)
  const [role, setRole] = useState<'pledger' | 'home' | 'other'>('other')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [disputing, setDisputing] = useState(false)
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser()
    const user = auth.user
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(location.pathname)}`, { replace: true })
      return
    }
    const { data, error } = await supabase
      .from('pledges')
      .select('id, need_item, need_unit, quantity, status, receiving_institution_name, pledger_name, dispute_reason, pledger_id, receiving_institution_id, created_at')
      .eq('id', id)
      .maybeSingle()
    if (error || !data) {
      setError('This pledge was not found, or it is not yours to see.')
      setPledge(null)
      setLoading(false)
      return
    }
    const p = data as Pledge
    setPledge(p)

    if (p.pledger_id === user.id) {
      setRole('pledger')
      if (['pledged', 'in_transit', 'delivered', 'disputed'].includes(p.status)) {
        const { data: c } = await supabase.rpc('get_pledge_contact', { p_pledge_id: p.id })
        setContact(Array.isArray(c) && c.length ? (c[0] as Contact) : null)
      } else {
        setContact(null)
      }
    } else {
      const { data: myHome } = await supabase.rpc('my_institution_id')
      setRole(myHome && myHome === p.receiving_institution_id ? 'home' : 'other')
    }
    setLoading(false)
  }, [id, navigate, location.pathname])

  useEffect(() => {
    load()
  }, [load])

  async function act(action: Action, why?: string) {
    if (!pledge) return
    if (action === 'cancel' && !window.confirm('Cancel this pledge? The home will no longer expect it.')) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('transition_pledge', {
      p_pledge_id: pledge.id,
      p_action: action,
      ...(why ? { p_reason: why } : {}),
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setDisputing(false)
    setReason('')
    await load()
  }

  const primaryBtn =
    'w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60'
  const secondaryBtn =
    'w-full h-[52px] bg-surface-container-low text-on-surface font-label-lg text-label-lg rounded-xl hover:bg-surface-container transition-colors flex items-center justify-center gap-2 disabled:opacity-60'

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter md:max-w-[720px] lg:max-w-[1040px] md:px-8 md:pt-10">
        <div className="flex flex-col w-full pb-8">
          <header className="flex items-center gap-space-sm mt-space-sm mb-space-md md:mt-0 md:mb-6">
            <button
              type="button"
              aria-label="Go back"
              onClick={() => navigate(role === 'home' ? '/my-posts' : '/my-pledges')}
              className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-headline-sm">arrow_back</span>
            </button>
            <span className="font-label-sm text-label-sm text-primary uppercase tracking-wider">Pledge</span>
          </header>

          {loading ? (
            <div className="flex justify-center py-12">
              <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
            </div>
          ) : !pledge ? (
            <div className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-md">
              <p className="font-body-md text-body-md text-on-surface-variant">{error}</p>
              <Link to="/my-pledges" className={primaryBtn}>My pledges</Link>
            </div>
          ) : (
            <div className="flex flex-col gap-space-md lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-space-md lg:items-start">
              {/* Summary */}
              <section className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-xs md:p-space-lg md:border md:border-outline-variant lg:col-span-2">
                <div className="flex items-start justify-between gap-space-sm">
                  <h1 className="font-headline-sm text-headline-sm md:font-headline-lg md:text-headline-lg text-on-surface">
                    {pledge.quantity} {pledge.need_unit} {pledge.need_item}
                  </h1>
                  <StatusBadge status={pledge.status} />
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  {role === 'home'
                    ? <>From <span className="font-label-md text-label-md text-on-surface">{pledge.pledger_name ?? 'a donor'}</span></>
                    : <>For <span className="font-label-md text-label-md text-on-surface">{pledge.receiving_institution_name}</span></>}
                  {' · '}pledged {new Date(pledge.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                </p>
              </section>

              {/* Progress */}
              {pledge.status === 'cancelled' ? (
                <p className="p-space-md rounded-xl bg-surface-container-low font-body-md text-body-md text-on-surface-variant flex items-center gap-2 lg:col-start-1 lg:row-start-2 lg:row-span-6">
                  <span className="material-symbols-outlined text-outline">block</span>
                  This pledge was cancelled.
                </p>
              ) : (
                <section className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm md:p-space-lg md:border md:border-outline-variant lg:col-start-1 lg:row-start-2 lg:row-span-6">
                  <ol className="flex flex-col gap-space-md md:gap-space-lg">
                    {STEPS.map((s, i) => {
                      const current = stepIndex(pledge.status)
                      const done = i < current || (i === current && pledge.status === 'confirmed')
                      const now = i === current && pledge.status !== 'confirmed'
                      return (
                        <li key={s.key} className="flex items-center gap-space-md">
                          <div
                            className={`w-9 h-9 md:w-11 md:h-11 rounded-full flex items-center justify-center shrink-0 ${
                              done ? 'bg-primary text-on-primary' : now ? 'bg-tertiary-fixed text-on-tertiary-fixed' : 'bg-surface-container-high text-on-surface-variant'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[18px]">{done ? 'check' : s.icon}</span>
                          </div>
                          <span className={`font-label-md text-label-md md:font-title-md md:text-title-md ${done || now ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                            {s.label}
                          </span>
                          {now && <span className="ml-auto font-label-sm text-label-sm text-tertiary">Now</span>}
                        </li>
                      )
                    })}
                  </ol>
                </section>
              )}

              {/* Outcome messages */}
              {pledge.status === 'confirmed' && (
                <p className="p-space-md rounded-xl bg-primary-fixed text-on-primary-fixed-variant font-body-md text-body-md flex items-center gap-2 lg:col-start-2">
                  <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>verified</span>
                  Thank you. Delivery confirmed by the home.
                </p>
              )}
              {pledge.status === 'disputed' && (
                <div className="p-space-md rounded-xl bg-error-container text-on-error-container flex flex-col gap-1 lg:col-start-2">
                  <span className="font-label-md text-label-md">The home reported a problem</span>
                  {pledge.dispute_reason && <span className="font-body-sm text-body-sm">{pledge.dispute_reason}</span>}
                </div>
              )}

              {/* Delivery details: pledger only */}
              {role === 'pledger' && contact && (
                <section className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-space-sm md:p-space-lg md:border md:border-outline-variant lg:col-start-2">
                  <h2 className="font-title-md text-title-md text-on-surface">Deliver to</h2>
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-primary mt-0.5">night_shelter</span>
                    <div className="flex flex-col">
                      <span className="font-label-md text-label-md text-on-surface">{contact.institution_name}</span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">{contact.address}</span>
                    </div>
                  </div>
                  {typeof contact.lat === 'number' && typeof contact.lng === 'number' && (
                    <LocationPreview lat={contact.lat} lng={contact.lng} accuracy={null} directions />
                  )}
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-primary mt-0.5">person</span>
                    <span className="font-body-md text-body-md text-on-surface">{contact.contact_person}</span>
                  </div>
                  <a
                    href={`tel:${contact.contact_phone}`}
                    className="h-[48px] w-full bg-surface-container-lowest text-primary font-label-md text-label-md rounded-lg shadow-sm flex items-center justify-center gap-space-sm"
                  >
                    <span className="material-symbols-outlined">call</span>
                    Call {contact.contact_phone}
                  </a>
                  <p className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px]">lock</span>
                    Shared only with you while you're delivering.
                  </p>
                </section>
              )}

              {error && (
                <p role="alert" className="p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm lg:col-start-2">
                  {error}
                </p>
              )}

              {/* Actions: pledger */}
              {role === 'pledger' && (
                <div className="flex flex-col gap-space-sm lg:col-start-2">
                  {pledge.status === 'pledged' && (
                    <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('start')}>
                      <span className="material-symbols-outlined">local_shipping</span>
                      Start delivery
                    </button>
                  )}
                  {pledge.status === 'in_transit' && (
                    <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('deliver')}>
                      <span className="material-symbols-outlined">inventory_2</span>
                      Mark as delivered
                    </button>
                  )}
                  {(pledge.status === 'pledged' || pledge.status === 'in_transit') && (
                    <button type="button" className={secondaryBtn} disabled={busy} onClick={() => act('cancel')}>
                      <span className="material-symbols-outlined">cancel</span>
                      Cancel
                    </button>
                  )}
                  {pledge.status === 'delivered' && (
                    <p className="p-space-md rounded-xl bg-surface-container-low font-body-md text-body-md text-on-surface-variant flex items-center gap-2">
                      <span className="material-symbols-outlined text-tertiary">hourglass_top</span>
                      Waiting for the home to confirm.
                    </p>
                  )}
                </div>
              )}

              {/* Actions: receiving home */}
              {role === 'home' && pledge.status === 'delivered' && (
                <div className="flex flex-col gap-space-sm lg:col-start-2">
                  <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('confirm')}>
                    <span className="material-symbols-outlined">check_circle</span>
                    Confirm received
                  </button>
                  {!disputing ? (
                    <button type="button" className={secondaryBtn} disabled={busy} onClick={() => setDisputing(true)}>
                      <span className="material-symbols-outlined">report</span>
                      Report a problem
                    </button>
                  ) : (
                    <div className="flex flex-col gap-space-sm p-space-md rounded-xl bg-error-container/40">
                      <label className="font-label-md text-label-md text-on-surface" htmlFor="dispute-reason">What went wrong?</label>
                      <textarea
                        id="dispute-reason"
                        rows={3}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Two of the boxes were damaged"
                        className="w-full p-space-md rounded-lg bg-surface-container-lowest font-body-md text-body-md text-on-surface placeholder:text-outline focus:outline-none shadow-sm"
                      />
                      <div className="flex gap-space-sm">
                        <button
                          type="button"
                          className="flex-1 h-[48px] rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-label-md"
                          onClick={() => setDisputing(false)}
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={busy || reason.trim().length < 3}
                          className="flex-1 h-[48px] rounded-xl bg-error text-on-error font-label-md text-label-md disabled:opacity-50"
                          onClick={() => act('dispute', reason.trim())}
                        >
                          Send report
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {role === 'pledger' && (
                <Link to="/my-pledges" className="lg:col-start-2 text-center font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40 py-2">
                  See all my pledges
                </Link>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
