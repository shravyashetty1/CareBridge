// web/src/components/StatusBadge.tsx
// One badge style for every status in the app (colours from DESIGN.md).
// Usage: <StatusBadge status="in_transit" />  or  <StatusBadge status="pending" />

type Status =
  // institutions
  | 'pending' | 'verified_docs' | 'verified_visited' | 'trusted' | 'expired' | 'suspended'
  // posts
  | 'draft' | 'open' | 'matched' | 'closed'
  // pledges
  | 'pledged' | 'in_transit' | 'delivered' | 'confirmed' | 'disputed' | 'cancelled'
  // matches
  | 'suggested' | 'accepted' | 'declined'

// Full class names written out, so Tailwind can find them.
const STYLES: Record<Status, { classes: string; label: string }> = {
  pending:          { classes: 'bg-pending-bg text-pending-fg',     label: 'Pending' },
  verified_docs:    { classes: 'bg-verified-bg text-verified-fg',   label: 'Verified' },
  verified_visited: { classes: 'bg-verified-bg text-verified-fg',   label: 'Verified' },
  trusted:          { classes: 'bg-verified-bg text-verified-fg',   label: 'Trusted' },
  expired:          { classes: 'bg-pending-bg text-pending-fg',     label: 'Expired' },
  suspended:        { classes: 'bg-disputed-bg text-disputed-fg',   label: 'Suspended' },
  draft:            { classes: 'bg-pending-bg text-pending-fg',     label: 'Draft' },
  open:             { classes: 'bg-open-bg text-open-fg',           label: 'Open' },
  matched:          { classes: 'bg-confirmed-bg text-confirmed-fg', label: 'Matched' },
  closed:           { classes: 'bg-pending-bg text-pending-fg',     label: 'Closed' },
  pledged:          { classes: 'bg-pledged-bg text-pledged-fg',     label: 'Pledged' },
  in_transit:       { classes: 'bg-transit-bg text-transit-fg',     label: 'In transit' },
  delivered:        { classes: 'bg-delivered-bg text-delivered-fg', label: 'Delivered' },
  confirmed:        { classes: 'bg-confirmed-bg text-confirmed-fg', label: 'Confirmed' },
  disputed:         { classes: 'bg-disputed-bg text-disputed-fg',   label: 'Disputed' },
  cancelled:        { classes: 'bg-pending-bg text-pending-fg',     label: 'Cancelled' },
  suggested:        { classes: 'bg-open-bg text-open-fg',           label: 'Suggested' },
  accepted:         { classes: 'bg-verified-bg text-verified-fg',   label: 'Accepted' },
  declined:         { classes: 'bg-pending-bg text-pending-fg',     label: 'Declined' },
}

export default function StatusBadge({ status }: { status: string }) {
  const s = STYLES[status as Status] ?? { classes: 'bg-pending-bg text-pending-fg', label: status }
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${s.classes}`}>
      {s.label}
    </span>
  )
}
