// web/src/pages/MyPosts.tsx
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatQty, formatQtyUnit } from '../lib/formatQty'
import StatusBadge from '../components/StatusBadge'

// Class names copied from Stitch's my_posts/code.html (our theme.css defines them).
const cls = {
  page: 'min-h-screen bg-surface text-on-surface',
  wrap: 'flex flex-col gap-4 w-full max-w-[480px] mx-auto px-gutter py-4 md:max-w-[1200px] md:px-8 md:pt-10 md:pb-12 md:gap-6',
  headRow: 'flex items-center justify-between gap-3',
  title: 'font-headline-md text-headline-md md:font-headline-lg md:text-headline-lg text-on-surface truncate',
  homeName: 'flex items-center gap-1.5 text-on-surface-variant font-label-md text-label-md md:font-body-md md:text-body-md',
  newBtn:
    'h-12 px-4 md:h-14 md:px-6 rounded-xl bg-primary text-on-primary font-label-md text-label-md md:font-label-lg md:text-label-lg flex items-center gap-1.5 shadow-sm shrink-0 active:scale-[0.98] transition-transform',
  banner: 'p-4 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed-variant font-body-sm text-body-sm',
  tabs: 'bg-surface-container p-1.5 rounded-xl flex gap-1.5',
  tab: 'flex-1 h-12 rounded-lg text-on-surface-variant font-label-md text-label-md transition-all',
  tabActive:
    'flex-1 h-12 rounded-lg bg-surface-container-lowest text-primary font-label-md text-label-md shadow-sm transition-all',
  card: 'bg-surface-container-lowest rounded-xl p-4 shadow-sm flex flex-col gap-3 md:p-6 md:border md:border-outline-variant',
  chipRow: 'flex items-center justify-between gap-2 flex-wrap',
  chipNeed:
    'px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm inline-flex items-center gap-1',
  chipSurplus:
    'px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant font-label-sm text-label-sm inline-flex items-center gap-1',
  itemTitle: 'font-title-md text-title-md text-on-surface',
  meta: 'flex flex-col gap-1 text-on-surface-variant',
  metaRow: 'flex items-center gap-2',
  metaMain: 'font-body-md text-body-md',
  metaSub: 'font-body-sm text-body-sm',
  posted: 'font-label-sm text-label-sm text-outline pt-1',
  closeBtn:
    'h-[52px] rounded-xl bg-surface-container text-on-surface-variant font-label-md text-label-md flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform',
  pledgeBox: 'flex flex-col gap-3 border-t border-outline-variant pt-3',
  pledgeHead: 'flex items-center justify-between gap-2',
  pledgeText: 'font-body-sm text-body-sm text-on-surface',
  btnRow: 'flex items-center gap-2.5',
  confirmBtn:
    'flex-1 h-[52px] rounded-xl bg-primary text-on-primary font-label-md text-label-md active:scale-[0.98] transition-transform',
  problemBtn:
    'flex-1 h-[52px] rounded-xl bg-surface-container text-on-surface-variant font-label-md text-label-md active:scale-[0.98] transition-transform',
  empty:
    'bg-surface-container-lowest rounded-xl p-8 shadow-sm flex flex-col items-center text-center gap-5 md:max-w-[480px] md:w-full md:mx-auto',
  emptyIcon: 'w-20 h-20 rounded-full bg-primary-fixed flex items-center justify-center text-on-primary-fixed',
  emptyBtn:
    'w-full h-[52px] rounded-xl bg-primary text-on-primary font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform',
  hint: 'font-body-sm text-body-sm text-on-surface-variant',
  error: 'font-body-sm text-body-sm text-error',
}

const POST_COLS =
  'id, kind, category, item, quantity, unit, urgency, expires_at, status, created_at, fulfilled_quantity, given_quantity'
const PLEDGE_COLS = 'id, need_post_id, pledger_name, quantity, need_unit, status, dispute_reason, created_at'

