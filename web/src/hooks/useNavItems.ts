import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from './useSession'

export interface NavItem {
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

// The admin page has its own wide layout, so it gets no sidebar on bigger screens
// (phones still get the bottom bar there, as before).
export const NO_SIDEBAR_ROUTES = new Set(['/admin'])

// Which nav items to show on this page, or null for no nav at all.
// Called once in App so the page padding and the nav always agree.
export function useNavItems(): NavItem[] | null {
  const { user, loading: sessionLoading } = useSession()
  const { pathname } = useLocation()

  const [institutionId, setInstitutionId] = useState<string | null>(null)
  const [roleCheckedForUser, setRoleCheckedForUser] = useState<string | null>(null)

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

  if (sessionLoading || !user || HIDDEN_ROUTES.has(pathname)) return null
  if (roleCheckedForUser !== user.id) return null
  return institutionId !== null ? HOME_ITEMS : DONOR_ITEMS
}
