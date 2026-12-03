import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../hooks/useSession'

interface NavItem {
  to: string
  label: string
  icon: string
}

const HOME_ITEMS: NavItem[] = [
  { to: '/post', label: 'Post', icon: 'add_circle' },
  { to: '/my-posts', label: 'My posts', icon: 'inventory_2' },
  { to: '/matches', label: 'Matches', icon: 'handshake' },
]

const DONOR_ITEMS: NavItem[] = [
  { to: '/browse', label: 'Browse', icon: 'explore' },
  { to: '/my-pledges', label: 'My pledges', icon: 'volunteer_activism' },
]

const HIDDEN_ROUTES = new Set(['/', '/login', '/register', '/waiting'])

export default function NavBar() {
  const { user, loading: sessionLoading } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()

  const [institutionId, setInstitutionId] = useState<string | null>(null)
  const [roleCheckedForUser, setRoleCheckedForUser] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!user) {
      setInstitutionId(null)
      setRoleCheckedForUser(null)
      return
    }

    let cancelled = false
    supabase.rpc('my_institution_id').then(({ data, error }) => {
      if (cancelled) return
      setInstitutionId(!error && data ? String(data) : null)
      setRoleCheckedForUser(user.id)
    })

    return () => {
      cancelled = true
    }
  }, [user])

  if (sessionLoading || !user || HIDDEN_ROUTES.has(pathname)) {
    return null
  }

  if (roleCheckedForUser !== user.id) {
    return null
  }

  const items = institutionId !== null ? HOME_ITEMS : DONOR_ITEMS

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await supabase.auth.signOut()
      navigate('/login')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-50 pb-safe bg-surface/90 backdrop-blur-xl shadow-[0_-2px_12px_rgba(0,0,0,0.04)]"
    >
      <div className="flex justify-around items-center min-h-20 max-w-[480px] mx-auto px-gutter-sm">
        {items.map((item) => {
          const active = pathname === item.to || pathname.startsWith(`${item.to}/`)
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={
                'flex flex-col items-center justify-center gap-space-xs min-w-[64px] min-h-[52px] px-space-xs transition-colors ' +
                (active
                  ? 'text-primary font-bold'
                  : 'text-on-surface-variant hover:text-primary')
              }
            >
              <span
                className="material-symbols-outlined text-[24px]"
                style={active ? { fontVariationSettings: "'FILL' 1" } : undefined}
                aria-hidden="true"
              >
                {item.icon}
              </span>
              <span className="font-label-sm text-label-sm">{item.label}</span>
            </Link>
          )
        })}

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="flex flex-col items-center justify-center gap-space-xs min-w-[64px] min-h-[52px] px-space-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
            logout
          </span>
          <span className="font-label-sm text-label-sm">Sign out</span>
        </button>
      </div>
    </nav>
  )
}
