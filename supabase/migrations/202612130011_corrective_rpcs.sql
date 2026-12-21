-- Migration 0011: Corrective SECURITY DEFINER RPCs for audited finalized edits,
-- delivery corrections, payment reversal requests/approvals, and Admin voiding.
-- COMFORT FURNITURE SOLUTION — Corrective Migration (preserves 0001-0008 history)

-- 1. Update _next_showroom_code to support 'reversal' sequence
CREATE OR REPLACE FUNCTION public._next_showroom_code(
  p_showroom_id uuid,
  p_kind text
)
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

  PERFORM 1 FROM public.showroom_sequences WHERE showroom_id = p_showroom_id FOR UPDATE;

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
  ELSIF p_kind = 'reversal' THEN
    UPDATE public.showroom_sequences
    SET next_reversal_seq = next_reversal_seq + 1
    WHERE showroom_id = p_showroom_id
    RETURNING next_reversal_seq - 1 INTO v_seq;
    v_prefix := 'REQ';
  ELSE
    RAISE EXCEPTION 'Unsupported sequence kind: %', p_kind;
  END IF;

  RETURN v_prefix || '-' || v_code || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

-- 2. Update rpc_finalize_invoice: set cfs.in_rpc, deactivate zeroed warranties, notify Admin
CREATE OR REPLACE FUNCTION public.rpc_finalize_invoice(
  p_invoice_id uuid,
  p_revision_note text DEFAULT 'Invoice finalized'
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
  v_item RECORD;
  v_war_code text;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_revision_note, '')), ''), 'Invoice finalized');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot finalize a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  SELECT COUNT(*) INTO v_item_count FROM public.invoice_items WHERE invoice_id = p_invoice_id;
  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Cannot finalize an invoice with zero items.';
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  IF v_inv.status = 'Draft' THEN
    v_inv.invoice_no := public._next_showroom_code(v_inv.showroom_id, 'invoice');
    v_inv.status := 'Finalized';
    v_inv.finalized_at := COALESCE(v_inv.finalized_at, now());

    UPDATE public.invoices
    SET invoice_no = v_inv.invoice_no,
        status = 'Finalized',
        finalized_at = v_inv.finalized_at,
        last_edited_by = v_actor_id,
        last_edited_at = now()
    WHERE id = p_invoice_id
    RETURNING * INTO v_inv;
  END IF;

  FOR v_item IN
    SELECT * FROM public.invoice_items WHERE invoice_id = p_invoice_id ORDER BY sort_order, created_at
  LOOP
    IF v_item.warranty_months > 0 THEN
      IF NOT EXISTS (SELECT 1 FROM public.warranties WHERE invoice_item_id = v_item.id) THEN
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
          v_item.product_name,
          COALESCE(NULLIF(v_item.additional_specs, ''), v_item.description, ''),
          v_item.warranty_months,
          CASE WHEN v_item.delivery_status = 'Delivered' THEN v_item.actual_delivery_date ELSE NULL END,
          true
        );
      ELSE
        UPDATE public.warranties
        SET duration_months = v_item.warranty_months,
            product_name = v_item.product_name,
            product_spec = COALESCE(NULLIF(v_item.additional_specs, ''), v_item.description, ''),
            is_active_record = true
        WHERE invoice_item_id = v_item.id;
      END IF;
    ELSE
      UPDATE public.warranties
      SET is_active_record = false
      WHERE invoice_item_id = v_item.id AND is_active_record = true;
    END IF;
  END LOOP;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name)
  VALUES (v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name);

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'finalized invoice ' || v_inv.invoice_no, v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_finalized',
    'Invoice Finalized: ' || v_inv.invoice_no,
    v_actor_name || ' finalized ' || v_inv.invoice_no || ' (' || v_inv.customer_name_snapshot || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_inv;
END;
$$;

