-- Allows the admin-create-staff / admin-reset-password Edge Functions (which connect as
-- service_role, server side only) to read and write the tables they use.
-- service_role bypasses RLS but still needs table-level privileges. Least privilege: only what
-- the functions need; no DELETE, no other tables.
GRANT SELECT, INSERT, UPDATE ON TABLE public.staff_profiles TO service_role;
GRANT SELECT ON TABLE public.showrooms TO service_role;
