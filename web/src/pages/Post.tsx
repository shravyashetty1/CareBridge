import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { useSession } from '../hooks/useSession'
import { supabase } from '../lib/supabase'

type PostKind = 'need' | 'surplus'
type Urgency = 'low' | 'medium' | 'urgent'
type InstitutionType = 'orphanage' | 'old_age_home'

interface InstitutionSummary {
  id: string
  name: string
  type: InstitutionType
  address: string
  status: string
}

interface CategoryRow {
  slug: string
  name: string
  parent_slug: string | null
  perishable: boolean
  applies_to: 'orphanage' | 'old_age_home' | 'both'
  sort_order: number
}

const STANDARD_UNITS = ['kg', 'litres', 'pieces', 'packets', 'pairs', 'sets', 'boxes'] as const
const SKILLS_UNITS = ['sessions', 'hours'] as const
const VERIFIED_STATUSES = new Set(['verified_docs', 'verified_visited', 'trusted'])

const CATEGORY_ICONS: Record<string, string> = {
  food: 'restaurant',
  rice_grains: 'grain',
  cooked_food: 'lunch_dining',
  fruit_veg: 'nutrition',
  dairy: 'local_drink',
  clothes: 'apparel',
  toys_books: 'menu_book',
  school_supplies: 'backpack',
  medical_supplies: 'medical_services',
  hygiene: 'soap',
  mobility_aids: 'assist_walker',
  skills_teaching: 'school',
}

function todayLocalDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function toPlainError(message: string): string {
  const lower = message.toLowerCase()
  if (lower.includes('verified before posts can go live')) {
    return 'Your home must be verified before a post can go live.'
  }
  if (lower.includes('expiry date must be in the future')) {
    return 'Please choose a Use by date in the future.'
  }
  if (lower.includes('needs an expiry date')) {
    return 'Please add a Use by date for this item.'
  }
  if (lower.includes('not available for this type')) {
    return 'That category is not available for your type of care home.'
  }
  if (lower.includes('item')) {
    return 'Please enter an item name between 2 and 120 characters.'
  }
  if (lower.includes('quantity')) {
    return 'Please enter a quantity between 1 and 100,000.'
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Could not reach the server. Please check your connection and try again.'
  }
  return message
}

