-- Migration 0012: Exact Master v1.0 Terms & Conditions, immutable authenticated created_by trigger,
-- complete finalized edit RPC diffs/rollups/form fields, and multiple partial payment reversals.
-- COMFORT FURNITURE SOLUTION — Corrective Migration (preserves 0001-0011 history)

-- 1. Replace placeholder company_settings with exact approved Master v1.0 Terms & Conditions
INSERT INTO public.company_settings (
  id, company_name, tagline, default_vat_rate, head_office_phone, head_office_email,
  terms_version, terms_body, warranty_note
) VALUES (
  1,
  'COMFORT FURNITURE SOLUTION',
  'Sales & Order System',
  7.50,
  '+880 2-9884512',
  'orders@comfortfurniture.com.bd',
  'Master v1.0',
  '{
    "title": "Terms & Conditions",
    "intro": [
      "Thanks for purchasing our products.",
      "In the event of change of mind or order cancellation, you are eligible for a full reimbursement within 24 hours of your purchase.",
      "After the 24-hours cooling off period manufacturing will commence and you will no longer be eligible to receive a refund."
    ],
    "additional_information": {
      "heading": "Additional Information",
      "sections": [
        {
          "title": "I. Cooling off period does not apply on urgent orders:",
          "body": "Please note that no refunds will be issued for transactions involving expedited or time-sensitive services as the resources and efforts required for immediate processing are allocated immediately. The following policy applies for urgent orders placed:",
          "numbered_items": [
            "If you wish to cancel the purchase after an urgent order is placed, the deposit is considered non-refundable.",
            "CFS will not cover the cost of material replacement for change of mind. We may accommodate change at an additional cost depending on the material to be replaced."
          ]
        },
        {
          "title": "II. Display items/floor stock/Spot Purchase",
          "body": "All sales of floor stock items are final. Full payment is required on purchase. We do not offer refunds, returns, or exchanges for floor stock purchases. Customers are encouraged to thoroughly inspect the product before purchase."
        }
      ]
    },
    "showroom_visit_note": "We encourage our customers to visit our showrooms to see our products before finalising a purchase.",
    "warranty_disclaimer": {
      "heading": "Warranty Disclaimer",
      "paragraphs": [
        "The limited warranty applies to physical goods purchased from Comfort Furniture Solution.",
        "The limited warranty covers defects in material or workmanship of frame and foam under normal use during the warranty period.",
        "During the warranty period, Comfort Furniture Solution will repair or replace the above defect using new or refurbished parts that proved defective at no cost.",
        "The limited warranty does not cover problems that result from accident, misuse or consumer negligence.",
        "Repair or replacement of parts outside the warranty will incur additional cost(s)."
      ]
    },
    "vat_notice_template": "For the customer\u2019s information, this invoice includes a value-added tax (VAT) at a rate of {vatRate}%.",
    "acceptance_statement": "I fully understand and accept the terms and conditions outlined in this agreement."
  }'::jsonb,
  'Covers defects in material or workmanship of frame and foam under normal use during the warranty period. Excludes fabric wear, misuse, moisture damage, or unauthorized third-party repairs.'
)
ON CONFLICT (id) DO UPDATE SET
  company_name = EXCLUDED.company_name,
  tagline = EXCLUDED.tagline,
  default_vat_rate = EXCLUDED.default_vat_rate,
  head_office_phone = EXCLUDED.head_office_phone,
  head_office_email = EXCLUDED.head_office_email,
  terms_version = EXCLUDED.terms_version,
  terms_body = EXCLUDED.terms_body,
  warranty_note = EXCLUDED.warranty_note;

-- 2. BEFORE INSERT trigger forcing invoices.created_by = auth.uid() for authenticated requests
CREATE OR REPLACE FUNCTION public.enforce_invoice_creator()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_invoice_creator ON public.invoices;
CREATE TRIGGER trg_enforce_invoice_creator
  BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_creator();

