# One-time bootstrap of the first Central Admin

`admin-create-staff` needs an already-signed-in Admin, so the **first** Admin is created by hand
from the Supabase Dashboard (a controlled, authenticated-owner-only path). There is no public
endpoint that can create an Admin. Do this once; afterwards create all accounts from
**Staff Management** in the app.

1. **Dashboard → Authentication → Users → Add user → Create new user**
   - Email: your admin login email
   - Password: a strong password
   - Tick **Auto Confirm User**.
2. **Dashboard → SQL Editor** (runs as `postgres`, so RLS does not apply). Replace the values and run:

```sql
insert into public.staff_profiles
  (id, full_name, initials, username, login_email, role, role_title, showroom_id, status, password_updated_at)
select
  u.id,
  'Mahmudul Hasan',            -- full name
  'MH',                        -- initials
  'mahmudul.admin',            -- lowercase, unique
  lower(u.email),
  'admin',
  'Central Admin',
  null,                        -- admins have no showroom
  'Active',
  now()
from auth.users u
where lower(u.email) = lower('admin@yourcompany.com');   -- the email from step 1
```

3. Confirm exactly one row was inserted, then sign in through **Admin Login** in the app.

Make sure at least one row exists in `public.showrooms` with `status = 'Active'` before creating Staff
accounts (Staff accounts must be assigned to an existing active showroom).

Security notes: delete or rotate the step-1 password after first sign-in if it was shared; never
create Admins by exposing the service-role key to a browser.
