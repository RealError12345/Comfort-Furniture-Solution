-- Allow Central Admin to manually set and validate each showroom branch's GPS latitude,
-- longitude, and geofence radius cleanly (clearing any pending staff location votes).
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_set_showroom_location(
  p_showroom_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_radius integer DEFAULT 150,
  p_code_required boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Central Admin can set a showroom location.' USING ERRCODE = '42501';
  END IF;

  IF p_lat IS NULL OR p_lat < -90 OR p_lat > 90 THEN
    RAISE EXCEPTION 'Latitude must be between -90 and 90.' USING ERRCODE = 'P0001';
  END IF;

  IF p_lng IS NULL OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'Longitude must be between -180 and 180.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.showrooms
     SET latitude = p_lat,
         longitude = p_lng,
         geofence_radius_m = GREATEST(30, LEAST(2000, COALESCE(p_radius, 150))),
         attendance_code_required = COALESCE(p_code_required, false),
         updated_at = now()
   WHERE id = p_showroom_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Showroom not found.' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.showroom_location_votes WHERE showroom_id = p_showroom_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_showroom_location(uuid, double precision, double precision, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_showroom_location(uuid, double precision, double precision, integer, boolean) TO authenticated;

COMMIT;
