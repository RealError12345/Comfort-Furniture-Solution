-- Migration 0004: Warranties, Complaints, Service Charges, Activity Logs, and Views
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- 13. Warranties (1 entitlement record per covered invoice_item)
CREATE TABLE public.warranties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warranty_code text NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  invoice_item_id uuid NOT NULL UNIQUE REFERENCES public.invoice_items(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  product_name text NOT NULL,
  product_spec text NOT NULL DEFAULT '',
  duration_months integer NOT NULL CHECK (duration_months >= 0),
  delivery_date date,
  is_active_record boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_warranties_updated_at
  BEFORE UPDATE ON public.warranties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 14. Warranty Complaints (1:N against warranties)
CREATE TABLE public.warranty_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_code text NOT NULL UNIQUE,
  warranty_id uuid NOT NULL REFERENCES public.warranties(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  complaint_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'New Complaint' CHECK (
    status IN ('New Complaint', 'Accepted / In Progress', 'Completed', 'Rejected')
  ),
  problem_desc text NOT NULL,
  inspection_notes text NOT NULL DEFAULT '',
  rejection_reason text NOT NULL DEFAULT '',
  photo_paths text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  accepted_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  completed_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  completed_at timestamptz,
  rejected_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  updated_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_warranty_complaints_updated_at
  BEFORE UPDATE ON public.warranty_complaints
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 15. Warranty Complaint Audit Logs (append-only)
CREATE TABLE public.warranty_complaint_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.warranty_complaints(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  actor_label text NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 16. Service Charges (strictly separate from furniture invoices; 1:1 with complaint)
CREATE TABLE public.service_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_code text NOT NULL UNIQUE,
  complaint_id uuid NOT NULL UNIQUE REFERENCES public.warranty_complaints(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  product_name text NOT NULL,
  description text NOT NULL,
  charge_amount numeric(12,2) NOT NULL CHECK (charge_amount > 0),
  created_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_service_charges_updated_at
  BEFORE UPDATE ON public.service_charges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 17. Service Charge Payments (append-only)
CREATE TABLE public.service_charge_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_charge_id uuid NOT NULL REFERENCES public.service_charges(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL,
  method text NOT NULL,
  note text,
  recorded_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  recorded_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 18. Activity Logs
CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  showroom_id uuid REFERENCES public.showrooms(id) ON DELETE SET NULL,
  showroom_code text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN ('payment', 'invoice', 'form', 'warranty', 'admin')
  ),
  message text NOT NULL,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  invoice_no text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 19. Derived Financial & Operational Views (security_invoker = true so RLS applies)
CREATE OR REPLACE VIEW public.v_invoice_financials
WITH (security_invoker = true) AS
WITH item_totals AS (
  SELECT
    invoice_id,
    COALESCE(SUM(quantity * unit_price), 0)::numeric(12,2) AS subtotal
  FROM public.invoice_items
  GROUP BY invoice_id
),
payment_totals AS (
  SELECT
    invoice_id,
    COALESCE(SUM(amount), 0)::numeric(12,2) AS paid_amount
  FROM public.invoice_payments
  GROUP BY invoice_id
)
SELECT
  i.id AS invoice_id,
  i.invoice_no,
  i.showroom_id,
  i.status,
  i.voided,
  COALESCE(it.subtotal, 0)::numeric(12,2) AS subtotal,
  ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)::numeric(12,2) AS vat_amount,
  GREATEST(
    0,
    COALESCE(it.subtotal, 0)
      + i.delivery_fee
      + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
      - i.discount
  )::numeric(12,2) AS grand_total,
  COALESCE(pt.paid_amount, 0)::numeric(12,2) AS paid_amount,
  GREATEST(
    0,
    GREATEST(
      0,
      COALESCE(it.subtotal, 0)
        + i.delivery_fee
        + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
        - i.discount
    ) - COALESCE(pt.paid_amount, 0)
  )::numeric(12,2) AS due_amount,
  CASE
    WHEN GREATEST(
      0,
      COALESCE(it.subtotal, 0)
        + i.delivery_fee
        + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
        - i.discount
    ) > 0
    AND COALESCE(pt.paid_amount, 0) >= GREATEST(
      0,
      COALESCE(it.subtotal, 0)
        + i.delivery_fee
        + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
        - i.discount
    ) THEN 'Paid'
    WHEN COALESCE(pt.paid_amount, 0) > 0 THEN 'Partially Paid'
    ELSE 'Due'
  END AS payment_status
FROM public.invoices i
LEFT JOIN item_totals it ON it.invoice_id = i.id
LEFT JOIN payment_totals pt ON pt.invoice_id = i.id;

CREATE OR REPLACE VIEW public.v_service_charge_summary
WITH (security_invoker = true) AS
WITH sp_agg AS (
  SELECT
    service_charge_id,
    COALESCE(SUM(amount), 0)::numeric(12,2) AS amount_paid,
    (ARRAY_AGG(method ORDER BY payment_date DESC, created_at DESC))[1] AS latest_method,
    (ARRAY_AGG(payment_date ORDER BY payment_date DESC, created_at DESC))[1] AS latest_payment_date
  FROM public.service_charge_payments
  GROUP BY service_charge_id
)
SELECT
  sc.id AS service_charge_id,
  sc.service_code,
  sc.complaint_id,
  sc.showroom_id,
  sc.customer_id,
  sc.invoice_id,
  sc.charge_amount,
  COALESCE(sp.amount_paid, 0)::numeric(12,2) AS amount_paid,
  GREATEST(0, sc.charge_amount - COALESCE(sp.amount_paid, 0))::numeric(12,2) AS remaining_amount,
  CASE
    WHEN sc.charge_amount > 0 AND COALESCE(sp.amount_paid, 0) >= sc.charge_amount THEN 'Paid'
    WHEN COALESCE(sp.amount_paid, 0) > 0 THEN 'Partially Paid'
    ELSE 'Unpaid'
  END AS payment_status,
  COALESCE(sp.latest_method, CASE WHEN COALESCE(sp.amount_paid, 0) > 0 THEN 'Showroom Payment' ELSE 'Not Paid Yet' END) AS payment_method,
  sp.latest_payment_date AS payment_date
FROM public.service_charges sc
LEFT JOIN sp_agg sp ON sp.service_charge_id = sc.id;

CREATE OR REPLACE VIEW public.v_operational_alerts
WITH (security_invoker = true) AS
SELECT
  'overdue_delivery'::text AS alert_type,
  i.id AS ref_id,
  i.showroom_id,
  i.invoice_no AS title_ref,
  i.customer_name_snapshot AS detail_text,
  i.expected_delivery_date::timestamptz AS alert_at
FROM public.invoices i
WHERE NOT i.voided
  AND i.delivery_status = 'Overdue'
UNION ALL
SELECT
  'active_complaint'::text AS alert_type,
  wc.id AS ref_id,
  wc.showroom_id,
  wc.complaint_code AS title_ref,
  w.product_name AS detail_text,
  wc.created_at AS alert_at
FROM public.warranty_complaints wc
JOIN public.warranties w ON w.id = wc.warranty_id
WHERE wc.status IN ('New Complaint', 'Accepted / In Progress')
UNION ALL
SELECT
  'outstanding_balance'::text AS alert_type,
  vf.invoice_id AS ref_id,
  vf.showroom_id,
  vf.invoice_no AS title_ref,
  ('Due: ' || vf.due_amount::text)::text AS detail_text,
  i.created_at AS alert_at
FROM public.v_invoice_financials vf
JOIN public.invoices i ON i.id = vf.invoice_id
WHERE NOT vf.voided
  AND vf.status = 'Finalized'
  AND vf.due_amount > 0;
