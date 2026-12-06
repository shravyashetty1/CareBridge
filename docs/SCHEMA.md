# CareBridge database schema

Covers migrations 001–009. Source of truth: `supabase/migrations/`. Rebuild locally with `npx supabase db reset`.
Every table has Row Level Security (RLS) on. "Signed in" means a logged-in user (`authenticated`); anonymous visitors can read nothing below.

## Roles

A user can hold more than one role. Roles live in `user_roles`, which no user can edit.

| Role | How you get it |
| --- | --- |
| `donor` | Automatically at signup |
| `institution` | Automatically when you call `register_institution()` |
| `admin` | Set by hand in SQL by the backend owner. Never from the app |

## Tables

### `profiles` (001)
One row per user, created automatically at signup.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Same as the auth user id |
| `display_name` | text, max 80 | Name shown in the app. Taken from signup metadata `display_name` |
| `created_at` | timestamptz | When the user signed up |

- **Read:** your own row only.
- **Write:** you can update `display_name` on your own row. Nothing else.

### `user_roles` (001)

| Column | Type | Meaning |
| --- | --- | --- |
| `user_id` | uuid | The user |
| `role` | `institution` / `donor` / `admin` | One row per role |
| `granted_at` | timestamptz | When it was given |

- **Read:** your own roles only (use this to decide which screens to show).
- **Write:** nobody from the app.

### `institutions` (002)
One per account (an account can register only one home).

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Institution id. Also the folder name for its documents |
| `owner_id` | uuid | The user who registered it |
| `name` | text, 2–120 chars | Home name |
| `type` | `orphanage` / `old_age_home` | Decides which documents and categories apply |
| `address` | text, 5–300 chars | Full address |
| `location` | geography point | Built from the lat/lng passed at registration |
| `contact_phone` | text | Digits, spaces, `-`, optional leading `+`, 7–20 chars |
| `contact_person` | text, 2–80 chars, required | Staff member to ask for (e.g. the caretaker). Never a child's or resident's name |
| `status` | see below | Verification status. Starts as `pending` |
| `verified_by`, `verified_at` | uuid, timestamptz | Admin who verified, and when |
| `expires_at` | timestamptz | Verification lapses after this (12 months, set later by admin functions) |
| `created_at` | timestamptz | Registration time |

**Status values**

| Status | Meaning |
| --- | --- |
| `pending` | Registered, waiting for an admin |
| `verified_docs` | Documents checked |
| `verified_visited` | Also visited or video-called |
| `trusted` | Long good track record (later migration) |
| `expired` | Verification lapsed. Can upload new documents |
| `suspended` | Blocked by an admin |

