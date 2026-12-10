// web/src/pages/PledgeNew.tsx  (route "/pledge/new?post=<need post id>")
// A donor promises some of a need. Stitch style (same tokens as browse_needs).
//
// Browse should link here as:
//   /pledge/new?post=<post_id>&left=<remaining_quantity>&home=<institution_name>&km=<distance>
// "left" and "home" are only for display: donors can't read the home's row or
// other people's pledges. create_pledge() checks the real remaining amount and
// refuses anything too large with a readable message.

import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type NeedPost = {
  id: string
  kind: 'need' | 'surplus'
  item: string
  unit: string
  quantity: number
  fulfilled_quantity: number
  status: string
}

export default function PledgeNew() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const postId = params.get('post')
  const homeName = params.get('home')
  const leftParam = Number(params.get('left'))
  // Distance from Browse. The exact location is shown only after pledging (Pledge status).
  const kmParam = Number(params.get('km'))
  const km = params.get('km') !== null && Number.isFinite(kmParam) && kmParam >= 0 ? kmParam : null

  const [post, setPost] = useState<NeedPost | null>(null)
  const [loading, setLoading] = useState(true)
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) {
        navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true })
        return
      }
      if (!postId) {
        setError('No item was chosen. Go back to Browse and tap "I can give this".')
        setLoading(false)
        return
      }
      const { data, error } = await supabase
        .from('posts')
        .select('id, kind, item, unit, quantity, fulfilled_quantity, status')
        .eq('id', postId)
        .maybeSingle()
      if (cancelled) return
      if (error || !data) {
        setError('This need is no longer available.')
      } else if (data.kind !== 'need' || data.status !== 'open') {
        setError('This need is no longer open.')
      } else {
        setPost(data as NeedPost)
      }
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [postId, navigate, location.pathname, location.search])

  // Upper limit for the stepper. The database has the final say.
  const maxFromPost = post ? Math.max(0, Number(post.quantity) - Number(post.fulfilled_quantity)) : 0
  const max = post
    ? Number.isFinite(leftParam) && leftParam > 0
      ? Math.min(leftParam, maxFromPost)
      : maxFromPost
    : 0

  async function pledge() {
    if (!post) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('create_pledge', {
      p_need_post_id: post.id,
      p_quantity: qty,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    navigate(`/pledge/${data as string}`, { replace: true })
  }

  const step = (d: number) => setQty((q) => Math.min(max, Math.max(1, q + d)))

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter md:max-w-[720px] md:px-8 md:pt-10">
        <div className="flex flex-col w-full pb-8">
          <header className="flex flex-col gap-space-xs mb-space-lg mt-space-sm md:mt-0 md:mb-8">
            <div className="flex items-center gap-space-sm mb-space-xs">
              <button
                type="button"
                aria-label="Go back"
                onClick={() => navigate(-1)}
                className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-headline-sm">arrow_back</span>
              </button>
              <span className="font-label-sm text-label-sm text-primary uppercase tracking-wider">Pledge an item</span>
            </div>
            <h1 className="font-headline-md text-headline-md md:font-headline-lg md:text-headline-lg text-on-surface">How much can you bring?</h1>
          </header>

          {loading ? (
            <div className="flex justify-center py-12">
              <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
            </div>
          ) : !post ? (
            <div className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-md">
              <p className="font-body-md text-body-md text-on-surface-variant">{error}</p>
              <Link
                to="/browse"
                className="w-full h-[52px] bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined">explore</span>
                Back to Browse
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-space-md md:gap-space-lg">
              {/* The need */}
              <section className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-sm md:p-space-lg md:border md:border-outline-variant">
                <div className="flex items-center gap-space-sm">
                  <div className="w-10 h-10 rounded-lg bg-surface-container-high text-primary flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined">night_shelter</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-label-md text-label-md text-on-surface truncate">{homeName ?? 'Verified care home'}</span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1">
                      <span className="material-symbols-outlined text-[16px] text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>verified</span>
                      Verified home
                      {km !== null && <span>· about {km} km from you</span>}
                    </span>
                  </div>
                </div>
                <h2 className="font-title-md text-title-md text-on-surface">{post.item}</h2>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  Still needed: <span className="font-label-lg text-label-lg text-primary">{max} {post.unit}</span>
                  {max < Number(post.quantity) && <span> (of {post.quantity})</span>}
                </p>
              </section>

              {max <= 0 ? (
                <p className="p-space-md rounded-lg bg-surface-container-low font-body-md text-body-md text-on-surface">
                  This need is already fully pledged. Thank you for checking.
                </p>
              ) : (
                <>
                  {/* Stepper */}
                  <section className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-sm md:p-space-lg md:border md:border-outline-variant">
                    <span className="font-label-md text-label-md text-on-surface">I'll bring</span>
                    <div className="flex items-center justify-between gap-space-md">
                      <button
                        type="button"
                        aria-label="Less"
                        onClick={() => step(-1)}
                        disabled={qty <= 1}
                        className="w-[52px] h-[52px] rounded-xl bg-surface-container-low text-primary flex items-center justify-center disabled:opacity-40"
                      >
                        <span className="material-symbols-outlined">remove</span>
                      </button>
                      <div className="flex items-baseline gap-2">
                        <input
                          aria-label="Quantity"
                          inputMode="decimal"
                          className="w-20 text-center font-headline-lg text-headline-lg text-on-surface bg-transparent focus:outline-none"
                          value={qty}
                          onChange={(e) => {
                            const n = Number(e.target.value)
                            if (Number.isFinite(n)) setQty(Math.min(max, Math.max(0, n)))
                          }}
                        />
                        <span className="font-title-md text-title-md text-on-surface-variant">{post.unit}</span>
                      </div>
                      <button
                        type="button"
                        aria-label="More"
                        onClick={() => step(1)}
                        disabled={qty >= max}
                        className="w-[52px] h-[52px] rounded-xl bg-surface-container-low text-primary flex items-center justify-center disabled:opacity-40"
                      >
                        <span className="material-symbols-outlined">add</span>
                      </button>
                    </div>
                  </section>

                  {error && (
                    <p role="alert" className="p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">
                      {error}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={pledge}
                    disabled={busy || qty <= 0 || qty > max}
                    className="w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {busy ? (
                      <span className="material-symbols-outlined animate-spin">progress_activity</span>
                    ) : (
                      <span className="material-symbols-outlined">volunteer_activism</span>
                    )}
                    I'll bring this
                  </button>
                  <p className="font-label-sm text-label-sm text-on-surface-variant text-center flex items-center justify-center gap-1">
                    <span className="material-symbols-outlined text-[16px] text-primary">local_shipping</span>
                    You deliver it yourself. No money is involved.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
