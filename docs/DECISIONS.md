## 2026-11-27: Web app and hosting (Shravya)
- **Web stack:** React + Vite + TypeScript + Tailwind v4 in /web, one file per page in web/src/pages.
- **Hosting:** Vercel Hobby, project care-bridge, root directory web, auto-deploys on merge to main. vercel.json rewrites all paths to index.html.
- **Keys:** only the publishable key and project URL (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are used in the frontend. The Secret and service_role keys never go in Vercel or the repo.
- **Local vs cloud:** web/.env.local points to local Supabase for development. Vercel uses the cloud project.
- **PR reviews:** paused for now. Authors check Files changed and merge their own PRs. Revisit before release.
## 2026-11-28: Seed data, Login and Browse (Shravya)
- **Seed script:** scripts/seed/insert.ts fills Supabase with 8 fake homes, about 26 posts and a donor login (donor1@carebridge.test). It uses the service_role key, so scripts/lib/guard.ts refuses any non-local URL unless --dev-cloud is passed, and then the host must be typed. It never prints a key and is safe to run twice.
- **Seed rules from migration 006:** units are mapped to the allowed list, perishable surplus (including medical supplies) gets a future expiry, orphanage-only categories are skipped for old-age homes, and unverified homes only get drafts.
- **Login:** one page for sign in and create account. Institutions go to /my-posts, admins to /admin, everyone else to /browse.
- **Browse:** calls nearby_posts and groups posts by home. Only needs have an "I can give this" button.
- **Design mismatch noted:** the Stitch screens claim HIPAA, SOC2 and similar, which we don't have. Trisha to remove them.
- **Nav bar:** shows home or donor links based on my_institution_id.
- **Local vs cloud:** web/.env.local must point at local Supabase for seed testing, because cloud data is shared.
- **sample_matches.sql:** local-only test data, not a real engine result.