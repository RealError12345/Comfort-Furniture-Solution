-- Year closing: nothing is deleted. Dashboards restart after the closed date.
BEGIN;
CREATE TABLE IF NOT EXISTS public.year_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  closed_through date NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid NOT NULL,
  summary jsonb NOT NULL,
  reopened_at timestamptz,
  reopened_by uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_year_closings_open ON public.year_closings (year) WHERE reopened_at IS NULL;
ALTER TABLE public.year_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.year_closings FROM anon, authenticated;
GRANT SELECT ON public.year_closings TO authenticated;
DROP POLICY IF EXISTS year_closings_admin_read ON public.year_closings;
CREATE POLICY year_closings_admin_read ON public.year_closings FOR SELECT TO authenticated USING (public.is_admin());

-- Every signed-in user needs only the date, not the totals.
CREATE OR REPLACE FUNCTION public.rpc_closed_through() RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT max(closed_through) FROM public.year_closings WHERE reopened_at IS NULL AND auth.uid() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.admin_close_year(p_year integer, p_confirm text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_end date; v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date; v_summary jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Admin can close a year.' USING ERRCODE = '42501';
  END IF;
  IF p_confirm IS DISTINCT FROM 'CLOSE ' || p_year THEN RAISE EXCEPTION 'Type CLOSE % to confirm.', p_year; END IF;
  v_end := make_date(p_year, 12, 31);
  IF v_today < v_end THEN RAISE EXCEPTION '% can be closed on or after 31 December %.', p_year, p_year; END IF;
  IF EXISTS (SELECT 1 FROM public.year_closings WHERE reopened_at IS NULL AND closed_through >= v_end) THEN
    RAISE EXCEPTION '% is already closed.', p_year;
  END IF;
  SELECT jsonb_build_object(
    'invoices', count(*),
    'billed', COALESCE(sum(f.grand_total), 0),
    'collected', COALESCE(sum(f.paid_amount), 0),
    'outstanding', COALESCE(sum(f.due_amount), 0)) INTO v_summary
  FROM public.v_invoice_financials f JOIN public.invoices i ON i.id = f.invoice_id
  WHERE i.status = 'Finalized' AND NOT i.voided AND i.invoice_date BETWEEN make_date(p_year, 1, 1) AND v_end;
  INSERT INTO public.year_closings (year, closed_through, closed_by, summary) VALUES (p_year, v_end, auth.uid(), v_summary);
  RETURN v_summary;
END $$;

CREATE OR REPLACE FUNCTION public.admin_reopen_year(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Admin can reopen a year.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.year_closings SET reopened_at = now(), reopened_by = auth.uid()
  WHERE id = p_id AND reopened_at IS NULL AND closed_at > now() - interval '7 days';
  IF NOT FOUND THEN RAISE EXCEPTION 'A closing can only be undone within 7 days.'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.rpc_closed_through() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_close_year(integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_reopen_year(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_closed_through(), public.admin_close_year(integer, text), public.admin_reopen_year(uuid) TO authenticated;
COMMIT;
