-- Phase 1 Verification Suite: Foreign Keys, Constraints, Numbering,
-- Payment Isolation, Warranty Delivery Rule, Audited Edits, Partial Reversals, and RLS.
-- Designed to run inside a rolled-back transaction (BEGIN; ... ROLLBACK;) on Supabase PostgreSQL.
-- NOTE: Single-session execution cannot prove concurrent lock safety; see the manual two-session
-- concurrency test at the bottom of this file.

BEGIN;

CREATE TEMP TABLE _test_ctx (
  dhk_id uuid NOT NULL,
  ctg_id uuid NOT NULL,
  dhk_code text NOT NULL,
  ctg_code text NOT NULL,
  admin_uid uuid NOT NULL,
  staff_dhk_uid uuid NOT NULL,
  staff_ctg_uid uuid NOT NULL,
  cust_id uuid NOT NULL,
  inv_dhk_id uuid NOT NULL,
  inv_ctg_id uuid NOT NULL,
  item_bed_id uuid NOT NULL,
  item_other_id uuid NOT NULL,
  clm_id uuid NOT NULL,
  sc_id uuid NOT NULL
) ON COMMIT DROP;

GRANT SELECT ON _test_ctx TO authenticated;

-- ============================================================================
-- PHASE A: Seed test fixtures & verify structural constraints (as privileged role)
-- ============================================================================
DO $$
DECLARE
  v_dhk_id uuid := gen_random_uuid();
  v_ctg_id uuid := gen_random_uuid();
  v_tag text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  v_dhk_code text := 'T' || v_tag;
  v_ctg_code text := 'C' || v_tag;
  v_ltag text := lower(v_tag);
  v_admin_uid uuid := gen_random_uuid();
  v_staff_dhk_uid uuid := gen_random_uuid();
  v_staff_ctg_uid uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_inv_dhk_id uuid := gen_random_uuid();
  v_inv_ctg_id uuid := gen_random_uuid();
  v_item_bed_id uuid := gen_random_uuid();
  v_item_other_id uuid := gen_random_uuid();
  v_clm_id uuid := gen_random_uuid();
  v_sc_id uuid := gen_random_uuid();
  v_count integer;
  v_err text;
  v_sqlstate text;
