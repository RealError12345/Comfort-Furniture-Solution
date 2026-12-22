-- Phase 3: staff can delete their own showroom's drafts; attendance without admin involvement.
BEGIN;

-- 1. Draft invoices: Admin or the showroom's own staff may delete DRAFTS only.
DROP POLICY IF EXISTS invoices_admin_delete ON public.invoices;
DROP POLICY IF EXISTS invoices_draft_delete ON public.invoices;
CREATE POLICY invoices_draft_delete ON public.invoices
  FOR DELETE TO authenticated
  USING (
    status = 'Draft'
    AND (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  );

CREATE OR REPLACE FUNCTION public.guard_invoices_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_in_rpc boolean := current_setting('cfs.in_rpc', true) = '1';
  v_reason text := NULLIF(trim(COALESCE(current_setting('cfs.edit_reason', true), '')), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'Finalized' THEN
      RAISE EXCEPTION 'Finalized invoices cannot be deleted; use Admin voiding instead.';
    END IF;
    IF auth.uid() IS NOT NULL AND NOT public.is_admin()
       AND OLD.showroom_id IS DISTINCT FROM public.current_showroom_id() THEN
      RAISE EXCEPTION 'You can only delete draft invoices of your own showroom.';
    END IF;
    RETURN OLD;
  END IF;

  -- Preserve immutable identity & ownership fields
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Original invoice creator (created_by) cannot be modified.';
  END IF;
  IF NEW.showroom_id IS DISTINCT FROM OLD.showroom_id THEN
    RAISE EXCEPTION 'Invoice showroom_id cannot be modified.';
  END IF;

  -- Locked once voided
  IF OLD.voided THEN
    RAISE EXCEPTION 'Voided invoices are immutable and cannot be modified.';
  END IF;

  -- Voiding is Admin-only and must happen via rpc_void_invoice
  IF NEW.voided IS DISTINCT FROM OLD.voided
     OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
     OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
     OR NEW.void_reason IS DISTINCT FROM OLD.void_reason THEN
    IF NOT public.is_admin() OR NOT v_in_rpc THEN
      RAISE EXCEPTION 'Only Admin can void an invoice via rpc_void_invoice.';
    END IF;
    RETURN NEW;
  END IF;

  -- Finalization & sequential invoice_no must happen via rpc_finalize_invoice
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.invoice_no IS DISTINCT FROM OLD.invoice_no) THEN
    IF NOT v_in_rpc THEN
      RAISE EXCEPTION 'Invoice status and invoice_no can only be finalized via rpc_finalize_invoice.';
    END IF;
  END IF;

  -- Finalized invoice edits require audited RPC + non-empty reason
  IF OLD.status = 'Finalized' THEN
    IF NOT v_in_rpc OR v_reason IS NULL THEN
      RAISE EXCEPTION 'Finalized invoice edits require a non-empty reason via an audited RPC.';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    NEW.last_edited_by := auth.uid();
    NEW.last_edited_at := now();
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Attendance: no daily code, no admin set-up. The showroom position is confirmed by its own staff.
UPDATE public.showrooms SET attendance_code_required = false;
ALTER TABLE public.showrooms ALTER COLUMN attendance_code_required SET DEFAULT false;

CREATE TABLE IF NOT EXISTS public.showroom_location_votes (
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL,
  latitude    double precision NOT NULL,
  longitude   double precision NOT NULL,
  accuracy_m  double precision,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (showroom_id, staff_id)
);
ALTER TABLE public.showroom_location_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.showroom_location_votes FROM anon, authenticated;

-- A staff member standing in the showroom proposes its position. It becomes the showroom's
-- position once enough different staff (2, or 1 if the showroom has only one) agree within 100 m.
CREATE OR REPLACE FUNCTION public.propose_showroom_location(p_lat double precision, p_lng double precision, p_accuracy double precision)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_staff public.staff_profiles%ROWTYPE;
  v_sr public.showrooms%ROWTYPE;
  v_need int;
  v_match int;
  v_lat double precision;
  v_lng double precision;
BEGIN
  SELECT * INTO v_staff FROM public.staff_profiles WHERE id = auth.uid() AND status = 'Active' AND role = 'staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only active showroom staff can do this.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_sr FROM public.showrooms WHERE id = v_staff.showroom_id;
  IF v_sr.latitude IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_set'); END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_accuracy IS NULL OR p_accuracy > 100 THEN
    RAISE EXCEPTION 'Your location is not precise enough. Turn on GPS, stand inside the showroom and try again.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.showroom_location_votes (showroom_id, staff_id, latitude, longitude, accuracy_m)
  VALUES (v_sr.id, v_staff.id, p_lat, p_lng, p_accuracy)
  ON CONFLICT (showroom_id, staff_id) DO UPDATE
    SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, accuracy_m = EXCLUDED.accuracy_m, created_at = now();

  SELECT least(2, count(*)) INTO v_need FROM public.staff_profiles
   WHERE showroom_id = v_sr.id AND status = 'Active' AND role = 'staff';

  SELECT count(*), avg(latitude), avg(longitude) INTO v_match, v_lat, v_lng
    FROM public.showroom_location_votes v
   WHERE v.showroom_id = v_sr.id
     AND 6371000 * 2 * asin(sqrt(
           power(sin(radians(v.latitude - p_lat) / 2), 2) +
           cos(radians(p_lat)) * cos(radians(v.latitude)) * power(sin(radians(v.longitude - p_lng) / 2), 2))) <= 100;

  IF v_match >= greatest(v_need, 1) THEN
    UPDATE public.showrooms SET latitude = v_lat, longitude = v_lng WHERE id = v_sr.id;
    DELETE FROM public.showroom_location_votes WHERE showroom_id = v_sr.id;
    RETURN jsonb_build_object('status', 'confirmed');
  END IF;
  RETURN jsonb_build_object('status', 'waiting', 'needed', greatest(v_need, 1), 'agreeing', v_match);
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

  IF coalesce(p_device_id, '') <> '' THEN
    SELECT staff_name INTO v_other FROM public.attendance_records
     WHERE work_date = v_today AND device_id = p_device_id AND staff_id <> v_staff.id LIMIT 1;
    IF v_other IS NOT NULL THEN
      v_flag := 'Same device was already used today by ' || v_other;
    END IF;
    -- Borrowed login check: this account normally uses a different phone/browser.
    IF v_flag IS NULL
       AND EXISTS (SELECT 1 FROM public.attendance_records WHERE staff_id = v_staff.id AND device_id IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.attendance_records WHERE staff_id = v_staff.id AND device_id = p_device_id) THEN
      v_flag := 'Checked in from a device this person has not used before';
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

REVOKE ALL ON FUNCTION public.propose_showroom_location(double precision, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.propose_showroom_location(double precision, double precision, double precision) TO authenticated;
-- the daily-code helpers from phase 2b are no longer used by the app
REVOKE EXECUTE ON FUNCTION public.admin_release_daily_code(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_my_daily_code() FROM authenticated;

COMMIT;
