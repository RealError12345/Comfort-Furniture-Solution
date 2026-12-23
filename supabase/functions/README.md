# Edge Functions — Staff / Admin provisioning

| Function | Purpose |
|---|---|
| `admin-create-staff` | Creates the Supabase Auth user **and** the matching `public.staff_profiles` row (same UUID). Rolls back the Auth user if the profile insert fails. |
| `admin-delete-staff` | Permanently deletes a staff/admin login. Refuses self-delete and the last active Admin. Old invoices/payments are kept and still show the person's name (snapshot in `deleted_staff_archive`). Writes an activity-history entry and an admin notification. |
| `admin-reset-password` | Rotates the real Auth password for a staff profile and stamps `password_updated_at`. |

Both functions: verify the caller's JWT → load the caller's **database** profile → require `role = 'admin'` AND `status = 'Active'` → validate input server-side. Nothing the browser sends is trusted for authorization. Passwords are never logged, stored or returned.

## Secrets / configuration

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase into hosted Edge Functions — **you do not set them and the service-role key must never go in `.env`, `VITE_*` variables or React code.**

Optional: restrict browser origins (the JWT check still applies either way):

```bash
supabase secrets set ALLOWED_ORIGIN="https://your-app-domain.example,https://localhost,capacitor://localhost"  # website + Android app (see docs/ANDROID.md)
```

## Deploy

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase functions deploy admin-create-staff
supabase functions deploy admin-reset-password
supabase functions deploy admin-delete-staff
```

Keep JWT verification **on** (default). Do not use `--no-verify-jwt`.

## Local test (optional)

```bash
supabase start
supabase functions serve --env-file ./supabase/.env.local   # file may be empty; URL/keys are injected
```

## Database changes

`admin-delete-staff` needs migration `202612220001_phase2_deletes_documents_attendance.sql` (it adds `archive_staff_for_deletion` / `log_staff_deletion`).

## (Earlier note) No database changes for the first two functions

Existing tables, constraints and RLS are reused as-is:
- Admin insert/update on `staff_profiles` is already allowed by `staff_profiles_admin_insert/update`.
- `guard_staff_profile_update` already blocks non-admins from changing role, showroom, status, username or email.