BEGIN
  INSERT INTO _test_ctx VALUES (
    v_dhk_id, v_ctg_id, v_dhk_code, v_ctg_code, v_admin_uid, v_staff_dhk_uid, v_staff_ctg_uid,
    v_cust_id, v_inv_dhk_id, v_inv_ctg_id, v_item_bed_id, v_item_other_id, v_clm_id, v_sc_id
  );

  -- 1. Seed minimal auth.users rows (Supabase Auth)
  INSERT INTO auth.users (id, email, aud, role)
  VALUES
    (v_admin_uid, 'admin.' || v_ltag || '@cfs.local', 'authenticated', 'authenticated'),
    (v_staff_dhk_uid, 'dhk.' || v_ltag || '@cfs.local', 'authenticated', 'authenticated'),
    (v_staff_ctg_uid, 'ctg.' || v_ltag || '@cfs.local', 'authenticated', 'authenticated');

  -- 2. Seed Showrooms (triggers showroom_sequences automatically)
  INSERT INTO public.showrooms (id, code, name, address, phone, email)
  VALUES
    (v_dhk_id, v_dhk_code, 'Dhaka Flagship', 'Gulshan-2, Dhaka', '01700000001', 'dhk.' || v_ltag || '@cfs.local'),
    (v_ctg_id, v_ctg_code, 'Chattogram GEC', 'GEC Circle, CTG', '01700000002', 'ctg.' || v_ltag || '@cfs.local');

  SELECT COUNT(*) INTO v_count FROM public.showroom_sequences WHERE showroom_id IN (v_dhk_id, v_ctg_id);
  ASSERT v_count = 2, 'Expected showroom_sequences auto-initialized for both showrooms';

  -- 3. Seed Staff Profiles (no password columns exist)
  INSERT INTO public.staff_profiles (id, full_name, initials, username, login_email, role, role_title, showroom_id)
  VALUES
    (v_admin_uid, 'Central Admin', 'CA', 'admin.' || v_ltag, 'admin.' || v_ltag || '@cfs.local', 'admin', 'Central Admin', NULL),
    (v_staff_dhk_uid, 'DHK Staff', 'DS', 'dhk.' || v_ltag, 'dhk.' || v_ltag || '@cfs.local', 'staff', 'Sales Executive', v_dhk_id),
    (v_staff_ctg_uid, 'CTG Staff', 'CS', 'ctg.' || v_ltag, 'ctg.' || v_ltag || '@cfs.local', 'staff', 'Sales Executive', v_ctg_id);

  -- 4. Verify constraint: staff without showroom_id must fail
  BEGIN
    INSERT INTO public.staff_profiles (id, full_name, initials, username, login_email, role, role_title, showroom_id)
    VALUES (gen_random_uuid(), 'Bad Staff', 'BS', 'bad.' || v_ltag, 'bad.' || v_ltag || '@cfs.local', 'staff', 'Sales', NULL);
    RAISE EXCEPTION 'Expected chk_staff_requires_showroom to reject staff with NULL showroom_id';
  EXCEPTION WHEN check_violation OR foreign_key_violation THEN
    NULL;
  END;

  -- 5. Seed Shared Customer & Combined Invoices (1 in DHK, 1 in CTG)
  INSERT INTO public.customers (id, name, phone, normalized_phone, address, created_by)
  VALUES (v_cust_id, 'Nusrat Jahan', '01711482910', '01711482910', 'Banani, Dhaka', v_staff_dhk_uid);

  INSERT INTO public.invoices (
    id, invoice_no, showroom_id, customer_id, salesperson_id, salesperson_name,
    created_by, expected_delivery_date, customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot
  ) VALUES
    (v_inv_dhk_id, 'DRAFT-' || v_dhk_code || '-001', v_dhk_id, v_cust_id, v_staff_dhk_uid, 'DHK Staff', v_staff_dhk_uid, '2026-12-20', 'Nusrat Jahan', '01711482910', 'Banani, Dhaka'),
    (v_inv_ctg_id, 'DRAFT-' || v_ctg_code || '-001', v_ctg_id, v_cust_id, v_staff_ctg_uid, 'CTG Staff', v_staff_ctg_uid, '2026-12-22', 'Nusrat Jahan', '01711482910', 'Banani, Dhaka');

  -- Add Bed Form + Direct Other Item to DHK combined invoice
  INSERT INTO public.invoice_items (
    id, invoice_id, showroom_id, sort_order, item_kind, product_type, product_name,
    quantity, unit_price, warranty_months, referred_by_staff_id, referred_by_staff_name
  ) VALUES (
    v_item_bed_id, v_inv_dhk_id, v_dhk_id, 1, 'bed', 'Storage Bed', 'Royal Tufted King Bed',
    1, 80000, 24, v_staff_dhk_uid, 'DHK Staff'
  );

  INSERT INTO public.bed_order_forms (invoice_item_id, showroom_id, form_status, bed_size, length, width, leg_type, fabric_body)
  VALUES (v_item_bed_id, v_dhk_id, 'Completed', 'KING (7/6 ft)', '84"', '72"', 'Teak', 'Charcoal Velvet');

  INSERT INTO public.invoice_items (
    id, invoice_id, showroom_id, sort_order, item_kind, other_category, product_type, product_name,
    quantity, unit_price, warranty_months
  ) VALUES (
    v_item_other_id, v_inv_dhk_id, v_dhk_id, 2, 'other', 'Dining Table', 'Dining', '6-Seater Teak Dining Table',
    1, 60000, 12
  );

  -- Verify form type mismatch constraint trigger
  BEGIN
    INSERT INTO public.sofa_order_forms (invoice_item_id, showroom_id) VALUES (v_item_bed_id, v_dhk_id);
    RAISE EXCEPTION 'Expected trg_guard_sofa_form_type to reject sofa form on bed item';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%Order form type mismatch%' THEN
      RAISE EXCEPTION 'Unexpected error in form mismatch check [%]: %', v_sqlstate, v_err;
    END IF;
  END;
