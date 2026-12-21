-- Migration 0007: Concurrency-Safe Numbering, Payment, Delivery, and Auth RPCs
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- 1. Narrow login identifier lookup (returns only login_email for Active accounts)
CREATE OR REPLACE FUNCTION public.rpc_resolve_staff_login_email(p_identifier text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT login_email
  FROM public.staff_profiles
  WHERE status = 'Active'
    AND (
      login_email = lower(trim(p_identifier))
      OR username = lower(trim(p_identifier))
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.rpc_resolve_staff_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_staff_login_email(text) TO authenticated;

-- 2. Internal atomic sequence allocator (locks showroom_sequences row FOR UPDATE)
CREATE OR REPLACE FUNCTION public._next_showroom_code(p_showroom_id uuid, p_kind text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_seq integer;
  v_prefix text;
BEGIN
  SELECT s.code INTO v_code
  FROM public.showrooms s
  WHERE s.id = p_showroom_id;

  IF v_code IS NULL THEN
    RAISE EXCEPTION 'Showroom % not found.', p_showroom_id;
  END IF;

  INSERT INTO public.showroom_sequences (showroom_id)
  VALUES (p_showroom_id)
  ON CONFLICT (showroom_id) DO NOTHING;

  IF p_kind = 'invoice' THEN
    UPDATE public.showroom_sequences
    SET next_invoice_seq = next_invoice_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_invoice_seq - 1 INTO v_seq;
    v_prefix := 'CFS';
  ELSIF p_kind = 'receipt' THEN
    UPDATE public.showroom_sequences
    SET next_receipt_seq = next_receipt_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_receipt_seq - 1 INTO v_seq;
    v_prefix := 'RCP';
  ELSIF p_kind = 'warranty' THEN
    UPDATE public.showroom_sequences
    SET next_warranty_seq = next_warranty_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_warranty_seq - 1 INTO v_seq;
    v_prefix := 'WRN';
  ELSIF p_kind = 'complaint' THEN
    UPDATE public.showroom_sequences
    SET next_complaint_seq = next_complaint_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_complaint_seq - 1 INTO v_seq;
    v_prefix := 'CLM';
  ELSIF p_kind = 'service' THEN
    UPDATE public.showroom_sequences
    SET next_service_seq = next_service_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_service_seq - 1 INTO v_seq;
    v_prefix := 'SVC';
  ELSE
    RAISE EXCEPTION 'Unknown sequence kind: %', p_kind;
  END IF;

  RETURN v_prefix || '-' || v_code || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._next_showroom_code(uuid, text) FROM PUBLIC;

-- 3. Finalize invoice atomically (allocates sequential CFS-<CODE>-NNNNNN and registers warranties)
CREATE OR REPLACE FUNCTION public.rpc_finalize_invoice(
  p_invoice_id uuid,
  p_revision_note text DEFAULT NULL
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
  v_item_count integer;
  v_item record;
  v_war_code text;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT full_name INTO v_actor_name
  FROM public.staff_profiles
  WHERE id = v_actor_id;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Voided invoices cannot be finalized.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  SELECT COUNT(*) INTO v_item_count
  FROM public.invoice_items
  WHERE invoice_id = p_invoice_id;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Add at least one product item before finalizing the invoice.';
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  IF v_inv.status = 'Draft' THEN
    IF v_inv.invoice_no LIKE 'DRAFT-%' THEN
      v_inv.invoice_no := public._next_showroom_code(v_inv.showroom_id, 'invoice');
    END IF;

    UPDATE public.invoices
    SET
      invoice_no = v_inv.invoice_no,
      status = 'Finalized',
      finalized_at = now(),
      last_edited_by = v_actor_id,
      last_edited_at = now(),
      delivery_status = CASE
        WHEN actual_delivery_date IS NOT NULL THEN 'Delivered'
        WHEN delivery_status = 'Pending' THEN 'Scheduled'
        ELSE delivery_status
      END
    WHERE id = p_invoice_id
    RETURNING * INTO v_inv;
  END IF;

  -- Register or sync per-product warranty entitlements
  FOR v_item IN
    SELECT * FROM public.invoice_items WHERE invoice_id = p_invoice_id ORDER BY sort_order, created_at
  LOOP
    IF v_item.warranty_months > 0 THEN
      IF NOT EXISTS (SELECT 1 FROM public.warranties WHERE invoice_item_id = v_item.id) THEN
        v_war_code := public._next_showroom_code(v_inv.showroom_id, 'warranty');
        INSERT INTO public.warranties (
          warranty_code, invoice_id, invoice_item_id, showroom_id, customer_id,
          product_name, product_spec, duration_months, delivery_date
        ) VALUES (
          v_war_code,
          v_inv.id,
          v_item.id,
          v_inv.showroom_id,
          v_inv.customer_id,
          COALESCE(NULLIF(trim(v_item.product_title), ''), v_item.product_name),
          COALESCE(NULLIF(trim(v_item.description), ''), v_item.product_type),
          v_item.warranty_months,
          CASE WHEN v_item.delivery_status = 'Delivered' THEN v_item.actual_delivery_date ELSE NULL END
        );
      ELSE
        UPDATE public.warranties
        SET duration_months = v_item.warranty_months
        WHERE invoice_item_id = v_item.id
          AND duration_months IS DISTINCT FROM v_item.warranty_months;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name)
  VALUES (
    v_inv.id,
    v_inv.showroom_id,
    COALESCE(NULLIF(trim(p_revision_note), ''), 'Finalized invoice & locked sequential ID'),
    v_actor_id,
    v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    v_actor_name,
    v_inv.showroom_id,
    v_sr_code,
    'invoice',
    'finalized invoice ' || v_inv.invoice_no || ' for ' || v_inv.customer_name_snapshot,
    v_inv.id,
    v_inv.invoice_no
  );

  RETURN v_inv;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_finalize_invoice(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_invoice(uuid, text) TO authenticated;

-- 4. Atomic Invoice Payment Recording (prevents overpayment & allocates sequential RCP-)
CREATE OR REPLACE FUNCTION public.rpc_record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method text,
  p_stage text DEFAULT NULL,
  p_payment_date timestamptz DEFAULT now(),
  p_note text DEFAULT ''
)
RETURNS public.invoice_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_subtotal numeric(12,2);
  v_grand_total numeric(12,2);
  v_paid_amount numeric(12,2);
  v_due_amount numeric(12,2);
  v_receipt_no text;
  v_payment public.invoice_payments%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot record payments on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied: you can only record payments for your assigned showroom.';
  END IF;

  SELECT COALESCE(SUM(quantity * unit_price), 0)::numeric(12,2)
    INTO v_subtotal
  FROM public.invoice_items
  WHERE invoice_id = p_invoice_id;

  v_grand_total := GREATEST(
    0,
    v_subtotal + v_inv.delivery_fee + ROUND(v_subtotal * (v_inv.vat_rate / 100.0), 2) - v_inv.discount
  );

  SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
    INTO v_paid_amount
  FROM public.invoice_payments
  WHERE invoice_id = p_invoice_id;

  v_due_amount := GREATEST(0, v_grand_total - v_paid_amount);

  IF v_grand_total > 0 AND p_amount > v_due_amount THEN
    RAISE EXCEPTION 'Payment (BDT %) exceeds remaining due balance (BDT %).', p_amount, v_due_amount;
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;
  v_receipt_no := public._next_showroom_code(v_inv.showroom_id, 'receipt');

  INSERT INTO public.invoice_payments (
    invoice_id, showroom_id, receipt_no, payment_date, amount, method, stage, note, recorded_by, recorded_by_name
  ) VALUES (
    v_inv.id,
    v_inv.showroom_id,
    v_receipt_no,
    COALESCE(p_payment_date, now()),
    ROUND(p_amount, 2),
    p_method,
    p_stage,
    COALESCE(p_note, ''),
    v_actor_id,
    v_actor_name
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name)
  VALUES (
    v_inv.id,
    v_inv.showroom_id,
    'Recorded ' || COALESCE(p_stage, 'Payment') || ' of BDT ' || ROUND(p_amount, 2)::text || ' (' || p_method || ') · ' || v_receipt_no,
    v_actor_id,
    v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    v_actor_name,
    v_inv.showroom_id,
    v_sr_code,
    'payment',
    'recorded ' || COALESCE(p_stage, 'payment') || ' of BDT ' || ROUND(p_amount, 2)::text || ' on ' || v_inv.invoice_no,
    v_inv.id,
    v_inv.invoice_no
  );

  RETURN v_payment;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_invoice_payment(uuid, numeric, text, text, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_invoice_payment(uuid, numeric, text, text, timestamptz, text) TO authenticated;

-- 5. Product-Level Delivery Confirmation (activates warranty on actual delivery date)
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
  v_next_inv_status text;
  v_was_delivered boolean;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Delivered', 'Overdue') THEN
    RAISE EXCEPTION 'Invalid delivery status: %', p_status;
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
    RAISE EXCEPTION 'Permission denied for this showroom.';
  END IF;

  v_was_delivered := (v_item.delivery_status = 'Delivered' AND v_item.actual_delivery_date IS NOT NULL);
  IF v_was_delivered AND NOT public.is_admin() AND (
    p_status <> 'Delivered' OR p_delivery_date IS DISTINCT FROM v_item.actual_delivery_date
  ) THEN
    RAISE EXCEPTION 'Only Central Admin can correct a previously recorded product delivery date.';
  END IF;

  UPDATE public.invoice_items
  SET
    delivery_status = p_status,
    actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
    delivery_note = COALESCE(p_delivery_note, delivery_note)
  WHERE id = p_invoice_item_id
  RETURNING * INTO v_item;

  SELECT
    BOOL_AND(delivery_status = 'Delivered'),
    BOOL_OR(delivery_status = 'Overdue')
  INTO v_all_delivered, v_any_overdue
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  v_next_inv_status := CASE
    WHEN v_all_delivered THEN 'Delivered'
    WHEN v_any_overdue THEN 'Overdue'
    ELSE 'Scheduled'
  END;

  UPDATE public.invoices
  SET
    delivery_status = v_next_inv_status,
    actual_delivery_date = CASE WHEN v_all_delivered THEN p_delivery_date ELSE NULL END,
    last_edited_by = v_actor_id,
    last_edited_at = now()
  WHERE id = v_inv.id;

  UPDATE public.warranties
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE invoice_item_id = p_invoice_item_id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name)
  VALUES (
    v_inv.id,
    v_inv.showroom_id,
    v_item.product_name || ' marked ' || p_status || COALESCE(' (' || p_delivery_date::text || ')', ''),
    v_actor_id,
    v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    v_actor_name,
    v_inv.showroom_id,
    v_sr_code,
    CASE WHEN v_was_delivered THEN 'admin' ELSE 'invoice' END,
    v_item.product_name || ' delivery updated to ' || p_status || ' on ' || v_inv.invoice_no,
    v_inv.id,
    v_inv.invoice_no
  );

  RETURN v_item;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_item_delivery(uuid, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_update_item_delivery(uuid, date, text, text) TO authenticated;

-- 6. Atomic Service Charge Payment Recording (separate from furniture invoices)
CREATE OR REPLACE FUNCTION public.rpc_record_service_charge_payment(
  p_service_charge_id uuid,
  p_amount numeric,
  p_method text,
  p_payment_date date DEFAULT CURRENT_DATE,
  p_note text DEFAULT NULL
)
RETURNS public.service_charge_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sc public.service_charges%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_paid numeric(12,2);
  v_remaining numeric(12,2);
  v_spay public.service_charge_payments%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Service payment amount must be greater than zero.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_sc
  FROM public.service_charges
  WHERE id = p_service_charge_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Service charge % not found.', p_service_charge_id;
  END IF;
  IF NOT public.is_admin() AND v_sc.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom service charge.';
  END IF;

  SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
    INTO v_paid
  FROM public.service_charge_payments
  WHERE service_charge_id = p_service_charge_id;

  v_remaining := GREATEST(0, v_sc.charge_amount - v_paid);
  IF p_amount > v_remaining THEN
    RAISE EXCEPTION 'Service payment (BDT %) exceeds remaining balance (BDT %).', p_amount, v_remaining;
  END IF;

  INSERT INTO public.service_charge_payments (
    service_charge_id, showroom_id, amount, payment_date, method, note, recorded_by, recorded_by_name
  ) VALUES (
    v_sc.id,
    v_sc.showroom_id,
    ROUND(p_amount, 2),
    COALESCE(p_payment_date, CURRENT_DATE),
    p_method,
    NULLIF(trim(COALESCE(p_note, '')), ''),
    v_actor_id,
    v_actor_name
  )
  RETURNING * INTO v_spay;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_sc.showroom_id;

  INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
  VALUES (
    v_sc.complaint_id,
    v_sc.showroom_id,
    v_actor_id,
    v_actor_name,
    'Recorded service charge payment BDT ' || ROUND(p_amount, 2)::text || ' (' || p_method || ')'
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id
  ) VALUES (
    v_actor_id,
    v_actor_name,
    v_sc.showroom_id,
    v_sr_code,
    'payment',
    'collected service charge payment BDT ' || ROUND(p_amount, 2)::text || ' on ' || v_sc.service_code,
    v_sc.invoice_id
  );

  RETURN v_spay;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_service_charge_payment(uuid, numeric, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_service_charge_payment(uuid, numeric, text, date, text) TO authenticated;