-- 3. Update rpc_record_invoice_payment: require Finalized, block payment when due_amount <= 0, notify Admin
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
  v_vat numeric(12,2);
  v_grand_total numeric(12,2);
  v_paid numeric(12,2);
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

  PERFORM set_config('cfs.in_rpc', '1', true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Payments can only be recorded on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot record payment on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  SELECT COALESCE(SUM(quantity * unit_price), 0)::numeric(12,2)
    INTO v_subtotal
  FROM public.invoice_items
  WHERE invoice_id = p_invoice_id;

  v_vat := ROUND(v_subtotal * (v_inv.vat_rate / 100.0), 2);
  v_grand_total := GREATEST(0, v_subtotal + v_vat + v_inv.delivery_fee - v_inv.discount);

  SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
    INTO v_paid
  FROM public.invoice_payments
  WHERE invoice_id = p_invoice_id;

  v_due_amount := GREATEST(0, v_grand_total - v_paid);
  IF v_due_amount <= 0 THEN
    RAISE EXCEPTION 'No outstanding balance remains on invoice %.', v_inv.invoice_no;
  END IF;
  IF p_amount > v_due_amount THEN
    RAISE EXCEPTION 'Payment amount (BDT %) exceeds remaining due balance (BDT %).', p_amount, v_due_amount;
  END IF;

  v_receipt_no := public._next_showroom_code(v_inv.showroom_id, 'receipt');
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_payments (
    invoice_id, showroom_id, receipt_no, payment_date, amount, method, stage, note,
    recorded_by, recorded_by_name, entry_type
  ) VALUES (
    v_inv.id, v_inv.showroom_id, v_receipt_no, COALESCE(p_payment_date, now()),
    ROUND(p_amount, 2), p_method, p_stage, NULLIF(trim(COALESCE(p_note, '')), ''),
    v_actor_id, v_actor_name, 'payment'
  )
  RETURNING * INTO v_payment;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name)
  VALUES (
    v_inv.id, v_inv.showroom_id,
    'Recorded ' || p_stage || ' payment BDT ' || ROUND(p_amount, 2)::text || ' via ' || p_method || ' (' || v_receipt_no || ')',
    v_actor_id, v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'payment',
    'collected BDT ' || ROUND(p_amount, 2)::text || ' (' || p_stage || ') on ' || v_inv.invoice_no,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'payment_recorded',
    'Payment Collected: ' || v_receipt_no,
    v_actor_name || ' collected BDT ' || ROUND(p_amount, 2)::text || ' on ' || v_inv.invoice_no,
    'payment', v_payment.id, v_actor_id, v_actor_name
  );

  RETURN v_payment;
END;
$$;

