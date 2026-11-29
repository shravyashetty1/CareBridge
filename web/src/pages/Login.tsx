import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../hooks/useSession'

type Mode = 'signin' | 'signup'

// Only allow redirects to pages inside this app.
function safeNext(value: string | null): string | null {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : null
}

function friendlyError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login')) return 'Wrong email or password.'
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'That email is already in use. Try signing in instead.'
  if (m.includes('email not confirmed')) return 'Please confirm your email first, then sign in.'
  if (m.includes('rate limit')) return 'Too many tries. Please wait a minute and try again.'
  return message
}

export default function Login() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useSession()

  const [mode, setMode] = useState<Mode>('signin')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Institutions go to their posts, admins to the admin queue, everyone else to Browse.
  async function goHome(userId: string) {
    const next = safeNext(params.get('next'))
    if (next) return navigate(next)
    const { data } = await supabase.from('user_roles').select('role').eq('user_id', userId)
    const roles = (data ?? []).map((r) => r.role as string)
    navigate(roles.includes('admin') ? '/admin' : roles.includes('institution') ? '/my-posts' : '/browse')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)

    if (mode === 'signup') {
      if (displayName.trim().length < 2) return setError('Please enter your name (at least 2 letters).')
      if (password.length < 8) return setError('Use a password of at least 8 characters.')
    }

    setBusy(true)
    if (mode === 'signin') {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      setBusy(false)
      if (error) return setError(friendlyError(error.message))
      if (data.user) await goHome(data.user.id)
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName.trim() } },
      })
      setBusy(false)
      if (error) return setError(friendlyError(error.message))
      if (data.session && data.user) await goHome(data.user.id)
      else {
        setNotice('Account created. Check your email to confirm it, then sign in.')
        setMode('signin')
      }
    }
  }

  const input =
    'mt-1 block min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-stone-900 focus:border-[#264d3a] focus:outline-none focus:ring-2 focus:ring-[#264d3a]/30'

  return (
    <main className="min-h-screen bg-[#f6f2e7] pb-12">
      <header className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#264d3a] text-lg font-bold text-white">C</span>
          <span className="text-xl font-semibold text-[#264d3a]">CareBridge</span>
        </div>
      </header>

      <div className="mx-auto max-w-md px-4">
        <section className="rounded-3xl bg-[#264d3a] p-6 text-white">
          <h1 className="text-2xl font-semibold">Right items, right place, no money involved.</h1>
          <p className="mt-2 text-white/80">
            Verified care homes share what they need and what they have extra.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            <li className="rounded-full bg-white/15 px-3 py-1">100% in-kind, no money</li>
            <li className="rounded-full bg-white/15 px-3 py-1">No data about children or residents</li>
            <li className="rounded-full bg-white/15 px-3 py-1">Verified homes only</li>
          </ul>
        </section>

        <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm">
          {user ? (
            <div>
              <p className="text-stone-800">You are signed in as {user.email}.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => goHome(user.id)}
                  className="min-h-12 rounded-xl bg-[#264d3a] px-5 font-semibold text-white"
                >
                  Continue
                </button>
                <button
                  type="button"
                  onClick={() => supabase.auth.signOut()}
                  className="min-h-12 rounded-xl border border-stone-300 px-5 font-semibold text-stone-800"
                >
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#eef2ec] p-1" role="tablist">
                {(['signin', 'signup'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => {
                      setMode(m)
                      setError(null)
                    }}
                    className={
                      'min-h-12 rounded-xl text-base font-semibold ' +
                      (mode === m ? 'bg-[#264d3a] text-white' : 'text-[#264d3a]')
                    }
                  >
                    {m === 'signin' ? 'Sign in' : 'Create account'}
                  </button>
                ))}
              </div>

              <form onSubmit={submit} className="mt-5 space-y-4">
                {mode === 'signup' && (
                  <label className="block text-sm font-medium text-stone-700">
                    Your name
                    <input
                      className={input}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      autoComplete="name"
                      maxLength={80}
                    />
                  </label>
                )}

                <label className="block text-sm font-medium text-stone-700">
                  Email
                  <input
                    className={input}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </label>

                <label className="block text-sm font-medium text-stone-700">
                  Password
                  <div className="relative">
                    <input
                      className={input}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#264d3a]"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {mode === 'signup' && <span className="text-xs text-stone-500">At least 8 characters.</span>}
                </label>

                {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
                {notice && <p className="rounded-xl bg-[#eef2ec] p-3 text-sm text-[#264d3a]">{notice}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-12 w-full rounded-xl bg-[#264d3a] px-5 text-base font-semibold text-white disabled:opacity-60"
                >
                  {busy ? 'Please wait...' : mode === 'signin' ? 'Sign in to CareBridge' : 'Create my account'}
                </button>
              </form>
            </>
          )}
        </section>

        <p className="mt-4 text-center text-sm text-stone-600">
          We never ask for photos or personal details of children or residents.
        </p>
      </div>
    </main>
  )
}