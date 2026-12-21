# Edge Functions — Staff / Admin provisioning

| Function | Purpose |
|---|---|
| `admin-create-staff` | Creates the Supabase Auth user **and** the matching `public.staff_profiles` row (same UUID). Rolls back the Auth user if the profile insert fails. |
| `admin-reset-password` | Rotates the real Auth password for a staff profile and stamps `password_updated_at`. |

Both functions: verify the caller's JWT → load the caller's **database** profile → require `role = 'admin'` AND `status = 'Active'` → validate input server-side. Nothing the browser sends is trusted for authorization. Passwords are never logged, stored or returned.

## Secrets / configuration

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase into hosted Edge Functions — **you do not set them and the service-role key must never go in `.env`, `VITE_*` variables or React code.**

Optional: restrict browser origins (the JWT check still applies either way):

```bash
supabase secrets set ALLOWED_ORIGIN=https://your-app-domain.example
```

## Deploy

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase functions deploy admin-create-staff
supabase functions deploy admin-reset-password
```

Keep JWT verification **on** (default). Do not use `--no-verify-jwt`.

## Local test (optional)

```bash
supabase start
supabase functions serve --env-file ./supabase/.env.local   # file may be empty; URL/keys are injected
```

## No database changes

Existing tables, constraints and RLS are reused as-is:
- Admin insert/update on `staff_profiles` is already allowed by `staff_profiles_admin_insert/update`.
- `guard_staff_profile_update` already blocks non-admins from changing role, showroom, status, username or email.
