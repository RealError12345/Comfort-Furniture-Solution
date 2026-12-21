-- Transactional Verification Suite for Migration 202612190001_phase1_frontend_parity.sql
-- Safe to execute on Staging SQL Editor: runs inside BEGIN; ... ROLLBACK; with temporary fixtures.

BEGIN;

CREATE TEMP TABLE _parity_ctx (
  sr_id uuid NOT NULL,
  sr_code text NOT NULL,
  admin_uid uuid NOT NULL,
  staff_uid uuid NOT NULL,
  cust_id uuid NOT NULL,
  inv_id uuid NOT NULL,
  item_id uuid NOT NULL,
  extra_item_id uuid,
  warranty_id uuid,
  complaint_id uuid,
  service_charge_id uuid
) ON COMMIT DROP;

GRANT ALL ON _parity_ctx TO authenticated;

DO $$
DECLARE
  v_sr_id uuid := gen_random_uuid();
  v_tag text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  v_sr_code text := 'P' || v_tag;
  v_ltag text := lower(v_tag);
  v_admin_uid uuid := gen_random_uuid();
  v_staff_uid uuid := gen_random_uuid();
  v_cust_id uuid := gen_random_uuid();
  v_inv_id uuid := gen_random_uuid();
  v_item_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO _parity_ctx VALUES (
    v_sr_id, v_sr_code, v_admin_uid, v_staff_uid, v_cust_id, v_inv_id, v_item_id, NULL, NULL, NULL, NULL
  );

  INSERT INTO auth.users (id, email, aud, role)
  VALUES
    (v_admin_uid, 'padmin.' || v_ltag || '@cfs.local', 'authenticated', 'authenticated'),
    (v_staff_uid, 'pstaff.' || v_ltag || '@cfs.local', 'authenticated', 'authenticated');

  INSERT INTO public.showrooms (id, code, name, address, phone, email)
  VALUES (v_sr_id, v_sr_code, 'Parity Branch', 'Gulshan', '01700000099', 'p.' || v_ltag || '@cfs.local');

  INSERT INTO public.staff_profiles (id, full_name, initials, username, login_email, role, role_title, showroom_id)
  VALUES
    (v_admin_uid, 'Parity Admin', 'PA', 'padmin.' || v_ltag, 'padmin.' || v_ltag || '@cfs.local', 'admin', 'Central Admin', NULL),
    (v_staff_uid, 'Parity Staff', 'PS', 'pstaff.' || v_ltag, 'pstaff.' || v_ltag || '@cfs.local', 'staff', 'Sales Executive', v_sr_id);

  INSERT INTO public.customers (id, name, phone, normalized_phone, address, notes, created_by)
  VALUES (v_cust_id, 'Parity Customer', '01711000011', '01711000011', 'Banani', 'Initial note', v_staff_uid);

  INSERT INTO public.invoices (
    id, invoice_no, showroom_id, customer_id, salesperson_id, salesperson_name,
    created_by, expected_delivery_date, customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot
  ) VALUES (
    v_inv_id, 'DRAFT-' || v_sr_code || '-001', v_sr_id, v_cust_id, v_staff_uid, 'Parity Staff',
    v_staff_uid, '2026-12-28', 'Parity Customer', '01711000011', 'Banani'
  );

  INSERT INTO public.invoice_items (
    id, invoice_id, showroom_id, sort_order, item_kind, product_type, product_name,
    quantity, unit_price, warranty_months
  ) VALUES (
    v_item_id, v_inv_id, v_sr_id, 1, 'bed', 'Storage Bed', 'Parity Bed', 1, 75000, 24
  );
END $$;

-- Execute as Authenticated Staff
SELECT
  set_config('request.jwt.claim.sub', staff_uid::text, true),
  set_config('request.jwt.claim.role', 'authenticated', true)
