import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { NO_SIDEBAR_ROUTES, type NavItem } from '../hooks/useNavItems'

function isActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`)
}

function Icon({ name, filled }: { name: string; filled?: boolean }) {
  return (
    <span
      className="material-symbols-outlined text-[24px]"
      style={filled ? { fontVariationSettings: "'FILL' 1" } : undefined}
      aria-hidden="true"
    >
      {name}
    </span>
  )
}

export default function NavBar({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const showSidebar = !NO_SIDEBAR_ROUTES.has(pathname)
  const [signingOut, setSigningOut] = useState(false)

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
    <>
      {/* Phone: bottom bar (unchanged) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 pb-safe bg-surface/90 backdrop-blur-xl shadow-[0_-2px_12px_rgba(0,0,0,0.04)]"
      >
        <div className="flex justify-around items-center min-h-20 max-w-[480px] mx-auto px-gutter-sm">
          {items.map((item) => {
            const active = isActive(pathname, item.to)
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={
                  'flex flex-col items-center justify-center gap-space-xs min-w-[64px] min-h-[52px] px-space-xs transition-colors ' +
                  (active ? 'text-primary font-bold' : 'text-on-surface-variant hover:text-primary')
                }
              >
                <Icon name={item.icon} filled={active} />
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
            <Icon name="logout" />
            <span className="font-label-sm text-label-sm">Sign out</span>
          </button>
        </div>
      </nav>

      {/* Tablet: slim icon rail. Laptop and up: full sidebar (Stitch desktop design) */}
      {showSidebar && (
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex fixed inset-y-0 left-0 z-40 w-20 xl:w-64 flex-col justify-between py-6 px-2 xl:px-4 bg-surface-container-lowest border-r border-outline-variant shadow-sm"
      >
        <div className="flex flex-col gap-8">
          <div className="flex items-center justify-center xl:justify-start gap-3 xl:px-2">
            <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-on-primary shrink-0">
              <span
                className="material-symbols-outlined text-[22px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                volunteer_activism
              </span>
            </div>
            <div className="hidden xl:block min-w-0">
              <div className="font-headline-sm text-headline-sm font-bold text-primary">CareBridge</div>
              <div className="font-label-sm text-label-sm text-on-surface-variant">Verified care homes</div>
            </div>
          </div>

          <nav className="flex flex-col gap-1">
            {items.map((item) => {
              const active = isActive(pathname, item.to)
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  title={item.label}
                  className={
                    'flex flex-col xl:flex-row items-center gap-1 xl:gap-3 py-2 xl:py-3 px-1 xl:px-3 rounded-lg transition-colors ' +
                    (active
                      ? 'text-primary font-bold bg-surface-container-low'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface')
                  }
                >
                  <Icon name={item.icon} filled={active} />
                  <span className="font-label-sm text-label-sm xl:font-label-lg xl:text-label-lg text-center">
                    {item.label}
                  </span>
                </Link>
              )
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-outline-variant">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            className="w-full flex flex-col xl:flex-row items-center gap-1 xl:gap-3 py-2 xl:py-3 px-1 xl:px-3 rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors cursor-pointer disabled:opacity-50"
          >
            <Icon name="logout" />
            <span className="font-label-sm text-label-sm xl:font-label-lg xl:text-label-lg">Sign out</span>
          </button>
        </div>
      </aside>
      )}
    </>
  )
}