export default function Post() {
  const navigate = useNavigate()
  const { user, loading: sessionLoading } = useSession()

  const [pageLoading, setPageLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [institution, setInstitution] = useState<InstitutionSummary | null>(null)
  const [categories, setCategories] = useState<CategoryRow[]>([])

  const [kind, setKind] = useState<PostKind>('need')
  const [categorySlug, setCategorySlug] = useState('')
  const [item, setItem] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState<string>('kg')
  const [urgency, setUrgency] = useState<Urgency>('medium')
  const [expiresDate, setExpiresDate] = useState('')

  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const redirectTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (redirectTimer.current !== null) {
        window.clearTimeout(redirectTimer.current)
      }
    }
  }, [])

  // Load the signed-in user's home and allowed categories.
  useEffect(() => {
    if (sessionLoading) return
    if (!user) {
      navigate('/login?next=/post', { replace: true })
      return
    }

    let cancelled = false

    async function loadSetup() {
      setPageLoading(true)
      setLoadError(null)

      const { data: instId, error: idError } = await supabase.rpc('my_institution_id')
      if (cancelled) return
      if (idError) {
        setLoadError(toPlainError(idError.message))
        setPageLoading(false)
        return
      }
      if (!instId) {
        navigate('/register', { replace: true })
        return
      }

      const { data: instRow, error: instError } = await supabase
        .from('institutions')
        .select('id, name, type, address, status')
        .eq('id', instId)
        .single()

      if (cancelled) return
      if (instError || !instRow) {
        setLoadError(instError ? toPlainError(instError.message) : 'Could not load your care home.')
        setPageLoading(false)
        return
      }

      const home = instRow as InstitutionSummary
      const { data: catRows, error: catError } = await supabase
        .from('categories')
        .select('slug, name, parent_slug, perishable, applies_to, sort_order')
        .in('applies_to', ['both', home.type])
        .order('sort_order')

      if (cancelled) return
      if (catError) {
        setLoadError(toPlainError(catError.message))
        setPageLoading(false)
        return
      }

      const allowed = (catRows as CategoryRow[] | null) ?? []
      setInstitution(home)
      setCategories(allowed)
      if (allowed.length > 0) {
        setCategorySlug(allowed[0].slug)
        setUnit(allowed[0].slug === 'skills_teaching' ? 'sessions' : 'kg')
      }
      setPageLoading(false)
    }

    loadSetup()
    return () => {
      cancelled = true
    }
  }, [user, sessionLoading, navigate])

  const selectedCategory = useMemo(
    () => categories.find((c) => c.slug === categorySlug) ?? null,
    [categories, categorySlug],
  )

  const unitOptions = categorySlug === 'skills_teaching' ? SKILLS_UNITS : STANDARD_UNITS
  const needsUseBy = kind === 'surplus' && Boolean(selectedCategory?.perishable)
  const showDateField = kind === 'need' || needsUseBy
  const isVerified = institution ? VERIFIED_STATUSES.has(institution.status) : false

  function handleCategoryChange(slug: string) {
    setCategorySlug(slug)
    setFormError(null)
    if (slug === 'skills_teaching') {
      if (!(SKILLS_UNITS as readonly string[]).includes(unit)) setUnit('sessions')
    } else if (!(STANDARD_UNITS as readonly string[]).includes(unit)) {
      setUnit('kg')
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!institution || !selectedCategory || saving) return
    setFormError(null)

    const trimmedItem = item.trim()
    if (trimmedItem.length < 2 || trimmedItem.length > 120) {
      setFormError('Please enter an item name between 2 and 120 characters.')
      return
    }

    const parsedQty = Number(quantity)
    if (!Number.isFinite(parsedQty) || parsedQty <= 0 || parsedQty > 100000) {
      setFormError('Please enter a quantity greater than 0 and at most 100,000.')
      return
    }

    let expiresAtIso: string | null = null
    if (showDateField && expiresDate) {
      const parsedDate = new Date(`${expiresDate}T23:59:59`)
      if (Number.isNaN(parsedDate.getTime())) {
        setFormError('Please choose a valid date.')
        return
      }
      if (needsUseBy && parsedDate.getTime() <= Date.now()) {
        setFormError('Use by date must be in the future for perishable items.')
        return
      }
      if (kind === 'need' && parsedDate.getTime() <= Date.now()) {
        setFormError('Needed by date cannot be in the past.')
        return
      }
      expiresAtIso = parsedDate.toISOString()
    } else if (needsUseBy) {
      setFormError('Please add a Use by date for perishable extra items.')
      return
    }

    const nextStatus = isVerified ? 'open' : 'draft'
    setSaving(true)

    const { error: insertError } = await supabase.from('posts').insert({
      institution_id: institution.id,
      kind,
      category: selectedCategory.slug,
      item: trimmedItem,
      quantity: parsedQty,
      unit,
      urgency,
      expires_at: expiresAtIso,
      status: nextStatus,
    })

    if (insertError) {
      setSaving(false)
      setFormError(toPlainError(insertError.message))
      return
    }

    if (nextStatus === 'draft') {
      setDraftNote('Saved as a draft. It goes live once your home is approved.')
      redirectTimer.current = window.setTimeout(() => {
        navigate('/my-posts')
      }, 1500)
      return
    }

    navigate('/my-posts')
  }

  return (
    <main className="min-h-screen bg-surface text-on-surface font-body-md text-body-md flex flex-col">
      <div className="flex-1 flex flex-col w-full max-w-[480px] mx-auto px-gutter pb-8 pt-3 md:max-w-[720px] lg:max-w-[1200px] md:px-8 md:pt-10 md:pb-12">
        <div className="flex items-center justify-between py-2 mb-3 md:justify-start md:gap-4 md:py-0 md:mb-6">
          <button
            type="button"
            aria-label="Back to my posts"
            onClick={() => navigate('/my-posts')}
            className="flex items-center justify-center min-w-[52px] min-h-[52px] rounded-full bg-surface-container text-on-surface active:bg-surface-variant transition-colors"
          >
            <span className="material-symbols-outlined text-[24px]">arrow_back</span>
          </button>
          <div className="flex flex-col text-center flex-1 mx-2 min-w-0 md:text-left md:mx-0">
            <h1 className="font-headline-sm text-headline-sm md:font-headline-lg md:text-headline-lg text-on-surface truncate">New Post</h1>
            <span className="font-label-sm text-label-sm text-secondary">CareBridge</span>
          </div>
          <div className="w-[52px] md:hidden" aria-hidden="true" />
        </div>

        {sessionLoading || pageLoading ? (
          <div className="bg-surface-container-low p-4 rounded-xl text-on-surface-variant font-body-sm text-body-sm">
            Loading your care home details...
          </div>
        ) : loadError ? (
          <div className="p-4 rounded-xl bg-error-container text-on-error-container font-body-sm text-body-sm">
            {loadError}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col w-full lg:grid lg:grid-cols-2 lg:gap-x-8 lg:items-start">
            <div className="bg-surface-container-low p-4 rounded-xl mb-4 md:mb-6 md:p-5 lg:col-span-2">
              <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                Share items your home needs or extra supplies you can pass on to another verified care home.
              </p>
            </div>

            {/* Laptop: left column */}
            <div className="contents lg:flex lg:flex-col">
            {/* Kind toggle */}
            <div className="flex flex-col gap-2 mb-5">
              <label className="font-label-md text-label-md text-on-surface">Post Type</label>
              <div className="grid grid-cols-2 p-1 bg-surface-container-highest rounded-xl gap-1">
                <button
                  type="button"
                  aria-pressed={kind === 'need'}
                  onClick={() => {
                    setKind('need')
                    setFormError(null)
                  }}
                  className={
                    'flex flex-col items-center justify-center min-h-[52px] py-3 px-2 rounded-lg transition-all ' +
                    (kind === 'need'
                      ? 'bg-surface-container-lowest shadow-sm text-primary'
                      : 'text-secondary')
                  }
                >
                  <div className="flex items-center gap-1.5 font-label-md text-label-md">
                    <span className="material-symbols-outlined text-[18px]">volunteer_activism</span>
                    <span>We need</span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant mt-0.5">
                    Request items
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={kind === 'surplus'}
                  onClick={() => {
                    setKind('surplus')
                    setFormError(null)
                  }}
                  className={
                    'flex flex-col items-center justify-center min-h-[52px] py-3 px-2 rounded-lg transition-all ' +
                    (kind === 'surplus'
                      ? 'bg-surface-container-lowest shadow-sm text-primary'
                      : 'text-secondary')
                  }
                >
                  <div className="flex items-center gap-1.5 font-label-md text-label-md">
                    <span className="material-symbols-outlined text-[18px]">share</span>
                    <span>We have extra</span>
                  </div>
                  <span className="font-label-sm text-label-sm text-secondary mt-0.5">
                    Share surplus
                  </span>
                </button>
              </div>
            </div>

            {/* Category chips */}
            <div className="flex flex-col gap-2 mb-5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-label-md text-label-md text-on-surface">Select Category</label>
                {selectedCategory && (
                  <span className="font-label-sm text-label-sm text-primary truncate">
                    {selectedCategory.name}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {categories.map((cat) => {
                  const active = cat.slug === categorySlug
                  const icon = CATEGORY_ICONS[cat.slug] ?? 'inventory_2'
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleCategoryChange(cat.slug)}
                      className={
                        'flex items-center gap-3 min-h-[52px] p-3.5 rounded-xl font-label-md text-label-md shadow-sm transition-all text-left ' +
                        (active
                          ? 'bg-surface-container text-primary'
                          : 'bg-surface-container-lowest text-on-surface')
                      }
                    >
                      <div
                        className={
                          'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ' +
                          (active
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-container text-secondary')
                        }
                      >
                        <span className="material-symbols-outlined text-[22px]">{icon}</span>
                      </div>
                      <span className="font-label-md text-label-md text-on-surface truncate">
                        {cat.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            </div>

            {/* Laptop: right column */}
            <div className="contents lg:flex lg:flex-col">
            {/* Essential Fields */}
            <div className="flex flex-col gap-4 mb-5">
              {/* Item name */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="post-item">
                    Item Name <span className="text-error">*</span>
                  </label>
                  <span className="font-label-sm text-label-sm text-secondary">Be specific</span>
                </div>
                <input
                  id="post-item"
                  type="text"
                  maxLength={120}
                  required
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  placeholder="e.g., Rice, Winter blankets, Story books"
                  className="w-full h-[52px] px-4 rounded-xl bg-surface-container-lowest text-on-surface font-body-md text-body-md shadow-sm placeholder:text-outline-variant outline-none focus:bg-surface-bright focus:text-primary transition-colors"
                />
              </div>

              {/* Quantity and unit */}
              <div className="flex flex-col gap-1.5">
                <label className="font-label-md text-label-md text-on-surface" htmlFor="post-qty">
                  {kind === 'need' ? 'Quantity Needed' : 'Quantity Available'}{' '}
                  <span className="text-error">*</span>
                </label>
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-2">
                    <input
                      id="post-qty"
                      aria-label="Quantity amount"
                      type="number"
                      min="0.1"
                      max="100000"
                      step="any"
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full h-[52px] px-4 rounded-xl bg-surface-container-lowest text-on-surface font-title-md text-title-md shadow-sm outline-none focus:bg-surface-bright text-center"
                    />
                  </div>
                  <div className="col-span-3 relative">
                    <select
                      aria-label="Unit of measure"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      className="w-full h-[52px] pl-4 pr-10 rounded-xl bg-surface-container-lowest text-on-surface font-body-md text-body-md shadow-sm outline-none appearance-none focus:bg-surface-bright"
                    >
                      {unitOptions.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-secondary">
                      <span className="material-symbols-outlined text-[20px]">expand_more</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Urgency */}
              <div className="flex flex-col gap-2">
                <label className="font-label-md text-label-md text-on-surface">
                  Urgency <span className="text-error">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['low', 'medium', 'urgent'] as const).map((level) => {
                    const active = urgency === level
                    const label = level === 'low' ? 'Low' : level === 'medium' ? 'Medium' : 'Urgent'
                    const classes = active
                      ? level === 'urgent'
                        ? 'bg-tertiary text-on-tertiary'
                        : 'bg-primary text-on-primary'
                      : 'bg-surface-container-lowest text-secondary'
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setUrgency(level)}
                        className={`flex items-center justify-center gap-1 min-h-[52px] p-3 rounded-xl font-label-md text-label-md shadow-sm transition-all ${classes}`}
                      >
                        {level === 'urgent' && (
                          <span className="material-symbols-outlined text-[18px]">bolt</span>
                        )}
                        <span>{label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Use by / Needed by date */}
              {showDateField && (
                <div className="flex flex-col gap-2 p-4 rounded-xl bg-surface-container-low">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px]">
                        calendar_today
                      </span>
                      <label className="font-label-md text-label-md text-on-surface" htmlFor="post-date">
                        {needsUseBy ? 'Use by' : 'Needed by'}
                        {needsUseBy && <span className="text-error"> *</span>}
                      </label>
                    </div>
                    <span
                      className={
                        'font-label-sm text-label-sm px-2.5 py-0.5 rounded-full ' +
                        (needsUseBy
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container-highest text-on-surface-variant')
                      }
                    >
                      {needsUseBy ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant leading-snug">
                    {needsUseBy
                      ? 'Perishable extra items need a future Use by date.'
                      : 'Add a date if you need this item by a certain day.'}
                  </p>
                  <input
                    id="post-date"
                    type="date"
                    min={todayLocalDate()}
                    required={needsUseBy}
                    value={expiresDate}
                    onChange={(e) => setExpiresDate(e.target.value)}
                    className="w-full h-[52px] px-4 rounded-xl bg-surface-container-lowest text-on-surface font-body-md text-body-md shadow-sm outline-none focus:bg-surface-bright"
                  />
                </div>
              )}

              {/* Care Home card */}
              {institution && (
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface">Care Home</label>
                  <div className="flex items-center gap-3 p-3.5 rounded-xl bg-surface-container-lowest shadow-sm">
                    <div className="w-10 h-10 rounded-lg bg-surface-container text-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[20px]">home_health</span>
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-label-md text-label-md text-on-surface truncate">
                        {institution.name}
                      </span>
                      <span className="font-body-sm text-body-sm text-secondary truncate">
                        {institution.address}
                      </span>
                    </div>
                    <StatusBadge status={institution.status} />
                  </div>
                </div>
              )}
            </div>

            {formError && (
              <div
                role="alert"
                className="mb-4 p-3.5 rounded-xl bg-error-container text-on-error-container font-body-sm text-body-sm"
              >
                {formError}
              </div>
            )}

            {draftNote && (
              <div
                role="status"
                className="mb-4 p-3.5 rounded-xl bg-surface-container text-primary font-label-md text-label-md"
              >
                {draftNote}
              </div>
            )}

            {/* Primary CTA */}
            <div className="flex flex-col gap-3 mt-1">
              <button
                type="submit"
                disabled={saving || Boolean(draftNote)}
                className="w-full min-h-[56px] px-6 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-60"
              >
                <span>
                  {saving
                    ? 'Saving...'
                    : kind === 'need'
                      ? 'Post Need'
                      : 'Share Extra'}
                </span>
                <span className="material-symbols-outlined text-[22px]">send</span>
              </button>

              <div className="p-3.5 rounded-xl bg-surface-container-highest flex items-start gap-2.5">
                <span className="material-symbols-outlined text-secondary text-[20px] shrink-0 mt-0.5">
                  shield
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="font-label-sm text-label-sm text-on-surface">
                    Privacy &amp; In-Kind Only
                  </span>
                  <p className="font-body-sm text-body-sm leading-relaxed text-on-surface-variant mt-0.5">
                    Never post photos or personal details of children or residents. Items only, never money.
                  </p>
                </div>
              </div>
            </div>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