-- 3. Support multiple partial payment reversals per original payment
DROP INDEX IF EXISTS public.ux_invoice_payments_reversed_once;
DROP INDEX IF EXISTS public.ux_service_charge_payments_reversed_once;
DROP INDEX IF EXISTS public.ux_reversal_pending_invoice_payment;
DROP INDEX IF EXISTS public.ux_reversal_pending_service_payment;

CREATE INDEX IF NOT EXISTS idx_invoice_payments_reversed_payment_id
  ON public.invoice_payments (reversed_payment_id)
  WHERE reversed_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_service_charge_payments_reversed_payment_id
  ON public.service_charge_payments (reversed_payment_id)
  WHERE reversed_payment_id IS NOT NULL;

ALTER TABLE public.payment_reversal_requests
  ADD COLUMN IF NOT EXISTS reversal_amount numeric(12,2);

ALTER TABLE public.payment_reversal_requests
  DROP CONSTRAINT IF EXISTS chk_reversal_amount_positive,
  ADD CONSTRAINT chk_reversal_amount_positive CHECK (reversal_amount IS NULL OR reversal_amount > 0);

-- Replace rpc_request_payment_reversal with p_reversal_amount support & row-locked cumulative check
DROP FUNCTION IF EXISTS public.rpc_request_payment_reversal(text, uuid, text);

