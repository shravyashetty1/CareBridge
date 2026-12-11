// web/src/pages/Login.tsx  (route "/login", optional ?next=/somewhere)
// Sign in / create account for donors and volunteers, and sign in for
// returning care homes and admins. Care homes CREATE their account on the
// Register page instead, so the "Create account" tab is for donors only.
// Styled with the Stitch tokens (same look as the Welcome screen).

import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import VerifyEmail from '../components/VerifyEmail'
import ResetPassword from '../components/ResetPassword'

type Mode = 'signin' | 'signup'

const inputClass =
  'w-full h-[52px] px-space-md bg-surface-container-lowest text-on-surface font-body-md text-body-md rounded-lg shadow-sm placeholder:text-outline focus:outline-none focus:bg-surface-container-low transition-colors'

// Only allow redirects inside this site ("/browse"), never "//evil.com" or "https://..."
function safeNext(raw: string | null): string | null {
  if (!raw) return null
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null
  return raw
}

function friendlyError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login')) return 'That email and password do not match. Please try again.'
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'An account with this email already exists. Use "Sign in" instead.'
  if (m.includes('password should be') || m.includes('at least'))
    return 'Please use a password of at least 6 characters.'
  if (m.includes('email not confirmed')) return 'Please confirm your email first, then sign in.'
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many tries. Please wait a minute and try again.'
  if (m.includes('fetch')) return 'Could not reach the server. Check your internet connection.'
  return message
}

