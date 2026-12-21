-- Migration 202612190001: Phase 1 Frontend-DB Parity (Additive & Idempotent)
-- Adds customer notes/change_log + admin identity guard, finalized item add/remove RPCs,
-- warranty complaint lifecycle RPCs, service charge upsert RPC, and activity logging RPC.
-- Safe to apply on top of 202612130001..202612150001 without altering existing business data.

-- ============================================================================
-- 1. Customers: notes, change_log, and non-admin identity update guard
-- ============================================================================
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS change_log jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.guard_customers_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Customer creator (created_by) cannot be modified.';
    END IF;

    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      IF NEW.name IS DISTINCT FROM OLD.name
         OR NEW.phone IS DISTINCT FROM OLD.phone
         OR NEW.normalized_phone IS DISTINCT FROM OLD.normalized_phone THEN
        RAISE EXCEPTION 'Only Central Admin can change a customer''s name or mobile number.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_customers_mutation ON public.customers;
CREATE TRIGGER trg_guard_customers_mutation
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.guard_customers_mutation();

-- ============================================================================
-- 2. Finalized Invoice Item Add & Admin Removal RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_add_finalized_item(
  p_invoice_id uuid,
  p_item jsonb,
  p_form jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.invoice_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_inv public.invoices%ROWTYPE;
  v_item public.invoice_items%ROWTYPE;
  v_sr_code text;
  v_war_code text;
  v_kind text := COALESCE(p_item->>'item_kind', '');
  v_ref_staff_id uuid := NULLIF(trim(COALESCE(p_item->>'referred_by_staff_id', '')), '')::uuid;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required when adding an item to a finalized invoice.';
  END IF;
  IF v_kind NOT IN ('bed', 'sofa', 'other') THEN
    RAISE EXCEPTION 'Invalid item_kind: %', v_kind;
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_add_finalized_item only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot add items to a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  INSERT INTO public.invoice_items (
    invoice_id,
    showroom_id,
    sort_order,
    item_kind,
    other_category,
    product_type,
    product_name,
    product_title,
    description,
    additional_specs,
    product_notes,
    quantity,
    unit_price,
    warranty_months,
    referred_by_staff_id,
    referred_by_staff_name,
    delivery_status,
    expected_delivery_date,
    actual_delivery_date,
    delivery_note
  ) VALUES (
    v_inv.id,
    v_inv.showroom_id,
    COALESCE((p_item->>'sort_order')::integer, 0),
    v_kind,
    CASE WHEN v_kind = 'other' THEN p_item->>'other_category' ELSE NULL END,
    COALESCE(p_item->>'product_type', ''),
    COALESCE(p_item->>'product_name', ''),
    NULLIF(p_item->>'product_title', ''),
    COALESCE(p_item->>'description', ''),
    NULLIF(p_item->>'additional_specs', ''),
    NULLIF(p_item->>'product_notes', ''),
    GREATEST(1, COALESCE((p_item->>'quantity')::integer, 1)),
    GREATEST(0, COALESCE((p_item->>'unit_price')::numeric(12,2), 0)),
    GREATEST(0, COALESCE((p_item->>'warranty_months')::integer, 0)),
    v_ref_staff_id,
    NULLIF(p_item->>'referred_by_staff_name', ''),
    COALESCE(NULLIF(p_item->>'delivery_status', ''), 'Pending'),
    NULLIF(p_item->>'expected_delivery_date', '')::date,
    CASE WHEN COALESCE(p_item->>'delivery_status', '') = 'Delivered' THEN NULLIF(p_item->>'actual_delivery_date', '')::date ELSE NULL END,
    NULLIF(p_item->>'delivery_note', '')
  )
  RETURNING * INTO v_item;

  IF v_kind = 'bed' THEN
    INSERT INTO public.bed_order_forms (
      invoice_item_id, showroom_id, form_status, ready_stock, customised,
      bed_size, length, width, size_note, height_from_floor, leg_height, leg_type,
      bedhead_mode, bedhead_height, bedhead_thickness, bedhead_design, bedhead_swing, bedhead_width, bedhead_other,
      slat_mode, slat_height, slat_thickness, slat_mattress_space, slat_other,
      fabric_body, fabric_seat, fabric_back_cushion, fabric_small_cushion,
      bed_storage, storage_left, storage_right, storage_location_note,
      drawing_path, reference_image_name, reference_image_path,
      acknowledged, customer_signature_path, staff_signature_path, sign_date
    ) VALUES (
      v_item.id,
      v_inv.showroom_id,
      COALESCE(p_form->>'form_status', 'Unfinished'),
      COALESCE((p_form->>'ready_stock')::boolean, false),
      COALESCE((p_form->>'customised')::boolean, true),
      COALESCE(p_form->>'bed_size', 'KING (7/6 ft)'),
      COALESCE(p_form->>'length', ''),
      COALESCE(p_form->>'width', ''),
      COALESCE(p_form->>'size_note', ''),
      COALESCE(p_form->>'height_from_floor', ''),
      COALESCE(p_form->>'leg_height', ''),
      COALESCE(p_form->>'leg_type', ''),
      COALESCE(p_form->>'bedhead_mode', 'STANDARD'),
      COALESCE(p_form->>'bedhead_height', ''),
      COALESCE(p_form->>'bedhead_thickness', ''),
      COALESCE(p_form->>'bedhead_design', ''),
      COALESCE(p_form->>'bedhead_swing', ''),
      COALESCE(p_form->>'bedhead_width', ''),
      COALESCE(p_form->>'bedhead_other', ''),
      COALESCE(p_form->>'slat_mode', 'STANDARD'),
      COALESCE(p_form->>'slat_height', ''),
      COALESCE(p_form->>'slat_thickness', ''),
      COALESCE(p_form->>'slat_mattress_space', ''),
      COALESCE(p_form->>'slat_other', ''),
      COALESCE(p_form->>'fabric_body', ''),
      COALESCE(p_form->>'fabric_seat', ''),
      COALESCE(p_form->>'fabric_back_cushion', ''),
      COALESCE(p_form->>'fabric_small_cushion', ''),
      COALESCE(p_form->>'bed_storage', 'NO'),
      COALESCE((p_form->>'storage_left')::boolean, false),
      COALESCE((p_form->>'storage_right')::boolean, false),
      COALESCE(p_form->>'storage_location_note', ''),
      NULLIF(p_form->>'drawing_path', ''),
      NULLIF(p_form->>'reference_image_name', ''),
      NULLIF(p_form->>'reference_image_path', ''),
      COALESCE((p_form->>'acknowledged')::boolean, false),
      NULLIF(p_form->>'customer_signature_path', ''),
      NULLIF(p_form->>'staff_signature_path', ''),
      NULLIF(p_form->>'sign_date', '')::date
    );
  ELSIF v_kind = 'sofa' THEN
    INSERT INTO public.sofa_order_forms (
      invoice_item_id, showroom_id, form_status, ready_stock, customised,
      seating_config, sofa_types, sofa_details, divan_spec, seater_rows,
      seat_height, frame_spec, leg_spec, foam_spec, cushion_spec,
      fabric_body, fabric_seat, fabric_back_pillow, fabric_cushion, extra_note,
      drawing_path, reference_image_name, reference_image_path,
      acknowledged, customer_signature_path, staff_signature_path, sign_date
    ) VALUES (
      v_item.id,
      v_inv.showroom_id,
      COALESCE(p_form->>'form_status', 'Unfinished'),
      COALESCE((p_form->>'ready_stock')::boolean, false),
      COALESCE((p_form->>'customised')::boolean, true),
      COALESCE(p_form->>'seating_config', ''),
      COALESCE(p_form->'sofa_types', '[]'::jsonb),
      COALESCE(p_form->'sofa_details', '{}'::jsonb),
      COALESCE(p_form->'divan_spec', '{}'::jsonb),
      COALESCE(p_form->'seater_rows', '[]'::jsonb),
      COALESCE(p_form->>'seat_height', ''),
      COALESCE(p_form->'frame_spec', '{}'::jsonb),
      COALESCE(p_form->'leg_spec', '{}'::jsonb),
      COALESCE(p_form->'foam_spec', '{}'::jsonb),
      COALESCE(p_form->'cushion_spec', '{}'::jsonb),
      COALESCE(p_form->>'fabric_body', ''),
      COALESCE(p_form->>'fabric_seat', ''),
      COALESCE(p_form->>'fabric_back_pillow', ''),
      COALESCE(p_form->>'fabric_cushion', ''),
      COALESCE(p_form->>'extra_note', ''),
      NULLIF(p_form->>'drawing_path', ''),
      NULLIF(p_form->>'reference_image_name', ''),
      NULLIF(p_form->>'reference_image_path', ''),
      COALESCE((p_form->>'acknowledged')::boolean, false),
      NULLIF(p_form->>'customer_signature_path', ''),
      NULLIF(p_form->>'staff_signature_path', ''),
      NULLIF(p_form->>'sign_date', '')::date
    );
  END IF;

  IF v_item.warranty_months > 0 THEN
    v_war_code := public._next_showroom_code(v_inv.showroom_id, 'warranty');
    INSERT INTO public.warranties (
      warranty_code, invoice_id, invoice_item_id, showroom_id, customer_id,
      product_name, product_spec, duration_months, delivery_date, is_active_record
    ) VALUES (
      v_war_code,
      v_inv.id,
      v_item.id,
      v_inv.showroom_id,
      v_inv.customer_id,
      COALESCE(NULLIF(trim(v_item.product_title), ''), v_item.product_name),
      COALESCE(NULLIF(v_item.additional_specs, ''), v_item.description, v_item.product_type),
      v_item.warranty_months,
      CASE WHEN v_item.delivery_status = 'Delivered' THEN v_item.actual_delivery_date ELSE NULL END,
      true
    );
  END IF;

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
    'Added ' || v_item.product_name || ' (' || v_reason || ')',
    v_actor_id, v_actor_name,
    jsonb_build_object('target', 'invoice_item_add', 'item_id', v_item.id, 'product_name', v_item.product_name, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'added item ' || v_item.product_name || ' to finalized invoice ' || v_inv.invoice_no,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Invoice Item Added: ' || v_inv.invoice_no,
    v_actor_name || ' added ' || v_item.product_name || ' to ' || v_inv.invoice_no,
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_item;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_add_finalized_item(uuid, jsonb, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_add_finalized_item(uuid, jsonb, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_remove_finalized_item(
  p_item_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_item public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
  v_remaining integer;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only Central Admin can remove products from a finalized invoice.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty correction reason is required before removing a finalized item.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_item FROM public.invoice_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_item_id;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_item.invoice_id FOR UPDATE;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_remove_finalized_item only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot remove items from a voided invoice.';
  END IF;

  SELECT COUNT(*) INTO v_remaining FROM public.invoice_items WHERE invoice_id = v_inv.id;
  IF v_remaining <= 1 THEN
    RAISE EXCEPTION 'A finalized invoice must retain at least one product item (or Void the invoice instead).';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.warranties w
    JOIN public.warranty_complaints wc ON wc.warranty_id = w.id
    WHERE w.invoice_item_id = p_item_id
  ) THEN
    RAISE EXCEPTION 'Cannot remove an item that already has registered warranty complaints.';
  END IF;

  DELETE FROM public.warranties WHERE invoice_item_id = p_item_id;
  DELETE FROM public.invoice_items WHERE id = p_item_id;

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
    'Authorized Admin Correction: Removed ' || v_item.product_name || ' — Reason: ' || v_reason,
    v_actor_id, v_actor_name,
    jsonb_build_object('target', 'invoice_item_remove', 'item_id', p_item_id, 'product_name', v_item.product_name, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'admin',
    'performed authorized removal of ' || v_item.product_name || ' on ' || v_inv.invoice_no,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Invoice Item Removed: ' || v_inv.invoice_no,
    v_actor_name || ' removed ' || v_item.product_name || ' from ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_remove_finalized_item(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_remove_finalized_item(uuid, text) TO authenticated;

-- ============================================================================
-- 3. Warranty Complaint Lifecycle & Service Charge Upsert RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_register_warranty_complaint(
  p_warranty_id uuid,
  p_complaint_date date DEFAULT CURRENT_DATE,
  p_problem_desc text DEFAULT '',
  p_photo_paths text[] DEFAULT '{}'
)
RETURNS public.warranty_complaints
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_actor_role text;
  v_actor_label text;
  v_sr_code text;
  v_war public.warranties%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_clm_code text;
  v_clm public.warranty_complaints%ROWTYPE;
  v_desc text := NULLIF(trim(COALESCE(p_problem_desc, '')), '');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_desc IS NULL THEN
    RAISE EXCEPTION 'Complaint description is required.';
  END IF;

  SELECT full_name, role INTO v_actor_name, v_actor_role
  FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_war FROM public.warranties WHERE id = p_warranty_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warranty record % not found.', p_warranty_id;
  END IF;
  IF NOT v_war.is_active_record THEN
    RAISE EXCEPTION 'Cannot register a complaint on an inactive/voided warranty record.';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_war.invoice_id;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot register a complaint on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_war.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom warranty.';
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_war.showroom_id;
  v_actor_label := v_actor_name || CASE WHEN v_actor_role = 'admin' THEN ' (Central Admin)' ELSE ' (Staff · ' || v_sr_code || ')' END;
  v_clm_code := public._next_showroom_code(v_war.showroom_id, 'complaint');

  INSERT INTO public.warranty_complaints (
    complaint_code, warranty_id, showroom_id, complaint_date, status,
    problem_desc, photo_paths, created_by, updated_by
  ) VALUES (
    v_clm_code,
    v_war.id,
    v_war.showroom_id,
    COALESCE(p_complaint_date, CURRENT_DATE),
    'New Complaint',
    v_desc,
    COALESCE(p_photo_paths, '{}'),
    v_actor_id,
    v_actor_id
  )
  RETURNING * INTO v_clm;

  INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
  VALUES (
    v_clm.id,
    v_war.showroom_id,
    v_actor_id,
    v_actor_label,
    'Registered new complaint for ' || v_war.product_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    v_actor_name,
    v_war.showroom_id,
    v_sr_code,
    'warranty',
    'registered complaint ' || v_clm.complaint_code || ' for ' || v_war.product_name,
    v_inv.id,
    v_inv.invoice_no
  );

  RETURN v_clm;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_register_warranty_complaint(uuid, date, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_register_warranty_complaint(uuid, date, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_update_warranty_complaint(
  p_complaint_id uuid,
  p_action text,
  p_inspection_notes text DEFAULT NULL,
  p_rejection_reason text DEFAULT NULL,
  p_append_photo_paths text[] DEFAULT NULL
)
RETURNS public.warranty_complaints
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_actor_role text;
  v_actor_label text;
  v_sr_code text;
  v_clm public.warranty_complaints%ROWTYPE;
  v_war public.warranties%ROWTYPE;
  v_inv_no text;
  v_notes text := COALESCE(p_inspection_notes, '');
  v_reject text := NULLIF(trim(COALESCE(p_rejection_reason, '')), '');
  v_log_action text;
  v_photos text[];
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_action NOT IN ('accept', 'note', 'complete', 'reject', 'attach_photos') THEN
    RAISE EXCEPTION 'Invalid complaint action: %', p_action;
  END IF;

  SELECT full_name, role INTO v_actor_name, v_actor_role
  FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_clm FROM public.warranty_complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warranty complaint % not found.', p_complaint_id;
  END IF;
  IF NOT public.is_admin() AND v_clm.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom complaint.';
  END IF;

  SELECT * INTO v_war FROM public.warranties WHERE id = v_clm.warranty_id;
  SELECT invoice_no INTO v_inv_no FROM public.invoices WHERE id = v_war.invoice_id;
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_clm.showroom_id;
  v_actor_label := v_actor_name || CASE WHEN v_actor_role = 'admin' THEN ' (Central Admin)' ELSE ' (Staff · ' || v_sr_code || ')' END;

  IF p_action = 'reject' AND v_reject IS NULL THEN
    RAISE EXCEPTION 'A rejection reason is required when rejecting a warranty complaint.';
  END IF;

  IF p_action = 'accept' THEN
    UPDATE public.warranty_complaints
    SET status = 'Accepted / In Progress',
        inspection_notes = CASE WHEN p_inspection_notes IS NOT NULL THEN p_inspection_notes ELSE inspection_notes END,
        rejection_reason = '',
        accepted_by = COALESCE(accepted_by, v_actor_id),
        accepted_at = COALESCE(accepted_at, now()),
        updated_by = v_actor_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_clm;

    v_log_action := 'Accepted complaint for inspection/repair' || CASE WHEN trim(v_notes) <> '' THEN ' — ' || trim(v_notes) ELSE '' END;

  ELSIF p_action = 'note' THEN
    UPDATE public.warranty_complaints
    SET inspection_notes = COALESCE(p_inspection_notes, inspection_notes),
        updated_by = v_actor_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_clm;

    v_log_action := 'Updated inspection note' || CASE WHEN trim(v_notes) <> '' THEN ': ' || trim(v_notes) ELSE '' END;

  ELSIF p_action = 'complete' THEN
    UPDATE public.warranty_complaints
    SET status = 'Completed',
        inspection_notes = CASE WHEN p_inspection_notes IS NOT NULL THEN p_inspection_notes ELSE inspection_notes END,
        completed_by = v_actor_id,
        completed_at = now(),
        updated_by = v_actor_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_clm;

    v_log_action := 'Marked complaint Completed';

  ELSIF p_action = 'reject' THEN
    UPDATE public.warranty_complaints
    SET status = 'Rejected',
        inspection_notes = CASE WHEN p_inspection_notes IS NOT NULL THEN p_inspection_notes ELSE inspection_notes END,
        rejection_reason = v_reject,
        rejected_by = v_actor_id,
        rejected_at = now(),
        updated_by = v_actor_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_clm;

    v_log_action := 'Rejected complaint — Reason: ' || v_reject;

  ELSIF p_action = 'attach_photos' THEN
    v_photos := COALESCE(p_append_photo_paths, '{}');
    IF array_length(v_photos, 1) IS NULL OR array_length(v_photos, 1) = 0 THEN
      RAISE EXCEPTION 'Provide at least one photo path to attach.';
    END IF;

    UPDATE public.warranty_complaints
    SET photo_paths = COALESCE(photo_paths, '{}') || v_photos,
        updated_by = v_actor_id
    WHERE id = p_complaint_id
    RETURNING * INTO v_clm;

    v_log_action := 'Attached ' || array_length(v_photos, 1)::text || ' photo(s)';
  END IF;

  INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
  VALUES (v_clm.id, v_clm.showroom_id, v_actor_id, v_actor_label, v_log_action);

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_clm.showroom_id, v_sr_code, 'warranty',
    v_clm.complaint_code || ': ' || v_log_action, v_war.invoice_id, v_inv_no
  );

  RETURN v_clm;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_warranty_complaint(uuid, text, text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_update_warranty_complaint(uuid, text, text, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_upsert_service_charge(
  p_complaint_id uuid,
  p_description text,
  p_charge_amount numeric
)
RETURNS public.service_charges
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_actor_role text;
  v_actor_label text;
  v_sr_code text;
  v_clm public.warranty_complaints%ROWTYPE;
  v_war public.warranties%ROWTYPE;
  v_inv_no text;
  v_existing public.service_charges%ROWTYPE;
  v_result public.service_charges%ROWTYPE;
  v_paid numeric(12,2) := 0;
  v_amount numeric(12,2) := ROUND(COALESCE(p_charge_amount, 0), 2);
  v_desc text := trim(COALESCE(p_description, ''));
  v_svc_code text;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_amount < 0 THEN
    RAISE EXCEPTION 'Service charge amount cannot be negative.';
  END IF;

  SELECT full_name, role INTO v_actor_name, v_actor_role
  FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_clm FROM public.warranty_complaints WHERE id = p_complaint_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warranty complaint % not found.', p_complaint_id;
  END IF;
  IF NOT public.is_admin() AND v_clm.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom complaint.';
  END IF;

  SELECT * INTO v_war FROM public.warranties WHERE id = v_clm.warranty_id;
  SELECT invoice_no INTO v_inv_no FROM public.invoices WHERE id = v_war.invoice_id;
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_clm.showroom_id;
  v_actor_label := v_actor_name || CASE WHEN v_actor_role = 'admin' THEN ' (Central Admin)' ELSE ' (Staff · ' || v_sr_code || ')' END;

  SELECT * INTO v_existing FROM public.service_charges WHERE complaint_id = p_complaint_id FOR UPDATE;

  IF v_amount = 0 THEN
    IF v_existing.id IS NOT NULL THEN
      SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
        INTO v_paid
      FROM public.service_charge_payments
      WHERE service_charge_id = v_existing.id;

      IF v_paid > 0 THEN
        RAISE EXCEPTION 'Cannot clear service charge because BDT % has already been paid.', v_paid;
      END IF;

      DELETE FROM public.service_charges WHERE id = v_existing.id;

      INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
      VALUES (v_clm.id, v_clm.showroom_id, v_actor_id, v_actor_label, 'Cleared service charge');
    END IF;
    RETURN NULL;
  END IF;

  IF v_desc = '' THEN
    RAISE EXCEPTION 'Enter a description of the repair or service.';
  END IF;

  IF v_existing.id IS NOT NULL THEN
    SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
      INTO v_paid
    FROM public.service_charge_payments
    WHERE service_charge_id = v_existing.id;

    IF v_amount < v_paid THEN
      RAISE EXCEPTION 'Service charge (BDT %) cannot be lower than already collected payments (BDT %).', v_amount, v_paid;
    END IF;

    UPDATE public.service_charges
    SET description = v_desc,
        charge_amount = v_amount,
        updated_by = v_actor_id
    WHERE id = v_existing.id
    RETURNING * INTO v_result;

    INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
    VALUES (
      v_clm.id, v_clm.showroom_id, v_actor_id, v_actor_label,
      'Updated service charge ' || v_result.service_code || ': BDT ' || v_amount::text || ' (' || v_desc || ')'
    );

    INSERT INTO public.activity_logs (
      actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
    ) VALUES (
      v_actor_id, v_actor_name, v_clm.showroom_id, v_sr_code, 'warranty',
      'updated service charge ' || v_result.service_code || ' (BDT ' || v_amount::text || ')',
      v_war.invoice_id, v_inv_no
    );
  ELSE
    v_svc_code := public._next_showroom_code(v_clm.showroom_id, 'service');
    INSERT INTO public.service_charges (
      service_code, complaint_id, showroom_id, customer_id, invoice_id,
      product_name, description, charge_amount, created_by, updated_by
    ) VALUES (
      v_svc_code,
      v_clm.id,
      v_clm.showroom_id,
      v_war.customer_id,
      v_war.invoice_id,
      v_war.product_name,
      v_desc,
      v_amount,
      v_actor_id,
      v_actor_id
    )
    RETURNING * INTO v_result;

    INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
    VALUES (
      v_clm.id, v_clm.showroom_id, v_actor_id, v_actor_label,
      'Added service charge ' || v_result.service_code || ' BDT ' || v_amount::text || ' (' || v_desc || ')'
    );

    INSERT INTO public.activity_logs (
      actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
    ) VALUES (
      v_actor_id, v_actor_name, v_clm.showroom_id, v_sr_code, 'warranty',
      'created service charge ' || v_result.service_code || ' (BDT ' || v_amount::text || ') for ' || v_clm.complaint_code,
      v_war.invoice_id, v_inv_no
    );
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_upsert_service_charge(uuid, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_upsert_service_charge(uuid, text, numeric) TO authenticated;

-- ============================================================================
-- 4. Narrow Authenticated Activity Log Helper (e.g. document sharing / admin events)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_log_activity(
  p_event_type text,
  p_message text,
  p_invoice_id uuid DEFAULT NULL,
  p_showroom_id uuid DEFAULT NULL
)
RETURNS public.activity_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_showroom_id uuid;
  v_sr_code text := '';
  v_inv_no text := NULL;
  v_msg text := NULLIF(trim(COALESCE(p_message, '')), '');
  v_log public.activity_logs%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_event_type NOT IN ('payment', 'invoice', 'form', 'warranty', 'admin') THEN
    RAISE EXCEPTION 'Invalid event_type: %', p_event_type;
  END IF;
  IF v_msg IS NULL THEN
    RAISE EXCEPTION 'Activity message cannot be empty.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  IF p_invoice_id IS NOT NULL THEN
    SELECT showroom_id, invoice_no INTO v_showroom_id, v_inv_no
    FROM public.invoices WHERE id = p_invoice_id;
  END IF;

  IF v_showroom_id IS NULL THEN
    IF public.is_admin() THEN
      v_showroom_id := p_showroom_id;
    ELSE
      v_showroom_id := public.current_showroom_id();
    END IF;
  ELSIF NOT public.is_admin() AND v_showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom.';
  END IF;

  IF v_showroom_id IS NOT NULL THEN
    SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_showroom_id;
  ELSE
    v_sr_code := 'ALL';
  END IF;

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_showroom_id, COALESCE(v_sr_code, 'ALL'), p_event_type, v_msg, p_invoice_id, v_inv_no
  )
  RETURNING * INTO v_log;

  RETURN v_log;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_log_activity(text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_log_activity(text, text, uuid, uuid) TO authenticated;