FROM _parity_ctx;
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_ctx _parity_ctx%ROWTYPE;
  v_added public.invoice_items%ROWTYPE;
  v_war_id uuid;
  v_clm public.warranty_complaints%ROWTYPE;
  v_sc public.service_charges%ROWTYPE;
  v_err text;
BEGIN
  SELECT * INTO v_ctx FROM _parity_ctx;

  -- Staff can update notes & address on customer
  UPDATE public.customers SET notes = 'Updated delivery timing note', address = 'Banani Rd 11' WHERE id = v_ctx.cust_id;

  -- Staff CANNOT rename customer or change phone
  BEGIN
    UPDATE public.customers SET name = 'Hijacked Name' WHERE id = v_ctx.cust_id;
    RAISE EXCEPTION 'Expected guard_customers_mutation to reject staff name edit';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%Only Central Admin can change a customer%' THEN
      RAISE EXCEPTION 'Unexpected error in customer identity check: %', v_err;
    END IF;
  END;

  -- Finalize invoice -> auto creates warranty
  PERFORM public.rpc_finalize_invoice(v_ctx.inv_id, 'Parity finalize');

  -- Staff adds another item to finalized invoice via rpc_add_finalized_item
  v_added := public.rpc_add_finalized_item(
    v_ctx.inv_id,
    '{"item_kind":"other","other_category":"Dining Table","product_name":"4-Seater Teak Dining","quantity":1,"unit_price":45000,"warranty_months":12}'::jsonb,
    NULL,
    'Customer added dining table'
  );
  UPDATE _parity_ctx SET extra_item_id = v_added.id;

  -- Staff cannot remove finalized item
  BEGIN
    PERFORM public.rpc_remove_finalized_item(v_added.id, 'Staff attempt');
    RAISE EXCEPTION 'Expected rpc_remove_finalized_item to block staff';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    IF v_err NOT LIKE '%Only Central Admin can remove%' THEN
      RAISE EXCEPTION 'Unexpected error in staff remove item check: %', v_err;
    END IF;
  END;

  SELECT id INTO v_war_id FROM public.warranties WHERE invoice_item_id = v_ctx.item_id;
  ASSERT v_war_id IS NOT NULL, 'Expected warranty for Parity Bed';

  -- Register complaint, accept it, upsert service charge, clear & re-create
  v_clm := public.rpc_register_warranty_complaint(v_war_id, '2026-12-20', 'Frame squeak on left corner', '{}');
  ASSERT v_clm.complaint_code = 'CLM-' || v_ctx.sr_code || '-000001';

  v_clm := public.rpc_update_warranty_complaint(v_clm.id, 'accept', 'Scheduled technician visit', NULL, NULL);
  ASSERT v_clm.status = 'Accepted / In Progress';

  v_sc := public.rpc_upsert_service_charge(v_clm.id, 'Technician visit & brace swap', 2000);
  ASSERT v_sc.service_code = 'SVC-' || v_ctx.sr_code || '-000001';

  PERFORM public.rpc_log_activity('invoice', 'Shared quotation preview', v_ctx.inv_id, v_ctx.sr_id);
END $$;

-- Execute as Central Admin
RESET ROLE;
SELECT
  set_config('request.jwt.claim.sub', admin_uid::text, true),
  set_config('request.jwt.claim.role', 'authenticated', true)
FROM _parity_ctx;
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_ctx _parity_ctx%ROWTYPE;
  v_count integer;
BEGIN
  SELECT * INTO v_ctx FROM _parity_ctx;

  -- Admin CAN change customer name & remove complaint-free extra finalized item
  UPDATE public.customers SET name = 'Parity Customer Renamed' WHERE id = v_ctx.cust_id;
  PERFORM public.rpc_remove_finalized_item(v_ctx.extra_item_id, 'Removed duplicate item');

  SELECT COUNT(*) INTO v_count FROM public.invoice_items WHERE id = v_ctx.extra_item_id;
  ASSERT v_count = 0, 'Expected extra finalized item removed by Admin';
END $$;

RESET ROLE;
ROLLBACK;
