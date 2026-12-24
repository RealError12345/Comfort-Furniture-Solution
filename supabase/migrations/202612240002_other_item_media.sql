-- Migration 202612240002: Support SO Form Attachments (Drawing, Reference Photo, Signatures, Date)
-- on Other Products (Dining Table, Almirah, Dressing Table, Other Furniture) directly on invoice_items.
-- Safe, additive, and idempotent.

BEGIN;

ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS drawing_path text,
  ADD COLUMN IF NOT EXISTS reference_image_name text,
  ADD COLUMN IF NOT EXISTS reference_image_path text,
  ADD COLUMN IF NOT EXISTS acknowledged boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS customer_signature_path text,
  ADD COLUMN IF NOT EXISTS staff_signature_path text,
  ADD COLUMN IF NOT EXISTS sign_date date;

-- Update rpc_add_finalized_item to store optional media/signature/date fields on invoice_items too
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
    delivery_note,
    drawing_path,
    reference_image_name,
    reference_image_path,
    acknowledged,
    customer_signature_path,
    staff_signature_path,
    sign_date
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
    NULLIF(p_item->>'delivery_note', ''),
    NULLIF(p_item->>'drawing_path', ''),
    NULLIF(p_item->>'reference_image_name', ''),
    NULLIF(p_item->>'reference_image_path', ''),
    COALESCE((p_item->>'acknowledged')::boolean, false),
    NULLIF(p_item->>'customer_signature_path', ''),
    NULLIF(p_item->>'staff_signature_path', ''),
    NULLIF(p_item->>'sign_date', '')::date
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
      COALESCE((p_form->>'customised')::boolean, false),
      COALESCE(p_form->>'bed_size', ''),
      COALESCE(p_form->>'length', ''),
      COALESCE(p_form->>'width', ''),
      COALESCE(p_form->>'size_note', ''),
      COALESCE(p_form->>'height_from_floor', ''),
      COALESCE(p_form->>'leg_height', ''),
      COALESCE(p_form->>'leg_type', ''),
      COALESCE(p_form->>'bedhead_mode', ''),
      COALESCE(p_form->>'bedhead_height', ''),
      COALESCE(p_form->>'bedhead_thickness', ''),
      COALESCE(p_form->>'bedhead_design', ''),
      COALESCE(p_form->>'bedhead_swing', ''),
      COALESCE(p_form->>'bedhead_width', ''),
      COALESCE(p_form->>'bedhead_other', ''),
      COALESCE(p_form->>'slat_mode', ''),
      COALESCE(p_form->>'slat_height', ''),
      COALESCE(p_form->>'slat_thickness', ''),
      COALESCE(p_form->>'slat_mattress_space', ''),
      COALESCE(p_form->>'slat_other', ''),
      COALESCE(p_form->>'fabric_body', ''),
      COALESCE(p_form->>'fabric_seat', ''),
      COALESCE(p_form->>'fabric_back_cushion', ''),
      COALESCE(p_form->>'fabric_small_cushion', ''),
      COALESCE(p_form->>'bed_storage', ''),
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
      COALESCE((p_form->>'customised')::boolean, false),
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

