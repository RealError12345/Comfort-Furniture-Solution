-- ============================================================================
-- Migration 202612280001: Enforce Factory Production Completion Before Delivery
-- Prevents staff from dispatching ('Out for Delivery') or marking products
-- ('Delivered') until the Factory Manager (or Admin override) marks the
-- invoice's production_status as 'Completed'. Preserves Admin date-correction
-- on invoices/items that were already Delivered prior to production tracking.
-- ============================================================================

BEGIN;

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
  v_any_out boolean;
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
  IF p_status NOT IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue') THEN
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

  v_old_status := v_item.delivery_status;
  v_old_delivery_date := v_item.actual_delivery_date;

  -- Enforce that Factory Manager has completed production before dispatch/delivery
  IF p_status IN ('Out for Delivery', 'Delivered')
     AND COALESCE(v_inv.production_status, 'Not Started') <> 'Completed'
     AND NOT (public.is_admin() AND v_old_status = 'Delivered' AND p_status = 'Delivered') THEN
    RAISE EXCEPTION 'Products cannot be marked % until Factory Manager sets production status to Completed.', p_status;
  END IF;

  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
  END IF;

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
    BOOL_OR(delivery_status = 'Out for Delivery'),
    BOOL_AND(delivery_status = 'Pending'),
    MAX(actual_delivery_date)
  INTO v_all_delivered, v_any_overdue, v_any_out, v_all_pending, v_max_delivered_date
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  IF COALESCE(v_all_delivered, false) THEN
    v_next_inv_status := 'Delivered';
  ELSIF COALESCE(v_any_overdue, false) THEN
    v_next_inv_status := 'Overdue';
  ELSIF COALESCE(v_any_out, false) THEN
    v_next_inv_status := 'Out for Delivery';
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
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' updated ' || v_item.product_name || ' delivery -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name, 'admin'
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
  IF p_status NOT IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue') THEN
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

  v_old_status := v_inv.delivery_status;
  v_old_delivery_date := v_inv.actual_delivery_date;

  -- Enforce that Factory Manager has completed production before dispatch/delivery
  IF p_status IN ('Out for Delivery', 'Delivered')
     AND COALESCE(v_inv.production_status, 'Not Started') <> 'Completed'
     AND NOT (public.is_admin() AND v_old_status = 'Delivered' AND p_status = 'Delivered') THEN
    RAISE EXCEPTION 'Products cannot be marked % until Factory Manager sets production status to Completed.', p_status;
  END IF;

  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', COALESCE(v_reason, 'Draft bulk delivery update'), true);

  UPDATE public.invoice_items
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      delivery_note = COALESCE(v_reason, delivery_note)
  WHERE invoice_id = p_invoice_id;

  UPDATE public.warranties
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE invoice_id = p_invoice_id AND is_active_record = true;

  UPDATE public.invoices
  SET delivery_status = p_status,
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
    'updated delivery for ' || v_inv.invoice_no || ' -> ' || p_status,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' marked delivery on ' || v_inv.invoice_no || ' -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name, 'admin'
  );

  RETURN v_inv;
END;
$$;

COMMIT;