- **Read:** the owner and admins. (Donors can't browse institutions yet; a public view without phone numbers comes with the posts migration.)
- **Create:** only through `register_institution()`. Direct inserts are blocked.
- **Update:** the owner can change **`contact_phone` and `contact_person` only**. Name, address, type, location and all verification fields are locked, so a verified home can't rename itself into someone else.
- **Delete:** nobody from the app.

### `institution_documents` (002)
One row per uploaded verification file.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Document id |
| `institution_id` | uuid | Which home it belongs to |
| `doc_type` | text | Must be on the `required_documents` list for this institution's type |
| `file_path` | text | Path in the `institution-docs` bucket. Must start with `<institution_id>/` and can't contain `..` |
| `uploaded_at` | timestamptz | Upload time |
| `reviewed_by`, `reviewed_at` | uuid, timestamptz | Admin review (set by admin functions later) |
| `result` | `pending` / `accepted` / `rejected` | Starts `pending` |

- **Read:** the owner and admins.
- **Insert:** the owner, only `institution_id`, `doc_type`, `file_path`, only while the home is `pending` or `expired`, and only for a `doc_type` on that type's checklist.
- **Update / delete:** nobody from the app. To replace a wrong file, upload a new one and add a new row.

### `required_documents` (005)
The verification checklist. The registration form should load it instead of hard-coding it.

| Column | Type | Meaning |
| --- | --- | --- |
| `institution_type` | `orphanage` / `old_age_home` | Which type this applies to |
| `doc_type` | text | Value to store in `institution_documents.doc_type` and use in the file name |
| `label` | text | What to show on the form |
| `required` | boolean | Must be uploaded, or optional |
| `sort_order` | int | Display order |

| Type | Document | `doc_type` | Required? |
| --- | --- | --- | --- |
| Orphanage | Registration under the Juvenile Justice Act (CCI registration) | `jj_act_registration` | Required |
| Orphanage | Trust, society or Section 8 company registration | `legal_entity_registration` | Required |
| Orphanage | NGO Darpan ID | `ngo_darpan_id` | Required |
| Orphanage | 12A certificate | `cert_12a` | Optional |
| Orphanage | 80G certificate | `cert_80g` | Optional |
| Old-age home | Trust, society or Section 8 company registration | `legal_entity_registration` | Required |
| Old-age home | State registration or licence | `state_registration` | Optional |

- **Read:** any signed-in user.
- **Write:** nobody from the app. Changes go in a new migration.

```js
const { data: checklist } = await supabase
  .from('required_documents')
  .select('doc_type, label, required')
  .eq('institution_type', type)       // 'orphanage' or 'old_age_home'
  .order('sort_order')
```

### `categories` (006)
What can be posted. The Post screen loads this list, filtered by the home's type.

| `slug` | Name | Parent | Perishable | For |
| --- | --- | --- | --- | --- |
| `food` | Food | – | Yes | Both |
| `rice_grains` | Rice and grains | food | Yes | Both |
| `cooked_food` | Cooked food | food | Yes | Both |
| `fruit_veg` | Fruit and vegetables | food | Yes | Both |
| `dairy` | Dairy | food | Yes | Both |
| `clothes` | Clothes | – | No | Both |
| `toys_books` | Toys and books | – | No | Orphanage |
| `school_supplies` | School supplies | – | No | Orphanage |
| `medical_supplies` | Medical supplies | – | Yes | Both |
| `hygiene` | Hygiene | – | No | Both |
| `mobility_aids` | Mobility aids | – | No | Old-age home |
| `skills_teaching` | Skills and teaching | – | No | Both |

- **Read:** any signed-in user. **Write:** nobody from the app.

```js
const { data: categories } = await supabase
  .from('categories')
  .select('slug, name, parent_slug, perishable, applies_to')
  .in('applies_to', ['both', institutionType])
  .order('sort_order')
```

### `posts` (006)
A need ("we need") or a surplus ("we have extra") from one home.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Post id |
| `institution_id` | uuid | The home that posted it |
| `kind` | `need` / `surplus` | Which board it's on |
| `category` | text | A `categories.slug` allowed for this home's type |
| `item` | text, 2–120 chars | What it is, e.g. "Rice" |
| `quantity` | number > 0 | How much |
| `unit` | `kg` / `litres` / `pieces` / `packets` / `pairs` / `sets` / `boxes` / `sessions` / `hours` | Unit for the quantity (`sessions` / `hours` for skills and teaching) |
| `urgency` | `low` / `medium` / `urgent` | Default `medium` |
| `expires_at` | timestamptz | **Required and in the future for perishable surplus.** Optional "needed by" date for needs |
| `status` | see below | Starts `draft` |
| `location` | geography | Copied from the home automatically. **Not readable by app users** |
| `fulfilled_quantity` | number | Need side: how much has been confirmed delivered (set by the system on confirm). Readable, never editable |
| `given_quantity` | number | Surplus side: how much has been confirmed given away. Readable, never editable |
| `created_at` | timestamptz | When posted |

| Status | Meaning | Who sets it |
| --- | --- | --- |
| `draft` | Saved, not visible to others | Owner |
| `open` | Live. Only possible once the home is verified | Owner |
| `matched` | Need fully delivered, or surplus fully given, and confirmed | System (on the confirm that completes it) |
| `closed` | Owner took it down | Owner |
| `expired` | Past its expiry | System (later) |

- **Read:** the owner sees all its posts; other signed-in users see `open`, unexpired posts of verified homes; admins see everything.
- **Insert:** the owner, for its own home only. A pending home can only save drafts.
- **Update:** the owner can change `item`, `quantity`, `unit`, `urgency`, `expires_at`, `status`. Not the category, kind or home.
- **Delete:** nobody. Close the post instead.
- **Important for the frontend:** never use `.select('*')` on posts. The `location` column is hidden, so `*` is refused. List the columns, e.g. `.select('id, kind, category, item, quantity, unit, urgency, expires_at, status, created_at')`.

### `pledges` (007)
A promise to bring some of a need. Users never write this table: only `create_pledge()` and `transition_pledge()` change it.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Pledge id |
| `need_post_id` | uuid | The need being covered |
| `receiving_institution_id` | uuid | The home that receives |
| `surplus_post_id` | uuid, optional | Set when a home gives from its own surplus post |
| `pledger_id` | uuid | Who is bringing it (a donor, or a home's owner) |
| `quantity` | number | How much |
| `status` | see the state machine below | Starts `pledged` |
| `dispute_reason` | text | Set when the home reports a problem |
| `need_item`, `need_unit`, `receiving_institution_name`, `pledger_name` | text | Copied in at creation, so both sides can show the pledge even after the post closes |
| `created_at`, `updated_at` | timestamptz | Times |

**State machine** (`transition_pledge(pledge_id, action, reason?)`):

| Action | Who | From | To |
| --- | --- | --- | --- |
| `start` | Pledger | `pledged` | `in_transit` |
| `deliver` | Pledger | `in_transit` | `delivered` |
| `cancel` | Pledger | `pledged` or `in_transit` | `cancelled` |
| `confirm` | Receiving home | `delivered` | `confirmed` |
| `dispute` (reason required) | Receiving home | `delivered` | `disputed` |

Every other move is refused. On `confirm`, the need's `fulfilled_quantity` goes up, and the need becomes `matched` when it is fully delivered.

- **Read:** the pledger, the receiving home, and admins.
- **Write:** only through the functions below.

### `pledge_events` (007)
The history of every pledge: one row per move (`from_status`, `to_status`, `actor_id`, `reason`, `at`). Readable by whoever can read the pledge. Nobody writes it directly. Use it for the progress tracker on the pledge status screen.

### `matches` (008)
A suggested pairing of one home's **surplus** with another home's **need**. It comes from the matching engine (`source = engine`, with a score and a reason) or from a home tapping "Request this" (`source = request`). The surplus home decides.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | uuid | Match id |
| `surplus_post_id`, `need_post_id` | uuid | The two posts. One match per pair |
| `surplus_institution_id`, `need_institution_id` | uuid | The giving and receiving homes (never the same) |
| `score` | 0–100 | Engine score; empty for requests |
| `reason` | text | Plain-language reason, e.g. "Rice expiring in 2 days; Test Home A is 1.1 km away and needs rice (urgent)" |
| `source` | `engine` / `request` | Where it came from |
| `status` | `suggested` / `accepted` / `declined` | Starts `suggested` |
| `pledge_id` | uuid | The pledge created when accepted |

- **Read:** the two homes involved, and admins. For the screen, use `my_matches()`, which adds names, items and distance.
- **Write:** nobody directly. Only the functions below.
- **Skills and teaching** posts work exactly like other posts, with unit `sessions` or `hours` and no expiry.

### `audit_log` (003)
Append-only history of institution status changes. Rows are written only by a database trigger.

| Column | Type | Meaning |
| --- | --- | --- |
| `id` | bigint | Order of events |
| `table_name`, `row_id`, `field` | text, uuid, text | What changed (currently always `institutions` / `status`) |
| `old_value`, `new_value` | text | Before and after. `old_value` is empty for a new registration |
| `changed_by` | uuid | Who did it. Empty if done by hand in SQL |
| `actor_role` | text | `authenticated` from the app, `postgres` by hand |
| `reason` | text, max 1000 | Admin's reason, when given |
| `changed_at` | timestamptz | When |

- **Read:** admins only.
- **Write:** nobody. Not even postgres can update or delete rows.

## Functions the app calls

### `register_institution(p_name, p_type, p_address, p_lat, p_lng, p_phone, p_contact_person)` → institution id
Creates a `pending` institution owned by the caller and gives them the `institution` role. Fails if the caller already has one, or if the contact person is missing.

```js
const { data: institutionId, error } = await supabase.rpc('register_institution', {
  p_name: 'Sunrise Home',
  p_type: 'orphanage',            // or 'old_age_home'
  p_address: '12 Example Road, Bengaluru',
  p_lat: 12.9716,
  p_lng: 77.5946,
  p_phone: '+91 98765 43210',
  p_contact_person: 'Mrs. Lakshmi R',
})
```

### `nearby_posts(p_lat, p_lng, p_radius_km, p_kind, p_category)` → list of posts
Open posts of verified homes within the radius, nearest first. Returns `post_id`, `institution_id`, `institution_name`, `institution_type`, `kind`, `category`, `item`, `quantity`, `unit`, `urgency`, `expires_at`, `distance_km` (rounded to 0.1 km), `created_at`, `remaining_quantity` (for a need: quantity minus everything pledged and not cancelled; for surplus: quantity minus everything given or promised from it). Posts with nothing remaining are left out. No phone numbers, addresses or exact locations.

- `p_radius_km`: 0–100, default 10.
- `p_kind`: `'need'`, `'surplus'`, or `null` for both.
- `p_category`: a slug, or `null` for all. A parent includes its children (`'food'` also returns rice, dairy and so on).

```js
const { data: posts } = await supabase.rpc('nearby_posts', {
  p_lat: 12.9716, p_lng: 77.5946, p_radius_km: 10,
  p_kind: 'need',      // or 'surplus' or null
  p_category: null,
})
```

### `my_matches()` → the Suggested matches screen
All matches involving my home, suggested ones first, best score first. Columns: `match_id`, `my_side` (`giver` or `receiver`), `surplus_post_id`, `surplus_item`, `surplus_unit`, `surplus_available`, `need_post_id`, `need_item`, `need_unit`, `need_remaining`, `need_urgency`, `other_institution_name`, `distance_km`, `score`, `reason`, `source`, `status`, `pledge_id`, `created_at`.

```js
const { data: matches } = await supabase.rpc('my_matches')
```

### `request_surplus(p_surplus_post_id, p_my_need_post_id)` → match id
"Request this" on another verified home's open surplus, for one of my own open needs in the same category family (rice can go to a cooked-food need, both being food; rice can't go to a clothes need). Asking twice returns the same match. Not allowed for your own surplus, or after the other home declined. Limit: 20 new requests a day per person.

### `accept_match(p_match_id, p_quantity)` → pledge id, and `decline_match(p_match_id)`
Only the home that has the surplus can accept or decline. Accepting creates a normal pledge from the surplus to the need (then the usual start, deliver, confirm), and refuses more than the surplus has left or the need still needs. When that pledge is confirmed, the surplus's `given_quantity` goes up, and it becomes `matched` once all of it is given. If the pledge is cancelled, the match goes back to `suggested` and can be accepted again.

```js
const { data: pledgeId, error } = await supabase.rpc('accept_match', { p_match_id: matchId, p_quantity: 10 })
await supabase.rpc('decline_match', { p_match_id: matchId })
```

### `matching_input()` and `save_matches(p_matches)` (matching engine only)
Callable only with the service role, inside the `run-matching` Edge Function, never from the app. `matching_input()` returns open needs and surplus of verified homes with `lat`, `lng`, `parent_category`, `perishable`, `remaining` and the rest of the post. `save_matches` takes a JSON array of `{surplus_post_id, need_post_id, score, reason}`, skips invalid pairs and pairs that already exist, and returns how many it saved.

### `create_pledge(p_need_post_id, p_quantity, p_surplus_post_id?)` → pledge id
Any signed-in user pledges to an **open need** of a verified home that isn't their own, for at most what's still needed. A home giving from its surplus passes its own open surplus post as `p_surplus_post_id`.

```js
const { data: pledgeId, error } = await supabase.rpc('create_pledge', {
  p_need_post_id: postId,
  p_quantity: 4,
  // p_surplus_post_id: mySurplusPostId,   // only when a home gives from its surplus
})
// error.message is readable, e.g. "Only 6 pieces more needed"
```

### `transition_pledge(p_pledge_id, p_action, p_reason?)` → new status
Moves a pledge along the state machine above. `p_action` is one of `start`, `deliver`, `cancel`, `confirm`, `dispute`. A second click on the same button is refused safely.

```js
const { data: newStatus, error } = await supabase.rpc('transition_pledge', {
  p_pledge_id: pledgeId,
  p_action: 'confirm',            // or 'dispute' with p_reason: 'Two boxes were damaged'
})
```

### `get_pledge_contact(p_pledge_id)` → name, contact person, phone, address
Delivery details of the receiving home. Only for the pledger, and only while the pledge isn't cancelled.

### `approve_institution(p_id, p_reason?)` and `reject_institution(p_id, p_reason)` (admins only)
Approve: a `pending` or `expired` home becomes `verified_docs` for 12 months, and its pending documents are marked accepted. Reject (reason required): the home becomes `suspended`. Both write the reason to the audit log.

```js
await supabase.rpc('approve_institution', { p_id: institutionId, p_reason: 'JJ Act certificate and Darpan ID checked' })
await supabase.rpc('reject_institution',  { p_id: institutionId, p_reason: 'Registration number not found' })
```

### `my_institution_id()` → uuid
The signed-in user's institution id, or null for a donor. Handy when creating a post.

### `is_admin()` → boolean
True if the caller is an admin. Useful for showing the admin screen. Real security still comes from RLS.

## Storage

**Bucket `institution-docs`:** private, PDF / JPG / PNG, max 5 MB.

- **Path:** `<institution_id>/<doc_type>-<filename>`, e.g. `3f2a…/jj_act_registration-certificate.pdf`
- **Upload:** the owner, into their own folder, while `pending` or `expired`. No overwriting or deleting.
- **Read:** the owner and admins, through signed URLs only (never public URLs).

Registration flow for the frontend:
1. Load the checklist from `required_documents` for the chosen type
2. `rpc('register_institution', …)` → `institutionId`
3. Upload each file to `institution-docs` at `${institutionId}/${docType}-${fileName}`
4. Insert an `institution_documents` row with the same `institution_id`, `doc_type` and `file_path`
5. Show "Waiting for verification"

## Registration form fields → database

| Form field (Screen 2) | Goes to |
| --- | --- |
| Orphanage / Old-age home | `p_type` |
| Institution name | `p_name` |
| Full address | `p_address` |
| Map pin or "use my location" | `p_lat`, `p_lng` |
| Contact person name | `p_contact_person` |
| Contact phone | `p_phone` |
| Document uploads | Storage + `institution_documents` (steps 3–4 above) |
### Automatic expiry (012)
A scheduled job (`pg_cron`, every 15 minutes) runs `expire_posts()`, which sets `open` and `draft` posts whose `expires_at` has passed to `expired`. This covers perishable surplus and needs whose "needed by" date has passed. Matched and closed posts are not touched, and pledges already in progress carry on as normal. The app can't call `expire_posts()` and can't reopen an expired post: to offer the item again, the home creates a new post. Browse, matching and pledging already ignored expired posts before 012; now My posts shows them as **Expired** too.
