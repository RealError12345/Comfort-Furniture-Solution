-- Migration 202612280001: delivery status rules
--  * every status change needs a written progress note
--  * once Delivered (completed) a product/invoice can never go back (even Admin)
--  * once Delivered, only Admin may correct the delivery date (status stays Delivered)
--  * bulk invoice update never reverts items that are already Delivered
--  * a table trigger enforces the no-going-back rule on every write path

CREATE OR REPLACE FUNCTION public.rpc_update_item_delivery(
  p_invoice_item_id uuid,
  p_delivery_date date,
  p_status text,
  p_delivery_note text DEFAULT NULL
)
RETURNS public.invoice_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
  v_old_status text;
  v_old_delivery_date date;
  v_reason text := NULLIF(trim(COALESCE(p_delivery_note, '')), '');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Delivered', 'Overdue') THEN
    RAISE EXCEPTION 'Invalid delivery status: %', p_status;
  END IF;
  IF p_status = 'Delivered' AND p_delivery_date IS NULL THEN
    RAISE EXCEPTION 'Actual delivery date is required when marking Delivered.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_item FROM public.invoice_items WHERE id = p_invoice_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_invoice_item_id;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_item.invoice_id FOR UPDATE;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot update delivery on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  IF v_reason IS NULL OR length(v_reason) < 3 THEN
    RAISE EXCEPTION 'A progress note is required for every delivery status change.';
  END IF;
  IF v_item.delivery_status = 'Delivered' THEN
    IF p_status <> 'Delivered' THEN
      RAISE EXCEPTION 'A delivered product cannot be moved back to %.', p_status;
    END IF;
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Delivery is confirmed and locked. Only Admin can correct the delivery date.';
    END IF;
  END IF;

  v_old_status := v_item.delivery_status;
  v_old_delivery_date := v_item.actual_delivery_date;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', COALESCE(v_reason, 'Draft delivery update'), true);

  UPDATE public.invoice_items
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      delivery_note = COALESCE(NULLIF(trim(COALESCE(p_delivery_note, '')), ''), delivery_note)
  WHERE id = p_invoice_item_id
  RETURNING * INTO v_item;

  UPDATE public.warranties
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE invoice_item_id = p_invoice_item_id AND is_active_record = true;

  SELECT
    BOOL_AND(delivery_status = 'Delivered'),
    BOOL_OR(delivery_status = 'Overdue'),
    BOOL_AND(delivery_status = 'Pending'),
    MAX(actual_delivery_date)
  INTO v_all_delivered, v_any_overdue, v_all_pending, v_max_delivered_date
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  IF COALESCE(v_all_delivered, false) THEN
    v_next_inv_status := 'Delivered';
  ELSIF COALESCE(v_any_overdue, false) THEN
    v_next_inv_status := 'Overdue';
  ELSIF COALESCE(v_all_pending, false) THEN
    v_next_inv_status := 'Pending';
  ELSE
    v_next_inv_status := 'Scheduled';
  END IF;

  UPDATE public.invoices
  SET delivery_status = v_next_inv_status,
      actual_delivery_date = CASE WHEN v_next_inv_status = 'Delivered' THEN v_max_delivered_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id,
    'Item "' || v_item.product_name || '" delivery -> ' || p_status
      || COALESCE(' (' || p_delivery_date::text || ')', '')
      || COALESCE(' [' || v_reason || ']', ''),
    v_actor_id, v_actor_name,
    jsonb_build_object(
      'target', 'item_delivery',
      'item_id', v_item.id,
      'old_status', v_old_status,
      'new_status', p_status,
      'old_delivery_date', v_old_delivery_date,
      'new_delivery_date', v_item.actual_delivery_date,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'updated delivery for ' || v_item.product_name || ' on ' || v_inv.invoice_no || ' -> ' || p_status,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' updated ' || v_item.product_name || ' delivery -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_item;
END;
$$;


CREATE OR REPLACE FUNCTION public.rpc_update_invoice_delivery(
  p_invoice_id uuid,
  p_delivery_date date,
  p_status text DEFAULT 'Delivered',
  p_note text DEFAULT NULL
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_old_status text;
  v_old_delivery_date date;
  v_reason text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Delivered', 'Overdue') THEN
    RAISE EXCEPTION 'Invalid delivery status: %', p_status;
  END IF;
  IF p_status = 'Delivered' AND p_delivery_date IS NULL THEN
    RAISE EXCEPTION 'Actual delivery date is required when marking Delivered.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot update delivery on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;
  IF v_reason IS NULL OR length(v_reason) < 3 THEN
    RAISE EXCEPTION 'A progress note is required for every delivery status change.';
  END IF;
  IF v_inv.delivery_status = 'Delivered' THEN
    IF p_status <> 'Delivered' THEN
      RAISE EXCEPTION 'A delivered invoice cannot be moved back to %.', p_status;
    END IF;
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Delivery is confirmed and locked. Only Admin can correct the delivery date.';
    END IF;
  END IF;

  v_old_status := v_inv.delivery_status;
  v_old_delivery_date := v_inv.actual_delivery_date;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', COALESCE(v_reason, 'Draft bulk delivery update'), true);

  UPDATE public.invoice_items
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      delivery_note = COALESCE(v_reason, delivery_note)
  WHERE invoice_id = p_invoice_id
    AND (delivery_status <> 'Delivered' OR v_old_status = 'Delivered');

  UPDATE public.warranties w
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE w.invoice_id = p_invoice_id AND w.is_active_record = true
    AND (v_old_status = 'Delivered' OR NOT EXISTS (
      SELECT 1 FROM public.invoice_items i
      WHERE i.id = w.invoice_item_id AND i.delivery_status = 'Delivered' AND p_status <> 'Delivered'));

  UPDATE public.invoices
  SET delivery_status = CASE
        WHEN p_status = 'Delivered' THEN 'Delivered'
        WHEN EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id = p_invoice_id AND delivery_status = 'Delivered')
          AND p_status = 'Pending' THEN 'Scheduled'
        ELSE p_status END,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_inv;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id,
    'Invoice delivery -> ' || p_status || COALESCE(' (' || p_delivery_date::text || ')', '') || COALESCE(' [' || v_reason || ']', ''),
    v_actor_id, v_actor_name,
    jsonb_build_object(
      'target', 'invoice_delivery',
      'old_status', v_old_status,
      'new_status', p_status,
      'old_delivery_date', v_old_delivery_date,
      'new_delivery_date', v_inv.actual_delivery_date,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'updated invoice delivery on ' || v_inv.invoice_no || ' -> ' || p_status, v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Invoice Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' marked ' || v_inv.invoice_no || ' delivery -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_inv;
END;
$$;


CREATE OR REPLACE FUNCTION public.guard_delivered_no_revert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.delivery_status = 'Delivered' AND NEW.delivery_status IS DISTINCT FROM 'Delivered' THEN
    RAISE EXCEPTION 'A delivered product cannot be moved back to %.', NEW.delivery_status;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_delivered_no_revert ON public.invoice_items;
CREATE TRIGGER trg_guard_delivered_no_revert
  BEFORE UPDATE OF delivery_status ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivered_no_revert();

REVOKE ALL ON FUNCTION public.rpc_update_item_delivery(uuid, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_update_item_delivery(uuid, date, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_update_invoice_delivery(uuid, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_update_invoice_delivery(uuid, date, text, text) TO authenticated;