-- 4. Payment Reversal Request (Staff/Admin submits request with mandatory reason -> notifies Admin)
CREATE OR REPLACE FUNCTION public.rpc_request_payment_reversal(
  p_target_type text,
  p_payment_id uuid,
  p_reason text
)
RETURNS public.payment_reversal_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_showroom_id uuid;
  v_sr_code text;
  v_req_code text;
  v_amount numeric(12,2);
  v_entry_type text;
  v_req public.payment_reversal_requests%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to request a payment reversal.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  IF p_target_type = 'invoice_payment' THEN
    SELECT showroom_id, amount, entry_type
      INTO v_showroom_id, v_amount, v_entry_type
    FROM public.invoice_payments WHERE id = p_payment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invoice payment % not found.', p_payment_id;
    END IF;
    IF v_entry_type <> 'payment' THEN
      RAISE EXCEPTION 'Cannot reverse a reversal entry.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE reversed_payment_id = p_payment_id) THEN
      RAISE EXCEPTION 'This payment has already been reversed.';
    END IF;
  ELSIF p_target_type = 'service_charge_payment' THEN
    SELECT showroom_id, amount, entry_type
      INTO v_showroom_id, v_amount, v_entry_type
    FROM public.service_charge_payments WHERE id = p_payment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Service charge payment % not found.', p_payment_id;
    END IF;
    IF v_entry_type <> 'payment' THEN
      RAISE EXCEPTION 'Cannot reverse a reversal entry.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.service_charge_payments WHERE reversed_payment_id = p_payment_id) THEN
      RAISE EXCEPTION 'This service charge payment has already been reversed.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid target_type: %', p_target_type;
  END IF;

  IF NOT public.is_admin() AND v_showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom payment.';
  END IF;

  v_req_code := public._next_showroom_code(v_showroom_id, 'reversal');
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_showroom_id;

  INSERT INTO public.payment_reversal_requests (
    request_code, target_type,
    invoice_payment_id, service_charge_payment_id,
    showroom_id, requested_by, requested_by_name, reason
  ) VALUES (
    v_req_code, p_target_type,
    CASE WHEN p_target_type = 'invoice_payment' THEN p_payment_id ELSE NULL END,
    CASE WHEN p_target_type = 'service_charge_payment' THEN p_payment_id ELSE NULL END,
    v_showroom_id, v_actor_id, v_actor_name, v_reason
  )
  RETURNING * INTO v_req;

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_showroom_id, v_sr_code, 'payment_reversal_requested',
    'Reversal Requested: ' || v_req_code,
    v_actor_name || ' requested reversal of BDT ' || v_amount::text || ' (' || v_reason || ')',
    'reversal_request', v_req.id, v_actor_id, v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message
  ) VALUES (
    v_actor_id, v_actor_name, v_showroom_id, v_sr_code, 'payment',
    'submitted payment reversal request ' || v_req_code || ' (' || v_reason || ')'
  );

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_request_payment_reversal(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_request_payment_reversal(text, uuid, text) TO authenticated;

-- 5. Admin-only Payment Reversal Approval & Execution
CREATE OR REPLACE FUNCTION public.rpc_review_payment_reversal(
  p_request_id uuid,
  p_decision text,
  p_review_note text DEFAULT NULL
)
RETURNS public.payment_reversal_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_req public.payment_reversal_requests%ROWTYPE;
  v_sr_code text;
  v_orig_inv_pay public.invoice_payments%ROWTYPE;
  v_orig_sc_pay public.service_charge_payments%ROWTYPE;
  v_rev_receipt text;
  v_rev_id uuid;
  v_inv_no text;
  v_complaint_id uuid;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only Admin can approve or reject payment reversals.';
  END IF;
  IF p_decision NOT IN ('Approved', 'Rejected') THEN
    RAISE EXCEPTION 'Decision must be Approved or Rejected.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_req
  FROM public.payment_reversal_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reversal request % not found.', p_request_id;
  END IF;
  IF v_req.status <> 'Pending' THEN
    RAISE EXCEPTION 'Reversal request % is already %.', v_req.request_code, v_req.status;
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_req.showroom_id;

  IF p_decision = 'Approved' THEN
    IF v_req.target_type = 'invoice_payment' THEN
      SELECT * INTO v_orig_inv_pay
      FROM public.invoice_payments WHERE id = v_req.invoice_payment_id FOR UPDATE;

      IF EXISTS (SELECT 1 FROM public.invoice_payments WHERE reversed_payment_id = v_orig_inv_pay.id) THEN
        RAISE EXCEPTION 'Payment % has already been reversed.', v_orig_inv_pay.receipt_no;
      END IF;

      SELECT invoice_no INTO v_inv_no FROM public.invoices WHERE id = v_orig_inv_pay.invoice_id FOR UPDATE;
      v_rev_receipt := public._next_showroom_code(v_req.showroom_id, 'receipt');

      INSERT INTO public.invoice_payments (
        invoice_id, showroom_id, receipt_no, payment_date, amount, method, stage, note,
        recorded_by, recorded_by_name, entry_type, reversed_payment_id, reversal_reason
      ) VALUES (
        v_orig_inv_pay.invoice_id,
        v_orig_inv_pay.showroom_id,
        v_rev_receipt,
        now(),
        -ABS(v_orig_inv_pay.amount),
        v_orig_inv_pay.method,
        v_orig_inv_pay.stage,
        'Reversal of ' || v_orig_inv_pay.receipt_no || ' (' || v_req.request_code || ')',
        v_actor_id,
        v_actor_name,
        'reversal',
        v_orig_inv_pay.id,
        v_req.reason
      )
      RETURNING id INTO v_rev_id;

      INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
      VALUES (
        v_orig_inv_pay.invoice_id,
        v_orig_inv_pay.showroom_id,
        'Approved payment reversal ' || v_req.request_code || ': ' || v_req.reason,
        v_actor_id,
        v_actor_name,
        jsonb_build_object(
          'action', 'payment_reversal',
          'reversed_receipt_no', v_orig_inv_pay.receipt_no,
          'reversal_receipt_no', v_rev_receipt,
          'amount', -ABS(v_orig_inv_pay.amount),
          'reason', v_req.reason
        )
      );

      INSERT INTO public.activity_logs (
        actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
      ) VALUES (
        v_actor_id, v_actor_name, v_req.showroom_id, v_sr_code, 'payment',
        'approved reversal ' || v_rev_receipt || ' for ' || v_orig_inv_pay.receipt_no || ' on ' || v_inv_no,
        v_orig_inv_pay.invoice_id, v_inv_no
      );
    ELSE
      SELECT * INTO v_orig_sc_pay
      FROM public.service_charge_payments WHERE id = v_req.service_charge_payment_id FOR UPDATE;

      IF EXISTS (SELECT 1 FROM public.service_charge_payments WHERE reversed_payment_id = v_orig_sc_pay.id) THEN
        RAISE EXCEPTION 'Service charge payment has already been reversed.';
      END IF;

      SELECT complaint_id INTO v_complaint_id FROM public.service_charges WHERE id = v_orig_sc_pay.service_charge_id FOR UPDATE;

      INSERT INTO public.service_charge_payments (
        service_charge_id, showroom_id, amount, payment_date, method, note,
        recorded_by, recorded_by_name, entry_type, reversed_payment_id, reversal_reason
      ) VALUES (
        v_orig_sc_pay.service_charge_id,
        v_orig_sc_pay.showroom_id,
        -ABS(v_orig_sc_pay.amount),
        CURRENT_DATE,
        v_orig_sc_pay.method,
        'Reversal (' || v_req.request_code || '): ' || v_req.reason,
        v_actor_id,
        v_actor_name,
        'reversal',
        v_orig_sc_pay.id,
        v_req.reason
      )
      RETURNING id INTO v_rev_id;

      INSERT INTO public.warranty_complaint_logs (complaint_id, showroom_id, actor_id, actor_label, action)
      VALUES (
        v_complaint_id, v_req.showroom_id, v_actor_id, v_actor_name,
        'Approved service charge payment reversal (' || v_req.request_code || '): -BDT ' || ABS(v_orig_sc_pay.amount)::text
      );

      INSERT INTO public.activity_logs (
        actor_id, actor_name, showroom_id, showroom_code, event_type, message
      ) VALUES (
        v_actor_id, v_actor_name, v_req.showroom_id, v_sr_code, 'payment',
        'approved service charge reversal ' || v_req.request_code
      );
    END IF;
  END IF;

  UPDATE public.payment_reversal_requests
  SET status = p_decision,
      reviewed_by = v_actor_id,
      reviewed_by_name = v_actor_name,
      reviewed_at = now(),
      review_note = NULLIF(trim(COALESCE(p_review_note, '')), ''),
      resulting_reversal_id = v_rev_id
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_req.showroom_id, v_sr_code, 'payment_reversed',
    'Reversal ' || p_decision || ': ' || v_req.request_code,
    v_actor_name || ' ' || lower(p_decision) || ' reversal request ' || v_req.request_code,
    'reversal_request', v_req.id, v_actor_id, v_actor_name
  );

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_review_payment_reversal(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_review_payment_reversal(uuid, text, text) TO authenticated;

-- 6. Admin-only Void Finalized Invoice
CREATE OR REPLACE FUNCTION public.rpc_void_invoice(
  p_invoice_id uuid,
  p_reason text
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only Admin can void an invoice.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to void an invoice.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Invoice % is already voided.', v_inv.invoice_no;
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  UPDATE public.invoices
  SET voided = true,
      voided_at = now(),
      voided_by = v_actor_id,
      void_reason = v_reason,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_inv;

  UPDATE public.warranties
  SET is_active_record = false
  WHERE invoice_id = p_invoice_id AND is_active_record = true;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id, 'VOIDED: ' || v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('action', 'void_invoice', 'old_voided', false, 'new_voided', true, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'voided invoice ' || v_inv.invoice_no || ' (' || v_reason || ')', v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_voided',
    'Invoice Voided: ' || v_inv.invoice_no,
    v_actor_name || ' voided ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_inv;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_void_invoice(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_void_invoice(uuid, text) TO authenticated;

-- 7. Audited Finalized Invoice Header Edit (Staff in own showroom or Admin; mandatory reason)
CREATE OR REPLACE FUNCTION public.rpc_edit_finalized_invoice(
  p_invoice_id uuid,
  p_patch jsonb,
  p_reason text
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_old public.invoices%ROWTYPE;
  v_new public.invoices%ROWTYPE;
  v_sr_code text;
  v_diff jsonb := '{}'::jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required for every edit to a finalized invoice.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_old FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_old.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_edit_finalized_invoice only on finalized invoices.';
  END IF;
  IF v_old.voided THEN
    RAISE EXCEPTION 'Cannot edit a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_old.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  UPDATE public.invoices
  SET expected_delivery_date = CASE WHEN p_patch ? 'expected_delivery_date' THEN (p_patch->>'expected_delivery_date')::date ELSE expected_delivery_date END,
      delivery_time = CASE WHEN p_patch ? 'delivery_time' THEN COALESCE(p_patch->>'delivery_time', '') ELSE delivery_time END,
      delivery_notes = CASE WHEN p_patch ? 'delivery_notes' THEN COALESCE(p_patch->>'delivery_notes', '') ELSE delivery_notes END,
      delivery_fee = CASE WHEN p_patch ? 'delivery_fee' THEN (p_patch->>'delivery_fee')::numeric(12,2) ELSE delivery_fee END,
      vat_rate = CASE WHEN p_patch ? 'vat_rate' THEN (p_patch->>'vat_rate')::numeric(5,2) ELSE vat_rate END,
      discount = CASE WHEN p_patch ? 'discount' THEN (p_patch->>'discount')::numeric(12,2) ELSE discount END,
      payment_notes = CASE WHEN p_patch ? 'payment_notes' THEN COALESCE(p_patch->>'payment_notes', '') ELSE payment_notes END,
      customer_name_snapshot = CASE WHEN p_patch ? 'customer_name_snapshot' THEN p_patch->>'customer_name_snapshot' ELSE customer_name_snapshot END,
      customer_phone_snapshot = CASE WHEN p_patch ? 'customer_phone_snapshot' THEN p_patch->>'customer_phone_snapshot' ELSE customer_phone_snapshot END,
      customer_address_snapshot = CASE WHEN p_patch ? 'customer_address_snapshot' THEN COALESCE(p_patch->>'customer_address_snapshot', '') ELSE customer_address_snapshot END,
      customer_email_snapshot = CASE WHEN p_patch ? 'customer_email_snapshot' THEN p_patch->>'customer_email_snapshot' ELSE customer_email_snapshot END,
      additional_details = CASE WHEN p_patch ? 'additional_details' THEN COALESCE(p_patch->'additional_details', '{}'::jsonb) ELSE additional_details END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_new;

  IF v_old.discount IS DISTINCT FROM v_new.discount THEN
    v_diff := v_diff || jsonb_build_object('discount', jsonb_build_object('old', v_old.discount, 'new', v_new.discount));
  END IF;
  IF v_old.delivery_fee IS DISTINCT FROM v_new.delivery_fee THEN
    v_diff := v_diff || jsonb_build_object('delivery_fee', jsonb_build_object('old', v_old.delivery_fee, 'new', v_new.delivery_fee));
  END IF;
  IF v_old.vat_rate IS DISTINCT FROM v_new.vat_rate THEN
    v_diff := v_diff || jsonb_build_object('vat_rate', jsonb_build_object('old', v_old.vat_rate, 'new', v_new.vat_rate));
  END IF;
  IF v_old.expected_delivery_date IS DISTINCT FROM v_new.expected_delivery_date THEN
    v_diff := v_diff || jsonb_build_object('expected_delivery_date', jsonb_build_object('old', v_old.expected_delivery_date, 'new', v_new.expected_delivery_date));
  END IF;
  IF v_old.delivery_notes IS DISTINCT FROM v_new.delivery_notes THEN
    v_diff := v_diff || jsonb_build_object('delivery_notes', jsonb_build_object('old', v_old.delivery_notes, 'new', v_new.delivery_notes));
  END IF;
  IF v_old.payment_notes IS DISTINCT FROM v_new.payment_notes THEN
    v_diff := v_diff || jsonb_build_object('payment_notes', jsonb_build_object('old', v_old.payment_notes, 'new', v_new.payment_notes));
  END IF;
  IF v_old.additional_details IS DISTINCT FROM v_new.additional_details THEN
    v_diff := v_diff || jsonb_build_object('additional_details', jsonb_build_object('old', v_old.additional_details, 'new', v_new.additional_details));
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_new.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_new.id, v_new.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', 'invoice', 'changes', v_diff, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_new.showroom_id, v_sr_code, 'invoice',
    'edited finalized invoice ' || v_new.invoice_no || ' (' || v_reason || ')', v_new.id, v_new.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_new.showroom_id, v_sr_code, 'invoice_edited',
    'Invoice Edited: ' || v_new.invoice_no,
    v_actor_name || ' edited ' || v_new.invoice_no || ' (' || v_reason || ')',
    'invoice', v_new.id, v_actor_id, v_actor_name
  );

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_edit_finalized_invoice(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_edit_finalized_invoice(uuid, jsonb, text) TO authenticated;

-- 8. Audited Finalized Invoice Item Edit (Staff in own showroom or Admin; syncs warranties)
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
      delivery_note = CASE WHEN p_patch ? 'delivery_note' THEN COALESCE(p_patch->>'delivery_note', '') ELSE delivery_note END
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
  IF v_old.description IS DISTINCT FROM v_new.description THEN
    v_diff := v_diff || jsonb_build_object('description', jsonb_build_object('old', v_old.description, 'new', v_new.description));
  END IF;
  IF v_old.additional_specs IS DISTINCT FROM v_new.additional_specs THEN
    v_diff := v_diff || jsonb_build_object('additional_specs', jsonb_build_object('old', v_old.additional_specs, 'new', v_new.additional_specs));
  END IF;
  IF v_old.actual_delivery_date IS DISTINCT FROM v_new.actual_delivery_date THEN
    v_diff := v_diff || jsonb_build_object('actual_delivery_date', jsonb_build_object('old', v_old.actual_delivery_date, 'new', v_new.actual_delivery_date));
  END IF;
  IF v_old.delivery_status IS DISTINCT FROM v_new.delivery_status THEN
    v_diff := v_diff || jsonb_build_object('delivery_status', jsonb_build_object('old', v_old.delivery_status, 'new', v_new.delivery_status));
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

REVOKE ALL ON FUNCTION public.rpc_edit_finalized_item(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_edit_finalized_item(uuid, jsonb, text) TO authenticated;

-- 9. Update rpc_update_item_delivery: allow staff delivery date corrections with mandatory reason on Finalized invoices,
--    fix Pending vs Scheduled invoice rollup, and notify Admin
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

  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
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

-- 10. Bulk Invoice-level Delivery Update RPC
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
  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
  END IF;

  v_old_status := v_inv.delivery_status;
  v_old_delivery_date := v_inv.actual_delivery_date;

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

REVOKE ALL ON FUNCTION public.rpc_update_invoice_delivery(uuid, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_update_invoice_delivery(uuid, date, text, text) TO authenticated;

-- 11. Audited Finalized Bed / Sofa Order Form Edit (Staff in own showroom or Admin)
CREATE OR REPLACE FUNCTION public.rpc_edit_finalized_order_form(
  p_item_id uuid,
  p_form_kind text,
  p_patch jsonb,
  p_reason text
)
RETURNS jsonb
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
  v_old_json jsonb;
  v_new_json jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to edit order form specifications on a finalized invoice.';
  END IF;
  IF p_form_kind NOT IN ('bed', 'sofa') THEN
    RAISE EXCEPTION 'Invalid form kind: %', p_form_kind;
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_item FROM public.invoice_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_item_id;
  END IF;
  IF v_item.item_kind <> p_form_kind THEN
    RAISE EXCEPTION 'Order form kind (%) does not match item_kind (%).', p_form_kind, v_item.item_kind;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_item.invoice_id FOR UPDATE;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_edit_finalized_order_form only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot edit order forms on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  IF p_form_kind = 'bed' THEN
    SELECT to_jsonb(b) INTO v_old_json FROM public.bed_order_forms b WHERE b.invoice_item_id = p_item_id FOR UPDATE;
    IF v_old_json IS NULL THEN
      RAISE EXCEPTION 'Bed order form for item % not found.', p_item_id;
    END IF;

    UPDATE public.bed_order_forms
    SET form_status = COALESCE(p_patch->>'form_status', form_status),
        ready_stock = CASE WHEN p_patch ? 'ready_stock' THEN (p_patch->>'ready_stock')::boolean ELSE ready_stock END,
        customised = CASE WHEN p_patch ? 'customised' THEN (p_patch->>'customised')::boolean ELSE customised END,
        bed_size = COALESCE(p_patch->>'bed_size', bed_size),
        length = COALESCE(p_patch->>'length', length),
        width = COALESCE(p_patch->>'width', width),
        size_note = COALESCE(p_patch->>'size_note', size_note),
        height_from_floor = COALESCE(p_patch->>'height_from_floor', height_from_floor),
        leg_height = COALESCE(p_patch->>'leg_height', leg_height),
        leg_type = COALESCE(p_patch->>'leg_type', leg_type),
        fabric_body = COALESCE(p_patch->>'fabric_body', fabric_body),
        fabric_seat = COALESCE(p_patch->>'fabric_seat', fabric_seat),
        bed_storage = COALESCE(p_patch->>'bed_storage', bed_storage),
        storage_location_note = COALESCE(p_patch->>'storage_location_note', storage_location_note)
    WHERE invoice_item_id = p_item_id;

    SELECT to_jsonb(b) INTO v_new_json FROM public.bed_order_forms b WHERE b.invoice_item_id = p_item_id;
  ELSE
    SELECT to_jsonb(s) INTO v_old_json FROM public.sofa_order_forms s WHERE s.invoice_item_id = p_item_id FOR UPDATE;
    IF v_old_json IS NULL THEN
      RAISE EXCEPTION 'Sofa order form for item % not found.', p_item_id;
    END IF;

    UPDATE public.sofa_order_forms
    SET form_status = COALESCE(p_patch->>'form_status', form_status),
        ready_stock = CASE WHEN p_patch ? 'ready_stock' THEN (p_patch->>'ready_stock')::boolean ELSE ready_stock END,
        customised = CASE WHEN p_patch ? 'customised' THEN (p_patch->>'customised')::boolean ELSE customised END,
        seating_config = COALESCE(p_patch->>'seating_config', seating_config),
        sofa_types = COALESCE(p_patch->'sofa_types', sofa_types),
        sofa_details = COALESCE(p_patch->'sofa_details', sofa_details),
        divan_spec = COALESCE(p_patch->'divan_spec', divan_spec),
        seater_rows = COALESCE(p_patch->'seater_rows', seater_rows),
        seat_height = COALESCE(p_patch->>'seat_height', seat_height),
        frame_spec = COALESCE(p_patch->'frame_spec', frame_spec),
        leg_spec = COALESCE(p_patch->'leg_spec', leg_spec),
        foam_spec = COALESCE(p_patch->'foam_spec', foam_spec),
        cushion_spec = COALESCE(p_patch->'cushion_spec', cushion_spec),
        fabric_body = COALESCE(p_patch->>'fabric_body', fabric_body),
        fabric_seat = COALESCE(p_patch->>'fabric_seat', fabric_seat),
        fabric_back_pillow = COALESCE(p_patch->>'fabric_back_pillow', fabric_back_pillow),
        fabric_cushion = COALESCE(p_patch->>'fabric_cushion', fabric_cushion),
        extra_note = COALESCE(p_patch->>'extra_note', extra_note)
    WHERE invoice_item_id = p_item_id;

    SELECT to_jsonb(s) INTO v_new_json FROM public.sofa_order_forms s WHERE s.invoice_item_id = p_item_id;
  END IF;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', p_form_kind || '_order_form', 'item_id', p_item_id, 'old', v_old_json, 'new', v_new_json, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'form',
    'edited ' || p_form_kind || ' order form on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Order Form Edited: ' || v_inv.invoice_no,
    v_actor_name || ' edited ' || p_form_kind || ' form on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name
  );

  RETURN v_new_json;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_edit_finalized_order_form(uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_edit_finalized_order_form(uuid, text, jsonb, text) TO authenticated;
