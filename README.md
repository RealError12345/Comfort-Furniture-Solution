# Comfort Furniture Solution — Sales & Order System

Multi-showroom sales orders, Bed/Sofa order forms, invoicing, receipts, delivery and warranty management.
React + Vite + Tailwind frontend, Supabase (Auth, Postgres with RLS, Storage, Edge Functions) backend.

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. `npm run dev` (http://localhost:3000)

## Checks
- `npm run lint` — type-check
- `npm run build` — production build into `dist/`
- `node scripts/live-check.mjs` — pre-launch security checks against your live Supabase project
- `npm test` — unit tests

## Supabase setup
1. Apply `supabase/migrations/*` in filename order.
2. Deploy the edge functions in `supabase/functions/` (see its README) and set `ALLOWED_ORIGIN` to your site URL.
3. Create the first admin: `supabase/BOOTSTRAP_FIRST_ADMIN.md`.
4. In Auth settings, disable public sign-ups.