END;
$$;

-- ============================================================================
-- PHASE B: Execute as authenticated DHK Staff (genuine RLS + JWT claims)
-- ============================================================================
SELECT
  set_config('request.jwt.claim.sub', staff_dhk_uid::text, true),
  set_config('request.jwt.claim.role', 'authenticated', true)
FROM _test_ctx;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_ctx _test_ctx%ROWTYPE;
  v_war_id uuid;
  v_pay_id uuid;
  v_count integer;
  v_rows integer;
  v_role text;
  v_inv_no text;
  v_inv_status text;
  v_receipt_no text;
  v_pay_amount numeric(12,2);
  v_next_inv_seq integer;
  v_next_rcp_seq integer;
  v_due numeric(12,2);
  v_credit numeric(12,2);
  v_err text;
  v_sqlstate text;
BEGIN
  SELECT * INTO v_ctx FROM _test_ctx;

  -- DHK staff sees shared customer
  SELECT COUNT(*) INTO v_count FROM public.customers WHERE id = v_ctx.cust_id;
  ASSERT v_count = 1, 'Staff must see shared customer';

  -- DHK staff sees ONLY DHK invoice, NOT CTG invoice
  SELECT COUNT(*) INTO v_count FROM public.invoices;
  ASSERT v_count = 1, 'Staff must only see own showroom invoices via RLS';

  -- DHK staff cannot self-escalate role or showroom (RLS blocks UPDATE -> 0 rows or 42501)
  BEGIN
    UPDATE public.staff_profiles SET role = 'admin' WHERE id = v_ctx.staff_dhk_uid;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    ASSERT v_rows = 0, 'Expected RLS to block staff self-escalation (0 rows updated)';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_sqlstate <> '42501' AND v_err NOT LIKE '%Only Central Admin%' THEN
      RAISE EXCEPTION 'Unexpected error in self-escalation check [%]: %', v_sqlstate, v_err;
    END IF;
  END;
  SELECT role INTO v_role FROM public.staff_profiles WHERE id = v_ctx.staff_dhk_uid;
  ASSERT v_role = 'staff', 'Staff role must remain staff after escalation attempt';

  -- DHK staff finalizes DHK invoice via RPC -> verify invoice_no, status, and sequence increment
  PERFORM public.rpc_finalize_invoice(v_ctx.inv_dhk_id, 'Test finalize');

  SELECT invoice_no, status INTO v_inv_no, v_inv_status
  FROM public.invoices WHERE id = v_ctx.inv_dhk_id;
  ASSERT v_inv_no = 'CFS-' || v_ctx.dhk_code || '-000001', 'Expected sequential invoice_no CFS-' || v_ctx.dhk_code || '-000001';
  ASSERT v_inv_status = 'Finalized', 'Expected status Finalized';

  SELECT next_invoice_seq INTO v_next_inv_seq
  FROM public.showroom_sequences WHERE showroom_id = v_ctx.dhk_id;
  ASSERT v_next_inv_seq = 2, 'Expected next_invoice_seq incremented to 2';

  -- Record valid partial payment via RPC -> verify receipt_no, amount, and sequence increment
  PERFORM public.rpc_record_invoice_payment(
    v_ctx.inv_dhk_id, 50000, 'Cash at Showroom', 'Advance', now(), 'Initial advance payment'
  );

  SELECT id, receipt_no, amount INTO v_pay_id, v_receipt_no, v_pay_amount
  FROM public.invoice_payments WHERE invoice_id = v_ctx.inv_dhk_id AND entry_type = 'payment';
  ASSERT v_receipt_no = 'RCP-' || v_ctx.dhk_code || '-000001', 'Expected sequential receipt_no RCP-' || v_ctx.dhk_code || '-000001';
  ASSERT v_pay_amount = 50000, 'Expected recorded payment amount 50000';

  SELECT next_receipt_seq INTO v_next_rcp_seq
  FROM public.showroom_sequences WHERE showroom_id = v_ctx.dhk_id;
  ASSERT v_next_rcp_seq = 2, 'Expected next_receipt_seq incremented to 2';

  -- Confirm delivery via RPC -> activates warranty delivery_date
  PERFORM public.rpc_update_item_delivery(v_ctx.item_bed_id, DATE '2026-12-13', 'Delivered', 'Delivered to Banani');

  SELECT id INTO v_war_id FROM public.warranties WHERE invoice_item_id = v_ctx.item_bed_id;
  ASSERT v_war_id IS NOT NULL, 'Expected warranty created on finalization';

  -- Delivered is locked: staff cannot correct the date, nobody can move it back, notes are mandatory
  BEGIN
    PERFORM public.rpc_update_item_delivery(v_ctx.item_bed_id, DATE '2026-12-14', 'Delivered', 'Corrected delivery log date');
    RAISE EXCEPTION 'Expected staff delivered-date correction to be blocked';
  EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE 'Delivery is confirmed and locked%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.rpc_update_item_delivery(v_ctx.item_bed_id, NULL, 'Scheduled', 'going back');
    RAISE EXCEPTION 'Expected revert from Delivered to be blocked';
  EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE 'A delivered product cannot be moved back%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.invoice_items SET delivery_status = 'Pending' WHERE id = v_ctx.item_bed_id;
    RAISE EXCEPTION 'Expected trigger to block direct revert';
  EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE '%cannot be moved back%' THEN RAISE; END IF;
  END;

  -- Direct client INSERT into invoice_payments must be rejected by RLS (42501)
  BEGIN
    INSERT INTO public.invoice_payments (invoice_id, showroom_id, receipt_no, amount, method, stage, recorded_by, recorded_by_name)
    VALUES (v_ctx.inv_dhk_id, v_ctx.dhk_id, 'FORGED-001', 1000, 'Cash at Showroom', 'Advance', v_ctx.staff_dhk_uid, 'DHK Staff');
    RAISE EXCEPTION 'Expected direct client INSERT on invoice_payments to be blocked';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_sqlstate <> '42501' THEN
      RAISE EXCEPTION 'Unexpected error in direct payment insert check [%]: %', v_sqlstate, v_err;
    END IF;
  END;

  -- RPC flags are transaction-local; reset them as a separate client request would
  PERFORM set_config('cfs.in_rpc', '', true);
  PERFORM set_config('cfs.edit_reason', '', true);

  -- Direct UPDATE on finalized invoice without audited RPC must be rejected
  BEGIN
    UPDATE public.invoices SET discount = 5000 WHERE id = v_ctx.inv_dhk_id;
    RAISE EXCEPTION 'Expected direct UPDATE on finalized invoice to be blocked';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_sqlstate <> '42501' AND v_err NOT LIKE '%Finalized invoice edits require a non-empty reason%' THEN
      RAISE EXCEPTION 'Unexpected error in direct finalized-invoice update check [%]: %', v_sqlstate, v_err;
    END IF;
  END;

  -- Verify exact Master v1.0 Terms & Conditions seed
  SELECT COUNT(*) INTO v_count
  FROM public.company_settings
  WHERE id = 1
    AND terms_version = 'Master v1.0'
    AND head_office_email = 'orders@comfortfurniture.com.bd'
    AND terms_body->'warranty_disclaimer'->>'heading' = 'Warranty Disclaimer';
  ASSERT v_count = 1, 'Expected exact Master v1.0 Terms & Conditions in company_settings';

  -- Audited finalized item edit (supports > 180 months warranty, e.g. 240 months = 20 years)
  PERFORM public.rpc_edit_finalized_item(
    v_ctx.item_bed_id,
    '{"warranty_months": 240, "unit_price": 20000}'::jsonb,
    'Agreed 20-year frame warranty and revised price'
  );

  -- Audited finalized invoice header edit & bed order form edit (discount 40000 -> grand_total 46000 < paid 50000)
  PERFORM public.rpc_edit_finalized_invoice(
    v_ctx.inv_dhk_id,
    '{"delivery_time": "2:00 PM - 5:00 PM", "customer_phone_snapshot": "01711482911", "discount": 40000}'::jsonb,
    'Customer updated delivery window, contact phone, and negotiated discount'
  );

  PERFORM public.rpc_edit_finalized_order_form(
    v_ctx.item_bed_id,
    'bed',
    '{"bedhead_mode": "CUSTOMISED", "bedhead_height": "48 inch", "acknowledged": true}'::jsonb,
    'Confirmed custom bedhead height with customer'
  );

  -- Verify overpaid credit balance (80000 + 6000 VAT - 40000 discount = 46000; paid 50000 -> credit 4000, due 0)
  SELECT due_amount, customer_credit_amount INTO v_due, v_credit
  FROM public.v_invoice_financials
  WHERE invoice_id = v_ctx.inv_dhk_id;
  ASSERT v_due = 0, 'Expected due_amount = 0 when invoice is overpaid';
  ASSERT v_credit = 4000, 'Expected customer_credit_amount = 4000 when grand_total (46000) < paid_amount (50000)';

  -- Staff submits two partial payment reversal requests (15000 + 10000 against 50000 payment)
  PERFORM public.rpc_request_payment_reversal('invoice_payment', v_pay_id, 'Partial refund tranche 1', 15000);
  PERFORM public.rpc_request_payment_reversal('invoice_payment', v_pay_id, 'Partial refund tranche 2', 10000);

  -- Third partial reversal exceeding remaining reversible balance (30000 > 25000) must fail
  BEGIN
    PERFORM public.rpc_request_payment_reversal('invoice_payment', v_pay_id, 'Over-reversal attempt', 30000);
    RAISE EXCEPTION 'Expected cumulative over-reversal request to be rejected';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%exceeds remaining reversible balance%' THEN
      RAISE EXCEPTION 'Unexpected error in cumulative over-reversal check [%]: %', v_sqlstate, v_err;
    END IF;
  END;

  -- Staff cannot void finalized invoice
  BEGIN
    PERFORM public.rpc_void_invoice(v_ctx.inv_dhk_id, 'Staff attempt');
    RAISE EXCEPTION 'Expected rpc_void_invoice to reject non-admin';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%Only Admin can void an invoice%' THEN
      RAISE EXCEPTION 'Unexpected error in staff void check [%]: %', v_sqlstate, v_err;
    END IF;
  END;

  -- Staff cannot read Admin-only audit tables (admin_notifications, invoice_revisions, activity_logs)
  SELECT COUNT(*) INTO v_count FROM public.admin_notifications;
  ASSERT v_count = 0, 'Staff must not see admin_notifications';
  SELECT COUNT(*) INTO v_count FROM public.invoice_revisions;
  ASSERT v_count = 0, 'Staff must not see invoice_revisions';
  SELECT COUNT(*) INTO v_count FROM public.activity_logs;
  ASSERT v_count = 0, 'Staff must not see activity_logs';

  -- Register complaint & separate service charge + payment
  INSERT INTO public.warranty_complaints (id, complaint_code, warranty_id, showroom_id, problem_desc, created_by)
  VALUES (v_ctx.clm_id, 'CLM-' || v_ctx.dhk_code || '-000001', v_war_id, v_ctx.dhk_id, 'Hinge noise', v_ctx.staff_dhk_uid);

  INSERT INTO public.service_charges (id, service_code, complaint_id, showroom_id, customer_id, invoice_id, product_name, description, charge_amount, created_by, updated_by)
  VALUES (v_ctx.sc_id, 'SVC-' || v_ctx.dhk_code || '-000001', v_ctx.clm_id, v_ctx.dhk_id, v_ctx.cust_id, v_ctx.inv_dhk_id, 'Royal Tufted King Bed', 'Out-of-warranty hinge swap', 2500, v_ctx.staff_dhk_uid, v_ctx.staff_dhk_uid);

  PERFORM public.rpc_record_service_charge_payment(v_ctx.sc_id, 1500, 'Cash at Showroom');
