// web/src/components/LocationPreview.tsx
// Shows where a pin landed: a small map, the nearest address in words,
// how accurate the reading was, and a link to check it in Google Maps.
// Map and address come from OpenStreetMap (free, no API key).
import { useEffect, useState } from 'react'

interface Props {
  lat: number
  lng: number
  accuracy: number | null // metres, from the browser; null for typed coordinates
  onUseAddress?: (address: string) => void // offered when the address box is empty
  onRepin?: () => void
  disabled?: boolean
  directions?: boolean // donor view: "Get directions" instead of "Check in Google Maps"
}

// Lower than this many metres counts as a good reading.
const GOOD_ACCURACY_M = 100

export default function LocationPreview({ lat, lng, accuracy, onUseAddress, onRepin, disabled, directions }: Props) {
  const [place, setPlace] = useState<string | null>(null)
  const [placeState, setPlaceState] = useState<'loading' | 'done' | 'failed'>('loading')

  // Nearest address for the pin. Waits briefly so typing coordinates
  // does not send a request per keystroke (OpenStreetMap allows ~1/second).
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setPlaceState('loading')
      try {
        const url =
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=0` +
          `&accept-language=en&lat=${lat}&lon=${lng}`
        const res = await fetch(url, { headers: { Accept: 'application/json' } })
        if (!res.ok) throw new Error(String(res.status))
        const data: { display_name?: string } = await res.json()
        if (cancelled) return
        setPlace(data.display_name ?? null)
        setPlaceState(data.display_name ? 'done' : 'failed')
      } catch {
        if (!cancelled) setPlaceState('failed')
      }
    }, 600)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [lat, lng])

  // About 300 m around the pin.
  const d = 0.003
  const bbox = [lng - d, lat - d, lng + d, lat + d].map((n) => n.toFixed(6)).join('%2C')
  const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lng}`
  const googleUrl = directions
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : `https://www.google.com/maps?q=${lat},${lng}`

  const lowAccuracy = accuracy !== null && accuracy > GOOD_ACCURACY_M

  return (
    <div className="rounded-xl bg-surface-container-lowest shadow-sm overflow-hidden md:border md:border-outline-variant">
      <iframe
        title="Map showing your pinned location"
        src={mapSrc}
        className="block w-full h-[180px] md:h-[220px] border-0"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />

      <div className="p-space-md flex flex-col gap-space-sm">
        <div className="flex items-start gap-space-sm">
          <span
            className="material-symbols-outlined text-primary text-headline-sm shrink-0"
            style={{ fontVariationSettings: "'FILL' 1" }}
            aria-hidden="true"
          >
            location_on
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-label-sm text-label-sm text-on-surface-variant">Pinned near</span>
            <span className="font-body-md text-body-md text-on-surface break-words">
              {placeState === 'loading' && 'Finding the address…'}
              {placeState === 'done' && place}
              {placeState === 'failed' && 'Address not available. Check the map above.'}
            </span>
            <span className="font-label-sm text-label-sm text-outline">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </span>
          </div>
        </div>

        {accuracy !== null && (
          <p
            className={
              'font-body-sm text-body-sm flex items-start gap-1 ' +
              (lowAccuracy ? 'text-tertiary' : 'text-on-surface-variant')
            }
          >
            <span className="material-symbols-outlined text-label-md mt-0.5" aria-hidden="true">
              {lowAccuracy ? 'warning' : 'my_location'}
            </span>
            {lowAccuracy
              ? `Accurate to about ${Math.round(accuracy)} m only. If the pin is not on your home, pin again outdoors or enter the coordinates.`
              : `Accurate to about ${Math.round(accuracy)} m.`}
          </p>
        )}

        <div className="flex flex-wrap gap-x-space-md gap-y-space-xs">
          <a
            href={googleUrl}
            target="_blank"
            rel="noreferrer"
            className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40"
          >
            {directions ? 'Get directions' : 'Check in Google Maps'}
          </a>
          {onRepin && !disabled && (
            <button
              type="button"
              onClick={onRepin}
              className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40"
            >
              Not right? Pin again
            </button>
          )}
          {onUseAddress && !disabled && placeState === 'done' && place && (
            <button
              type="button"
              onClick={() => onUseAddress(place)}
              className="font-label-md text-label-md text-primary underline underline-offset-4 decoration-primary/40"
            >
              Use this as the address
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
