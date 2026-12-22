-- Daily attendance code: one code per showroom per day, released to staff by the Admin.
BEGIN;

CREATE TABLE IF NOT EXISTS public.showroom_daily_codes (
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE CASCADE,
  work_date   date NOT NULL,
  code        text NOT NULL,
  released_at timestamptz,
  released_by uuid,
  PRIMARY KEY (showroom_id, work_date)
);
ALTER TABLE public.showroom_daily_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.showroom_daily_codes FROM anon, authenticated;

-- Admin: see today's code for a showroom (null until generated) and whether it was sent.
CREATE OR REPLACE FUNCTION public.admin_daily_code_status(p_showroom_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.showroom_daily_codes;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only the Central Admin can do this.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.showroom_daily_codes
   WHERE showroom_id = p_showroom_id AND work_date = (now() AT TIME ZONE 'Asia/Dhaka')::date;
  IF NOT FOUND THEN RETURN jsonb_build_object('code', NULL, 'releasedAt', NULL); END IF;
  RETURN jsonb_build_object('code', r.code, 'releasedAt', r.released_at);
END;
$$;

-- Admin: create today's code (once) and send it to that showroom's staff.
CREATE OR REPLACE FUNCTION public.admin_release_daily_code(p_showroom_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  r public.showroom_daily_codes;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only the Central Admin can do this.' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.showrooms WHERE id = p_showroom_id AND status = 'Active') THEN
    RAISE EXCEPTION 'Showroom not found or inactive.' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.showroom_daily_codes (showroom_id, work_date, code, released_at, released_by)
  VALUES (p_showroom_id, v_today, lpad((floor(random() * 1000000))::int::text, 6, '0'), now(), auth.uid())
  ON CONFLICT (showroom_id, work_date) DO UPDATE
     SET released_at = COALESCE(public.showroom_daily_codes.released_at, now()),
         released_by = COALESCE(public.showroom_daily_codes.released_by, auth.uid())
  RETURNING * INTO r;
  RETURN jsonb_build_object('code', r.code, 'releasedAt', r.released_at);
END;
$$;

-- Staff: today's code for their own showroom, only after the Admin has sent it.
CREATE OR REPLACE FUNCTION public.get_my_daily_code()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.showroom_daily_codes;
BEGIN
  SELECT c.* INTO r FROM public.showroom_daily_codes c
    JOIN public.staff_profiles s ON s.showroom_id = c.showroom_id
   WHERE s.id = auth.uid() AND s.status = 'Active'
     AND c.work_date = (now() AT TIME ZONE 'Asia/Dhaka')::date AND c.released_at IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('released', false, 'code', NULL); END IF;
  RETURN jsonb_build_object('released', true, 'code', r.code, 'releasedAt', r.released_at);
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
  v_daily text;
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
      RAISE EXCEPTION 'Enter today''s showroom code sent by the Admin.' USING ERRCODE = 'P0001';
    END IF;
    SELECT code INTO v_daily FROM public.showroom_daily_codes
     WHERE showroom_id = v_sr.id AND work_date = v_today AND released_at IS NOT NULL;
    IF v_daily IS NULL THEN
      RAISE EXCEPTION 'The Admin has not sent today''s code yet. Please wait or ask the Admin.' USING ERRCODE = 'P0001';
    END IF;
    IF btrim(p_code) <> v_daily THEN
      RAISE EXCEPTION 'That code is wrong. Check today''s code in your Attendance page.' USING ERRCODE = 'P0001';
    END IF;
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

REVOKE ALL ON FUNCTION public.admin_daily_code_status(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_release_daily_code(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_daily_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_daily_code_status(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_release_daily_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_daily_code() TO authenticated;

COMMIT;
