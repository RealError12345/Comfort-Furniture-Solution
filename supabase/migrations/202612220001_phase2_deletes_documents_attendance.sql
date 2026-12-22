-- ============================================================================
-- Phase 2: admin deletes (staff / showroom), stored + deletable documents with audit,
--          staff attendance with anti-fraud checks.
-- Safe to run once in the Supabase SQL editor (or via `supabase db push`).
-- Everything is wrapped in one transaction: if anything fails, nothing is applied.
-- ============================================================================
BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Notification types used by the new features
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_notifications DROP CONSTRAINT IF EXISTS admin_notifications_event_type_check;
ALTER TABLE public.admin_notifications
  ADD CONSTRAINT admin_notifications_event_type_check CHECK (
    event_type IN (
      'invoice_created', 'invoice_finalized', 'invoice_edited', 'payment_recorded',
      'payment_reversal_requested', 'payment_reversed', 'delivery_updated', 'invoice_voided',
      'warranty_complaint',
      -- new
      'document_deleted', 'document_restored', 'staff_deleted', 'showroom_deleted',
      'attendance_flagged'
    )
  );

-- ----------------------------------------------------------------------------
-- 1. STAFF DELETION
--    Why deleting a staff row failed: invoices, payments, service charges and reversal requests
--    point at staff_profiles with ON DELETE RESTRICT (created_by / recorded_by ...), so Postgres
--    refuses to remove anyone who ever created a record.
--    Fix: history columns keep the staff UUID as a plain value (no FK), and a snapshot of the
--    person is kept in deleted_staff_archive so old records still show "created by <name>".
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deleted_staff_archive (
  id uuid PRIMARY KEY,                       -- the former staff_profiles.id / auth user id
  full_name text NOT NULL,
  username text NOT NULL,
  login_email text NOT NULL,
  role text NOT NULL,
  role_title text,
  showroom_id uuid,
  showroom_code text,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid,
  deleted_by_name text
);
ALTER TABLE public.deleted_staff_archive ENABLE ROW LEVEL SECURITY;
-- Every signed-in active user may read the NAME of a deleted person (so old invoices still say who
-- created them). Emails / usernames stay hidden: only these columns are granted.
DROP POLICY IF EXISTS deleted_staff_archive_select ON public.deleted_staff_archive;
CREATE POLICY deleted_staff_archive_select ON public.deleted_staff_archive
  FOR SELECT TO authenticated USING (public.is_active_staff());
REVOKE ALL ON public.deleted_staff_archive FROM anon, authenticated;
GRANT SELECT (id, full_name, role, showroom_code, deleted_at) ON public.deleted_staff_archive TO authenticated;

