-- Admin is told about every staff change, plus delivery time, notices and small fixes.
BEGIN;

-- Production history can be read (row rules still limit who sees what).
GRANT SELECT ON public.production_status_logs TO authenticated;
REVOKE TRUNCATE ON public.production_status_logs FROM anon, authenticated;

-- Daily admin notifications: ON CONFLICT needs a full (not partial) unique index.
DROP INDEX IF EXISTS public.ux_admin_notifications_dedupe;
CREATE UNIQUE INDEX ux_admin_notifications_dedupe ON public.admin_notifications (dedupe_key);

CREATE OR REPLACE FUNCTION public._notify_admin_invoice(p_invoice public.invoices, p_type text, p_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text; v_actor text;
BEGIN
  SELECT code INTO v_code FROM public.showrooms WHERE id = p_invoice.showroom_id;
  SELECT full_name INTO v_actor FROM public.staff_profiles WHERE id = auth.uid();
  INSERT INTO public.admin_notifications (showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role)
  VALUES (p_invoice.showroom_id, v_code, p_type, 'Invoice changed: ' || p_invoice.invoice_no,
    COALESCE(v_actor,'Someone') || ' ' || p_text, 'invoice', p_invoice.id, auth.uid(), COALESCE(v_actor,'Someone'), 'admin');
END $$;
REVOKE ALL ON FUNCTION public._notify_admin_invoice(public.invoices, text, text) FROM PUBLIC, anon, authenticated;

-- Direct edits stay allowed; the Admin is notified with old and new values.
-- (The app's edit functions set cfs.in_rpc and already send their own notification.)
CREATE OR REPLACE FUNCTION public.notify_admin_direct_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_changes text := ''; v_key text; o jsonb := to_jsonb(OLD); n jsonb := to_jsonb(NEW);
BEGIN
  IF OLD.status = 'Finalized' AND current_setting('cfs.in_rpc', true) IS DISTINCT FROM '1' THEN
    FOREACH v_key IN ARRAY ARRAY['discount','vat_rate','delivery_fee','salesperson_name','customer_name_snapshot',
      'customer_phone_snapshot','customer_address_snapshot','delivery_status','actual_delivery_date','expected_delivery_date'] LOOP
      IF o->v_key IS DISTINCT FROM n->v_key THEN
        v_changes := v_changes || ' ' || v_key || ': ' || COALESCE(o->>v_key,'-') || ' -> ' || COALESCE(n->>v_key,'-') || ';';
      END IF;
    END LOOP;
    IF v_changes <> '' THEN
      PERFORM public._notify_admin_invoice(NEW, 'invoice_edited', 'edited directly:' || v_changes);
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notify_direct_edit ON public.invoices;
CREATE TRIGGER notify_direct_edit AFTER UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_direct_edit();

CREATE OR REPLACE FUNCTION public.notify_admin_item_added() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inv public.invoices;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = NEW.invoice_id;
  IF v_inv.status = 'Finalized' THEN
    PERFORM public._notify_admin_invoice(v_inv, 'invoice_edited',
      'added ' || NEW.quantity || ' x ' || COALESCE(NULLIF(NEW.product_name,''), 'product') || ' (BDT ' || NEW.unit_price || ' each).');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notify_item_added ON public.invoice_items;
CREATE TRIGGER notify_item_added AFTER INSERT ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_item_added();

-- Factory first: a direct change cannot start delivery before production is completed.
CREATE OR REPLACE FUNCTION public.guard_production_before_delivery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'Finalized' AND NEW.delivery_status IS DISTINCT FROM OLD.delivery_status
     AND NEW.delivery_status IN ('Scheduled','Out for Delivery','Delivered') AND NEW.production_status <> 'Completed' THEN
    RAISE EXCEPTION 'Delivery opens after the Factory Manager marks production Completed.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_production_delivery ON public.invoices;
CREATE TRIGGER guard_production_delivery BEFORE UPDATE OF delivery_status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_production_before_delivery();

-- The representative must be an active staff member of that showroom, or the person saving.
CREATE OR REPLACE FUNCTION public.guard_invoice_salesperson() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name text;
BEGIN
  IF NEW.salesperson_id IS NULL OR NEW.salesperson_id = auth.uid() THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.salesperson_id IS NOT DISTINCT FROM OLD.salesperson_id THEN RETURN NEW; END IF;
  SELECT full_name INTO v_name FROM public.staff_profiles
    WHERE id = NEW.salesperson_id AND status = 'Active' AND showroom_id = NEW.showroom_id;
  IF v_name IS NULL THEN RAISE EXCEPTION 'The representative must be an active staff member of this showroom.'; END IF;
  NEW.salesperson_name := v_name;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guard_salesperson ON public.invoices;
CREATE TRIGGER guard_salesperson BEFORE INSERT OR UPDATE OF salesperson_id ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_salesperson();

-- Delivery time, stored as 24-hour HH:MM.
CREATE OR REPLACE FUNCTION public.rpc_set_delivery_time(p_invoice_id uuid, p_time text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inv public.invoices;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF auth.uid() IS NULL OR NOT public.is_active_staff() OR v_inv.id IS NULL
     OR NOT (public.is_admin() OR v_inv.showroom_id = public.current_showroom_id()) THEN
    RAISE EXCEPTION 'Permission denied for this invoice.' USING ERRCODE = '42501';
  END IF;
  IF v_inv.voided OR v_inv.status <> 'Finalized' OR v_inv.production_status <> 'Completed' THEN
    RAISE EXCEPTION 'Delivery opens after the Factory Manager marks production Completed.';
  END IF;
  IF p_time IS NULL OR p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'Choose a valid delivery time.'; END IF;
  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', 'Delivery time set', true);
  UPDATE public.invoices SET delivery_time = p_time WHERE id = p_invoice_id;
  PERFORM public._notify_admin_invoice(v_inv, 'delivery_updated', 'set the delivery time to ' || p_time || '.');
END $$;
REVOKE ALL ON FUNCTION public.rpc_set_delivery_time(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_delivery_time(uuid, text) TO authenticated;

-- Daily notices: every staff member and the Admin see all showrooms.
CREATE OR REPLACE FUNCTION public.rpc_get_daily_operations_notices(
  p_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_date date := COALESCE(p_date, (now() AT TIME ZONE 'Asia/Dhaka')::date);
  v_is_admin boolean := public.is_admin();
  v_sr_id uuid := public.current_showroom_id();
  v_branches jsonb;
  v_measurements jsonb;
  v_complaints jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized: Showroom Staff or Central Admin login required.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'showroom_id', sr.id,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'deliveries', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'invoice_id', i.id,
              'invoice_no', i.invoice_no,
              'salesperson_name', i.salesperson_name,
              'delivery_time', COALESCE(NULLIF(trim(COALESCE(i.delivery_time, '')), ''), 'Flexible'),
              'delivery_status', i.delivery_status,
              'production_status', i.production_status,
              'expected_delivery_date', i.expected_delivery_date,
              'customer_name', i.customer_name_snapshot,
              'customer_phone', i.customer_phone_snapshot,
              'customer_address', i.customer_address_snapshot,
              'payment_note', COALESCE(NULLIF(trim(COALESCE(i.payment_notes, '')), ''), ''),
              'payment_status', COALESCE(vf.payment_status, 'Unpaid'),
              'due_amount', COALESCE(vf.due_amount, 0),
              'delivery_notes', COALESCE(i.delivery_notes, ''),
              'delivery_instructions', COALESCE(i.additional_details->>'deliveryInstructions', ''),
              'customer_requests', COALESCE(i.additional_details->>'customerRequests', '')
            )
            ORDER BY COALESCE(i.delivery_time, '99:99') ASC, i.invoice_no ASC
          )
          FROM public.invoices i
          LEFT JOIN public.v_invoice_financials vf ON vf.invoice_id = i.id
          WHERE i.showroom_id = sr.id
            AND i.status = 'Finalized'
            AND NOT i.voided
            AND (
              i.expected_delivery_date = v_target_date
              OR (i.delivery_status = 'Overdue' AND v_target_date = (now() AT TIME ZONE 'Asia/Dhaka')::date)
            )
        ), '[]'::jsonb)
      )
      ORDER BY sr.code ASC
    ),
    '[]'::jsonb
  ) INTO v_branches
  FROM public.showrooms sr
  WHERE sr.status = 'Active'
    AND sr.code <> 'DEMO';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', mr.id,
        'request_code', mr.request_code,
        'showroom_id', mr.showroom_id,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'customer_name', mr.customer_name,
        'customer_phone', mr.customer_phone,
        'address', mr.address,
        'preferred_date', mr.preferred_date,
        'preferred_time', mr.preferred_time,
        'product_summary', mr.product_summary,
        'notes', mr.notes,
        'status', mr.status,
        'created_by_name', mr.created_by_name
      )
      ORDER BY mr.preferred_date ASC, mr.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_measurements
  FROM public.measurement_requests mr
  JOIN public.showrooms sr ON sr.id = mr.showroom_id
  WHERE mr.status IN ('Pending', 'Scheduled');

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'complaint_id', wc.id,
        'complaint_code', wc.complaint_code,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'invoice_id', w.invoice_id,
        'invoice_no', i.invoice_no,
        'customer_name', c.name,
        'customer_phone', c.phone,
        'product_name', w.product_name,
        'status', wc.status,
        'complaint_date', wc.complaint_date,
        'problem_desc', wc.problem_desc
      )
      ORDER BY wc.complaint_date DESC, wc.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_complaints
  FROM public.warranty_complaints wc
  JOIN public.warranties w ON w.id = wc.warranty_id
  JOIN public.invoices i ON i.id = w.invoice_id
  JOIN public.customers c ON c.id = w.customer_id
  JOIN public.showrooms sr ON sr.id = wc.showroom_id
  WHERE wc.status IN ('New Complaint', 'Accepted / In Progress');

  RETURN jsonb_build_object(
    'date', v_target_date,
    'branches', v_branches,
    'measurement_requests', v_measurements,
    'customer_complaints', v_complaints
  );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_get_daily_operations_notices(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_daily_operations_notices(date) TO authenticated;
COMMIT;
