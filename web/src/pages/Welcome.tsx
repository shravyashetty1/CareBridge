// web/src/pages/Welcome.tsx  (route "/")
// Converted from the Stitch export: welcome_to_carebridge/code.html
// Class names are copied from Stitch unchanged; they work because theme.css
// defines the same token names.

import { useNavigate } from 'react-router-dom'

export default function Welcome() {
  const navigate = useNavigate()

  return (
    <div className="bg-surface text-on-surface font-body-md text-body-md flex flex-col min-h-screen">
      <main className="flex-1 flex flex-col relative w-full pt-safe pb-safe bg-surface max-w-[480px] mx-auto px-gutter lg:max-w-[1200px] lg:px-12">
        <div className="flex flex-col w-full min-h-[100dvh] max-h-[844px] justify-between py-6 px-2 overflow-hidden select-none lg:max-h-none lg:grid lg:grid-cols-2 lg:gap-x-20 lg:gap-y-8 lg:content-center lg:items-center lg:py-16">
          {/* Top: brand */}
          <div className="flex flex-col items-center text-center pt-2 lg:items-start lg:text-left lg:col-start-1 lg:row-start-1">
            <div className="relative flex items-center justify-center w-20 h-20 rounded-[28px] bg-surface-container-lowest shadow-md mb-4 lg:w-28 lg:h-28 lg:mb-8">
              <div className="absolute inset-0 rounded-[28px] bg-primary/5"></div>
              {/* Stitch used a remote image here; an icon keeps it self-contained */}
              <span
                className="material-symbols-outlined text-primary text-[44px] lg:text-[64px] relative z-10"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                diversity_1
              </span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight lg:text-[56px] lg:leading-[64px]">CareBridge</h1>
            <p className="font-body-md text-body-md text-on-surface-variant font-medium mt-1 lg:font-headline-sm lg:text-headline-sm lg:font-normal lg:mt-3">
              Right items, right place, no money involved
            </p>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container mt-3 lg:mt-6 lg:px-4 lg:py-2">
              <span
                className="material-symbols-outlined text-primary text-[16px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                verified_user
              </span>
              <span className="font-label-sm text-label-sm text-secondary">Direct community care home network</span>
            </div>
          </div>

          {/* Middle: the two doors */}
          <div className="flex flex-col gap-3.5 my-auto w-full px-1 lg:my-0 lg:col-start-2 lg:row-start-1 lg:gap-5 lg:p-10 lg:rounded-2xl lg:bg-surface-container-lowest lg:border lg:border-outline-variant lg:shadow-sm">
            <div className="text-center mb-1 lg:text-left">
              <p className="font-label-sm text-label-sm uppercase tracking-wider text-secondary">Select your role to begin</p>
            </div>

            <button
              type="button"
              onClick={() => navigate('/register')}
              className="group relative w-full text-left bg-primary-container text-on-primary rounded-xl p-4 shadow-sm active:scale-[0.985] transition-all flex items-center gap-3.5 cursor-pointer min-h-[72px]"
            >
              <div className="flex-shrink-0 w-11 h-11 rounded-lg bg-surface-container-lowest/15 flex items-center justify-center">
                <span className="material-symbols-outlined text-on-primary text-[24px]" aria-hidden="true">night_shelter</span>
              </div>
              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center justify-between">
                  <span className="font-label-lg text-label-lg tracking-tight text-on-primary">I run a care home</span>
                  <span className="material-symbols-outlined text-on-primary-container text-[20px] transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                    arrow_forward
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-primary/85 leading-snug line-clamp-1 mt-0.5">
                  Request supplies or share surplus with other homes
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate('/login?next=/browse')}
              className="group relative w-full text-left bg-surface-container-lowest text-on-surface rounded-xl p-4 shadow-sm active:scale-[0.985] transition-all flex items-center gap-3.5 cursor-pointer min-h-[72px]"
            >
              <div className="flex-shrink-0 w-11 h-11 rounded-lg bg-surface-container-high flex items-center justify-center">
                <span
                  className="material-symbols-outlined text-primary text-[24px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                  aria-hidden="true"
                >
                  volunteer_activism
                </span>
              </div>
              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center justify-between">
                  <span className="font-label-lg text-label-lg tracking-tight text-on-surface">I want to donate or volunteer</span>
                  <span className="material-symbols-outlined text-secondary text-[20px] transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                    arrow_forward
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant leading-snug line-clamp-1 mt-0.5">
                  Find verified needs nearby and deliver directly
                </p>
              </div>
            </button>
          </div>

          {/* Bottom: log in + promise */}
          <div className="flex flex-col items-center text-center pb-2 lg:contents">
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="font-body-md text-body-md text-on-surface-variant active:opacity-75 transition-opacity py-2 px-4 rounded-lg lg:col-start-2 lg:row-start-2 lg:justify-self-center"
            >
              Already have an account?{' '}
              <span className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40 font-semibold">
                Log in
              </span>
            </button>
            <div className="flex items-center gap-1.5 mt-2 opacity-60 lg:mt-0 lg:col-start-1 lg:row-start-2">
              <span className="material-symbols-outlined text-[14px] text-secondary" aria-hidden="true">lock</span>
              <span className="font-label-sm text-label-sm text-secondary">Private, respectful &amp; zero transactions</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