type Post = {
  id: string; kind: 'need' | 'surplus'; item: string; quantity: number; unit: string
  urgency: string; expires_at: string | null; status: string; created_at: string
  fulfilled_quantity: number | null; given_quantity: number | null
}
type Pledge = {
  id: string; need_post_id: string; pledger_name: string; quantity: number
  need_unit: string; status: string
}

const VERIFIED = ['verified_docs', 'verified_visited', 'trusted']

function timeAgo(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

function niceDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function MyPosts() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'need' | 'surplus'>('need')
  const [posts, setPosts] = useState<Post[]>([])
  const [pledges, setPledges] = useState<Pledge[]>([])
  const [verified, setVerified] = useState(true)
  const [homeName, setHomeName] = useState('')
  const [instId, setInstId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (id: string) => {
    const { data: p, error: e1 } = await supabase
      .from('posts').select(POST_COLS)
      .eq('institution_id', id)
      .order('created_at', { ascending: false })
    if (e1) return setError(e1.message)
    setPosts((p ?? []) as Post[])

    const needIds = (p ?? []).filter((x) => x.kind === 'need').map((x) => x.id)
    if (needIds.length === 0) return setPledges([])
    const { data: pl, error: e2 } = await supabase
      .from('pledges').select(PLEDGE_COLS)
      .in('need_post_id', needIds)
      .order('created_at', { ascending: false })
    if (e2) return setError(e2.message)
    setPledges((pl ?? []) as Pledge[])
  }, [])

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return navigate('/login?next=/my-posts')
      const { data: id } = await supabase.rpc('my_institution_id')
      if (!id) return navigate('/register')
      setInstId(id)
      const { data: inst } = await supabase.from('institutions').select('name, status').eq('id', id).single()
      setHomeName(inst?.name ?? '')
      setVerified(VERIFIED.includes(inst?.status ?? ''))
      await load(id)
      setLoading(false)
    })()
  }, [navigate, load])

  async function closePost(id: string) {
    if (!window.confirm('Are you sure?')) return
    const { error: e } = await supabase.from('posts').update({ status: 'closed' }).eq('id', id)
    if (e) return setError(e.message)
    if (instId) load(instId)
  }

  async function act(pledgeId: string, action: 'confirm' | 'dispute') {
    let reason: string | undefined
    if (action === 'dispute') {
      reason = window.prompt('What went wrong?')?.trim()
      if (!reason) return
    }
    const { error: e } = await supabase.rpc('transition_pledge', {
      p_pledge_id: pledgeId, p_action: action, p_reason: reason,
    })
    if (e) return setError(e.message)
    if (instId) load(instId)
  }

  if (loading) return <p className={`${cls.page} p-4 ${cls.hint}`}>Loading…</p>

  const needCount = posts.filter((p) => p.kind === 'need').length
  const surplusCount = posts.filter((p) => p.kind === 'surplus').length
  const shown = posts.filter((p) => p.kind === tab)

  return (
    <div className={cls.page}>
      <div className={cls.wrap}>
        <div className={cls.headRow}>
          <div className="flex flex-col min-w-0">
            <h1 className={cls.title}>My Posts</h1>
            <div className={cls.homeName}>
              <span className="material-symbols-outlined text-[16px]">domain</span>
              <span className="truncate">{homeName}</span>
            </div>
          </div>
          <Link to="/post" className={cls.newBtn}>
            <span className="material-symbols-outlined text-[20px]">add</span>
            <span>New Post</span>
          </Link>
        </div>

        {!verified && (
          <div className={cls.banner}>
            Your home is waiting for approval. Posts stay as drafts until then.
          </div>
        )}

        {error && <p role="alert" className={cls.error}>{error}</p>}

        {posts.length === 0 ? (
          <div className={cls.empty}>
            <div className={cls.emptyIcon}>
              <span className="material-symbols-outlined text-[36px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                volunteer_activism
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="font-title-md text-title-md text-on-surface">No posts yet. Post your first need.</p>
              <p className={cls.hint}>
                Share what your care home needs or extra supplies you can offer to nearby homes.
              </p>
            </div>
            <Link to="/post" className={cls.emptyBtn}>
              <span className="material-symbols-outlined text-[20px]">add_circle</span>
              <span>Post Need or Surplus</span>
            </Link>
          </div>
        ) : (
          <>
            <div className={cls.tabs} role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'need'}
                className={tab === 'need' ? cls.tabActive : cls.tab} onClick={() => setTab('need')}>
                Needs ({needCount})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'surplus'}
                className={tab === 'surplus' ? cls.tabActive : cls.tab} onClick={() => setTab('surplus')}>
                Surplus ({surplusCount})
              </button>
            </div>

            {shown.length === 0 && (
              <p className={cls.hint}>No {tab === 'need' ? 'needs' : 'surplus'} posted yet.</p>
            )}

            <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">
              {shown.map((p) => {
                const isNeed = p.kind === 'need'
                const done = isNeed ? p.fulfilled_quantity : p.given_quantity
                const iconColor = isNeed ? 'text-primary' : 'text-tertiary'
                const expiryText = p.expires_at
                  ? `${isNeed ? 'Needed by' : 'Expires'}: ${niceDate(p.expires_at)}`
                  : isNeed ? 'No date set' : 'No expiry'
                const expiryIcon = p.expires_at ? (isNeed ? 'event_available' : 'schedule') : 'event_busy'
                const myPledges = isNeed ? pledges.filter((x) => x.need_post_id === p.id) : []

                return (
                  <article key={p.id} className={cls.card}>
                    <div className={cls.chipRow}>
                      <span className={isNeed ? cls.chipNeed : cls.chipSurplus}>
                        <span className="material-symbols-outlined text-[14px]">
                          {isNeed ? 'volunteer_activism' : 'redeem'}
                        </span>
                        {isNeed ? 'We Need' : 'We Have Extra'}
                      </span>
                      <StatusBadge status={p.status} />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <h2 className={cls.itemTitle}>{p.item}</h2>
                      <div className={cls.meta}>
                        <div className={cls.metaRow}>
                          <span className={`material-symbols-outlined text-[18px] ${iconColor}`}>inventory_2</span>
                          <span className={cls.metaMain}>{formatQtyUnit(p.quantity, p.unit)}</span>
                        </div>
                        <div className={cls.metaRow}>
                          <span className={`material-symbols-outlined text-[18px] ${iconColor}`}>
                            {isNeed ? 'download_done' : 'volunteer_activism'}
                          </span>
                          <span className={cls.metaSub}>
                            {isNeed ? 'Received' : 'Given'} so far: {formatQty(done ?? 0)} of {formatQtyUnit(p.quantity, p.unit)}
                          </span>
                        </div>
                        <div className={cls.metaRow}>
                          <span className={`material-symbols-outlined text-[18px] ${iconColor}`}>{expiryIcon}</span>
                          <span className={cls.metaSub}>{expiryText}</span>
                        </div>
                        <div className={cls.metaRow}>
                          <span className={`material-symbols-outlined text-[18px] ${iconColor}`}>priority_high</span>
                          <span className={cls.metaSub}>Urgency: {p.urgency}</span>
                        </div>
                      </div>
                      <span className={cls.posted}>Posted {timeAgo(p.created_at)}</span>
                    </div>

                    {myPledges.length > 0 && (
                      <div className={cls.pledgeBox}>
                        {myPledges.map((pl) => (
                          <div key={pl.id} className="flex flex-col gap-2">
                            <div className={cls.pledgeHead}>
                              <p className={cls.pledgeText}>{pl.pledger_name} · {formatQtyUnit(pl.quantity, pl.need_unit)}</p>
                              <StatusBadge status={pl.status} />
                            </div>
                            {pl.status === 'delivered' && (
                              <div className={cls.btnRow}>
                                <button type="button" className={cls.confirmBtn} onClick={() => act(pl.id, 'confirm')}>
                                  Confirm received
                                </button>
                                <button type="button" className={cls.problemBtn} onClick={() => act(pl.id, 'dispute')}>
                                  Report a problem
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {p.status === 'open' && (
                      <button type="button" className={cls.closeBtn} onClick={() => closePost(p.id)}>
                        <span className="material-symbols-outlined text-[18px]">close</span>
                        <span>Close</span>
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}