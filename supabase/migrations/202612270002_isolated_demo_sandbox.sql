-- ============================================================================
-- Migration 202612270002: Strictly Isolated Demo / Training Sandbox
-- Ensures Demo users (role = 'demo') practice on completely separate demo_*
-- tables, demo sequences, and DEMO/ storage prefixes. Zero demo activity can
-- ever read, create, or alter production customers, invoices, payments,
-- analytics, or admin notifications.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.demo_sequences (
  owner_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  next_invoice_seq integer NOT NULL DEFAULT 1,
  next_receipt_seq integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.demo_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL,
  normalized_phone text,
  address text NOT NULL DEFAULT '',
  email text,
  notes text NOT NULL DEFAULT '',
  change_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.demo_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invoice_no text NOT NULL,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.demo_customers(id) ON DELETE RESTRICT,
  salesperson_id uuid,
  salesperson_name text NOT NULL DEFAULT 'Training Staff',
  created_by uuid NOT NULL,
  last_edited_by uuid,
  last_edited_at timestamptz,
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery_date date NOT NULL DEFAULT CURRENT_DATE,
  actual_delivery_date date,
  delivery_time text,
  delivery_status text NOT NULL DEFAULT 'Pending' CHECK (
    delivery_status IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue')
  ),
  delivery_notes text NOT NULL DEFAULT '',
  production_status text NOT NULL DEFAULT 'Not Started' CHECK (
    production_status IN ('Not Started', 'In Progress', 'Completed')
  ),
  customer_name_snapshot text NOT NULL,
  customer_phone_snapshot text NOT NULL,
  customer_address_snapshot text NOT NULL DEFAULT '',
  customer_email_snapshot text,
  additional_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Finalized')),
  finalized_at timestamptz,
  voided boolean NOT NULL DEFAULT false,
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  vat_rate numeric(5,2) NOT NULL DEFAULT 7.50 CHECK (vat_rate >= 0),
  discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  payment_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, invoice_no)
);

CREATE TABLE IF NOT EXISTS public.demo_invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.demo_invoices(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  sort_order integer NOT NULL DEFAULT 0,
  item_kind text NOT NULL CHECK (item_kind IN ('bed', 'sofa', 'other')),
  other_category text,
  product_type text NOT NULL DEFAULT '',
  product_name text NOT NULL,
  product_title text,
  description text NOT NULL DEFAULT '',
  additional_specs text,
  product_notes text,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
  delivery_status text NOT NULL DEFAULT 'Pending' CHECK (
    delivery_status IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue')
  ),
  expected_delivery_date date,
  actual_delivery_date date,
  delivery_note text,
  drawing_path text,
  reference_image_name text,
  reference_image_path text,
  reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged boolean NOT NULL DEFAULT false,
  customer_signature_path text,
  staff_signature_path text,
  sign_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_demo_item_reference_photos_valid CHECK (public.validate_reference_photos_jsonb(reference_photos))
);

