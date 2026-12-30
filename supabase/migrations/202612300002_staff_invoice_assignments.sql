-- A staff account can be limited to the invoices the Admin assigns to it, plus the ones it creates.
-- Everyone else, and all company totals, are unchanged.
BEGIN;
ALTER TABLE public.staff_profiles ADD COLUMN IF NOT EXISTS invoice_scope text NOT NULL DEFAULT 'showroom'
  CHECK (invoice_scope IN ('showroom','assigned'));

CREATE TABLE IF NOT EXISTS public.invoice_assignments (
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id, staff_id)
);
ALTER TABLE public.invoice_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_assignments FROM anon, authenticated;
GRANT SELECT ON public.invoice_assignments TO authenticated;
DROP POLICY IF EXISTS assignments_read ON public.invoice_assignments;
CREATE POLICY assignments_read ON public.invoice_assignments FOR SELECT TO authenticated
  USING (public.is_admin() OR staff_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_assigned_only() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_profiles WHERE id = auth.uid() AND role = 'staff' AND invoice_scope = 'assigned');
$$;

CREATE OR REPLACE FUNCTION public.can_see_invoice(p_invoice_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT public.is_assigned_only()
    OR EXISTS (SELECT 1 FROM public.invoices WHERE id = p_invoice_id AND created_by = auth.uid())
    OR EXISTS (SELECT 1 FROM public.invoice_assignments WHERE invoice_id = p_invoice_id AND staff_id = auth.uid());
$$;

-- Restrictive rules only narrow what the existing rules already allow.
DROP POLICY IF EXISTS assigned_scope ON public.invoices;
CREATE POLICY assigned_scope ON public.invoices AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT public.is_assigned_only() OR created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.invoice_assignments a WHERE a.invoice_id = invoices.id AND a.staff_id = auth.uid()));
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.table_name FROM information_schema.columns c
    JOIN pg_class k ON k.relname = c.table_name AND k.relnamespace = 'public'::regnamespace AND k.relkind = 'r' AND k.relrowsecurity
    WHERE c.table_schema = 'public' AND c.column_name = 'invoice_id' AND c.data_type = 'uuid'
      AND c.table_name <> 'invoice_assignments'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS assigned_scope ON public.%I', r.table_name);
    EXECUTE format('CREATE POLICY assigned_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (invoice_id IS NULL OR public.can_see_invoice(invoice_id))', r.table_name);
  END LOOP;
END $$;

-- Records linked through an invoice item or a warranty follow what the account can see.
DO $$
DECLARE r record; v_parent text;
BEGIN
  FOR r IN SELECT c.table_name, c.column_name FROM information_schema.columns c
    JOIN pg_class k ON k.relname = c.table_name AND k.relnamespace = 'public'::regnamespace AND k.relkind = 'r' AND k.relrowsecurity
    WHERE c.table_schema = 'public' AND c.column_name IN ('invoice_item_id','warranty_id')
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns d WHERE d.table_schema = 'public' AND d.table_name = c.table_name AND d.column_name = 'invoice_id')
  LOOP
    v_parent := CASE r.column_name WHEN 'warranty_id' THEN 'warranties' ELSE 'invoice_items' END;
    EXECUTE format('DROP POLICY IF EXISTS assigned_scope ON public.%I', r.table_name);
    EXECUTE format('CREATE POLICY assigned_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT public.is_assigned_only() OR %I IS NULL OR EXISTS (SELECT 1 FROM public.%I x WHERE x.id = %I.%I))',
      r.table_name, r.column_name, v_parent, r.table_name, r.column_name);
  END LOOP;
END $$;

-- The app's server functions bypass row rules, so writes are checked here as well.
CREATE OR REPLACE FUNCTION public.guard_assigned_scope() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'invoices' THEN v_id := OLD.id;
  ELSIF TG_OP = 'DELETE' THEN v_id := OLD.invoice_id;
  ELSE v_id := NEW.invoice_id; END IF;
  IF v_id IS NOT NULL AND NOT public.can_see_invoice(v_id) THEN
    RAISE EXCEPTION 'This invoice is not assigned to your account.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_assigned_scope ON public.invoices;
CREATE TRIGGER guard_assigned_scope BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_assigned_scope();
DROP TRIGGER IF EXISTS guard_assigned_scope ON public.invoice_items;
CREATE TRIGGER guard_assigned_scope BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_assigned_scope();
DROP TRIGGER IF EXISTS guard_assigned_scope ON public.invoice_payments;
CREATE TRIGGER guard_assigned_scope BEFORE INSERT OR UPDATE ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_assigned_scope();

CREATE OR REPLACE FUNCTION public.admin_set_invoice_assignments(p_staff_id uuid, p_invoice_ids uuid[], p_assigned_only boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_showroom uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only the Admin can assign invoices.' USING ERRCODE = '42501';
  END IF;
  SELECT showroom_id INTO v_showroom FROM public.staff_profiles WHERE id = p_staff_id AND role = 'staff';
  IF v_showroom IS NULL THEN RAISE EXCEPTION 'Choose a showroom staff account.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_invoice_ids) x LEFT JOIN public.invoices i ON i.id = x
             WHERE i.id IS NULL OR i.showroom_id <> v_showroom) THEN
    RAISE EXCEPTION 'Only invoices from this staff member''s showroom can be assigned.';
  END IF;
  UPDATE public.staff_profiles SET invoice_scope = CASE WHEN p_assigned_only THEN 'assigned' ELSE 'showroom' END WHERE id = p_staff_id;
  DELETE FROM public.invoice_assignments WHERE staff_id = p_staff_id AND NOT (invoice_id = ANY (p_invoice_ids));
  INSERT INTO public.invoice_assignments (invoice_id, staff_id, assigned_by)
    SELECT DISTINCT x, p_staff_id, auth.uid() FROM unnest(p_invoice_ids) x ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_invoice_assignments(uuid, uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_invoice_assignments(uuid, uuid[], boolean) TO authenticated;
COMMIT;