CREATE OR REPLACE FUNCTION public.rpc_request_payment_reversal(
  p_target_type text,
  p_payment_id uuid,
  p_reason text,
  p_reversal_amount numeric DEFAULT NULL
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
  v_orig_amount numeric(12,2);
  v_entry_type text;
  v_already_reversed numeric(12,2) := 0;
  v_pending_amount numeric(12,2) := 0;
  v_remaining_reversible numeric(12,2);
  v_req_amount numeric(12,2);
  v_req public.payment_reversal_requests%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to request a payment reversal.';
  END IF;
  IF p_reversal_amount IS NOT NULL AND p_reversal_amount <= 0 THEN
    RAISE EXCEPTION 'Reversal amount must be greater than zero.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  IF p_target_type = 'invoice_payment' THEN
    SELECT showroom_id, amount, entry_type
      INTO v_showroom_id, v_orig_amount, v_entry_type
    FROM public.invoice_payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invoice payment % not found.', p_payment_id;
    END IF;
    IF v_entry_type <> 'payment' THEN
      RAISE EXCEPTION 'Cannot reverse a reversal entry.';
    END IF;

    SELECT COALESCE(ABS(SUM(amount)), 0)::numeric(12,2)
      INTO v_already_reversed
    FROM public.invoice_payments
    WHERE reversed_payment_id = p_payment_id AND entry_type = 'reversal';

    SELECT COALESCE(SUM(COALESCE(reversal_amount, v_orig_amount)), 0)::numeric(12,2)
      INTO v_pending_amount
    FROM public.payment_reversal_requests
    WHERE invoice_payment_id = p_payment_id AND status = 'Pending';

  ELSIF p_target_type = 'service_charge_payment' THEN
    SELECT showroom_id, amount, entry_type
      INTO v_showroom_id, v_orig_amount, v_entry_type
    FROM public.service_charge_payments
    WHERE id = p_payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Service charge payment % not found.', p_payment_id;
    END IF;
    IF v_entry_type <> 'payment' THEN
      RAISE EXCEPTION 'Cannot reverse a reversal entry.';
    END IF;

    SELECT COALESCE(ABS(SUM(amount)), 0)::numeric(12,2)
      INTO v_already_reversed
    FROM public.service_charge_payments
    WHERE reversed_payment_id = p_payment_id AND entry_type = 'reversal';

    SELECT COALESCE(SUM(COALESCE(reversal_amount, v_orig_amount)), 0)::numeric(12,2)
      INTO v_pending_amount
    FROM public.payment_reversal_requests
    WHERE service_charge_payment_id = p_payment_id AND status = 'Pending';

  ELSE
    RAISE EXCEPTION 'Invalid target_type: %', p_target_type;
  END IF;

  IF NOT public.is_admin() AND v_showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom payment.';
  END IF;

  v_remaining_reversible := GREATEST(0, v_orig_amount - v_already_reversed - v_pending_amount);
  v_req_amount := ROUND(COALESCE(p_reversal_amount, v_remaining_reversible), 2);

  IF v_remaining_reversible <= 0 THEN
    RAISE EXCEPTION 'No reversible balance remains on this payment (original BDT %, reversed BDT %, pending BDT %).',
      v_orig_amount, v_already_reversed, v_pending_amount;
  END IF;
  IF v_req_amount > v_remaining_reversible THEN
    RAISE EXCEPTION 'Requested reversal (BDT %) exceeds remaining reversible balance (BDT %).',
      v_req_amount, v_remaining_reversible;
  END IF;

  v_req_code := public._next_showroom_code(v_showroom_id, 'reversal');
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_showroom_id;

  INSERT INTO public.payment_reversal_requests (
    request_code, target_type,
    invoice_payment_id, service_charge_payment_id,
    showroom_id, requested_by, requested_by_name, reason, reversal_amount
  ) VALUES (
    v_req_code, p_target_type,
    CASE WHEN p_target_type = 'invoice_payment' THEN p_payment_id ELSE NULL END,
    CASE WHEN p_target_type = 'service_charge_payment' THEN p_payment_id ELSE NULL END,
    v_showroom_id, v_actor_id, v_actor_name, v_reason, v_req_amount
  )
  RETURNING * INTO v_req;

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_showroom_id, v_sr_code, 'payment_reversal_requested',
    'Reversal Requested: ' || v_req_code,
    v_actor_name || ' requested reversal of BDT ' || v_req_amount::text || ' (' || v_reason || ')',
    'reversal_request', v_req.id, v_actor_id, v_actor_name
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message
  ) VALUES (
    v_actor_id, v_actor_name, v_showroom_id, v_sr_code, 'payment',
    'submitted payment reversal request ' || v_req_code || ' for BDT ' || v_req_amount::text || ' (' || v_reason || ')'
  );

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_request_payment_reversal(text, uuid, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_request_payment_reversal(text, uuid, text, numeric) TO authenticated;

-- Update rpc_review_payment_reversal to enforce cumulative cap under row locks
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
  v_already_reversed numeric(12,2) := 0;
  v_apply_amount numeric(12,2);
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

      SELECT COALESCE(ABS(SUM(amount)), 0)::numeric(12,2)
        INTO v_already_reversed
      FROM public.invoice_payments
      WHERE reversed_payment_id = v_orig_inv_pay.id AND entry_type = 'reversal';

      v_apply_amount := ROUND(COALESCE(v_req.reversal_amount, v_orig_inv_pay.amount), 2);
      IF v_apply_amount <= 0 OR (v_already_reversed + v_apply_amount) > v_orig_inv_pay.amount THEN
        RAISE EXCEPTION 'Cumulative reversals (BDT % + BDT %) exceed original payment (BDT %).',
          v_already_reversed, v_apply_amount, v_orig_inv_pay.amount;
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
        -v_apply_amount,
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
          'amount', -v_apply_amount,
          'reason', v_req.reason
        )
      );

      INSERT INTO public.activity_logs (
        actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
      ) VALUES (
        v_actor_id, v_actor_name, v_req.showroom_id, v_sr_code, 'payment',
        'approved reversal ' || v_rev_receipt || ' (-BDT ' || v_apply_amount::text || ') for ' || v_orig_inv_pay.receipt_no || ' on ' || v_inv_no,
        v_orig_inv_pay.invoice_id, v_inv_no
      );
    ELSE
      SELECT * INTO v_orig_sc_pay
      FROM public.service_charge_payments WHERE id = v_req.service_charge_payment_id FOR UPDATE;

      SELECT COALESCE(ABS(SUM(amount)), 0)::numeric(12,2)
        INTO v_already_reversed
      FROM public.service_charge_payments
      WHERE reversed_payment_id = v_orig_sc_pay.id AND entry_type = 'reversal';

      v_apply_amount := ROUND(COALESCE(v_req.reversal_amount, v_orig_sc_pay.amount), 2);
      IF v_apply_amount <= 0 OR (v_already_reversed + v_apply_amount) > v_orig_sc_pay.amount THEN
        RAISE EXCEPTION 'Cumulative service charge reversals (BDT % + BDT %) exceed original payment (BDT %).',
          v_already_reversed, v_apply_amount, v_orig_sc_pay.amount;
      END IF;

      SELECT complaint_id INTO v_complaint_id FROM public.service_charges WHERE id = v_orig_sc_pay.service_charge_id FOR UPDATE;

      INSERT INTO public.service_charge_payments (
        service_charge_id, showroom_id, amount, payment_date, method, note,
        recorded_by, recorded_by_name, entry_type, reversed_payment_id, reversal_reason
      ) VALUES (
        v_orig_sc_pay.service_charge_id,
        v_orig_sc_pay.showroom_id,
        -v_apply_amount,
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
        'Approved service charge payment reversal (' || v_req.request_code || '): -BDT ' || v_apply_amount::text
      );

      INSERT INTO public.activity_logs (
        actor_id, actor_name, showroom_id, showroom_code, event_type, message
      ) VALUES (
        v_actor_id, v_actor_name, v_req.showroom_id, v_sr_code, 'payment',
        'approved service charge reversal ' || v_req.request_code || ' (-BDT ' || v_apply_amount::text || ')'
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

-- 4. Update rpc_edit_finalized_invoice: include delivery_time and all customer snapshot fields in diff_snapshot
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
  IF v_old.delivery_time IS DISTINCT FROM v_new.delivery_time THEN
    v_diff := v_diff || jsonb_build_object('delivery_time', jsonb_build_object('old', v_old.delivery_time, 'new', v_new.delivery_time));
  END IF;
  IF v_old.delivery_notes IS DISTINCT FROM v_new.delivery_notes THEN
    v_diff := v_diff || jsonb_build_object('delivery_notes', jsonb_build_object('old', v_old.delivery_notes, 'new', v_new.delivery_notes));
  END IF;
  IF v_old.payment_notes IS DISTINCT FROM v_new.payment_notes THEN
    v_diff := v_diff || jsonb_build_object('payment_notes', jsonb_build_object('old', v_old.payment_notes, 'new', v_new.payment_notes));
  END IF;
  IF v_old.customer_name_snapshot IS DISTINCT FROM v_new.customer_name_snapshot THEN
    v_diff := v_diff || jsonb_build_object('customer_name_snapshot', jsonb_build_object('old', v_old.customer_name_snapshot, 'new', v_new.customer_name_snapshot));
  END IF;
  IF v_old.customer_phone_snapshot IS DISTINCT FROM v_new.customer_phone_snapshot THEN
    v_diff := v_diff || jsonb_build_object('customer_phone_snapshot', jsonb_build_object('old', v_old.customer_phone_snapshot, 'new', v_new.customer_phone_snapshot));
  END IF;
  IF v_old.customer_address_snapshot IS DISTINCT FROM v_new.customer_address_snapshot THEN
    v_diff := v_diff || jsonb_build_object('customer_address_snapshot', jsonb_build_object('old', v_old.customer_address_snapshot, 'new', v_new.customer_address_snapshot));
  END IF;
  IF v_old.customer_email_snapshot IS DISTINCT FROM v_new.customer_email_snapshot THEN
    v_diff := v_diff || jsonb_build_object('customer_email_snapshot', jsonb_build_object('old', v_old.customer_email_snapshot, 'new', v_new.customer_email_snapshot));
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

-- 5. Update rpc_edit_finalized_item: complete diff_snapshot, recalculate parent invoice delivery status/date,
--    and update invoices.last_edited_by / last_edited_at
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

  -- Recalculate parent invoice delivery status & actual delivery date, and update last_edited metadata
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

-- 6. Update rpc_edit_finalized_order_form: support every Bed & Sofa column + update parent last_edited_by/at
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
        bedhead_mode = COALESCE(p_patch->>'bedhead_mode', bedhead_mode),
        bedhead_height = COALESCE(p_patch->>'bedhead_height', bedhead_height),
        bedhead_thickness = COALESCE(p_patch->>'bedhead_thickness', bedhead_thickness),
        bedhead_design = COALESCE(p_patch->>'bedhead_design', bedhead_design),
        bedhead_swing = COALESCE(p_patch->>'bedhead_swing', bedhead_swing),
        bedhead_width = COALESCE(p_patch->>'bedhead_width', bedhead_width),
        bedhead_other = COALESCE(p_patch->>'bedhead_other', bedhead_other),
        slat_mode = COALESCE(p_patch->>'slat_mode', slat_mode),
        slat_height = COALESCE(p_patch->>'slat_height', slat_height),
        slat_thickness = COALESCE(p_patch->>'slat_thickness', slat_thickness),
        slat_mattress_space = COALESCE(p_patch->>'slat_mattress_space', slat_mattress_space),
        slat_other = COALESCE(p_patch->>'slat_other', slat_other),
        fabric_body = COALESCE(p_patch->>'fabric_body', fabric_body),
        fabric_seat = COALESCE(p_patch->>'fabric_seat', fabric_seat),
        fabric_back_cushion = COALESCE(p_patch->>'fabric_back_cushion', fabric_back_cushion),
        fabric_small_cushion = COALESCE(p_patch->>'fabric_small_cushion', fabric_small_cushion),
        bed_storage = COALESCE(p_patch->>'bed_storage', bed_storage),
        storage_left = CASE WHEN p_patch ? 'storage_left' THEN (p_patch->>'storage_left')::boolean ELSE storage_left END,
        storage_right = CASE WHEN p_patch ? 'storage_right' THEN (p_patch->>'storage_right')::boolean ELSE storage_right END,
        storage_location_note = COALESCE(p_patch->>'storage_location_note', storage_location_note),
        drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN p_patch->>'drawing_path' ELSE drawing_path END,
        reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN p_patch->>'reference_image_name' ELSE reference_image_name END,
        reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN p_patch->>'reference_image_path' ELSE reference_image_path END,
        acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN (p_patch->>'acknowledged')::boolean ELSE acknowledged END,
        customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN p_patch->>'customer_signature_path' ELSE customer_signature_path END,
        staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN p_patch->>'staff_signature_path' ELSE staff_signature_path END,
        sign_date = CASE WHEN p_patch ? 'sign_date' THEN (p_patch->>'sign_date')::date ELSE sign_date END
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
        extra_note = COALESCE(p_patch->>'extra_note', extra_note),
        drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN p_patch->>'drawing_path' ELSE drawing_path END,
        reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN p_patch->>'reference_image_name' ELSE reference_image_name END,
        reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN p_patch->>'reference_image_path' ELSE reference_image_path END,
        acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN (p_patch->>'acknowledged')::boolean ELSE acknowledged END,
        customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN p_patch->>'customer_signature_path' ELSE customer_signature_path END,
        staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN p_patch->>'staff_signature_path' ELSE staff_signature_path END,
        sign_date = CASE WHEN p_patch ? 'sign_date' THEN (p_patch->>'sign_date')::date ELSE sign_date END
    WHERE invoice_item_id = p_item_id;

    SELECT to_jsonb(s) INTO v_new_json FROM public.sofa_order_forms s WHERE s.invoice_item_id = p_item_id;
  END IF;

  UPDATE public.invoices
  SET last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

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
