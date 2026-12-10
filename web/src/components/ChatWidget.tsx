import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useSession } from '../hooks/useSession'
import { sendChat } from '../lib/chat'
import type { ChatMessage, NeedCard } from '../lib/chat'

const CHAT_ENABLED = false

const QUICK_QUESTIONS = [
  "What's needed near me?",
  'What should I donate?',
  'Tell me about a home',
  'How does CareBridge work?',
] as const

interface ChatEntry {
  id: string
  role: 'user' | 'assistant'
  content: string
  needs?: NeedCard[]
  suggestions?: string[]
}

function isDonorRoute(pathname: string): boolean {
  return (
    pathname === '/browse' ||
    pathname.startsWith('/browse/') ||
    pathname === '/my-pledges' ||
    pathname.startsWith('/my-pledges/') ||
    pathname.startsWith('/pledge/')
  )
}

function UrgencyBadge({ urgency }: { urgency: NeedCard['urgency'] }) {
  if (urgency === 'urgent') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-2.5 py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed">
        <span className="h-2 w-2 rounded-full bg-tertiary" aria-hidden="true" />
        Urgent
      </span>
    )
  }
  if (urgency === 'medium') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-highest px-2.5 py-0.5 font-label-sm text-label-sm text-primary">
        <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
        Medium
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-surface-container-high px-2.5 py-0.5 font-label-sm text-label-sm text-on-surface-variant">
      Low
    </span>
  )
}

function QuickQuestions({
  onSelect,
  disabled,
}: {
  onSelect: (question: string) => void
  disabled: boolean
}) {
  return (
    <div className="flex flex-col gap-space-sm">
      {QUICK_QUESTIONS.map((question) => (
        <button
          key={question}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(question)}
          className="min-h-[44px] w-full rounded-xl bg-surface-container-lowest border border-outline-variant px-space-md py-space-sm text-left font-label-md text-label-md text-primary shadow-sm hover:bg-surface-container-low transition-colors cursor-pointer disabled:opacity-50"
        >
          {question}
        </button>
      ))}
    </div>
  )
}

