# CareBridge database schema

Covers migrations 001–005. Source of truth: `supabase/migrations/`. Rebuild locally with `npx supabase db reset`.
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
