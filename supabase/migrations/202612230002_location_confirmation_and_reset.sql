-- Attendance location: stronger confirmation + Admin can review and reset it.
BEGIN;

ALTER TABLE public.showroom_location_votes ADD COLUMN IF NOT EXISTS device_id text;

DROP FUNCTION IF EXISTS public.propose_showroom_location(double precision, double precision, double precision);
CREATE OR REPLACE FUNCTION public.propose_showroom_location(p_lat double precision, p_lng double precision, p_accuracy double precision, p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_staff public.staff_profiles%ROWTYPE;
  v_sr public.showrooms%ROWTYPE;
  v_need int;
  v_match int;
  v_lat double precision;
  v_lng double precision;
  v_devices int;
BEGIN
  SELECT * INTO v_staff FROM public.staff_profiles WHERE id = auth.uid() AND status = 'Active' AND role = 'staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only active showroom staff can do this.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_sr FROM public.showrooms WHERE id = v_staff.showroom_id;
  IF v_sr.latitude IS NOT NULL THEN RETURN jsonb_build_object('status', 'already_set'); END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_accuracy IS NULL OR p_accuracy > 100 THEN
    RAISE EXCEPTION 'Your location is not precise enough. Turn on GPS, stand inside the showroom and try again.' USING ERRCODE = 'P0001';
  END IF;

  IF coalesce(btrim(p_device_id), '') = '' THEN
    RAISE EXCEPTION 'This device could not be identified. Reload the app and try again.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.showroom_location_votes (showroom_id, staff_id, latitude, longitude, accuracy_m, device_id)
  VALUES (v_sr.id, v_staff.id, p_lat, p_lng, p_accuracy, p_device_id)
  ON CONFLICT (showroom_id, staff_id) DO UPDATE
    SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, accuracy_m = EXCLUDED.accuracy_m, device_id = EXCLUDED.device_id, created_at = now();

  SELECT least(2, count(*)) INTO v_need FROM public.staff_profiles
   WHERE showroom_id = v_sr.id AND status = 'Active' AND role = 'staff';

  SELECT count(*), count(DISTINCT v.device_id), avg(latitude), avg(longitude) INTO v_match, v_devices, v_lat, v_lng
    FROM public.showroom_location_votes v
   WHERE v.showroom_id = v_sr.id
     AND 6371000 * 2 * asin(sqrt(
           power(sin(radians(v.latitude - p_lat) / 2), 2) +
           cos(radians(p_lat)) * cos(radians(v.latitude)) * power(sin(radians(v.longitude - p_lng) / 2), 2))) <= 100;

  -- agreeing votes must come from different staff AND different phones/browsers
  IF v_match >= greatest(v_need, 1) AND v_devices >= greatest(v_need, 1) THEN
    UPDATE public.showrooms SET latitude = v_lat, longitude = v_lng WHERE id = v_sr.id;
    INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name)
    VALUES (v_sr.id, v_sr.code, 'attendance_flagged', 'Attendance location saved: ' || v_sr.name,
            'Staff confirmed the position of ' || v_sr.name || ' for attendance. Open it on the map from Showrooms and reset it if it looks wrong.',
            'showroom', v_sr.id, v_staff.id, v_staff.full_name);
    DELETE FROM public.showroom_location_votes WHERE showroom_id = v_sr.id;
    RETURN jsonb_build_object('status', 'confirmed');
  END IF;
  RETURN jsonb_build_object('status', 'waiting', 'needed', greatest(v_need, 1), 'agreeing', v_match);
END;
$$;

REVOKE ALL ON FUNCTION public.propose_showroom_location(double precision, double precision, double precision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.propose_showroom_location(double precision, double precision, double precision, text) TO authenticated;

-- Admin: clear a wrong/old attendance location so staff can confirm it again.
CREATE OR REPLACE FUNCTION public.admin_reset_showroom_location(p_showroom_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Central Admin can reset a showroom location.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.showrooms SET latitude = NULL, longitude = NULL WHERE id = p_showroom_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Showroom not found.' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM public.showroom_location_votes WHERE showroom_id = p_showroom_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reset_showroom_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_showroom_location(uuid) TO authenticated;

COMMIT;
