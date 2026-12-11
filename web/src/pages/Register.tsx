// web/src/pages/Register.tsx  (route "/register")
// Converted from the Stitch export: register_care_home/code.html
//
// One page, one Submit:
//   1. create the account (signUp)            - skipped if already signed in
//   2. rpc('register_institution', 7 params)  - creates the pending home
//   3. upload each file to institution-docs/<home id>/<doc_type>-...
//   4. insert one institution_documents row per file
//   5. go to /waiting
// If something fails half-way, pressing Submit again carries on from the
// step that failed (it never creates a second account or second home).
//
// With "Confirm email" ON in Supabase Auth, signUp returns no session:
// the page shows the 6-digit code step (VerifyEmail), and once the code is
// verified it carries on with step 2 automatically.

import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import LocationPreview from '../components/LocationPreview'
import VerifyEmail from '../components/VerifyEmail'

type HomeType = 'orphanage' | 'old_age_home'

type RequiredDoc = { doc_type: string; label: string; required: boolean }

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
const PHONE_RE = /^\+?[0-9 -]{7,20}$/

const inputClass =
  'w-full h-[52px] px-space-md bg-surface-container-lowest text-on-surface font-body-md text-body-md rounded-lg shadow-sm placeholder:text-outline focus:outline-none focus:bg-surface-container-low transition-colors'

function shorten(name: string) {
  return name.length > 18 ? name.substring(0, 16) + '…' : name
}

function safeFileName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80)
}

