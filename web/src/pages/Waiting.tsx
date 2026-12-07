// web/src/pages/Waiting.tsx  (route "/waiting")
// Converted from the Stitch export: waiting_for_verification/code.html
// Shows the signed-in home's real details. Invented content from Stitch
// (24-48 hour promise, estimated time, SMS alerts, helpline number) is removed.

import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type Home = {
  id: string
  name: string
  type: 'orphanage' | 'old_age_home'
  status: string
  contact_person: string
  contact_phone: string
}

const VERIFIED = ['verified_docs', 'verified_visited', 'trusted']

export default function Waiting() {
  const navigate = useNavigate()
  const [home, setHome] = useState<Home | null>(null)
  const [docLabels, setDocLabels] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data: auth } = await supabase.auth.getUser()
    const user = auth.user
    if (!user) {
      navigate('/login?next=/waiting', { replace: true })
      return
    }
    const { data: h, error: hErr } = await supabase
      .from('institutions')
      .select('id, name, type, status, contact_person, contact_phone')
      .eq('owner_id', user.id)
      .maybeSingle()
    if (hErr) {
      setError('Could not load your application. Please try again.')
      setLoading(false)
      return
    }
    if (!h) {
      navigate('/register', { replace: true })
      return
    }
    if (VERIFIED.includes(h.status)) {
      navigate('/my-posts', { replace: true })
      return
    }
    setHome(h as Home)

    const [{ data: docs }, { data: req }] = await Promise.all([
      supabase.from('institution_documents').select('doc_type').eq('institution_id', h.id),
      supabase.from('required_documents').select('doc_type, label').eq('institution_type', h.type),
    ])
    const labelOf = new Map((req ?? []).map((r: { doc_type: string; label: string }) => [r.doc_type, r.label]))
    const unique = Array.from(new Set((docs ?? []).map((d: { doc_type: string }) => d.doc_type)))
    setDocLabels(unique.map((t) => labelOf.get(t) ?? t))
    setLoading(false)
  }, [navigate])

  useEffect(() => {
    load()
  }, [load])

  async function signOut() {
    await supabase.auth.signOut()
    navigate('/', { replace: true })
  }

  if (loading && !home) {
    return (
      <div className="bg-surface min-h-screen flex items-center justify-center">
        <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
      </div>
    )
  }

  const suspended = home?.status === 'suspended'
  const expired = home?.status === 'expired'

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter md:max-w-[640px] lg:max-w-[1100px] md:px-8">
        <div className="flex flex-col w-full pb-8">
          {/* Top bar */}
          <div className="flex items-center justify-between py-space-sm mb-space-md md:py-6 md:mb-8">
            <div className="flex items-center gap-space-sm">
              <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-on-primary shadow-sm">
                <span className="material-symbols-outlined text-title-md" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline-sm text-headline-sm text-primary tracking-tight">CareBridge</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">Care home network</span>
              </div>
            </div>
            <button type="button" onClick={signOut}
              className="flex items-center gap-space-xs px-space-sm py-1 rounded-full bg-surface-container-high text-on-surface-variant">
              <span className="material-symbols-outlined text-[16px]">logout</span>
              <span className="font-label-sm text-label-sm">Sign out</span>
            </button>
          </div>

          {/* Hero */}
          <div className="flex flex-col items-center text-center mb-space-lg md:mb-10">
            <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full ${suspended ? 'bg-error-container text-on-error-container' : 'bg-tertiary-fixed text-on-tertiary-fixed'} mb-space-md shadow-sm`}>
              <span className={`material-symbols-outlined text-[16px] ${suspended ? '' : 'animate-spin'}`} style={{ animationDuration: '4s' }}>
                {suspended ? 'block' : 'hourglass_top'}
              </span>
              <span className="font-label-sm text-label-sm tracking-wide">
                Status: {suspended ? 'Not approved' : expired ? 'Verification expired' : 'Pending Verification'}
              </span>
            </div>
            <div className="relative mb-space-md">
              <div className="w-20 h-20 rounded-full bg-secondary-container flex items-center justify-center text-primary-container shadow-sm mx-auto">
                <span className="material-symbols-outlined text-[40px]" style={{ fontVariationSettings: "'FILL' 1" }}>mark_email_read</span>
              </div>
              <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-tertiary-container text-on-tertiary flex items-center justify-center shadow-md">
                <span className="material-symbols-outlined text-[18px]">schedule</span>
              </div>
            </div>
            <h1 className="font-headline-md text-headline-md md:font-headline-lg md:text-headline-lg text-on-surface mb-space-xs font-semibold">
              {suspended ? 'Application Not Approved' : 'Application Under Review'}
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-[380px] md:max-w-[560px] leading-relaxed">
              {suspended ? (
                <>A CareBridge admin could not approve <span className="font-semibold text-on-surface">{home?.name}</span>. Please contact the CareBridge team.</>
              ) : (
                <>Thank you for registering <span className="font-semibold text-on-surface">{home?.name}</span>. A CareBridge admin checks your documents before your home can post needs and surplus.</>
              )}
            </p>
          </div>

          {error && (
            <p role="alert" className="mb-space-md p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">{error}</p>
          )}

          <div className="flex flex-col gap-space-md lg:grid lg:grid-cols-2 lg:gap-6">
            {/* Progress */}
            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm md:p-space-lg md:border md:border-outline-variant lg:col-span-2">
              <div className="flex items-center justify-between pb-space-sm mb-space-sm border-b border-surface-container">
                <div className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-primary text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>shield</span>
                  <span className="font-label-md text-label-md text-on-surface">Review Progress</span>
                </div>
                <span className="font-label-sm text-label-sm text-primary font-semibold">Step 2 of 3</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 rounded-full bg-primary"></div>
                <div className={`h-2 flex-1 rounded-full ${suspended ? 'bg-error' : 'bg-tertiary-container animate-pulse'}`}></div>
                <div className="h-2 flex-1 rounded-full bg-surface-container-high"></div>
              </div>
            </div>

            {/* Summary */}
            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm md:p-space-lg md:border md:border-outline-variant lg:col-start-1 lg:row-start-2 lg:row-span-2 lg:self-start">
              <div className="flex items-center justify-between mb-space-md">
                <h2 className="font-title-md text-title-md text-on-surface">Application Summary</h2>
                <span className="font-label-sm text-label-sm bg-surface-container px-2.5 py-0.5 rounded-full text-secondary">
                  ID: {home?.id.slice(0, 8).toUpperCase()}
                </span>
              </div>
              <div className="flex flex-col gap-space-sm">
                <div className="flex items-start gap-space-sm p-space-sm rounded-lg bg-surface-container-low">
                  <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                    <span className="material-symbols-outlined text-[20px]">domain</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">Organisation &amp; Type</span>
                    <span className="font-label-md text-label-md text-on-surface font-semibold truncate">{home?.name}</span>
                    <span className="font-body-sm text-body-sm text-secondary">{home?.type === 'orphanage' ? 'Orphanage' : 'Old-age home'}</span>
                  </div>
                </div>
                <div className="flex items-start gap-space-sm p-space-sm rounded-lg bg-surface-container-low">
                  <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                    <span className="material-symbols-outlined text-[20px]">assignment_turned_in</span>
                  </div>
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">Uploaded Documents</span>
                    <span className="font-label-md text-label-md text-on-surface font-semibold">
                      {docLabels.length} {docLabels.length === 1 ? 'document' : 'documents'} received
                    </span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {docLabels.map((l) => (
                        <span key={l} className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm text-[11px]">{l}</span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-space-sm p-space-sm rounded-lg bg-surface-container-low">
                  <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                    <span className="material-symbols-outlined text-[20px]">person</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">Contact Person</span>
                    <span className="font-label-md text-label-md text-on-surface font-semibold truncate">{home?.contact_person}</span>
                    <span className="font-body-sm text-body-sm text-secondary">{home?.contact_phone}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Roadmap */}
            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm md:p-space-lg md:border md:border-outline-variant lg:col-start-2 lg:row-start-2 lg:self-start">
              <h2 className="font-title-md text-title-md text-on-surface mb-space-md">What happens next</h2>
              <div className="relative flex flex-col gap-space-lg pl-2">
                <div className="flex items-start gap-space-md relative">
                  <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary shrink-0 z-10 shadow-sm">
                    <span className="material-symbols-outlined text-[18px]">check</span>
                  </div>
                  <div className="flex flex-col flex-1 pt-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-label-md text-label-md text-on-surface">Application &amp; Documents Submitted</span>
                      <span className="font-label-sm text-label-sm text-primary">Done</span>
                    </div>
                    <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">Your details and documents are stored privately.</p>
                  </div>
                </div>
                <div className="flex items-start gap-space-md relative">
                  <div className="w-8 h-8 rounded-full bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0 z-10 shadow-sm">
                    <span className="material-symbols-outlined text-[18px] animate-pulse">sync</span>
                  </div>
                  <div className="flex flex-col flex-1 pt-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-label-md text-label-md text-on-surface font-semibold">Document Check</span>
                      <span className="font-label-sm text-label-sm text-tertiary font-semibold">{suspended ? 'Stopped' : 'In Progress'}</span>
                    </div>
                    <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">An admin checks your registration documents.</p>
                  </div>
                </div>
                <div className="flex items-start gap-space-md relative">
                  <div className="w-8 h-8 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0 z-10">
                    <span className="material-symbols-outlined text-[18px]">lock</span>
                  </div>
                  <div className="flex flex-col flex-1 pt-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-label-md text-label-md text-on-surface-variant">Posting Unlocked</span>
                      <span className="font-label-sm text-label-sm text-on-surface-variant">Upcoming</span>
                    </div>
                    <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                      Post what you need, share your surplus, and receive matches with other homes.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Privacy */}
            <div className="bg-surface-container-low rounded-xl p-space-md flex gap-space-md items-start md:p-space-lg lg:col-start-2 lg:row-start-3 lg:self-start">
              <div className="w-10 h-10 rounded-full bg-surface-container-highest text-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]" style={{ fontVariationSettings: "'FILL' 1" }}>health_and_safety</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-label-md text-label-md text-on-surface font-semibold">Human Dignity &amp; Privacy First</span>
                <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                  We never collect identifiable details or photos of children or residents.
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col gap-space-sm pt-space-xs md:flex-row md:justify-center md:gap-4 md:pt-4 lg:col-span-2">
              <button type="button" onClick={load} disabled={loading}
                className="w-full md:w-auto md:px-8 h-[52px] bg-primary text-on-primary font-label-lg text-label-lg rounded-xl flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-70">
                <span className={`material-symbols-outlined text-[20px] ${loading ? 'animate-spin' : ''}`}>refresh</span>
                Check status again
              </button>
              <button type="button" onClick={() => navigate('/')}
                className="w-full md:w-auto md:px-8 h-[52px] bg-surface-container-lowest text-on-surface font-label-lg text-label-lg rounded-xl flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform">
                <span className="material-symbols-outlined text-[20px] text-primary">arrow_back</span>
                Back to home page
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
