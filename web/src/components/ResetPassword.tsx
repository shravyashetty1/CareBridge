// web/src/components/ResetPassword.tsx
// "Forgot password?" in two steps, like sign-up: we email a 6-digit code,
// the user types it with a new password, and is signed in.
//
// Needs the Supabase "Reset password" email template to contain {{ .Token }}
// (the code) instead of the link. See the runbook.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

interface Props {
  initialEmail: string
  onDone: () => void // signed in with the new password
  onCancel: () => void
}

const CODE_MIN = 6
const CODE_MAX = 8 // in case the project's OTP length is set higher
const RESEND_WAIT_S = 60

function friendly(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('expired') || m.includes('invalid')) return 'That code is wrong or has expired. Check the latest email, or send a new code.'
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes'))
    return 'Please wait a minute before asking for another code.'
  if (m.includes('should be different')) return 'Choose a password different from your old one.'
  if (m.includes('password should be') || m.includes('at least')) return 'Please use a password of at least 6 characters.'
  if (m.includes('fetch')) return 'Could not reach the server. Check your internet connection.'
  return message
}

const inputClass =
  'w-full h-[52px] px-space-md bg-surface-container-low text-on-surface rounded-xl font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-outline'

export default function ResetPassword({ initialEmail, onDone, onCancel }: Props) {
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wait, setWait] = useState(0)
  const firstInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    firstInput.current?.focus()
  }, [step])

  useEffect(() => {
    if (wait <= 0) return
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(t)
  }, [wait])

  async function sendCode() {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim())
    if (error) throw error
    setWait(RESEND_WAIT_S)
  }

  async function submitEmail(e: FormEvent) {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Enter the email you signed up with.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await sendCode()
      setStep('code')
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setError(null)
    try {
      await sendCode()
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : String(err)))
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault()
    if (code.length < CODE_MIN) return setError('Enter the code from the email.')
    if (password.length < 6) return setError('Please use a password of at least 6 characters.')
    if (password !== confirm) return setError('The two passwords do not match.')
    setBusy(true)
    setError(null)
    try {
      const { error: vErr } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' })
      if (vErr) throw vErr
      const { error: uErr } = await supabase.auth.updateUser({ password })
      if (uErr) throw uErr
      onDone()
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : String(err)))
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-on-surface/40 backdrop-blur-sm flex items-end md:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-title"
    >
      <form
        onSubmit={step === 'email' ? submitEmail : submitCode}
        className="w-full max-w-[480px] bg-surface-container-lowest rounded-t-2xl md:rounded-2xl shadow-lg p-space-lg pb-safe flex flex-col gap-space-md"
      >
        <div className="flex flex-col items-center text-center gap-space-xs">
          <div className="w-14 h-14 rounded-full bg-surface-container-low text-primary flex items-center justify-center mb-1">
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">lock_reset</span>
          </div>
          <h2 id="reset-title" className="font-headline-sm text-headline-sm text-on-surface">Reset your password</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {step === 'email' ? (
              "Enter your account's email. We'll send you a code."
            ) : (
              <>
                If <span className="font-bold text-on-surface break-all">{email.trim()}</span> has an account, a code is on
                its way. It can take a minute and may land in Spam.
              </>
            )}
          </p>
        </div>

        {step === 'email' ? (
          <input
            ref={firstInput}
            type="email"
            className={inputClass}
            placeholder="you@example.com"
            autoComplete="email"
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        ) : (
          <>
            <input
              ref={firstInput}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_MAX))}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Code from the email"
              placeholder="Code from the email"
              className={inputClass + ' text-center tracking-[0.3em] font-bold'}
            />
            <input
              type="password"
              className={inputClass}
              placeholder="New password (at least 6 characters)"
              autoComplete="new-password"
              aria-label="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <input
              type="password"
              className={inputClass}
              placeholder="Type the new password again"
              autoComplete="new-password"
              aria-label="Confirm new password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </>
        )}

        {error && (
          <p role="alert" className="p-space-sm rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="h-[52px] w-full bg-primary text-on-primary font-label-lg text-label-lg rounded-xl shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-opacity"
        >
          {busy && <span className="material-symbols-outlined animate-spin">progress_activity</span>}
          {step === 'email' ? (busy ? 'Sending…' : 'Send code') : busy ? 'Saving…' : 'Save new password'}
        </button>

        <div className="flex items-center justify-between gap-space-sm">
          <button type="button" onClick={onCancel} disabled={busy} className="font-label-md text-label-md text-on-surface-variant py-2">
            Back to sign in
          </button>
          {step === 'code' && (
            <button
              type="button"
              onClick={resend}
              disabled={busy || wait > 0}
              className="font-label-md text-label-md text-primary py-2 disabled:text-outline"
            >
              {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