END;
$$;

-- ============================================================================
-- PHASE C: Execute as authenticated Central Admin (genuine RLS + JWT claims)
-- ============================================================================
RESET ROLE;

SELECT
  set_config('request.jwt.claim.sub', admin_uid::text, true),
  set_config('request.jwt.claim.role', 'authenticated', true)
FROM _test_ctx;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_ctx _test_ctx%ROWTYPE;
  v_count integer;
BEGIN
  SELECT * INTO v_ctx FROM _test_ctx;

  SELECT COUNT(*) INTO v_count FROM public.invoices;
  ASSERT v_count = 2, 'Admin must see all showrooms invoices';

  SELECT COUNT(*) INTO v_count
  FROM public.admin_notifications
  WHERE showroom_id = v_ctx.dhk_id AND entity_id = v_ctx.inv_dhk_id;
  ASSERT v_count > 0, 'Admin must see persistent notifications for the test invoice';

  SELECT COUNT(*) INTO v_count
  FROM public.invoice_revisions
  WHERE invoice_id = v_ctx.inv_dhk_id;
  ASSERT v_count > 0, 'Admin must see invoice revision history for the test invoice';

  SELECT COUNT(*) INTO v_count
  FROM public.activity_logs
  WHERE invoice_id = v_ctx.inv_dhk_id AND showroom_id = v_ctx.dhk_id;
  ASSERT v_count > 0, 'Admin must see administrative activity logs for the test invoice';

  PERFORM public.rpc_review_payment_reversal(id, 'Approved', 'Verified partial refund')
  FROM public.payment_reversal_requests
  WHERE status = 'Pending'
    AND invoice_payment_id IN (
      SELECT id
      FROM public.invoice_payments
      WHERE invoice_id = v_ctx.inv_dhk_id AND entry_type = 'payment'
    );

  SELECT COUNT(*) INTO v_count
  FROM public.invoice_payments
  WHERE invoice_id = v_ctx.inv_dhk_id AND entry_type = 'reversal';
  ASSERT v_count = 2, 'Expected two immutable partial reversal entries';

  PERFORM public.rpc_void_invoice(v_ctx.inv_dhk_id, 'Admin test void');
END;
$$;

RESET ROLE;

ROLLBACK;

-- ============================================================================
-- MANUAL TWO-SESSION CONCURRENCY TEST (Cannot be proven in 1 SQL Editor session)
-- ============================================================================
-- To verify concurrent numbering without duplicates:
-- 1. Seed two Draft invoices in the same showroom (inv_a, inv_b).
-- 2. In Session 1: BEGIN; SELECT public.rpc_finalize_invoice('<inv_a>'::uuid, 'Concurrent A'); (do not COMMIT yet)
-- 3. In Session 2: BEGIN; SELECT public.rpc_finalize_invoice('<inv_b>'::uuid, 'Concurrent B');
--    -> Session 2 must block on the showroom_sequences FOR UPDATE lock until Session 1 COMMITs.
-- 4. COMMIT Session 1, then COMMIT Session 2.
-- 5. Verify inv_a and inv_b received distinct sequential CFS-<CODE>-NNNNNN numbers.
