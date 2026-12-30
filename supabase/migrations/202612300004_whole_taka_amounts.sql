-- Money is kept in whole taka: VAT is rounded to the taka and new amounts with paisa are refused.
-- Stored history is not rewritten.
BEGIN;
DO $$
DECLARE r record; v_def text; v_new text;
BEGIN
  FOR r IN SELECT oid FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f'
             AND prosrc ~ 'vat_rate / 100\.0\), 2\)' LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(v_def, '(vat_rate / 100\.0\)), 2\)', '\1, 0)', 'g');
    EXECUTE v_new;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.require_whole_taka() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_col text; v_new numeric;
BEGIN
  FOREACH v_col IN ARRAY TG_ARGV LOOP
    v_new := (to_jsonb(NEW) ->> v_col)::numeric;
    IF v_new <> trunc(v_new)
       AND (TG_OP = 'INSERT' OR v_new IS DISTINCT FROM (to_jsonb(OLD) ->> v_col)::numeric) THEN
      RAISE EXCEPTION 'Enter a whole taka amount, without paisa.' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('invoice_payments', '''amount'''), ('demo_invoice_payments', '''amount'''),
    ('service_charge_payments', '''amount'''), ('service_charges', '''charge_amount'''),
    ('invoice_items', '''unit_price'''), ('demo_invoice_items', '''unit_price'''),
    ('invoices', '''delivery_fee'',''discount'''), ('demo_invoices', '''delivery_fee'',''discount''')
  ) v(tbl, cols) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS require_whole_taka ON public.%I', r.tbl);
    EXECUTE format('CREATE TRIGGER require_whole_taka BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.require_whole_taka(%s)', r.tbl, r.cols);
  END LOOP;
END $$;
COMMIT;