export default function Register() {
  const navigate = useNavigate()

  // Who is filling this in
  const [checking, setChecking] = useState(true)
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null)

  // Account
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Home
  const [homeType, setHomeType] = useState<HomeType>('orphanage')
  const [homeName, setHomeName] = useState('')
  const [address, setAddress] = useState('')
  const [lat, setLat] = useState<number | null>(null)
  const [lng, setLng] = useState<number | null>(null)
  const [accuracy, setAccuracy] = useState<number | null>(null) // metres, from the browser
  const [locStatus, setLocStatus] = useState<'idle' | 'finding' | 'pinned' | 'failed'>('idle')
  const [manualCoords, setManualCoords] = useState(false)
  const [latText, setLatText] = useState('')
  const [lngText, setLngText] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [phone, setPhone] = useState('')

  // Documents
  const [docs, setDocs] = useState<RequiredDoc[]>([])
  const [docsError, setDocsError] = useState(false)
  const [files, setFiles] = useState<Record<string, File>>({})
  const [uploaded, setUploaded] = useState<Record<string, boolean>>({})

  // Submit progress (kept so a retry continues where it stopped)
  const [homeId, setHomeId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null) // waiting for the emailed code

  // Already signed in? Already have a home?
  useEffect(() => {
    let cancelled = false
    async function check() {
      const { data } = await supabase.auth.getSession()
      const user = data.session?.user
      if (user) {
        const { data: home } = await supabase
          .from('institutions')
          .select('id')
          .eq('owner_id', user.id)
          .maybeSingle()
        if (home) {
          navigate('/waiting', { replace: true })
          return
        }
        if (!cancelled) setSignedInEmail(user.email ?? 'your account')
      }
      if (!cancelled) setChecking(false)
    }
    check()
    return () => { cancelled = true }
  }, [navigate])

  // Load the checklist for the chosen type from the database
  useEffect(() => {
    let cancelled = false
    supabase
      .from('required_documents')
      .select('doc_type, label, required')
      .eq('institution_type', homeType)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return
        const list = (data ?? []) as RequiredDoc[]
        setDocsError(!!error || list.length === 0)
        setDocs(list)
      })
    return () => { cancelled = true }
  }, [homeType])

  function chooseType(t: HomeType) {
    if (homeId) return // the home already exists, its type can't change
    setHomeType(t)
    setFiles({})
  }

  function attach(docType: string, file: File | undefined) {
    if (!file) return
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError(`"${file.name}" is not a PDF, JPG or PNG.`)
      return
    }
    if (file.size > MAX_BYTES) {
      setError(`"${file.name}" is bigger than 5 MB.`)
      return
    }
    setError(null)
    setFiles((f) => ({ ...f, [docType]: file }))
    setUploaded((u) => ({ ...u, [docType]: false }))
  }

  function pinLocation() {
    if (!('geolocation' in navigator)) {
      setLocStatus('failed')
      return
    }
    setLocStatus('finding')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = Number(pos.coords.latitude.toFixed(6))
        const ln = Number(pos.coords.longitude.toFixed(6))
        setLat(la); setLng(ln)
        setAccuracy(pos.coords.accuracy ?? null)
        setLatText(String(la)); setLngText(String(ln))
        setLocStatus('pinned')
      },
      () => setLocStatus('failed'),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  function validate(): string | null {
    const needAccount = !signedInEmail
    if (needAccount) {
      if (displayName.trim().length < 2) return 'Please enter your name.'
      if (!email.includes('@')) return 'Please enter a valid email.'
      if (password.length < 6) return 'Please use a password of at least 6 characters.'
    }
    if (homeName.trim().length < 2) return 'Please enter the name of your care home.'
    if (address.trim().length < 5) return 'Please enter the full address.'
    if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng))
      return 'Please pin your location: tap "Use current location", or enter the coordinates.'
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return 'Those coordinates are not valid.'
    if (contactPerson.trim().length < 2) return 'Please enter the caretaker or administrator name.'
    if (!PHONE_RE.test(phone.trim())) return 'Please enter a valid phone number (digits, spaces, - and an optional +).'
    if (docsError || docs.length === 0) return 'The document list did not load, so registration cannot be completed. Please refresh the page.'
    const missing = docs.filter((d) => d.required && !files[d.doc_type])
    if (missing.length) return `Please upload: ${missing.map((d) => d.label).join(', ')}.`
    return null
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    setBusy(true)

    try {
      // 1. Account
      if (!signedInEmail) {
        setStep('Creating your account…')
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        })
        if (error) {
          if (error.message.toLowerCase().includes('already')) {
            throw new Error('An account with this email already exists. Sign in first, then come back to this page.')
          }
          throw error
        }
        // Already registered: Supabase returns a user with no identities and
        // sends no code (it gives no error, so emails can't be probed).
        if (data.user && data.user.identities?.length === 0) {
          throw new Error('An account with this email already exists. Sign in first, then come back to this page.')
        }
        if (!data.session) {
          // Email confirmation is on: ask for the code, then carry on.
          setVerifyEmail(email.trim())
          return
        }
        setSignedInEmail(data.session.user.email ?? email.trim())
      }
      await finishRegistration()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      setStep('')
    }
  }

  // Called after the code is verified: the user is now signed in.
  async function afterVerified(userEmail: string) {
    setVerifyEmail(null)
    setSignedInEmail(userEmail)
    setError(null)
    setBusy(true)
    try {
      await finishRegistration()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      setStep('')
    }
  }

  // Steps 2-5. Needs a signed-in user.
  async function finishRegistration() {
    {
      // 2. Home
      let id = homeId
      if (!id) {
        setStep('Registering your home…')
        const { data, error } = await supabase.rpc('register_institution', {
          p_name: homeName.trim(),
          p_type: homeType,
          p_address: address.trim(),
          p_lat: lat,
          p_lng: lng,
          p_phone: phone.trim(),
          p_contact_person: contactPerson.trim(),
        })
        if (error) throw error
        id = data as string
        setHomeId(id)
      }

      // 3 + 4. Documents
      for (const doc of docs) {
        const file = files[doc.doc_type]
        if (!file || uploaded[doc.doc_type]) continue
        setStep(`Uploading ${doc.label}…`)
        const path = `${id}/${doc.doc_type}-${Date.now()}-${safeFileName(file.name)}`
        const up = await supabase.storage
          .from('institution-docs')
          .upload(path, file, { contentType: file.type, upsert: false })
        if (up.error) throw new Error(`Upload failed for ${doc.label}: ${up.error.message}`)

        const ins = await supabase
          .from('institution_documents')
          .insert({ institution_id: id, doc_type: doc.doc_type, file_path: path })
        if (ins.error) throw new Error(`Could not save ${doc.label}: ${ins.error.message}`)
        setUploaded((u) => ({ ...u, [doc.doc_type]: true }))
      }

      navigate('/waiting', { replace: true })
    }
  }

  // ---------- styles for the two type cards (from the Stitch script) ----------
  const typeCard = (on: boolean) =>
    `cursor-pointer relative p-space-md rounded-xl ${on ? 'bg-surface-container-low' : 'bg-surface-container-lowest'} shadow-sm flex flex-col justify-between transition-all duration-200`
  const typeIcon = (on: boolean) =>
    `w-10 h-10 rounded-lg ${on ? 'bg-surface-container-high text-primary' : 'bg-surface-container text-secondary'} flex items-center justify-center`
  const typeCheck = (on: boolean) =>
    `w-6 h-6 rounded-full ${on ? 'bg-primary text-on-primary' : 'bg-surface-container-highest text-secondary'} flex items-center justify-center`

  if (checking) {
    return (
      <div className="bg-surface min-h-screen flex items-center justify-center">
        <span className="material-symbols-outlined animate-spin text-primary text-headline-md">progress_activity</span>
      </div>
    )
  }

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter md:max-w-[640px] lg:max-w-[1200px] md:px-8 md:pt-10">
        <div className="flex flex-col w-full pb-8 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:gap-y-6 lg:grid-rows-[auto_auto_auto_auto_1fr_auto_auto_auto] lg:pb-16">
          {/* Header */}
          <header className="flex flex-col gap-space-xs mb-space-md mt-space-sm md:mt-0 lg:mb-2 lg:col-span-2 lg:row-start-1">
            <div className="flex items-center gap-space-sm mb-space-xs">
              <button
                aria-label="Go back"
                type="button"
                onClick={() => navigate('/')}
                className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-headline-sm">arrow_back</span>
              </button>
              <span className="font-label-sm text-label-sm text-primary uppercase tracking-wider">Institution Onboarding</span>
            </div>
            <h1 className="font-headline-md text-headline-md md:font-headline-lg md:text-headline-lg text-on-surface">Register Your Care Home</h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Join the network to request needed items and share surplus supplies.
            </p>
            {!signedInEmail && (
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Already registered?{' '}
                <Link to="/login" className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40">
                  Sign in
                </Link>
              </p>
            )}
          </header>

          {/* Type selector */}
          <fieldset className="mb-space-lg lg:mb-0 lg:col-start-1 lg:row-start-2" disabled={!!homeId}>
            <legend className="font-label-md text-label-md text-on-surface mb-space-xs">Type of care home</legend>
            <div className="grid grid-cols-2 gap-space-sm" role="radiogroup">
              <label className={typeCard(homeType === 'orphanage')}>
                <input className="sr-only" name="care_type" type="radio" value="orphanage"
                  checked={homeType === 'orphanage'} onChange={() => chooseType('orphanage')} />
                <div className="flex items-start justify-between">
                  <div className={typeIcon(homeType === 'orphanage')}>
                    <span className="material-symbols-outlined text-headline-sm">child_care</span>
                  </div>
                  <div className={typeCheck(homeType === 'orphanage')}>
                    <span className={`material-symbols-outlined text-label-sm ${homeType === 'orphanage' ? '' : 'opacity-0'}`}>check</span>
                  </div>
                </div>
                <div className="mt-space-md">
                  <span className="block font-title-md text-title-md text-on-surface">Orphanage</span>
                  <span className="block font-body-sm text-body-sm text-on-surface-variant">Child care institution</span>
                </div>
              </label>

              <label className={typeCard(homeType === 'old_age_home')}>
                <input className="sr-only" name="care_type" type="radio" value="old_age_home"
                  checked={homeType === 'old_age_home'} onChange={() => chooseType('old_age_home')} />
                <div className="flex items-start justify-between">
                  <div className={typeIcon(homeType === 'old_age_home')}>
                    <span className="material-symbols-outlined text-headline-sm">elderly</span>
                  </div>
                  <div className={typeCheck(homeType === 'old_age_home')}>
                    <span className={`material-symbols-outlined text-label-sm ${homeType === 'old_age_home' ? '' : 'opacity-0'}`}>check</span>
                  </div>
                </div>
                <div className="mt-space-md">
                  <span className="block font-title-md text-title-md text-on-surface">Old-age home</span>
                  <span className="block font-body-sm text-body-sm text-on-surface-variant">Home for senior citizens</span>
                </div>
              </label>
            </div>
          </fieldset>

          {/* Privacy banner */}
          <section aria-label="Privacy guarantee" className="mb-space-lg p-space-md rounded-xl bg-surface-container-low shadow-sm flex items-start gap-space-sm lg:mb-0 lg:col-start-1 lg:row-start-3 lg:self-start">
            <div className="w-9 h-9 rounded-full bg-surface-container flex-shrink-0 flex items-center justify-center text-primary mt-0.5">
              <span className="material-symbols-outlined text-headline-sm" style={{ fontVariationSettings: "'FILL' 1" }}>verified_user</span>
            </div>
            <div className="flex flex-col">
              <h2 className="font-label-md text-label-md text-on-surface">Protected &amp; Dignified</h2>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                We never collect, request, or display information or photographs of children or elderly residents.
              </p>
            </div>
          </section>

          <form className="flex flex-col gap-space-md lg:contents" onSubmit={handleSubmit} noValidate>
            {/* Account (only when not signed in) */}
            {signedInEmail ? (
              <p className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1 lg:col-start-1 lg:row-start-4 lg:self-start">
                <span className="material-symbols-outlined text-label-md text-primary">account_circle</span>
                Registering with {signedInEmail}
              </p>
            ) : (
              <section aria-labelledby="account-heading" className="flex flex-col gap-space-md lg:col-start-1 lg:row-start-4 lg:mt-4">
                <div>
                  <h2 className="font-title-md text-title-md text-on-surface" id="account-heading">Your account</h2>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">You will use this email and password to sign in.</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="display_name">Your name</label>
                  <input id="display_name" className={inputClass} placeholder="e.g. Rajesh Sharma" autoComplete="name"
                    value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="email">Email</label>
                  <input id="email" type="email" className={inputClass} placeholder="you@example.com" autoComplete="email"
                    value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="password">Password</label>
                  <input id="password" type="password" className={inputClass} placeholder="At least 6 characters" autoComplete="new-password"
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
                <h2 className="font-title-md text-title-md text-on-surface mt-space-sm lg:hidden">Your care home</h2>
              </section>
            )}

            {/* Laptop: right column */}
            <div className="contents lg:flex lg:flex-col lg:gap-space-md lg:col-start-2 lg:row-start-2 lg:row-span-4">
            <h2 className="hidden lg:block font-headline-sm text-headline-sm text-on-surface">Your care home</h2>

            {/* Home name */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-label-md text-on-surface" htmlFor="institution_name">Care Home / Organisation Name</label>
              <input id="institution_name" className={inputClass} placeholder="e.g. Hope Children's Home" disabled={!!homeId}
                value={homeName} onChange={(e) => setHomeName(e.target.value)} maxLength={120} />
            </div>

            {/* Address + location */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-label-md text-on-surface" htmlFor="institution_address">Full Physical Address</label>
              <div className="flex flex-col gap-2">
                <textarea id="institution_address" rows={3} disabled={!!homeId}
                  className="w-full p-space-md bg-surface-container-lowest text-on-surface font-body-md text-body-md rounded-lg shadow-sm placeholder:text-outline focus:outline-none focus:bg-surface-container-low resize-none transition-colors"
                  placeholder="Building number, street, landmark, city, PIN code"
                  value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
                <button type="button" onClick={pinLocation} disabled={!!homeId || locStatus === 'finding'}
                  className="h-[48px] w-full bg-surface-container-lowest text-on-surface font-label-md text-label-md rounded-lg shadow-sm hover:bg-surface-container flex items-center justify-center gap-space-sm active:scale-[0.99] transition-all">
                  <span className="material-symbols-outlined text-primary text-headline-sm">
                    {locStatus === 'pinned' ? 'where_to_vote' : 'near_me'}
                  </span>
                  <span>
                    {locStatus === 'finding' && 'Finding your location…'}
                    {locStatus === 'pinned' && 'Location pinned'}
                    {locStatus === 'failed' && 'Could not get location. Try again'}
                    {locStatus === 'idle' && 'Use current location for delivery pin'}
                  </span>
                </button>
                {!manualCoords ? (
                  <button type="button" onClick={() => setManualCoords(true)}
                    className="self-start font-label-sm text-label-sm text-primary underline underline-offset-4 decoration-primary/40">
                    Not at the home right now? Enter map coordinates instead
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-space-sm">
                    <input className={inputClass} inputMode="decimal" placeholder="Latitude e.g. 12.9716" aria-label="Latitude"
                      value={latText} disabled={!!homeId}
                      onChange={(e) => { setAccuracy(null); setLatText(e.target.value); setLat(e.target.value.trim() === '' ? null : Number(e.target.value)) }} />
                    <input className={inputClass} inputMode="decimal" placeholder="Longitude e.g. 77.5946" aria-label="Longitude"
                      value={lngText} disabled={!!homeId}
                      onChange={(e) => { setAccuracy(null); setLngText(e.target.value); setLng(e.target.value.trim() === '' ? null : Number(e.target.value)) }} />
                    <p className="col-span-2 font-label-sm text-label-sm text-outline">
                      In Google Maps, long-press your home and copy the two numbers shown.
                    </p>
                  </div>
                )}
                {lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) &&
                  lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && (
                  <LocationPreview
                    lat={lat}
                    lng={lng}
                    accuracy={accuracy}
                    disabled={!!homeId}
                    onRepin={pinLocation}
                    onUseAddress={address.trim() === '' ? (a) => setAddress(a.slice(0, 300)) : undefined}
                  />
                )}
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1 mt-0.5">
                <span className="material-symbols-outlined text-label-md text-outline">shield</span>
                Your exact address is shared only with someone delivering to you.
              </p>
            </div>

            {/* Caretaker */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-label-md text-on-surface" htmlFor="contact_name">Caretaker / Administrator Name</label>
              <input id="contact_name" className={inputClass} placeholder="e.g. Sister Mary / Rajesh Sharma"
                value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} maxLength={80} />
            </div>

            {/* Phone */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-label-md text-on-surface" htmlFor="contact_phone">Contact Phone Number</label>
              <input id="contact_phone" type="tel" className={inputClass} placeholder="e.g. +91 98765 43210" autoComplete="tel"
                value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
              <span className="font-body-sm text-body-sm text-on-surface-variant">Shared only with people delivering to you.</span>
            </div>
            </div>

            {/* Documents, loaded from required_documents */}
            <section aria-labelledby="docs-heading" className="mt-space-sm pt-space-sm flex flex-col gap-space-sm lg:col-span-2 lg:row-start-6 lg:mt-4 lg:pt-8 lg:border-t lg:border-outline-variant lg:gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-title-md text-title-md lg:font-headline-sm lg:text-headline-sm text-on-surface" id="docs-heading">Verification Documents</h2>
                  <span className="font-label-sm text-label-sm px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container">
                    {homeType === 'orphanage' ? 'Orphanage Requirements' : 'Old-age Home Requirements'}
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  A volunteer admin checks these before your home goes live. Only admins can see them.
                </p>
              </div>

              <div className="flex flex-col gap-space-sm md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-4">
                {docsError && (
                  <p role="alert" className="md:col-span-full p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">
                    The document list could not be loaded. Please refresh the page. If this keeps happening, tell the CareBridge team.
                  </p>
                )}
                {docs.map((doc, i) => {
                  const file = files[doc.doc_type]
                  return (
                    <div key={doc.doc_type} className="p-space-md bg-surface-container-lowest rounded-xl shadow-sm flex flex-col gap-space-xs md:border md:border-outline-variant">
                      <div className="flex items-center justify-between gap-space-sm">
                        <span className="font-label-md text-label-md text-on-surface">{i + 1}. {doc.label}</span>
                        {doc.required ? (
                          <span className="flex-shrink-0 font-label-sm text-label-sm px-2 py-0.5 rounded-full bg-error-container text-on-error-container">Required</span>
                        ) : (
                          <span className="flex-shrink-0 font-label-sm text-label-sm px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant">Optional</span>
                        )}
                      </div>
                      <div className="mt-space-xs flex items-center gap-space-sm">
                        <label
                          className={`cursor-pointer h-11 px-space-md ${file ? 'bg-surface-container-high' : 'bg-surface-container-low hover:bg-surface-container'} ${doc.required || file ? 'text-primary' : 'text-secondary'} font-label-md text-label-md rounded-lg flex items-center justify-center gap-2 active:scale-95 transition-all`}
                        >
                          <span className="material-symbols-outlined text-headline-sm">
                            {uploaded[doc.doc_type] ? 'cloud_done' : file ? 'task' : 'upload_file'}
                          </span>
                          <span>{file ? shorten(file.name) : 'Upload Document'}</span>
                          <input className="sr-only" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(e) => { attach(doc.doc_type, e.target.files?.[0]); e.target.value = '' }} />
                        </label>
                        <span className="font-label-sm text-label-sm text-outline">PDF, JPG or PNG up to 5 MB</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {error && (
              <p role="alert" className="p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm lg:col-span-2 lg:row-start-7">
                {error}
              </p>
            )}

            {/* Submit */}
            <div className="mt-space-lg flex flex-col gap-space-sm lg:col-span-2 lg:row-start-8 lg:w-full lg:max-w-[480px] lg:mx-auto">
              <button type="submit" disabled={busy}
                className="w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-70">
                {busy ? (
                  <>
                    <span className="material-symbols-outlined animate-spin text-headline-sm">progress_activity</span>
                    <span>{step || 'Please wait…'}</span>
                  </>
                ) : (
                  <>
                    <span>Submit for Verification</span>
                    <span className="material-symbols-outlined text-headline-sm">arrow_forward</span>
                  </>
                )}
              </button>
              <div className="flex items-center justify-center gap-1.5 text-center px-space-sm">
                <span className="material-symbols-outlined text-label-md text-primary">volunteer_activism</span>
                <p className="font-label-sm text-label-sm text-on-surface-variant">No fees, zero money transactions, strictly material goods.</p>
              </div>
            </div>
          </form>
        </div>
      </main>

      {verifyEmail && (
        <VerifyEmail
          email={verifyEmail}
          onVerified={(session) => afterVerified(session.user.email ?? verifyEmail)}
          onCancel={() => setVerifyEmail(null)}
        />
      )}
    </div>
  )
}
