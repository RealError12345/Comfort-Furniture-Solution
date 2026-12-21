-- Migration 0003: Invoices, line items, Bed/Sofa order forms, payments, and revisions
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- 7. Combined Invoices
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no text NOT NULL UNIQUE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  salesperson_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  salesperson_name text NOT NULL,
  created_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  last_edited_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  last_edited_at timestamptz,
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery_date date NOT NULL,
  actual_delivery_date date,
  delivery_time text,
  delivery_status text NOT NULL DEFAULT 'Pending' CHECK (
    delivery_status IN ('Pending', 'Scheduled', 'Delivered', 'Overdue')
  ),
  delivery_notes text NOT NULL DEFAULT '',
  customer_name_snapshot text NOT NULL,
  customer_phone_snapshot text NOT NULL,
  customer_address_snapshot text NOT NULL DEFAULT '',
  customer_email_snapshot text,
  additional_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Finalized')),
  finalized_at timestamptz,
  voided boolean NOT NULL DEFAULT false,
  voided_at timestamptz,
  voided_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  void_reason text,
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  vat_rate numeric(5,2) NOT NULL DEFAULT 7.50 CHECK (vat_rate >= 0),
  discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  payment_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. Invoice Items (Bed, Sofa, and Direct Other Furniture)
CREATE TABLE public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  sort_order integer NOT NULL DEFAULT 0,
  item_kind text NOT NULL CHECK (item_kind IN ('bed', 'sofa', 'other')),
  other_category text CHECK (
    other_category IS NULL
    OR other_category IN ('Dining Table', 'Almirah', 'Dressing Table', 'Other Furniture')
  ),
  product_type text NOT NULL DEFAULT '',
  product_name text NOT NULL,
  product_title text,
  description text NOT NULL DEFAULT '',
  additional_specs text,
  product_notes text,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  warranty_months integer NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
  referred_by_staff_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  referred_by_staff_name text,
  delivery_status text NOT NULL DEFAULT 'Pending' CHECK (
    delivery_status IN ('Pending', 'Scheduled', 'Delivered', 'Overdue')
  ),
  actual_delivery_date date,
  delivery_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_invoice_item_other_category CHECK (
    (item_kind = 'other' AND other_category IS NOT NULL)
    OR (item_kind IN ('bed', 'sofa') AND other_category IS NULL)
  )
);

CREATE TRIGGER trg_invoice_items_updated_at
  BEFORE UPDATE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Bed Order Forms (1:1 with invoice_items where item_kind = 'bed')
CREATE TABLE public.bed_order_forms (
  invoice_item_id uuid PRIMARY KEY REFERENCES public.invoice_items(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  form_status text NOT NULL DEFAULT 'Unfinished' CHECK (form_status IN ('Completed', 'Unfinished')),
  ready_stock boolean NOT NULL DEFAULT false,
  customised boolean NOT NULL DEFAULT true,
  bed_size text NOT NULL DEFAULT 'KING (7/6 ft)' CHECK (
    bed_size IN ('KING (7/6 ft)', 'QUEEN (7/5 ft)', 'DOUBLE', 'CUSTOMISED')
  ),
  length text NOT NULL DEFAULT '',
  width text NOT NULL DEFAULT '',
  size_note text NOT NULL DEFAULT '',
  height_from_floor text NOT NULL DEFAULT '',
  leg_height text NOT NULL DEFAULT '',
  leg_type text NOT NULL DEFAULT '',
  bedhead_mode text NOT NULL DEFAULT 'STANDARD' CHECK (bedhead_mode IN ('STANDARD', 'CUSTOMISED')),
  bedhead_height text NOT NULL DEFAULT '',
  bedhead_thickness text NOT NULL DEFAULT '',
  bedhead_design text NOT NULL DEFAULT '',
  bedhead_swing text NOT NULL DEFAULT '',
  bedhead_width text NOT NULL DEFAULT '',
  bedhead_other text NOT NULL DEFAULT '',
  slat_mode text NOT NULL DEFAULT 'STANDARD' CHECK (slat_mode IN ('STANDARD', 'CUSTOMISED')),
  slat_height text NOT NULL DEFAULT '',
  slat_thickness text NOT NULL DEFAULT '',
  slat_mattress_space text NOT NULL DEFAULT '',
  slat_other text NOT NULL DEFAULT '',
  fabric_body text NOT NULL DEFAULT '',
  fabric_seat text NOT NULL DEFAULT '',
  fabric_back_cushion text NOT NULL DEFAULT '',
  fabric_small_cushion text NOT NULL DEFAULT '',
  bed_storage text NOT NULL DEFAULT 'NO' CHECK (bed_storage IN ('YES', 'NO')),
  storage_left boolean NOT NULL DEFAULT false,
  storage_right boolean NOT NULL DEFAULT false,
  storage_location_note text NOT NULL DEFAULT '',
  drawing_path text,
  reference_image_name text,
  reference_image_path text,
  acknowledged boolean NOT NULL DEFAULT false,
  customer_signature_path text,
  staff_signature_path text,
  sign_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_bed_order_forms_updated_at
  BEFORE UPDATE ON public.bed_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. Sofa Order Forms (1:1 with invoice_items where item_kind = 'sofa')
CREATE TABLE public.sofa_order_forms (
  invoice_item_id uuid PRIMARY KEY REFERENCES public.invoice_items(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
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
  acknowledged boolean NOT NULL DEFAULT false,
  customer_signature_path text,
  staff_signature_path text,
  sign_date date,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_sofa_order_forms_updated_at
  BEFORE UPDATE ON public.sofa_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 11. Invoice Payments (separate append-only ledger; never stored in invoices total)
CREATE TABLE public.invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  receipt_no text NOT NULL UNIQUE,
  payment_date timestamptz NOT NULL DEFAULT now(),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  stage text CHECK (
    stage IS NULL OR stage IN ('Advance', 'Partial', 'Additional', 'Final Settlement')
  ),
  note text NOT NULL DEFAULT '',
  recorded_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  recorded_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 12. Invoice Revisions (append-only audit history)
CREATE TABLE public.invoice_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  revision_date timestamptz NOT NULL DEFAULT now(),
  note text NOT NULL,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  diff_snapshot jsonb
);
