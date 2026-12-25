-- Each staff member can have their own weekly off day(s), with the date each change starts.
BEGIN;
ALTER TABLE public.staff_profiles ADD COLUMN IF NOT EXISTS weekly_off jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.admin_set_weekly_off(p_staff_id uuid, p_from date, p_days integer[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_days integer[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.staff_profiles WHERE id = auth.uid() AND role = 'admin' AND status = 'Active') THEN
    RAISE EXCEPTION 'Only the Central Admin can change weekly off days.' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT d ORDER BY d), '{}') INTO v_days FROM unnest(p_days) d;
  IF p_from IS NULL OR cardinality(v_days) > 6 OR NOT v_days <@ ARRAY[0,1,2,3,4,5,6] THEN
    RAISE EXCEPTION 'Choose a start date and at most 6 off days.' USING ERRCODE = 'P0001';
  END IF;
  -- The new rule replaces any rule starting on or after its date; earlier history stays.
  UPDATE public.staff_profiles SET weekly_off = (
    SELECT COALESCE(jsonb_agg(r ORDER BY r->>'from'), '[]'::jsonb)
    FROM jsonb_array_elements(weekly_off) r WHERE (r->>'from')::date < p_from
  ) || jsonb_build_array(jsonb_build_object('from', p_from, 'days', to_jsonb(v_days)))
  WHERE id = p_staff_id AND role = 'staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff member not found.' USING ERRCODE = 'P0002'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.admin_set_weekly_off(uuid, date, integer[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_weekly_off(uuid, date, integer[]) TO authenticated;
COMMIT;