CREATE TABLE IF NOT EXISTS public.demo_bed_order_forms (
  invoice_item_id uuid PRIMARY KEY REFERENCES public.demo_invoice_items(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  form_status text NOT NULL DEFAULT 'Unfinished' CHECK (form_status IN ('Completed', 'Unfinished')),
  ready_stock boolean NOT NULL DEFAULT false,
  customised boolean NOT NULL DEFAULT true,
  bed_size text NOT NULL DEFAULT '',
  length text NOT NULL DEFAULT '',
  width text NOT NULL DEFAULT '',
  size_note text NOT NULL DEFAULT '',
  height_from_floor text NOT NULL DEFAULT '',
  leg_height text NOT NULL DEFAULT '',
  leg_type text NOT NULL DEFAULT '',
  bedhead_mode text NOT NULL DEFAULT '',
  bedhead_height text NOT NULL DEFAULT '',
  bedhead_thickness text NOT NULL DEFAULT '',
  bedhead_design text NOT NULL DEFAULT '',
  bedhead_swing text NOT NULL DEFAULT '',
  bedhead_width text NOT NULL DEFAULT '',
  bedhead_other text NOT NULL DEFAULT '',
  slat_mode text NOT NULL DEFAULT '',
  slat_height text NOT NULL DEFAULT '',
  slat_thickness text NOT NULL DEFAULT '',
  slat_mattress_space text NOT NULL DEFAULT '',
  slat_other text NOT NULL DEFAULT '',
  fabric_body text NOT NULL DEFAULT '',
  fabric_seat text NOT NULL DEFAULT '',
  fabric_back_cushion text NOT NULL DEFAULT '',
  fabric_small_cushion text NOT NULL DEFAULT '',
  bed_storage text NOT NULL DEFAULT '',
  storage_left boolean NOT NULL DEFAULT false,
  storage_right boolean NOT NULL DEFAULT false,
  storage_location_note text NOT NULL DEFAULT '',
  drawing_path text,
  reference_image_name text,
  reference_image_path text,
  reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged boolean NOT NULL DEFAULT false,
  customer_signature_path text,
  staff_signature_path text,
  sign_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_demo_bed_reference_photos_valid CHECK (public.validate_reference_photos_jsonb(reference_photos))
);

CREATE TABLE IF NOT EXISTS public.demo_sofa_order_forms (
  invoice_item_id uuid PRIMARY KEY REFERENCES public.demo_invoice_items(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  form_status text NOT NULL DEFAULT 'Unfinished' CHECK (form_status IN ('Completed', 'Unfinished')),
  ready_stock boolean NOT NULL DEFAULT false,
  customised boolean NOT NULL DEFAULT true,
  seating_config text NOT NULL DEFAULT '',
  sofa_types jsonb NOT NULL DEFAULT '[]'::jsonb,
  sofa_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  divan_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  seater_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  seat_height text NOT NULL DEFAULT '',
  frame_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  leg_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  foam_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  cushion_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  fabric_body text NOT NULL DEFAULT '',
  fabric_seat text NOT NULL DEFAULT '',
  fabric_back_pillow text NOT NULL DEFAULT '',
  fabric_cushion text NOT NULL DEFAULT '',
  extra_note text NOT NULL DEFAULT '',
  drawing_path text,
  reference_image_name text,
  reference_image_path text,
  reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  acknowledged boolean NOT NULL DEFAULT false,
  customer_signature_path text,
  staff_signature_path text,
  sign_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_demo_sofa_reference_photos_valid CHECK (public.validate_reference_photos_jsonb(reference_photos))
);

CREATE TABLE IF NOT EXISTS public.demo_invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.demo_invoices(id) ON DELETE CASCADE,
  receipt_no text NOT NULL,
  payment_date timestamptz NOT NULL DEFAULT now(),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  stage text CHECK (stage IS NULL OR stage IN ('Advance', 'Partial', 'Additional', 'Final Settlement')),
  note text NOT NULL DEFAULT '',
  recorded_by uuid NOT NULL,
  recorded_by_name text NOT NULL DEFAULT 'Training Staff',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_user_id, receipt_no)
);

CREATE TABLE IF NOT EXISTS public.demo_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_name text NOT NULL,
  showroom_code text NOT NULL DEFAULT 'DEMO',
  event_type text NOT NULL,
  message text NOT NULL,
  invoice_no text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Updated_at triggers on demo tables
DROP TRIGGER IF EXISTS trg_demo_customers_updated_at ON public.demo_customers;
CREATE TRIGGER trg_demo_customers_updated_at BEFORE UPDATE ON public.demo_customers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_demo_invoices_updated_at ON public.demo_invoices;
CREATE TRIGGER trg_demo_invoices_updated_at BEFORE UPDATE ON public.demo_invoices FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_demo_items_updated_at ON public.demo_invoice_items;
CREATE TRIGGER trg_demo_items_updated_at BEFORE UPDATE ON public.demo_invoice_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_demo_bed_updated_at ON public.demo_bed_order_forms;
CREATE TRIGGER trg_demo_bed_updated_at BEFORE UPDATE ON public.demo_bed_order_forms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_demo_sofa_updated_at ON public.demo_sofa_order_forms;
CREATE TRIGGER trg_demo_sofa_updated_at BEFORE UPDATE ON public.demo_sofa_order_forms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Strict RLS: ONLY Demo users can access their own sandbox rows.
-- Real Staff/Admin cannot see demo rows; Demo users cannot touch production tables!
DO $$
DECLARE tbl text;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'demo_sequences', 'demo_customers', 'demo_invoices', 'demo_invoice_items',
      'demo_bed_order_forms', 'demo_sofa_order_forms', 'demo_invoice_payments', 'demo_activity_logs'
    ])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS demo_owner_all ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY demo_owner_all ON public.%I FOR ALL TO authenticated USING (public.is_demo_user() AND owner_user_id = auth.uid()) WITH CHECK (public.is_demo_user() AND owner_user_id = auth.uid())',
      tbl
    );
  END LOOP;
END $$;

-- Storage insert/update/delete strictly under DEMO/ folder for demo users
DROP POLICY IF EXISTS storage_showroom_insert ON storage.objects;
CREATE POLICY storage_showroom_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('order-media', 'warranty-photos')
    AND (
      public.is_admin()
      OR (
        public.is_active_staff()
        AND (storage.foldername(name))[1] = public.current_showroom_code()
      )
      OR (
        bucket_id = 'order-media'
        AND public.is_demo_user()
        AND (storage.foldername(name))[1] = 'DEMO'
      )
    )
  );