function ChatPanel() {
  const { pathname } = useLocation()
  const { user, loading: sessionLoading } = useSession()

  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [input, setInput] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState(false)
  const [viewportStyle, setViewportStyle] = useState<{ height: number; top: number } | undefined>(undefined)

  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const list = listRef.current
    if (!list) return
    list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
  }, [open, entries, waiting, error])

  useEffect(() => {
    if (!open) {
      setViewportStyle(undefined)
      return
    }
    const vv = window.visualViewport
    if (!vv) return

    const updateViewport = () => {
      if (window.innerWidth >= 768) {
        setViewportStyle(undefined)
        return
      }
      setViewportStyle({
        height: vv.height,
        top: vv.offsetTop,
      })
    }

    updateViewport()
    vv.addEventListener('resize', updateViewport)
    vv.addEventListener('scroll', updateViewport)
    return () => {
      vv.removeEventListener('resize', updateViewport)
      vv.removeEventListener('scroll', updateViewport)
    }
  }, [open])

  if (sessionLoading || !user || !isDonorRoute(pathname)) {
    return null
  }

  async function submitQuestion(rawText: string) {
    const text = rawText.trim()
    if (!text || waiting) return

    const userEntry: ChatEntry = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
    }
    const nextEntries = [...entries, userEntry]
    const history: ChatMessage[] = nextEntries.map((entry) => ({
      role: entry.role,
      content: entry.content,
    }))

    setEntries(nextEntries)
    setInput('')
    setError(false)
    setWaiting(true)

    try {
      const result = await sendChat(history)
      const assistantEntry: ChatEntry = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: result.reply,
        needs: result.needs,
        suggestions: result.suggestions,
      }
      setEntries((prev) => [...prev, assistantEntry])
    } catch {
      setError(true)
    } finally {
      setWaiting(false)
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault()
    void submitQuestion(input)
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-24 right-4 md:bottom-6 md:right-6 z-40 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-primary px-4 py-2 font-label-lg text-label-lg text-on-primary shadow-sheet hover:bg-primary-container transition-colors cursor-pointer"
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          chat
        </span>
        <span>Ask CareBridge</span>
      </button>
    )
  }

  return (
    <section
      aria-label="Ask CareBridge"
      style={viewportStyle ? { height: `${viewportStyle.height}px`, top: `${viewportStyle.top}px` } : undefined}
      className="fixed inset-x-0 top-0 h-dvh z-50 flex flex-col bg-surface pt-safe pb-safe overflow-x-hidden md:inset-auto md:bottom-6 md:right-6 md:w-[400px] md:h-[min(600px,calc(100vh-3rem))] md:rounded-2xl md:border md:border-outline-variant md:shadow-sheet"
    >
      <header className="flex items-center justify-between gap-space-sm border-b border-outline-variant bg-surface-container-lowest px-space-md py-space-sm shrink-0">
        <div className="flex items-center gap-space-sm min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              chat
            </span>
          </div>
          <h2 className="font-title-md text-title-md text-on-surface truncate">Ask CareBridge</h2>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close chat"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container transition-colors cursor-pointer"
        >
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
            close
          </span>
        </button>
      </header>

      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-space-md space-y-space-md">
        {entries.length === 0 && !waiting && !error && (
          <div className="flex flex-col gap-space-md">
            <p className="font-body-md text-body-md text-on-surface-variant">
              Ask what nearby verified care homes need or how donating works.
            </p>
            <QuickQuestions onSelect={(q) => void submitQuestion(q)} disabled={waiting} />
          </div>
        )}

        {entries.map((entry) => (
          <div
            key={entry.id}
            className={
              entry.role === 'user'
                ? 'flex w-full min-w-0 flex-col items-end gap-space-sm'
                : 'flex w-full min-w-0 flex-col items-start gap-space-sm'
            }
          >
            <div
              className={
                'max-w-[85%] min-w-0 [overflow-wrap:anywhere] rounded-2xl px-space-md py-space-sm font-body-md text-body-md ' +
                (entry.role === 'user'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-lowest text-on-surface border border-outline-variant shadow-card')
              }
            >
              {entry.content}
            </div>

            {entry.role === 'assistant' && entry.needs && entry.needs.length > 0 && (
              <div className="flex w-full min-w-0 flex-col gap-space-sm">
                {entry.needs.map((card) => (
                  <article
                    key={card.post_id}
                    className="flex w-full min-w-0 flex-col gap-space-sm rounded-xl border border-outline-variant bg-surface-container-lowest p-space-md shadow-card"
                  >
                    <div className="flex items-start justify-between gap-space-sm min-w-0">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-label-lg text-label-lg text-on-surface [overflow-wrap:anywhere]">
                          {card.home_name}
                        </h3>
                        <p className="font-label-sm text-label-sm text-on-surface-variant">
                          {card.home_type === 'orphanage' ? 'Orphanage' : 'Old-age home'}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-container px-2.5 py-1 font-label-sm text-label-sm text-primary">
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          pin_drop
                        </span>
                        {card.distance_km} km
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-space-sm min-w-0">
                      <div className="min-w-0 max-w-full">
                        <p className="font-title-md text-title-md text-on-surface [overflow-wrap:anywhere]">
                          {card.item}
                        </p>
                        <p className="font-label-md text-label-md text-primary [overflow-wrap:anywhere]">
                          {card.quantity} {card.unit}
                        </p>
                      </div>
                      <UrgencyBadge urgency={card.urgency} />
                    </div>

                    <Link
                      to={`/pledge/new?post=${card.post_id}&left=${card.quantity}&home=${encodeURIComponent(card.home_name)}&km=${card.distance_km}`}
                      onClick={() => setOpen(false)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary-container px-space-md font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary transition-colors"
                    >
                      <span
                        className="material-symbols-outlined text-[18px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                        aria-hidden="true"
                      >
                        volunteer_activism
                      </span>
                      <span>Pledge this</span>
                    </Link>
                  </article>
                ))}
              </div>
            )}

            {entry.role === 'assistant' && entry.suggestions && entry.suggestions.length > 0 && (
              <div className="flex w-full min-w-0 flex-wrap gap-space-sm">
                {entry.suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={waiting}
                    onClick={() => void submitQuestion(suggestion)}
                    className="min-h-[44px] max-w-full rounded-full border border-outline-variant bg-surface-container-low px-space-md py-space-xs text-left font-label-md text-label-md text-primary [overflow-wrap:anywhere] hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {waiting && (
          <div className="flex justify-start">
            <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-space-md py-space-sm font-body-md text-body-md text-on-surface-variant shadow-card">
              typing...
            </div>
          </div>
        )}

        {error && (
          <div className="flex flex-col gap-space-sm rounded-xl bg-error-container p-space-md text-on-error-container">
            <p className="font-body-md text-body-md">
              Sorry, something went wrong. Try a quick question below.
            </p>
            <QuickQuestions onSelect={(q) => void submitQuestion(q)} disabled={waiting} />
          </div>
        )}

      </div>

      <form
        onSubmit={handleFormSubmit}
        className="flex items-center gap-space-sm border-t border-outline-variant bg-surface-container-lowest p-space-sm shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about nearby needs..."
          aria-label="Message"
          disabled={waiting}
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-outline-variant bg-surface-container-low px-3 font-body-md text-body-md text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={waiting || !input.trim()}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary-container px-4 font-label-lg text-label-lg text-on-primary shadow-sm hover:bg-primary transition-colors cursor-pointer disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            send
          </span>
          <span>Send</span>
        </button>
      </form>
    </section>
  )
}

export default function ChatWidget() {
  if (!CHAT_ENABLED) return null
  return <ChatPanel />
}
