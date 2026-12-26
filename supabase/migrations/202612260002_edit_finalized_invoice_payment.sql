-- Migration: Allow editing a recorded invoice payment on a finalized invoice with full audit logging.
-- Fixes: When an invoice is finalized with a partial/advance payment (e.g., 40,000 instead of 38,000 or 42,000),
-- authorized showroom staff / admin can correct that recorded payment entry safely without deleting the ledger
-- or exceeding the invoice grand total.

BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_edit_invoice_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_method text,
  p_stage text,
  p_note text,
  p_reason text
)
RETURNS public.invoice_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_pay public.invoice_payments;
  v_inv public.invoices;
  v_sr_code text;
  v_new_amount numeric(12,2) := ROUND(COALESCE(p_amount, 0), 2);
  v_new_method text := NULLIF(trim(COALESCE(p_method, '')), '');
  v_new_stage text := NULLIF(trim(COALESCE(p_stage, '')), '');
  v_new_note text := trim(COALESCE(p_note, ''));
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_subtotal numeric(12,2);
  v_vat numeric(12,2);
  v_grand_total numeric(12,2);
  v_other_paid numeric(12,2);
  v_new_total_paid numeric(12,2);
  v_updated public.invoice_payments;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized: active staff login required.';
  END IF;

  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to edit a recorded payment.';
  END IF;

  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  IF v_new_method IS NULL THEN
    RAISE EXCEPTION 'Payment method is required.';
  END IF;

  IF v_new_stage IS NOT NULL AND v_new_stage NOT IN ('Advance', 'Partial', 'Additional', 'Final Settlement') THEN
    RAISE EXCEPTION 'Invalid payment stage: %', v_new_stage;
  END IF;

  SELECT * INTO v_pay
  FROM public.invoice_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found.';
  END IF;

  IF v_pay.entry_type <> 'payment' THEN
    RAISE EXCEPTION 'Reversal entries cannot be edited.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.invoice_payments
    WHERE reversed_payment_id = v_pay.id
  ) THEN
    RAISE EXCEPTION 'This payment already has a reversal entry and cannot be edited.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payment_reversal_requests
    WHERE invoice_payment_id = v_pay.id
      AND status = 'Pending'
  ) THEN
    RAISE EXCEPTION 'This payment has a pending reversal request and cannot be edited until reviewed.';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = v_pay.invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent invoice not found.';
  END IF;

  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot edit payments on a voided invoice.';
  END IF;

  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Only payments on finalized invoices can be edited here.';
  END IF;

  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  SELECT full_name INTO v_actor_name
  FROM public.staff_profiles
  WHERE id = v_actor_id;

  SELECT code INTO v_sr_code
  FROM public.showrooms
  WHERE id = v_inv.showroom_id;

  SELECT COALESCE(SUM(quantity * unit_price), 0)::numeric(12,2)
    INTO v_subtotal
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  v_vat := ROUND(v_subtotal * (v_inv.vat_rate / 100.0), 2);
  v_grand_total := GREATEST(0, v_subtotal + v_vat + v_inv.delivery_fee - v_inv.discount);

  SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
    INTO v_other_paid
  FROM public.invoice_payments
  WHERE invoice_id = v_inv.id
    AND id <> v_pay.id;

  v_new_total_paid := v_other_paid + v_new_amount;
  IF v_new_total_paid > v_grand_total THEN
    RAISE EXCEPTION 'Updated total paid (BDT %) exceeds invoice total (BDT %).', v_new_total_paid, v_grand_total;
  END IF;

  UPDATE public.invoice_payments
  SET amount = v_new_amount,
      method = v_new_method,
      stage = v_new_stage,
      note = v_new_note
  WHERE id = v_pay.id
  RETURNING * INTO v_updated;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  UPDATE public.invoices
  SET last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.invoice_revisions (
    invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot
  ) VALUES (
    v_inv.id,
    v_inv.showroom_id,
    'Updated payment ' || v_pay.receipt_no || ': BDT ' || v_pay.amount::text || ' (' || v_pay.method || ') -> BDT '
      || v_new_amount::text || ' (' || v_new_method || '). Reason: ' || v_reason,
    v_actor_id,
    COALESCE(v_actor_name, 'Showroom Staff'),
    jsonb_build_object(
      'payment_id', v_pay.id,
      'receipt_no', v_pay.receipt_no,
      'old_amount', v_pay.amount,
      'new_amount', v_new_amount,
      'old_method', v_pay.method,
      'new_method', v_new_method,
      'old_stage', v_pay.stage,
      'new_stage', v_new_stage,
      'old_note', v_pay.note,
      'new_note', v_new_note,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'Showroom Staff'),
    v_inv.showroom_id,
    v_sr_code,
    'payment',
    'edited payment ' || v_pay.receipt_no || ' on ' || v_inv.invoice_no || ' from BDT '
      || v_pay.amount::text || ' to BDT ' || v_new_amount::text || ' (' || v_reason || ')',
    v_inv.id,
    v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    v_inv.showroom_id,
    v_sr_code,
    'invoice_edited',
    'Payment Updated: ' || v_pay.receipt_no,
    COALESCE(v_actor_name, 'Showroom Staff') || ' updated ' || v_pay.receipt_no || ' on ' || v_inv.invoice_no
      || ' from BDT ' || v_pay.amount::text || ' to BDT ' || v_new_amount::text || ' (' || v_reason || ')',
    'payment',
    v_pay.id,
    v_actor_id,
    COALESCE(v_actor_name, 'Showroom Staff')
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_edit_invoice_payment(uuid, numeric, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_edit_invoice_payment(uuid, numeric, text, text, text, text) TO authenticated;

COMMIT;