-- Drop every foreign key that points at staff_profiles (except staff_profiles' own).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
    FROM pg_constraint c
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.staff_profiles'::regclass
      AND c.conrelid <> 'public.staff_profiles'::regclass
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

-- Step 1 of deletion (called by the admin-delete-staff Edge Function, service_role only):
-- validates, snapshots the person. Does NOT delete anything.
CREATE OR REPLACE FUNCTION public.archive_staff_for_deletion(p_target uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_target public.staff_profiles%ROWTYPE;
  v_code text;
  v_other_admins int;
BEGIN
  SELECT * INTO v_actor FROM public.staff_profiles WHERE id = p_actor AND role = 'admin' AND status = 'Active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Central Admin can delete accounts.' USING ERRCODE = '42501';
  END IF;
  IF p_target = p_actor THEN
    RAISE EXCEPTION 'You cannot delete your own account.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_target FROM public.staff_profiles WHERE id = p_target;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That account no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF v_target.role = 'admin' AND v_target.status = 'Active' THEN
    SELECT count(*) INTO v_other_admins FROM public.staff_profiles
      WHERE role = 'admin' AND status = 'Active' AND id <> p_target;
    IF v_other_admins = 0 THEN
      RAISE EXCEPTION 'This is the last active Admin. Create another Admin before deleting this one.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  SELECT code INTO v_code FROM public.showrooms WHERE id = v_target.showroom_id;

  INSERT INTO public.deleted_staff_archive
    (id, full_name, username, login_email, role, role_title, showroom_id, showroom_code, deleted_by, deleted_by_name)
  VALUES
    (v_target.id, v_target.full_name, v_target.username, v_target.login_email, v_target.role, v_target.role_title,
     v_target.showroom_id, v_code, v_actor.id, v_actor.full_name)
  ON CONFLICT (id) DO UPDATE SET deleted_at = now(), deleted_by = EXCLUDED.deleted_by, deleted_by_name = EXCLUDED.deleted_by_name;

  RETURN jsonb_build_object('name', v_target.full_name, 'role', v_target.role, 'showroomCode', v_code, 'actorName', v_actor.full_name);
END;
$$;

-- Step 3 (after the auth user is removed): audit trail + admin alert.
CREATE OR REPLACE FUNCTION public.log_staff_deletion(p_target uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v public.deleted_staff_archive%ROWTYPE; v_actor_name text;
BEGIN
  SELECT * INTO v FROM public.deleted_staff_archive WHERE id = p_target;
  IF NOT FOUND THEN RETURN; END IF;
  v_actor_name := COALESCE(v.deleted_by_name, 'Admin');
  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message)
  VALUES (p_actor, v_actor_name, NULL, COALESCE(v.showroom_code, 'HQ'), 'admin',
          'permanently deleted ' || v.role || ' account ' || v.full_name || ' (' || v.login_email || ')');
  INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name)
  VALUES (NULL, COALESCE(v.showroom_code, 'HQ'), 'staff_deleted', 'Account deleted: ' || v.full_name,
          v_actor_name || ' permanently deleted the ' || v.role || ' account of ' || v.full_name || ' (' || v.login_email || ').',
          'staff', v.id, p_actor, v_actor_name);
END;
$$;

REVOKE ALL ON FUNCTION public.archive_staff_for_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_staff_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.archive_staff_for_deletion(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_staff_deletion(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. SHOWROOM DELETION (admin only, from the app)
--    A showroom that already has invoices / payments / warranties cannot be removed without
--    destroying financial records, so those are refused with a clear message (use Inactive).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_showroom(p_showroom_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_sr public.showrooms%ROWTYPE;
  v_staff int;
BEGIN
  SELECT * INTO v_actor FROM public.staff_profiles WHERE id = auth.uid() AND role = 'admin' AND status = 'Active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Central Admin can delete a showroom.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_sr FROM public.showrooms WHERE id = p_showroom_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Showroom not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT count(*) INTO v_staff FROM public.staff_profiles WHERE showroom_id = p_showroom_id;
  IF v_staff > 0 THEN
    RAISE EXCEPTION 'This showroom still has % staff account(s). Delete or reassign them first.', v_staff USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    DELETE FROM public.showrooms WHERE id = p_showroom_id;
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'This showroom has invoices, payments or other records that must be kept for your accounts. Set it to Inactive instead of deleting it.'
      USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message)
  VALUES (v_actor.id, v_actor.full_name, NULL, v_sr.code, 'admin', 'permanently deleted showroom ' || v_sr.name || ' (' || v_sr.code || ')');
  INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name)
  VALUES (NULL, v_sr.code, 'showroom_deleted', 'Showroom deleted: ' || v_sr.name,
          v_actor.full_name || ' permanently deleted showroom ' || v_sr.name || ' (' || v_sr.code || ').',
          'showroom', v_sr.id, v_actor.id, v_actor.full_name);
  RETURN jsonb_build_object('ok', true, 'code', v_sr.code, 'name', v_sr.name);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_delete_showroom(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_showroom(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. STORED DOCUMENTS (PDF snapshots) with soft-delete, audit and admin inspection
--    Deleting hides a document from staff and lists, records who/when/why, alerts the admin,
--    and KEEPS the stored PDF so the admin can inspect or restore it.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.generated_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_key text NOT NULL UNIQUE,              -- e.g. invoice:<uuid>, receipt:<invoice>:<payment>
  kind text NOT NULL CHECK (kind IN ('invoice','quotation','receipt','challan','warranty','service_receipt','attendance_report')),
  number text NOT NULL,
  title text NOT NULL,
  invoice_id uuid,
  invoice_no text,
  customer_name text,
  showroom_id uuid REFERENCES public.showrooms(id) ON DELETE SET NULL,
  showroom_code text NOT NULL,
  storage_path text,
  file_name text,
  size_bytes bigint,
  content_hash text,                         -- fingerprint of the document content; identical re-prints are not stored again
  version int NOT NULL DEFAULT 1,
  is_sensitive boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text,
  delete_reason text,
  restored_at timestamptz,
  restored_by_name text
);
CREATE INDEX IF NOT EXISTS idx_generated_documents_showroom ON public.generated_documents (showroom_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generated_documents_deleted ON public.generated_documents (deleted_at DESC) WHERE deleted_at IS NOT NULL;

ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS generated_documents_select ON public.generated_documents;
CREATE POLICY generated_documents_select ON public.generated_documents
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_code = public.current_showroom_code() AND deleted_at IS NULL)
  );
REVOKE ALL ON public.generated_documents FROM anon;
GRANT SELECT ON public.generated_documents TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('documents', 'documents', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Path convention: {SHOWROOM_CODE or ALL}/{kind}/{timestamp}-{name}.pdf
DROP POLICY IF EXISTS documents_select ON storage.objects;
CREATE POLICY documents_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'documents' AND (
      public.is_admin()
      OR (public.is_active_staff()
          AND (storage.foldername(name))[1] = public.current_showroom_code()
          AND EXISTS (SELECT 1 FROM public.generated_documents d WHERE d.storage_path = storage.objects.name AND d.deleted_at IS NULL))
    )
  );
DROP POLICY IF EXISTS documents_insert ON storage.objects;
CREATE POLICY documents_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'documents' AND (
      public.is_admin()
      OR (public.is_active_staff() AND (storage.foldername(name))[1] = public.current_showroom_code())
    )
  );
-- No UPDATE / DELETE policies: stored PDFs are immutable evidence.

CREATE OR REPLACE FUNCTION public.register_generated_document(
  p_doc_key text, p_kind text, p_number text, p_title text,
  p_invoice_id uuid, p_invoice_no text, p_customer_name text,
  p_showroom_code text, p_storage_path text, p_file_name text, p_size_bytes bigint, p_content_hash text DEFAULT NULL
) RETURNS public.generated_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_sr_id uuid;
  v_row public.generated_documents;
  v_sensitive boolean := p_kind IN ('invoice','receipt','service_receipt','attendance_report');
BEGIN
  SELECT * INTO v_actor FROM public.staff_profiles WHERE id = auth.uid() AND status = 'Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501'; END IF;
  IF v_actor.role <> 'admin' AND p_showroom_code IS DISTINCT FROM (SELECT code FROM public.showrooms WHERE id = v_actor.showroom_id) THEN
    RAISE EXCEPTION 'You can only store documents for your own showroom.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_sr_id FROM public.showrooms WHERE code = p_showroom_code;

  INSERT INTO public.generated_documents AS d
    (doc_key, kind, number, title, invoice_id, invoice_no, customer_name, showroom_id, showroom_code,
     storage_path, file_name, size_bytes, content_hash, is_sensitive, created_by, created_by_name)
  VALUES
    (p_doc_key, p_kind, p_number, p_title, p_invoice_id, p_invoice_no, p_customer_name, v_sr_id, p_showroom_code,
     p_storage_path, p_file_name, p_size_bytes, p_content_hash, v_sensitive, v_actor.id, v_actor.full_name)
  ON CONFLICT (doc_key) DO UPDATE SET
    storage_path = EXCLUDED.storage_path, file_name = EXCLUDED.file_name, size_bytes = EXCLUDED.size_bytes,
    content_hash = EXCLUDED.content_hash,
    number = EXCLUDED.number, title = EXCLUDED.title, customer_name = EXCLUDED.customer_name,
    version = d.version + 1, updated_at = now()
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_generated_document(p_doc_key text, p_reason text)
RETURNS public.generated_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor public.staff_profiles%ROWTYPE;
  v_row public.generated_documents;
  v_my_code text;
BEGIN
  SELECT * INTO v_actor FROM public.staff_profiles WHERE id = auth.uid() AND status = 'Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Please give a reason for deleting this document.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_row FROM public.generated_documents WHERE doc_key = p_doc_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document record not found.' USING ERRCODE = 'P0002'; END IF;
  IF v_row.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This document was already deleted.' USING ERRCODE = 'P0001'; END IF;
  IF v_actor.role <> 'admin' THEN
    SELECT code INTO v_my_code FROM public.showrooms WHERE id = v_actor.showroom_id;
    IF v_row.showroom_code IS DISTINCT FROM v_my_code THEN
      RAISE EXCEPTION 'You can only delete documents of your own showroom.' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.generated_documents
     SET deleted_at = now(), deleted_by = v_actor.id, deleted_by_name = v_actor.full_name,
         delete_reason = btrim(p_reason), restored_at = NULL, restored_by_name = NULL, updated_at = now()
   WHERE id = v_row.id
   RETURNING * INTO v_row;

  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no)
  VALUES (v_actor.id, v_actor.full_name, v_row.showroom_id, v_row.showroom_code, 'admin',
          'deleted ' || v_row.title || ' ' || v_row.number || ' — reason: ' || v_row.delete_reason, v_row.invoice_id, v_row.invoice_no);
  INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, actor_id, actor_name)
  VALUES (v_row.showroom_id, v_row.showroom_code, 'document_deleted',
          CASE WHEN v_row.is_sensitive THEN 'Sensitive document deleted: ' ELSE 'Document deleted: ' END || v_row.number,
          v_actor.full_name || ' deleted ' || lower(v_row.title) || ' ' || v_row.number
            || COALESCE(' (' || v_row.customer_name || ')', '') || '. Reason: ' || v_row.delete_reason
            || '. The stored PDF is kept for your review.',
          'document', v_actor.id, v_actor.full_name);
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_generated_document(p_doc_key text)
RETURNS public.generated_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor public.staff_profiles%ROWTYPE; v_row public.generated_documents;
BEGIN
  SELECT * INTO v_actor FROM public.staff_profiles WHERE id = auth.uid() AND role = 'admin' AND status = 'Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an active Central Admin can restore documents.' USING ERRCODE = '42501'; END IF;
  UPDATE public.generated_documents
     SET deleted_at = NULL, restored_at = now(), restored_by_name = v_actor.full_name, updated_at = now()
   WHERE doc_key = p_doc_key AND deleted_at IS NOT NULL
   RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'No deleted document found for that key.' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no)
  VALUES (v_actor.id, v_actor.full_name, v_row.showroom_id, v_row.showroom_code, 'admin',
          'restored ' || v_row.title || ' ' || v_row.number, v_row.invoice_id, v_row.invoice_no);
  RETURN v_row;
