// web/src/components/VerifyEmail.tsx
// "Enter the code we emailed you" step, shown after sign-up when
// Supabase "Confirm email" is on. The email template sends {{ .Token }},
// a 6-digit code; verifyOtp checks it and signs the user in.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

interface Props {
  email: string
  onVerified: (session: Session) => void
  onCancel: () => void
  sendOnOpen?: boolean // true when the user arrives from sign-in, so no code was sent yet
}

const RESEND_WAIT_S = 60
const CODE_LENGTH = 6

function friendly(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('expired') || m.includes('invalid')) return 'That code is wrong or has expired. Check the latest email, or send a new code.'
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes'))
    return 'Please wait a minute before asking for another code.'
  if (m.includes('fetch')) return 'Could not reach the server. Check your internet connection.'
  return message
}

export default function VerifyEmail({ email, onVerified, onCancel, sendOnOpen }: Props) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [wait, setWait] = useState(sendOnOpen ? 0 : RESEND_WAIT_S)
  const inputRef = useRef<HTMLInputElement>(null)
  const sentOnOpen = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Countdown for "Send a new code".
  useEffect(() => {
    if (wait <= 0) return
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(t)
  }, [wait])

  async function resend() {
    setError(null)
    setInfo(null)
    const { error } = await supabase.auth.resend({ type: 'signup', email })
    if (error) {
      setError(friendly(error.message))
      return
    }
    setInfo('A new code is on its way. Check your inbox and Spam.')
    setWait(RESEND_WAIT_S)
  }

  // Coming from sign-in with an unverified account: send a code straight away.
  useEffect(() => {
    if (sendOnOpen && !sentOnOpen.current) {
      sentOnOpen.current = true
      void resend()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendOnOpen])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (code.length !== CODE_LENGTH) {
      setError(`Enter the ${CODE_LENGTH}-digit code from the email.`)
      return
    }
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'signup' })
      if (error) throw error
      if (!data.session) throw new Error('Verified, but could not sign you in. Please sign in with your password.')
      onVerified(data.session)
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
      aria-labelledby="verify-title"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-[480px] bg-surface-container-lowest rounded-t-2xl md:rounded-2xl shadow-lg p-space-lg pb-safe flex flex-col gap-space-md"
      >
        <div className="flex flex-col items-center text-center gap-space-xs">
          <div className="w-14 h-14 rounded-full bg-surface-container-low text-primary flex items-center justify-center mb-1">
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">mark_email_read</span>
          </div>
          <h2 id="verify-title" className="font-headline-sm text-headline-sm text-on-surface">Verify your email</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            We sent a {CODE_LENGTH}-digit code to <span className="font-bold text-on-surface break-all">{email}</span>.
            It may take a minute, and it can land in Spam.
          </p>
        </div>

        <input
          ref={inputRef}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="Verification code"
          placeholder="••••••"
          className="w-full h-16 text-center text-[32px] font-bold tracking-[0.5em] pl-[0.5em] bg-surface-container-low text-on-surface rounded-xl focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-outline-variant"
        />

        {error && (
          <p role="alert" className="p-space-sm rounded-lg bg-error-container text-on-error-container font-body-sm text-body-sm">
            {error}
          </p>
        )}
        {info && !error && (
          <p className="p-space-sm rounded-lg bg-surface-container-low text-on-surface-variant font-body-sm text-body-sm">{info}</p>
        )}

        <button
          type="submit"
          disabled={busy || code.length !== CODE_LENGTH}
          className="h-[52px] w-full bg-primary text-on-primary font-label-lg text-label-lg rounded-xl shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-opacity"
        >
          {busy && <span className="material-symbols-outlined animate-spin">progress_activity</span>}
          {busy ? 'Checking…' : 'Verify and continue'}
        </button>

        <div className="flex items-center justify-between gap-space-sm">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="font-label-md text-label-md text-on-surface-variant py-2"
          >
            Change email
          </button>
          <button
            type="button"
            onClick={resend}
            disabled={busy || wait > 0}
            className="font-label-md text-label-md text-primary py-2 disabled:text-outline"
          >
            {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
          </button>
        </div>
      </form>
    </div>
  )
}
