## 2026-11-27: Web app and hosting (Shravya)
- **Web stack:** React + Vite + TypeScript + Tailwind v4 in /web, one file per page in web/src/pages.
- **Hosting:** Vercel Hobby, project care-bridge, root directory web, auto-deploys on merge to main. vercel.json rewrites all paths to index.html.
- **Keys:** only the publishable key and project URL (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are used in the frontend. The Secret and service_role keys never go in Vercel or the repo.
- **Local vs cloud:** web/.env.local points to local Supabase for development. Vercel uses the cloud project.
- **PR reviews:** paused for now. Authors check Files changed and merge their own PRs. Revisit before release.