-- Update rpc_edit_finalized_item to allow editing other-item drawing/reference/signatures/date
CREATE OR REPLACE FUNCTION public.rpc_edit_finalized_item(
  p_item_id uuid,
  p_patch jsonb,
  p_reason text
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
  v_old public.invoice_items%ROWTYPE;
  v_new public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
  v_war_code text;
  v_diff jsonb := '{}'::jsonb;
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
    RAISE EXCEPTION 'A non-empty reason is required for every edit to a finalized invoice item.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_old FROM public.invoice_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_item_id;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_old.invoice_id FOR UPDATE;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_edit_finalized_item only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot edit items on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  UPDATE public.invoice_items
  SET product_name = CASE WHEN p_patch ? 'product_name' THEN p_patch->>'product_name' ELSE product_name END,
      product_title = CASE WHEN p_patch ? 'product_title' THEN COALESCE(p_patch->>'product_title', '') ELSE product_title END,
      product_type = CASE WHEN p_patch ? 'product_type' THEN p_patch->>'product_type' ELSE product_type END,
      other_category = CASE WHEN p_patch ? 'other_category' THEN p_patch->>'other_category' ELSE other_category END,
      description = CASE WHEN p_patch ? 'description' THEN COALESCE(p_patch->>'description', '') ELSE description END,
      additional_specs = CASE WHEN p_patch ? 'additional_specs' THEN COALESCE(p_patch->>'additional_specs', '') ELSE additional_specs END,
      product_notes = CASE WHEN p_patch ? 'product_notes' THEN COALESCE(p_patch->>'product_notes', '') ELSE product_notes END,
      quantity = CASE WHEN p_patch ? 'quantity' THEN (p_patch->>'quantity')::integer ELSE quantity END,
      unit_price = CASE WHEN p_patch ? 'unit_price' THEN (p_patch->>'unit_price')::numeric(12,2) ELSE unit_price END,
      warranty_months = CASE WHEN p_patch ? 'warranty_months' THEN (p_patch->>'warranty_months')::integer ELSE warranty_months END,
      referred_by_staff_id = CASE WHEN p_patch ? 'referred_by_staff_id' THEN NULLIF(p_patch->>'referred_by_staff_id', '')::uuid ELSE referred_by_staff_id END,
      referred_by_staff_name = CASE WHEN p_patch ? 'referred_by_staff_name' THEN p_patch->>'referred_by_staff_name' ELSE referred_by_staff_name END,
      expected_delivery_date = CASE WHEN p_patch ? 'expected_delivery_date' THEN (p_patch->>'expected_delivery_date')::date ELSE expected_delivery_date END,
      actual_delivery_date = CASE WHEN p_patch ? 'actual_delivery_date' THEN (p_patch->>'actual_delivery_date')::date ELSE actual_delivery_date END,
      delivery_status = CASE WHEN p_patch ? 'delivery_status' THEN p_patch->>'delivery_status' ELSE delivery_status END,
      delivery_note = CASE WHEN p_patch ? 'delivery_note' THEN COALESCE(p_patch->>'delivery_note', '') ELSE delivery_note END,
      drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN NULLIF(p_patch->>'drawing_path', '') ELSE drawing_path END,
      reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN NULLIF(p_patch->>'reference_image_name', '') ELSE reference_image_name END,
      reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN NULLIF(p_patch->>'reference_image_path', '') ELSE reference_image_path END,
      acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN COALESCE((p_patch->>'acknowledged')::boolean, false) ELSE acknowledged END,
      customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN NULLIF(p_patch->>'customer_signature_path', '') ELSE customer_signature_path END,
      staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN NULLIF(p_patch->>'staff_signature_path', '') ELSE staff_signature_path END,
      sign_date = CASE WHEN p_patch ? 'sign_date' THEN NULLIF(p_patch->>'sign_date', '')::date ELSE sign_date END
  WHERE id = p_item_id
  RETURNING * INTO v_new;

  IF v_old.unit_price IS DISTINCT FROM v_new.unit_price THEN
    v_diff := v_diff || jsonb_build_object('unit_price', jsonb_build_object('old', v_old.unit_price, 'new', v_new.unit_price));
  END IF;
  IF v_old.quantity IS DISTINCT FROM v_new.quantity THEN
    v_diff := v_diff || jsonb_build_object('quantity', jsonb_build_object('old', v_old.quantity, 'new', v_new.quantity));
  END IF;
  IF v_old.warranty_months IS DISTINCT FROM v_new.warranty_months THEN
    v_diff := v_diff || jsonb_build_object('warranty_months', jsonb_build_object('old', v_old.warranty_months, 'new', v_new.warranty_months));
  END IF;
  IF v_old.product_name IS DISTINCT FROM v_new.product_name THEN
    v_diff := v_diff || jsonb_build_object('product_name', jsonb_build_object('old', v_old.product_name, 'new', v_new.product_name));
  END IF;
  IF v_old.product_title IS DISTINCT FROM v_new.product_title THEN
    v_diff := v_diff || jsonb_build_object('product_title', jsonb_build_object('old', v_old.product_title, 'new', v_new.product_title));
  END IF;
  IF v_old.product_type IS DISTINCT FROM v_new.product_type THEN
    v_diff := v_diff || jsonb_build_object('product_type', jsonb_build_object('old', v_old.product_type, 'new', v_new.product_type));
  END IF;
  IF v_old.other_category IS DISTINCT FROM v_new.other_category THEN
    v_diff := v_diff || jsonb_build_object('other_category', jsonb_build_object('old', v_old.other_category, 'new', v_new.other_category));
  END IF;
  IF v_old.description IS DISTINCT FROM v_new.description THEN
    v_diff := v_diff || jsonb_build_object('description', jsonb_build_object('old', v_old.description, 'new', v_new.description));
  END IF;
  IF v_old.additional_specs IS DISTINCT FROM v_new.additional_specs THEN
    v_diff := v_diff || jsonb_build_object('additional_specs', jsonb_build_object('old', v_old.additional_specs, 'new', v_new.additional_specs));
  END IF;
  IF v_old.product_notes IS DISTINCT FROM v_new.product_notes THEN
    v_diff := v_diff || jsonb_build_object('product_notes', jsonb_build_object('old', v_old.product_notes, 'new', v_new.product_notes));
  END IF;
  IF v_old.referred_by_staff_id IS DISTINCT FROM v_new.referred_by_staff_id THEN
    v_diff := v_diff || jsonb_build_object('referred_by_staff_id', jsonb_build_object('old', v_old.referred_by_staff_id, 'new', v_new.referred_by_staff_id));
  END IF;
  IF v_old.expected_delivery_date IS DISTINCT FROM v_new.expected_delivery_date THEN
    v_diff := v_diff || jsonb_build_object('expected_delivery_date', jsonb_build_object('old', v_old.expected_delivery_date, 'new', v_new.expected_delivery_date));
  END IF;
  IF v_old.actual_delivery_date IS DISTINCT FROM v_new.actual_delivery_date THEN
    v_diff := v_diff || jsonb_build_object('actual_delivery_date', jsonb_build_object('old', v_old.actual_delivery_date, 'new', v_new.actual_delivery_date));
  END IF;
  IF v_old.delivery_status IS DISTINCT FROM v_new.delivery_status THEN
    v_diff := v_diff || jsonb_build_object('delivery_status', jsonb_build_object('old', v_old.delivery_status, 'new', v_new.delivery_status));
  END IF;
  IF v_old.delivery_note IS DISTINCT FROM v_new.delivery_note THEN
    v_diff := v_diff || jsonb_build_object('delivery_note', jsonb_build_object('old', v_old.delivery_note, 'new', v_new.delivery_note));
  END IF;
  IF v_old.drawing_path IS DISTINCT FROM v_new.drawing_path THEN
    v_diff := v_diff || jsonb_build_object('drawing_path', jsonb_build_object('old', v_old.drawing_path, 'new', v_new.drawing_path));
  END IF;
  IF v_old.reference_image_path IS DISTINCT FROM v_new.reference_image_path THEN
    v_diff := v_diff || jsonb_build_object('reference_image_path', jsonb_build_object('old', v_old.reference_image_path, 'new', v_new.reference_image_path));
  END IF;
  IF v_old.acknowledged IS DISTINCT FROM v_new.acknowledged THEN
    v_diff := v_diff || jsonb_build_object('acknowledged', jsonb_build_object('old', v_old.acknowledged, 'new', v_new.acknowledged));
  END IF;
  IF v_old.customer_signature_path IS DISTINCT FROM v_new.customer_signature_path THEN
    v_diff := v_diff || jsonb_build_object('customer_signature_path', jsonb_build_object('old', v_old.customer_signature_path, 'new', v_new.customer_signature_path));
  END IF;
  IF v_old.staff_signature_path IS DISTINCT FROM v_new.staff_signature_path THEN
    v_diff := v_diff || jsonb_build_object('staff_signature_path', jsonb_build_object('old', v_old.staff_signature_path, 'new', v_new.staff_signature_path));
  END IF;
  IF v_old.sign_date IS DISTINCT FROM v_new.sign_date THEN
    v_diff := v_diff || jsonb_build_object('sign_date', jsonb_build_object('old', v_old.sign_date, 'new', v_new.sign_date));
  END IF;

  IF v_new.warranty_months > 0 THEN
    IF EXISTS (SELECT 1 FROM public.warranties WHERE invoice_item_id = v_new.id) THEN
      UPDATE public.warranties
      SET duration_months = v_new.warranty_months,
          product_name = v_new.product_name,
          product_spec = COALESCE(NULLIF(v_new.additional_specs, ''), v_new.description, ''),
          delivery_date = CASE WHEN v_new.delivery_status = 'Delivered' THEN v_new.actual_delivery_date ELSE NULL END,
          is_active_record = true
      WHERE invoice_item_id = v_new.id;
    ELSE
      v_war_code := public._next_showroom_code(v_inv.showroom_id, 'warranty');
      INSERT INTO public.warranties (
        warranty_code, invoice_id, invoice_item_id, showroom_id, customer_id,
        product_name, product_spec, duration_months, delivery_date, is_active_record
      ) VALUES (
        v_war_code, v_inv.id, v_new.id, v_inv.showroom_id, v_inv.customer_id,
        v_new.product_name, COALESCE(NULLIF(v_new.additional_specs, ''), v_new.description, ''),
        v_new.warranty_months,
        CASE WHEN v_new.delivery_status = 'Delivered' THEN v_new.actual_delivery_date ELSE NULL END,
        true
      );
    END IF;
  ELSE
    UPDATE public.warranties
    SET is_active_record = false
    WHERE invoice_item_id = v_new.id AND is_active_record = true;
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
    v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', 'invoice_item', 'item_id', v_new.id, 'changes', v_diff, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'edited item ' || v_new.product_name || ' on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Invoice Item Edited: ' || v_inv.invoice_no,
    v_actor_name || ' edited ' || v_new.product_name || ' on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_new;
END;
$$;

COMMIT;