END;
$$;

-- Lets staff hide documents that were deleted in their showroom without being able to read them.
CREATE OR REPLACE FUNCTION public.list_deleted_document_keys()
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT doc_key FROM public.generated_documents
   WHERE deleted_at IS NOT NULL
     AND (public.is_admin() OR (public.is_active_staff() AND showroom_code = public.current_showroom_code()));
$$;
REVOKE ALL ON FUNCTION public.list_deleted_document_keys() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_deleted_document_keys() TO authenticated;

REVOKE ALL ON FUNCTION public.register_generated_document(text,text,text,text,uuid,text,text,text,text,text,bigint,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_generated_document(text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_generated_document(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_generated_document(text,text,text,text,uuid,text,text,text,text,text,bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_generated_document(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_generated_document(text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. ATTENDANCE
--    Anti-"marked present from home" layers (all enforced SERVER-SIDE in mark_my_attendance):
--      1. Showroom GPS geofence — distance is computed in the database, not trusted from the browser.
--      2. Rotating showroom code (changes every 5 min) shown only to the Admin at the showroom.
--      3. Server clock for the check-in time, one record per staff per day (Asia/Dhaka date).
--      4. Device ID capture: same phone used by two staff on one day is flagged for review.
--      5. Admin review queue (approve / reject) and manual override with an audit note.
-- ----------------------------------------------------------------------------
ALTER TABLE public.showrooms
  ADD COLUMN IF NOT EXISTS latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS geofence_radius_m integer NOT NULL DEFAULT 150 CHECK (geofence_radius_m BETWEEN 30 AND 2000),
  ADD COLUMN IF NOT EXISTS attendance_code_required boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.showroom_attendance_secrets (
  showroom_id uuid PRIMARY KEY REFERENCES public.showrooms(id) ON DELETE CASCADE,
  secret text NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
ALTER TABLE public.showroom_attendance_secrets ENABLE ROW LEVEL SECURITY;   -- no policies: only SECURITY DEFINER functions read it
REVOKE ALL ON public.showroom_attendance_secrets FROM anon, authenticated;
INSERT INTO public.showroom_attendance_secrets (showroom_id) SELECT id FROM public.showrooms ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.trg_showroom_attendance_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.showroom_attendance_secrets (showroom_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_showrooms_attendance_secret ON public.showrooms;
CREATE TRIGGER trg_showrooms_attendance_secret AFTER INSERT ON public.showrooms
  FOR EACH ROW EXECUTE FUNCTION public.trg_showroom_attendance_secret();

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,                     -- plain value (no FK) so history survives staff deletion
  staff_name text NOT NULL,
  showroom_id uuid,
  showroom_code text NOT NULL,
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present','absent','leave','half_day')),
  source text NOT NULL DEFAULT 'self' CHECK (source IN ('self','admin')),
  check_in_at timestamptz,
  latitude double precision,
  longitude double precision,
  accuracy_m real,
  distance_m real,
  device_id text,
  user_agent text,
  verification text NOT NULL DEFAULT 'verified' CHECK (verification IN ('verified','flagged','approved','rejected','manual')),
  flag_reason text,
  note text,
  marked_by uuid,
  marked_by_name text,
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance_records (work_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_device_day ON public.attendance_records (work_date, device_id);

ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS attendance_select ON public.attendance_records;
CREATE POLICY attendance_select ON public.attendance_records
  FOR SELECT TO authenticated USING (public.is_admin() OR staff_id = auth.uid());
REVOKE ALL ON public.attendance_records FROM anon;
GRANT SELECT ON public.attendance_records TO authenticated;

-- Current 6-digit code for a showroom (5-minute windows). Internal helper.
CREATE OR REPLACE FUNCTION public.attendance_code_for(p_showroom_id uuid, p_step bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT lpad(((
      get_byte(h, 0)::bigint * 16777216 + get_byte(h, 1)::bigint * 65536 +
      get_byte(h, 2)::bigint * 256 + get_byte(h, 3)::bigint
    ) % 1000000)::text, 6, '0')
  FROM (
    SELECT sha256(convert_to(s.secret || ':' || p_step::text, 'UTF8')) AS h
    FROM public.showroom_attendance_secrets s WHERE s.showroom_id = p_showroom_id
  ) x;
$$;
REVOKE ALL ON FUNCTION public.attendance_code_for(uuid, bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_showroom_attendance_code(p_showroom_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_step bigint := floor(extract(epoch FROM now()) / 300)::bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Central Admin can view the showroom attendance code.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'code', public.attendance_code_for(p_showroom_id, v_step),
    'expiresInSeconds', 300 - (floor(extract(epoch FROM now()))::bigint % 300)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_showroom_location(
  p_showroom_id uuid, p_lat double precision, p_lng double precision, p_radius integer, p_code_required boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Central Admin can set a showroom location.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.showrooms
     SET latitude = p_lat, longitude = p_lng,
         geofence_radius_m = GREATEST(30, LEAST(2000, COALESCE(p_radius, 150))),
         attendance_code_required = COALESCE(p_code_required, true)
   WHERE id = p_showroom_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Showroom not found.' USING ERRCODE = 'P0002'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_my_attendance(
  p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_code text, p_device_id text, p_user_agent text
) RETURNS public.attendance_records
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_staff public.staff_profiles%ROWTYPE;
  v_sr public.showrooms%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_step bigint := floor(extract(epoch FROM now()) / 300)::bigint;
  v_dist double precision;
  v_flag text := NULL;
  v_row public.attendance_records;
  v_other text;
BEGIN
  SELECT * INTO v_staff FROM public.staff_profiles WHERE id = auth.uid() AND status = 'Active' AND role = 'staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only active showroom staff can mark attendance.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_sr FROM public.showrooms WHERE id = v_staff.showroom_id;
  IF NOT FOUND OR v_sr.status <> 'Active' THEN RAISE EXCEPTION 'Your showroom is not active.' USING ERRCODE = 'P0001'; END IF;

  IF EXISTS (SELECT 1 FROM public.attendance_records WHERE staff_id = v_staff.id AND work_date = v_today) THEN
    RAISE EXCEPTION 'Your attendance for today is already recorded.' USING ERRCODE = 'P0001';
  END IF;

  IF v_sr.latitude IS NULL OR v_sr.longitude IS NULL THEN
    RAISE EXCEPTION 'The location of % has not been set yet. Ask the Admin to set it in Attendance → Showroom setup.', v_sr.name USING ERRCODE = 'P0001';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL THEN
    RAISE EXCEPTION 'Location is required. Allow location access in your browser and try again.' USING ERRCODE = 'P0001';
  END IF;
  IF p_accuracy IS NULL OR p_accuracy > 300 THEN
    RAISE EXCEPTION 'Your location is not precise enough (±% m). Turn on GPS / precise location and try again.', round(COALESCE(p_accuracy, 0)) USING ERRCODE = 'P0001';
  END IF;

  v_dist := 6371000 * 2 * asin(sqrt(
      power(sin(radians(p_lat - v_sr.latitude) / 2), 2) +
      cos(radians(v_sr.latitude)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_sr.longitude) / 2), 2)));
  IF v_dist > v_sr.geofence_radius_m THEN
    RAISE EXCEPTION 'You are about % m from %. Attendance can only be marked within % m of the showroom.',
      round(v_dist), v_sr.name, v_sr.geofence_radius_m USING ERRCODE = 'P0001';
  END IF;

  IF v_sr.attendance_code_required THEN
    IF coalesce(btrim(p_code), '') = '' THEN
      RAISE EXCEPTION 'Enter the showroom code shown by the Admin.' USING ERRCODE = 'P0001';
    END IF;
    IF btrim(p_code) NOT IN (public.attendance_code_for(v_sr.id, v_step), public.attendance_code_for(v_sr.id, v_step - 1)) THEN
      RAISE EXCEPTION 'That showroom code is wrong or has expired. Ask the Admin for the current code.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF coalesce(p_device_id, '') <> '' THEN
    SELECT staff_name INTO v_other FROM public.attendance_records
     WHERE work_date = v_today AND device_id = p_device_id AND staff_id <> v_staff.id LIMIT 1;
    IF v_other IS NOT NULL THEN
      v_flag := 'Same device was already used today by ' || v_other;
    END IF;
  END IF;

  INSERT INTO public.attendance_records
    (staff_id, staff_name, showroom_id, showroom_code, work_date, status, source, check_in_at,
     latitude, longitude, accuracy_m, distance_m, device_id, user_agent, verification, flag_reason, marked_by, marked_by_name)
  VALUES
    (v_staff.id, v_staff.full_name, v_sr.id, v_sr.code, v_today, 'present', 'self', now(),
     p_lat, p_lng, p_accuracy, v_dist, nullif(p_device_id, ''), left(p_user_agent, 300),
     CASE WHEN v_flag IS NULL THEN 'verified' ELSE 'flagged' END, v_flag, v_staff.id, v_staff.full_name)
  RETURNING * INTO v_row;

  IF v_flag IS NOT NULL THEN
    INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name)
    VALUES (v_sr.id, v_sr.code, 'attendance_flagged', 'Attendance needs review: ' || v_staff.full_name,
            v_flag || '. Open Attendance to approve or reject it.', 'attendance', v_row.id, v_staff.id, v_staff.full_name);
  END IF;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_attendance(p_staff_id uuid, p_date date, p_status text, p_note text)
RETURNS public.attendance_records
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_admin public.staff_profiles%ROWTYPE; v_staff public.staff_profiles%ROWTYPE; v_sr public.showrooms%ROWTYPE; v_row public.attendance_records;
BEGIN
  SELECT * INTO v_admin FROM public.staff_profiles WHERE id = auth.uid() AND role = 'admin' AND status = 'Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the Central Admin can edit attendance.' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('present','absent','leave','half_day') THEN RAISE EXCEPTION 'Invalid attendance status.' USING ERRCODE = 'P0001'; END IF;
  IF p_date > (now() AT TIME ZONE 'Asia/Dhaka')::date THEN RAISE EXCEPTION 'You cannot record attendance for a future date.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_staff FROM public.staff_profiles WHERE id = p_staff_id AND role = 'staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff member not found.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_sr FROM public.showrooms WHERE id = v_staff.showroom_id;

  INSERT INTO public.attendance_records AS a
    (staff_id, staff_name, showroom_id, showroom_code, work_date, status, source, verification, note, marked_by, marked_by_name)
  VALUES
    (v_staff.id, v_staff.full_name, v_sr.id, COALESCE(v_sr.code, 'HQ'), p_date, p_status, 'admin', 'manual', nullif(btrim(p_note), ''), v_admin.id, v_admin.full_name)
  ON CONFLICT (staff_id, work_date) DO UPDATE SET
    status = EXCLUDED.status, source = 'admin', verification = 'manual', note = EXCLUDED.note,
    marked_by = EXCLUDED.marked_by, marked_by_name = EXCLUDED.marked_by_name, flag_reason = NULL, updated_at = now()
  RETURNING * INTO v_row;

  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message)
  VALUES (v_admin.id, v_admin.full_name, v_sr.id, COALESCE(v_sr.code, 'HQ'), 'admin',
          'set attendance of ' || v_staff.full_name || ' on ' || p_date::text || ' to ' || p_status || COALESCE(' — ' || nullif(btrim(p_note), ''), ''));
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_attendance(p_id uuid, p_decision text, p_note text)
RETURNS public.attendance_records
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_admin public.staff_profiles%ROWTYPE; v_row public.attendance_records;
BEGIN
  SELECT * INTO v_admin FROM public.staff_profiles WHERE id = auth.uid() AND role = 'admin' AND status = 'Active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the Central Admin can review attendance.' USING ERRCODE = '42501'; END IF;
  IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Decision must be approved or rejected.' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.attendance_records
     SET verification = p_decision, reviewed_by_name = v_admin.full_name, reviewed_at = now(),
         note = COALESCE(nullif(btrim(p_note), ''), note), updated_at = now()
   WHERE id = p_id
   RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Attendance record not found.' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.activity_logs (actor_id, actor_name, showroom_id, showroom_code, event_type, message)
  VALUES (v_admin.id, v_admin.full_name, v_row.showroom_id, v_row.showroom_code, 'admin',
          p_decision || ' attendance of ' || v_row.staff_name || ' on ' || v_row.work_date::text);
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.get_showroom_attendance_code(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_showroom_location(uuid, double precision, double precision, integer, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_my_attendance(double precision, double precision, double precision, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_attendance(uuid, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_attendance(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_showroom_attendance_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_showroom_location(uuid, double precision, double precision, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_my_attendance(double precision, double precision, double precision, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_attendance(uuid, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_attendance(uuid, text, text) TO authenticated;

COMMIT;
