// web/src/lib/formatQty.ts
// Display-only helpers for quantities and singular/plural units.

const SINGULAR_UNITS: Record<string, string> = {
  litres: 'litre',
  pieces: 'piece',
  packets: 'packet',
  pairs: 'pair',
  sets: 'set',
  boxes: 'box',
  sessions: 'session',
  hours: 'hour',
}

/** Formats a numeric quantity for display, trimming trailing decimal zeros. */
export function formatQty(value: number): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}

/** Returns the singular unit when amount is exactly 1, otherwise the original unit. */
export function formatUnit(amount: number, unit: string): string {
  if (Number(amount) === 1) {
    const singular = SINGULAR_UNITS[unit.trim().toLowerCase()]
    if (singular) return singular
  }
  return unit
}

/** Formats an amount and its unit together (e.g. "1 packet", "5 packets", "1 kg"). */
export function formatQtyUnit(amount: number, unit: string): string {
  return `${formatQty(amount)} ${formatUnit(amount, unit)}`
}
