// web/src/pages/AdminQueue.tsx
// Admin verification queue. Route: /admin
// Styled from the Stitch export: admin_verification_queue/code.html
//
// What it does:
//   - Lists institutions (Pending tab: oldest first; All tab: everyone).
//   - Shows the selected home's details, its documents (opened through a
//     60-second signed link from the PRIVATE institution-docs bucket),
//     a verification checklist, and its audit history.
//   - Approve -> approve_institution(); Reject -> reject_institution() with a reason.
//   - "Run matching" -> the run-matching Edge Function (Shravya's).
//
// Security lives in the database (RLS + admin-only functions). The is_admin()
// check here only decides what to show; it is not what protects the data.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import LocationPreview from '../components/LocationPreview'

type Institution = {
  id: string
  name: string
  type: 'orphanage' | 'old_age_home'
  address: string
  contact_person: string
  contact_phone: string
  status: string
  created_at: string
  expires_at: string | null
  location: unknown // PostGIS geography; the API sends it as EWKB hex
}

// Reads the map pin out of a PostGIS point as the API returns it: EWKB hex
// ("0101000020E6100000" + x + y), or GeoJSON just in case. null if unreadable.
function pinOf(value: unknown): { lat: number; lng: number } | null {
  if (value && typeof value === 'object' && 'coordinates' in value) {
    const c = (value as { coordinates: unknown }).coordinates
    if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') return { lng: c[0], lat: c[1] }
    return null
  }
  if (typeof value !== 'string' || !/^[0-9a-fA-F]+$/.test(value) || value.length < 42) return null
  const bytes = new Uint8Array(value.match(/../g)!.map((h) => parseInt(h, 16)))
  const view = new DataView(bytes.buffer)
  const le = bytes[0] === 1
  const type = view.getUint32(1, le)
  let offset = 5
  if (type & 0x20000000) offset += 4 // SRID is present
  if ((type & 0xff) !== 1 || bytes.length < offset + 16) return null // not a point
  const lng = view.getFloat64(offset, le)
  const lat = view.getFloat64(offset + 8, le)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

type Doc = {
  id: string
  doc_type: string
  file_path: string
  uploaded_at: string
  result: 'pending' | 'accepted' | 'rejected'
}

type RequiredDoc = { doc_type: string; label: string; required: boolean }

type AuditRow = {
  id: number
  old_value: string | null
  new_value: string | null
  reason: string | null
  actor_role: string | null
  changed_at: string
}

const CHECKS = [
  'Registration document checked',
  'NGO Darpan ID checked on the portal (orphanages)',
  'Phone number verified by call',
]

// Status pill colours, taken from the Stitch admin_verification_queue screen.
const STATUS_STYLE: Record<string, string> = {
  pending: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
  verified_docs: 'bg-primary-fixed text-on-primary-fixed-variant',
  verified_visited: 'bg-primary-fixed text-on-primary-fixed-variant',
  trusted: 'bg-primary-fixed text-on-primary-fixed-variant',
  expired: 'bg-surface-container-high text-on-surface-variant',
  suspended: 'bg-error-container text-on-error-container',
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  verified_docs: 'Verified',
  verified_visited: 'Verified (visited)',
  trusted: 'Trusted',
  expired: 'Expired',
  suspended: 'Rejected',
}

function StatusPill({ status, big = false }: { status: string; big?: boolean }) {
  return (
    <span
      className={`${big ? 'px-4 py-1.5 font-label-md text-label-md' : 'px-3 py-1 font-label-sm text-label-sm'} rounded-full shrink-0 ${STATUS_STYLE[status] ?? 'bg-surface-container text-on-surface-variant'}`}
    >
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

function TypePill({ type }: { type: string }) {
  return (
    <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm">
      {type === 'orphanage' ? 'Orphanage' : 'Old-age home'}
    </span>
  )
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

function daysAgo(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  return d <= 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`
}

export default function AdminQueue() {
  const navigate = useNavigate()

  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [tab, setTab] = useState<'pending' | 'all'>('pending')
  const [list, setList] = useState<Institution[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [docs, setDocs] = useState<Doc[]>([])
  const [required, setRequired] = useState<RequiredDoc[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [checked, setChecked] = useState<boolean[]>(CHECKS.map(() => false))
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), 6000)
    return () => clearTimeout(t)
  }, [message])

  async function signOut() {
    await supabase.auth.signOut()
    navigate('/', { replace: true })
  }

  const selected = useMemo(() => list.find((i) => i.id === selectedId) ?? null, [list, selectedId])

  // 1. Only admins see this page.
  useEffect(() => {
    supabase.rpc('is_admin').then(({ data, error }) => {
      if (error || data !== true) {
        navigate('/', { replace: true })
      } else {
        setAllowed(true)
      }
    })
  }, [navigate])

  // 2. Load the list.
  async function loadList() {
    let query = supabase
      .from('institutions')
      .select('id, name, type, address, contact_person, contact_phone, status, created_at, expires_at, location')
      .order('created_at', { ascending: true })
    if (tab === 'pending') query = query.eq('status', 'pending')
    const { data, error } = await query
    if (error) {
      setMessage({ kind: 'error', text: error.message })
      return
    }
    setList(data ?? [])
    if (selectedId && !(data ?? []).some((i) => i.id === selectedId)) setSelectedId(null)
  }

  useEffect(() => {
    if (allowed) loadList()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, tab])

  // 3. Load the selected home's documents, checklist labels and history.
  useEffect(() => {
    setDocs([])
    setAudit([])
    setChecked(CHECKS.map(() => false))
    setRejecting(false)
    setRejectReason('')
    if (!selected) return

    supabase
      .from('institution_documents')
      .select('id, doc_type, file_path, uploaded_at, result')
      .eq('institution_id', selected.id)
      .order('uploaded_at', { ascending: true })
      .then(({ data }) => setDocs(data ?? []))

    supabase
      .from('required_documents')
      .select('doc_type, label, required')
      .eq('institution_type', selected.type)
      .order('sort_order')
      .then(({ data }) => setRequired(data ?? []))

    supabase
      .from('audit_log')
      .select('id, old_value, new_value, reason, actor_role, changed_at')
      .eq('row_id', selected.id)
      .order('id', { ascending: false })
      .then(({ data }) => setAudit(data ?? []))
  }, [selected])

  // Open a document through a short-lived signed link (never a public URL).
  async function viewDoc(doc: Doc) {
    const { data, error } = await supabase.storage
      .from('institution-docs')
      .createSignedUrl(doc.file_path, 60)
    if (error || !data) {
      setMessage({ kind: 'error', text: 'Could not open the file. Link expired or missing; click again.' })
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  async function approve() {
    if (!selected) return
    setBusy(true)
    setMessage(null)
    const reason = CHECKS.filter((_, i) => checked[i]).join('; ') || 'Approved'
    const { error } = await supabase.rpc('approve_institution', { p_id: selected.id, p_reason: reason })
    setBusy(false)
    if (error) {
      setMessage({ kind: 'error', text: error.message })
    } else {
      setMessage({ kind: 'ok', text: `${selected.name} approved for 12 months.` })
      await loadList()
    }
  }

  async function reject() {
    if (!selected) return
    if (rejectReason.trim().length < 3) {
      setMessage({ kind: 'error', text: 'Please write a reason (at least 3 characters).' })
      return
    }
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.rpc('reject_institution', { p_id: selected.id, p_reason: rejectReason.trim() })
    setBusy(false)
    if (error) {
      setMessage({ kind: 'error', text: error.message })
    } else {
      setMessage({ kind: 'ok', text: `${selected.name} rejected.` })
      setRejecting(false)
      await loadList()
    }
  }

  async function runMatching() {
    setBusy(true)
    setMessage(null)
    const { data, error } = await supabase.functions.invoke('run-matching')
    setBusy(false)
    if (error) {
      setMessage({ kind: 'error', text: `Matching failed: ${error.message}` })
    } else {
      const saved = typeof data === 'object' && data && 'saved' in data ? (data as { saved: number }).saved : data
      setMessage({ kind: 'ok', text: `Matching ran. New suggestions saved: ${saved ?? 'done'}.` })
    }
  }

  if (allowed === null) {
    return (
      <div className="bg-surface min-h-screen flex items-center justify-center">
        <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
      </div>
    )
  }

  const labelFor = (docType: string) => required.find((r) => r.doc_type === docType)?.label ?? docType
  const missingRequired = required.filter((r) => r.required && !docs.some((d) => d.doc_type === r.doc_type))
  const canDecide = selected && (selected.status === 'pending' || selected.status === 'expired')


  const tabClass = (active: boolean) =>
    `px-space-md py-space-sm rounded-lg font-label-md text-label-md transition-colors ${
      active ? 'bg-primary-container text-on-primary-container font-bold' : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
    }`

  return (
    <div className="bg-surface font-body-md text-body-md text-on-surface min-h-screen flex flex-col">
      {/* Header (from Stitch). The nav is our two real tabs */}
      <header className="fixed top-0 w-full z-50 bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 max-w-7xl mx-auto px-6 lg:px-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary">health_and_safety</span>
            <span className="font-title-md text-title-md text-on-surface tracking-tight">CareBridge Admin</span>
          </div>
          <nav className="flex items-center gap-space-sm">
            <button type="button" className={tabClass(tab === 'pending')} onClick={() => setTab('pending')}>Verification Queue</button>
            <button type="button" className={tabClass(tab === 'all')} onClick={() => setTab('all')}>All Care Homes</button>
          </nav>
          <div className="flex items-center gap-space-sm">
            <button
              type="button"
              onClick={runMatching}
              disabled={busy}
              className="hidden sm:flex items-center gap-1.5 px-space-md py-space-sm rounded-lg bg-surface-container-low text-primary font-label-md text-label-md hover:bg-surface-container transition-colors disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">hub</span>
              Run matching
            </button>
            <button
              type="button"
              onClick={signOut}
              aria-label="Sign out"
              className="w-9 h-9 rounded-full bg-primary flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-on-primary text-[18px]">logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="w-full pt-16 bg-surface flex-1">
        <div className="max-w-7xl mx-auto w-full px-6 lg:px-12 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* LEFT: the queue */}
            <section className="lg:col-span-5 flex flex-col gap-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <h1 className="font-headline-md text-headline-md text-on-surface truncate">
                    {tab === 'pending' ? 'Pending Institutions' : 'All Care Homes'}
                  </h1>
                  {tab === 'pending' && (
                    <span className="px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant font-label-sm text-label-sm shrink-0">
                      {list.length} Pending
                    </span>
                  )}
                </div>
                <span className="font-label-sm text-label-sm text-on-surface-variant shrink-0 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">sort</span>
                  Oldest first
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {list.length === 0 ? (
                  <p className="p-5 rounded-xl bg-surface-container-low font-body-md text-body-md text-on-surface-variant">
                    {tab === 'pending' ? 'Nothing waiting for verification.' : 'No institutions yet.'}
                  </p>
                ) : (
                  list.map((i) => {
                    const active = selectedId === i.id
                    return (
                      <button
                        key={i.id}
                        type="button"
                        onClick={() => setSelectedId(i.id)}
                        className={`w-full text-left p-5 rounded-xl transition-all duration-200 flex flex-col gap-3 relative overflow-hidden ${
                          active ? 'bg-surface-container-lowest shadow-md' : 'bg-surface-container-low hover:bg-surface-container-lowest hover:shadow-sm'
                        }`}
                      >
                        {active && <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary-container"></div>}
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="font-title-md text-title-md text-on-surface min-w-0 truncate">{i.name}</h2>
                          <StatusPill status={i.status} />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <TypePill type={i.type} />
                          <span className="font-body-sm text-body-sm text-on-surface-variant">
                            Submitted {new Date(i.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })} • {daysAgo(i.created_at)}
                          </span>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </section>

            {/* RIGHT: the selected home */}
            <section className="lg:col-span-7 bg-surface-container-lowest rounded-xl shadow-md p-6 lg:p-8 flex flex-col gap-8">
              {!selected ? (
                <div className="flex flex-col items-center text-center gap-3 py-12">
                  <span className="material-symbols-outlined text-[40px] text-outline">inbox</span>
                  <p className="font-body-md text-body-md text-on-surface-variant">Select an institution from the list.</p>
                </div>
              ) : (
                <>
                  {/* Top header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 bg-surface-container-low -mx-6 -mt-6 lg:-mx-8 lg:-mt-8 px-6 pt-6 lg:px-8 lg:pt-8 rounded-t-xl">
                    <div className="flex flex-col gap-2 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <TypePill type={selected.type} />
                        <span className="font-label-md text-label-md text-on-surface-variant">Registered {fmtDate(selected.created_at)}</span>
                      </div>
                      <h2 className="font-headline-lg text-headline-lg text-on-surface truncate">{selected.name}</h2>
                      {selected.expires_at && (
                        <span className="font-body-sm text-body-sm text-on-surface-variant">Verified until {fmtDate(selected.expires_at)}</span>
                      )}
                    </div>
                    <div className="self-start"><StatusPill status={selected.status} big /></div>
                  </div>

                  {/* Details */}
                  <div className="flex flex-col gap-4">
                    <h3 className="font-title-md text-title-md text-on-surface">Institution Details</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-surface-container-low p-5 rounded-xl">
                      <div className="md:col-span-2 flex items-start gap-3">
                        <span className="material-symbols-outlined text-primary mt-0.5">location_on</span>
                        <div className="flex flex-col">
                          <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">Full Address</span>
                          <span className="font-body-md text-body-md text-on-surface">{selected.address}</span>
                        </div>
                      </div>
                      {(() => {
                        const pin = pinOf(selected.location)
                        return pin ? (
                          <div className="md:col-span-2 flex flex-col gap-2">
                            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
                              Map pin (check it matches the address)
                            </span>
                            <LocationPreview lat={pin.lat} lng={pin.lng} accuracy={null} />
                          </div>
                        ) : null
                      })()}
                      <div className="flex items-start gap-3">
                        <span className="material-symbols-outlined text-primary mt-0.5">person</span>
                        <div className="flex flex-col">
                          <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">Contact Person</span>
                          <span className="font-body-md text-body-md text-on-surface">{selected.contact_person}</span>
                        </div>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="material-symbols-outlined text-primary mt-0.5">call</span>
                        <div className="flex flex-col">
                          <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">Contact Phone</span>
                          <a className="font-body-md text-body-md text-primary underline underline-offset-4" href={`tel:${selected.contact_phone}`}>
                            {selected.contact_phone}
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Documents */}
                  <div className="flex flex-col gap-4">
                    <h3 className="font-title-md text-title-md text-on-surface">Uploaded Documents</h3>
                    <div className="flex flex-col gap-3">
                      {docs.length === 0 && (
                        <p className="p-4 rounded-xl bg-surface-container-low font-body-md text-body-md text-on-surface-variant">No documents uploaded.</p>
                      )}
                      {docs.map((d) => {
                        const req = required.find((r) => r.doc_type === d.doc_type)?.required
                        const isImage = /\.(jpe?g|png)$/i.test(d.file_path)
                        return (
                          <div key={d.id} className="flex items-center justify-between gap-4 p-4 rounded-xl bg-surface-container-low">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={`w-10 h-10 rounded-lg ${req ? 'bg-primary-fixed' : 'bg-secondary-container'} flex items-center justify-center shrink-0`}>
                                <span className={`material-symbols-outlined ${req ? 'text-on-primary-fixed' : 'text-on-secondary-container'}`}>
                                  {isImage ? 'image' : 'description'}
                                </span>
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="font-label-lg text-label-lg text-on-surface truncate">
                                  {labelFor(d.doc_type)} {req === undefined ? '' : req ? '(Required)' : '(Optional)'}
                                </span>
                                <span className="font-body-sm text-body-sm text-on-surface-variant">
                                  {isImage ? 'Image' : 'PDF'} • Uploaded {new Date(d.uploaded_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => viewDoc(d)}
                              className="px-4 py-2 rounded-lg bg-surface-container-lowest text-primary font-label-md text-label-md shadow-sm hover:bg-primary-fixed transition-colors shrink-0 flex items-center gap-1.5"
                            >
                              <span className="material-symbols-outlined text-[18px]">visibility</span>
                              View
                            </button>
                          </div>
                        )
                      })}
                      {missingRequired.length > 0 && (
                        <p className="p-4 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed-variant font-body-sm text-body-sm flex items-start gap-2">
                          <span className="material-symbols-outlined text-[18px]">warning</span>
                          Missing required: {missingRequired.map((r) => r.label).join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Checklist + actions */}
                  {canDecide && (
                    <>
                      <div className="flex flex-col gap-4">
                        <h3 className="font-title-md text-title-md text-on-surface">Verification Checklist</h3>
                        <div className="flex flex-col gap-3">
                          {CHECKS.map((c, i) => (
                            <label key={c} className="flex items-center gap-4 p-4 rounded-xl bg-surface-container-low hover:bg-surface-container cursor-pointer transition-colors select-none">
                              <input
                                type="checkbox"
                                className="w-6 h-6 accent-primary rounded cursor-pointer shrink-0"
                                checked={checked[i]}
                                onChange={(e) => setChecked(checked.map((v, j) => (j === i ? e.target.checked : v)))}
                              />
                              <span className="font-body-md text-body-md text-on-surface">{c}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-4 pt-2">
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
                          <button
                            type="button"
                            onClick={approve}
                            disabled={busy || !checked.every(Boolean)}
                            title={checked.every(Boolean) ? '' : 'Tick every check first'}
                            className="flex-1 min-h-[52px] px-6 rounded-xl bg-primary-container text-on-primary-container font-label-lg text-label-lg hover:bg-primary transition-colors flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 disabled:hover:bg-primary-container"
                          >
                            <span className="material-symbols-outlined">check_circle</span>
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejecting(!rejecting)}
                            disabled={busy}
                            className="flex-1 min-h-[52px] px-6 rounded-xl bg-surface-container-low text-on-surface font-label-lg text-label-lg hover:bg-surface-container transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                          >
                            <span className="material-symbols-outlined">cancel</span>
                            Reject with reason
                          </button>
                        </div>
                        {!checked.every(Boolean) && (
                          <p className="font-body-sm text-body-sm text-on-surface-variant">Tick all three checks to enable Approve.</p>
                        )}

                        {rejecting && (
                          <div className="flex flex-col gap-4 p-5 rounded-xl bg-error-container/40">
                            <label className="font-label-md text-label-md text-on-surface" htmlFor="reject-reason">Reason for Rejection</label>
                            <textarea
                              id="reject-reason"
                              rows={3}
                              maxLength={500}
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="e.g. Registration number not found on the state portal"
                              className="w-full p-4 rounded-xl bg-surface-container-lowest font-body-md text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none shadow-sm"
                            />
                            <div className="flex justify-end gap-3">
                              <button
                                type="button"
                                onClick={() => setRejecting(false)}
                                className="min-h-[48px] px-5 rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-label-md hover:bg-surface-container transition-colors"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={reject}
                                disabled={busy}
                                className="min-h-[48px] px-6 rounded-xl bg-error text-on-error font-label-md text-label-md hover:opacity-90 transition-opacity disabled:opacity-50"
                              >
                                Confirm Rejection
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* History (from audit_log) */}
                  <div className="flex flex-col gap-4">
                    <h3 className="font-title-md text-title-md text-on-surface">History</h3>
                    {audit.length === 0 ? (
                      <p className="font-body-sm text-body-sm text-on-surface-variant">No changes recorded.</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {audit.map((a) => (
                          <li key={a.id} className="p-3 rounded-lg bg-surface-container-low font-body-sm text-body-sm text-on-surface">
                            <span className="text-on-surface-variant">{fmtDate(a.changed_at)}</span>{' '}
                            {a.old_value ?? 'registered'} → <strong>{a.new_value}</strong>
                            {a.reason && <span className="text-on-surface-variant"> · {a.reason}</span>}
                            {a.actor_role === 'postgres' && <span className="text-outline"> · changed by hand in SQL</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      </main>

      <footer className="w-full bg-surface-container-low py-space-xl">
        <div className="max-w-7xl mx-auto px-6 lg:px-12 text-center text-on-surface-variant font-body-sm text-body-sm">
          CareBridge • Admin
        </div>
      </footer>

      {/* Toast (from Stitch) */}
      {message && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-3.5 rounded-xl bg-inverse-surface text-inverse-on-surface shadow-xl font-label-md text-label-md max-w-[90vw]"
        >
          <span className={`material-symbols-outlined ${message.kind === 'ok' ? 'text-inverse-primary' : 'text-error-container'}`}>
            {message.kind === 'ok' ? 'check_circle' : 'error'}
          </span>
          <span>{message.text}</span>
        </div>
      )}
    </div>
  )
}