DROP POLICY IF EXISTS demo_order_media_delete ON storage.objects;
CREATE POLICY demo_order_media_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'order-media'
    AND public.is_demo_user()
    AND (storage.foldername(name))[1] = 'DEMO'
  );

-- Demo RPCs (100% isolated from production sequences, ledgers & notifications)
CREATE OR REPLACE FUNCTION public.demo_rpc_seed_sandbox()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sr_id uuid;
  v_cust1 uuid;
  v_cust2 uuid;
  v_inv1 uuid;
  v_item1 uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_demo_user() THEN
    RAISE EXCEPTION 'Only active Demo training accounts can initialize the demo sandbox.' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.demo_customers WHERE owner_user_id = v_uid) THEN
    RETURN;
  END IF;

  SELECT COALESCE(sp.showroom_id, (SELECT id FROM public.showrooms WHERE status = 'Active' ORDER BY code LIMIT 1))
    INTO v_sr_id
  FROM public.staff_profiles sp
  WHERE sp.id = v_uid;

  INSERT INTO public.demo_sequences (owner_user_id, next_invoice_seq, next_receipt_seq)
  VALUES (v_uid, 2, 2)
  ON CONFLICT (owner_user_id) DO NOTHING;

  INSERT INTO public.demo_customers (owner_user_id, name, phone, normalized_phone, address, notes, created_by)
  VALUES (v_uid, 'Practice Customer — Ayesha Rahman', '01700000001', '+8801700000001', 'House 12, Road 4, Dhanmondi, Dhaka', 'Sample practice customer', v_uid)
  RETURNING id INTO v_cust1;

  INSERT INTO public.demo_customers (owner_user_id, name, phone, normalized_phone, address, notes, created_by)
  VALUES (v_uid, 'Practice Customer — Kamal Hossain', '01800000002', '+8801800000002', 'Sector 7, Uttara, Dhaka', 'Training order reference customer', v_uid)
  RETURNING id INTO v_cust2;

  INSERT INTO public.demo_invoices (
    owner_user_id, invoice_no, showroom_id, customer_id, salesperson_id, salesperson_name, created_by,
    invoice_date, expected_delivery_date, delivery_time, delivery_status, production_status,
    customer_name_snapshot, customer_phone_snapshot, customer_address_snapshot,
    status, finalized_at, delivery_fee, vat_rate, discount, payment_notes
  ) VALUES (
    v_uid, 'DEMO-DHK-000001', v_sr_id, v_cust1, v_uid, 'Training Account', v_uid,
    CURRENT_DATE, CURRENT_DATE + 5, '2:00 PM', 'Scheduled', 'In Progress',
    'Practice Customer — Ayesha Rahman', '01700000001', 'House 12, Road 4, Dhanmondi, Dhaka',
    'Finalized', now(), 1500, 7.5, 0, 'Sample advance recorded in demo sandbox'
  )
  RETURNING id INTO v_inv1;

  INSERT INTO public.demo_invoice_items (
    owner_user_id, invoice_id, showroom_id, sort_order, item_kind,
    product_type, product_name, description, quantity, unit_price, warranty_months, delivery_status
  ) VALUES (
    v_uid, v_inv1, v_sr_id, 1, 'bed',
    'King Upholstered Bed', 'Demo Royal Velvet King Bed', 'Practice bed item for training', 1, 75000, 36, 'Scheduled'
  )
  RETURNING id INTO v_item1;

  INSERT INTO public.demo_bed_order_forms (
    invoice_item_id, owner_user_id, form_status, ready_stock, customised,
    bed_size, length, width, bed_storage, fabric_body
  ) VALUES (
    v_item1, v_uid, 'Completed', false, true, 'KING (7/6 ft)', '7 ft', '6 ft', 'YES', 'Velvet Bronze'
  );

  INSERT INTO public.demo_invoice_payments (
    owner_user_id, invoice_id, receipt_no, payment_date, amount, method, stage, note, recorded_by, recorded_by_name
  ) VALUES (
    v_uid, v_inv1, 'DEMO-RCP-000001', now(), 30000, 'bKash / MFS', 'Advance', 'Practice advance entry', v_uid, 'Training Account'
  );

  INSERT INTO public.demo_activity_logs (owner_user_id, actor_name, showroom_code, event_type, message, invoice_no)
  VALUES (v_uid, 'Training Account', 'DEMO', 'invoice', 'initialized isolated training sandbox invoice DEMO-DHK-000001', 'DEMO-DHK-000001');
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_rpc_finalize_invoice(
  p_invoice_id uuid,
  p_revision_note text DEFAULT 'Finalized demo invoice'
)
RETURNS public.demo_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.demo_invoices%ROWTYPE;
  v_seq integer;
  v_no text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_demo_user() THEN
    RAISE EXCEPTION 'Only Demo accounts may call demo_rpc_finalize_invoice.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM public.demo_invoices
  WHERE id = p_invoice_id AND owner_user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demo invoice not found.';
  END IF;

  IF v_inv.status = 'Finalized' THEN
    RETURN v_inv;
  END IF;

  INSERT INTO public.demo_sequences (owner_user_id) VALUES (v_uid) ON CONFLICT (owner_user_id) DO NOTHING;
  UPDATE public.demo_sequences
  SET next_invoice_seq = next_invoice_seq + 1
  WHERE owner_user_id = v_uid
  RETURNING next_invoice_seq - 1 INTO v_seq;

  v_no := 'DEMO-CFS-' || lpad(v_seq::text, 6, '0');

  UPDATE public.demo_invoices
  SET invoice_no = v_no, status = 'Finalized', finalized_at = now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  INSERT INTO public.demo_activity_logs (owner_user_id, actor_name, showroom_code, event_type, message, invoice_no)
  VALUES (v_uid, v_inv.salesperson_name, 'DEMO', 'invoice', 'finalized practice invoice ' || v_no, v_no);

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_rpc_record_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method text,
  p_stage text,
  p_payment_date timestamptz,
  p_note text
)
RETURNS public.demo_invoice_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.demo_invoices%ROWTYPE;
  v_seq integer;
  v_rcp text;
  v_pay public.demo_invoice_payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_demo_user() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_inv FROM public.demo_invoices WHERE id = p_invoice_id AND owner_user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Finalize demo invoice before recording payments.';
  END IF;

  INSERT INTO public.demo_sequences (owner_user_id) VALUES (v_uid) ON CONFLICT (owner_user_id) DO NOTHING;
  UPDATE public.demo_sequences SET next_receipt_seq = next_receipt_seq + 1 WHERE owner_user_id = v_uid
  RETURNING next_receipt_seq - 1 INTO v_seq;
  v_rcp := 'DEMO-RCP-' || lpad(v_seq::text, 6, '0');

  INSERT INTO public.demo_invoice_payments (
    owner_user_id, invoice_id, receipt_no, payment_date, amount, method, stage, note, recorded_by, recorded_by_name
  ) VALUES (
    v_uid, v_inv.id, v_rcp, COALESCE(p_payment_date, now()), ROUND(p_amount, 2),
    p_method, NULLIF(trim(COALESCE(p_stage, '')), ''), COALESCE(p_note, ''), v_uid, v_inv.salesperson_name
  )
  RETURNING * INTO v_pay;

  RETURN v_pay;
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_rpc_edit_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_method text,
  p_stage text,
  p_note text
)
RETURNS public.demo_invoice_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pay public.demo_invoice_payments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_demo_user() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;

  UPDATE public.demo_invoice_payments
  SET amount = ROUND(p_amount, 2),
      method = trim(p_method),
      stage = NULLIF(trim(COALESCE(p_stage, '')), ''),
      note = trim(COALESCE(p_note, ''))
  WHERE id = p_payment_id AND owner_user_id = v_uid
  RETURNING * INTO v_pay;

  IF NOT FOUND THEN RAISE EXCEPTION 'Demo payment not found.'; END IF;
  RETURN v_pay;
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_rpc_reset_sandbox()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_demo_user() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.demo_invoices WHERE owner_user_id = v_uid;
  DELETE FROM public.demo_customers WHERE owner_user_id = v_uid;
  DELETE FROM public.demo_activity_logs WHERE owner_user_id = v_uid;
  DELETE FROM public.demo_sequences WHERE owner_user_id = v_uid;
  PERFORM public.demo_rpc_seed_sandbox();
END;
$$;

REVOKE ALL ON FUNCTION public.demo_rpc_seed_sandbox() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.demo_rpc_finalize_invoice(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.demo_rpc_record_payment(uuid, numeric, text, text, timestamptz, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.demo_rpc_edit_payment(uuid, numeric, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.demo_rpc_reset_sandbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.demo_rpc_seed_sandbox() TO authenticated;
GRANT EXECUTE ON FUNCTION public.demo_rpc_finalize_invoice(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demo_rpc_record_payment(uuid, numeric, text, text, timestamptz, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demo_rpc_edit_payment(uuid, numeric, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.demo_rpc_reset_sandbox() TO authenticated;

COMMIT;