export default function Login() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))

  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [signedInAs, setSignedInAs] = useState<string | null>(null)
  // Waiting for the 6-digit code. resendFirst: came from sign-in, so no code was sent yet.
  const [resetOpen, setResetOpen] = useState(false)
  const [verify, setVerify] = useState<{ email: string; resendFirst: boolean } | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSignedInAs(data.session?.user.email ?? null)
    })
  }, [])

  // Decide where a signed-in user belongs.
  async function goHome() {
    const { data: admin } = await supabase.rpc('is_admin')
    if (admin === true) return navigate('/admin', { replace: true })

    const { data: userData } = await supabase.auth.getUser()
    const userId = userData.user?.id
    if (userId) {
      const { data: home } = await supabase
        .from('institutions')
        .select('id, status')
        .eq('owner_id', userId)
        .maybeSingle()
      if (home) {
        const waiting = ['pending', 'expired', 'suspended'].includes(home.status as string)
        return navigate(waiting ? '/waiting' : '/my-posts', { replace: true })
      }
    }
    navigate(next ?? '/browse', { replace: true })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)

    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your name.')
      return
    }

    setBusy(true)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) {
          // Signed up earlier but never entered the code: send one now.
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setVerify({ email: email.trim(), resendFirst: true })
            return
          }
          throw error
        }
        await goHome()
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: name.trim() } },
        })
        if (error) throw error
        // With "Confirm email" on, Supabase gives no error for an email that is
        // already registered (so nobody can test which emails exist). It returns
        // a user with no identities instead, and sends no code.
        if (data.user && data.user.identities?.length === 0) {
          setMode('signin')
          throw new Error('This email is already registered. Sign in with your password instead.')
        }
        if (!data.session) {
          // Email confirmation is on: ask for the emailed code.
          setVerify({ email: email.trim(), resendFirst: false })
          return
        }
        await goHome()
      }
    } catch (err) {
      setError(friendlyError(err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    await supabase.auth.signOut()
    setSignedInAs(null)
  }

  const tabClass = (active: boolean) =>
    `flex-1 h-11 rounded-lg font-label-md text-label-md transition-all ${
      active ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'
    }`

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter lg:max-w-[1200px] lg:px-12">
        <div className="flex flex-col w-full pb-8 lg:min-h-screen lg:grid lg:grid-cols-2 lg:gap-x-16 lg:items-center lg:content-center lg:py-16">
          {/* Laptop: left panel */}
          <div className="contents lg:flex lg:flex-col lg:p-12 lg:rounded-2xl lg:bg-surface-container-low lg:border lg:border-outline-variant">
          {/* Header */}
          <header className="flex items-center gap-space-sm mt-space-sm mb-space-md">
            <button
              type="button"
              aria-label="Go back"
              onClick={() => navigate('/')}
              className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-headline-sm">arrow_back</span>
            </button>
          </header>

          {/* Brand */}
          <div className="flex flex-col items-center text-center mb-space-lg lg:items-start lg:text-left lg:mt-12 lg:mb-0">
            <div className="relative flex items-center justify-center w-16 h-16 rounded-[24px] bg-surface-container-lowest shadow-md mb-3">
              <div className="absolute inset-0 rounded-[24px] bg-primary/5"></div>
              <span
                className="material-symbols-outlined text-primary text-[36px] relative z-10"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                diversity_1
              </span>
            </div>
            <h1 className="font-headline-md text-headline-md lg:font-headline-lg lg:text-headline-lg text-on-surface lg:mt-4">
              {mode === 'signin' ? 'Welcome back' : 'Join as a donor or volunteer'}
            </h1>
            <p className="font-body-sm text-body-sm lg:font-body-md lg:text-body-md text-on-surface-variant mt-1">
              {mode === 'signin'
                ? 'Sign in to continue to CareBridge.'
                : 'Give what homes actually need, and deliver it yourself.'}
            </p>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 mt-16 pt-6 border-t border-outline-variant opacity-60">
            <span className="material-symbols-outlined text-[14px] text-secondary" aria-hidden="true">lock</span>
            <span className="font-label-sm text-label-sm text-secondary">Private, respectful &amp; zero transactions</span>
          </div>
          </div>

          {/* Laptop: right card */}
          <div className="contents lg:block lg:p-10 lg:rounded-2xl lg:bg-surface-container-lowest lg:border lg:border-outline-variant lg:shadow-sm">
          {signedInAs ? (
            <section className="p-space-md rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-sm">
              <p className="font-body-md text-body-md text-on-surface">
                You are signed in as <span className="font-label-lg text-label-lg">{signedInAs}</span>.
              </p>
              <button
                type="button"
                onClick={goHome}
                className="w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              >
                <span>Continue</span>
                <span className="material-symbols-outlined text-headline-sm">arrow_forward</span>
              </button>
              <button
                type="button"
                onClick={signOut}
                className="w-full h-[52px] bg-surface-container-low text-on-surface font-label-md text-label-md rounded-lg hover:bg-surface-container transition-colors"
              >
                Sign out and use another account
              </button>
            </section>
          ) : (
            <>
              {/* Sign in / Create account switch */}
              <div className="flex gap-1 p-1 rounded-xl bg-surface-container mb-space-lg" role="tablist">
                <button type="button" role="tab" aria-selected={mode === 'signin'} className={tabClass(mode === 'signin')}
                  onClick={() => { setMode('signin'); setError(null) }}>
                  Sign in
                </button>
                <button type="button" role="tab" aria-selected={mode === 'signup'} className={tabClass(mode === 'signup')}
                  onClick={() => { setMode('signup'); setError(null) }}>
                  Create account
                </button>
              </div>

              <form className="flex flex-col gap-space-md" onSubmit={handleSubmit}>
                {mode === 'signup' && (
                  <div className="flex flex-col gap-1.5">
                    <label className="font-label-md text-label-md text-on-surface" htmlFor="display_name">Your name</label>
                    <input id="display_name" className={inputClass} placeholder="e.g. Priya Nair" autoComplete="name"
                      value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="email">Email</label>
                  <input id="email" type="email" className={inputClass} placeholder="you@example.com" autoComplete="email"
                    value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="font-label-md text-label-md text-on-surface" htmlFor="password">Password</label>
                  <input id="password" type="password" className={inputClass}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required />
                  {mode === 'signin' && (
                    <button type="button" onClick={() => { setError(null); setResetOpen(true) }}
                      className="self-end font-label-md text-label-md text-primary py-1">
                      Forgot password?
                    </button>
                  )}
                </div>

                {error && (
                  <p role="alert" className="p-space-md rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">
                    {error}
                  </p>
                )}
                {info && (
                  <p className="p-space-md rounded-lg bg-surface-container-low text-on-surface font-body-sm text-body-sm">{info}</p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-space-sm w-full h-14 bg-primary-container text-on-primary font-label-lg text-label-lg rounded-xl shadow-md hover:bg-primary active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {busy ? (
                    <>
                      <span className="material-symbols-outlined animate-spin text-headline-sm">progress_activity</span>
                      <span>Please wait…</span>
                    </>
                  ) : (
                    <>
                      <span>{mode === 'signin' ? 'Sign in' : 'Create account'}</span>
                      <span className="material-symbols-outlined text-headline-sm">arrow_forward</span>
                    </>
                  )}
                </button>
              </form>

              {/* Care homes register on their own page */}
              <div className="mt-space-lg p-space-md rounded-xl bg-surface-container-low flex items-start gap-space-sm">
                <div className="w-9 h-9 rounded-full bg-surface-container flex-shrink-0 flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-headline-sm">night_shelter</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Run a care home?{' '}
                  <Link to="/register" className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40">
                    Register your home here
                  </Link>{' '}
                  instead.
                </p>
              </div>
            </>
          )}
          </div>

          <div className="flex items-center justify-center gap-1.5 mt-space-lg opacity-60 lg:hidden">
            <span className="material-symbols-outlined text-[14px] text-secondary" aria-hidden="true">lock</span>
            <span className="font-label-sm text-label-sm text-secondary">Private, respectful &amp; zero transactions</span>
          </div>
        </div>
      </main>

      {resetOpen && (
        <ResetPassword
          initialEmail={email.trim()}
          onDone={async () => {
            setResetOpen(false)
            await goHome()
          }}
          onCancel={() => setResetOpen(false)}
        />
      )}

      {verify && (
        <VerifyEmail
          email={verify.email}
          sendOnOpen={verify.resendFirst}
          onVerified={async () => {
            setVerify(null)
            await goHome()
          }}
          onCancel={() => setVerify(null)}
        />
      )}
    </div>
  )
}
