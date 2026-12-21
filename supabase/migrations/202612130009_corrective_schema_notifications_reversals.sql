-- Migration 0009: Corrective schema updates, payment reversals, persistent admin notifications,
-- item expected delivery dates, warranty expiry view, and terms seed.
-- COMFORT FURNITURE SOLUTION — Corrective Migration (preserves 0001-0008 history)

-- 1. Item-level expected delivery date
ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS expected_delivery_date date;

-- 2. Reversal sequence counter on showroom_sequences
ALTER TABLE public.showroom_sequences
  ADD COLUMN IF NOT EXISTS next_reversal_seq integer NOT NULL DEFAULT 1 CHECK (next_reversal_seq >= 1);

-- 3. Append-only reversal support on invoice_payments
ALTER TABLE public.invoice_payments
  ADD COLUMN IF NOT EXISTS entry_type text NOT NULL DEFAULT 'payment',
  ADD COLUMN IF NOT EXISTS reversed_payment_id uuid REFERENCES public.invoice_payments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

DO $$
DECLARE
  v_con text;
BEGIN
  SELECT c.conname INTO v_con
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'invoice_payments'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%amount > 0%';

  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.invoice_payments DROP CONSTRAINT %I', v_con);
  END IF;
END $$;

ALTER TABLE public.invoice_payments
  DROP CONSTRAINT IF EXISTS chk_invoice_payments_entry_type,
  ADD CONSTRAINT chk_invoice_payments_entry_type CHECK (entry_type IN ('payment', 'reversal')),
  DROP CONSTRAINT IF EXISTS chk_invoice_payments_amount_by_type,
  ADD CONSTRAINT chk_invoice_payments_amount_by_type CHECK (
    (entry_type = 'payment' AND amount > 0 AND reversed_payment_id IS NULL)
    OR (
      entry_type = 'reversal'
      AND amount < 0
      AND reversed_payment_id IS NOT NULL
      AND NULLIF(trim(COALESCE(reversal_reason, '')), '') IS NOT NULL
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS ux_invoice_payments_reversed_once
  ON public.invoice_payments (reversed_payment_id)
  WHERE reversed_payment_id IS NOT NULL;

-- 4. Append-only reversal support on service_charge_payments
ALTER TABLE public.service_charge_payments
  ADD COLUMN IF NOT EXISTS entry_type text NOT NULL DEFAULT 'payment',
  ADD COLUMN IF NOT EXISTS reversed_payment_id uuid REFERENCES public.service_charge_payments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

DO $$
DECLARE
  v_con text;
BEGIN
  SELECT c.conname INTO v_con
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'service_charge_payments'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%amount > 0%';

  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.service_charge_payments DROP CONSTRAINT %I', v_con);
  END IF;
END $$;

ALTER TABLE public.service_charge_payments
  DROP CONSTRAINT IF EXISTS chk_service_payments_entry_type,
  ADD CONSTRAINT chk_service_payments_entry_type CHECK (entry_type IN ('payment', 'reversal')),
  DROP CONSTRAINT IF EXISTS chk_service_payments_amount_by_type,
  ADD CONSTRAINT chk_service_payments_amount_by_type CHECK (
    (entry_type = 'payment' AND amount > 0 AND reversed_payment_id IS NULL)
    OR (
      entry_type = 'reversal'
      AND amount < 0
      AND reversed_payment_id IS NOT NULL
      AND NULLIF(trim(COALESCE(reversal_reason, '')), '') IS NOT NULL
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS ux_service_charge_payments_reversed_once
  ON public.service_charge_payments (reversed_payment_id)
  WHERE reversed_payment_id IS NOT NULL;

-- 5. Payment Reversal Requests (Staff requests with reason -> Admin approves/executes)
CREATE TABLE IF NOT EXISTS public.payment_reversal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code text NOT NULL UNIQUE,
  target_type text NOT NULL CHECK (target_type IN ('invoice_payment', 'service_charge_payment')),
  invoice_payment_id uuid REFERENCES public.invoice_payments(id) ON DELETE RESTRICT,
  service_charge_payment_id uuid REFERENCES public.service_charge_payments(id) ON DELETE RESTRICT,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  requested_by_name text NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  reviewed_by uuid REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  reviewed_by_name text,
  reviewed_at timestamptz,
  review_note text,
  resulting_reversal_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reversal_target CHECK (
    (target_type = 'invoice_payment' AND invoice_payment_id IS NOT NULL AND service_charge_payment_id IS NULL)
    OR (target_type = 'service_charge_payment' AND service_charge_payment_id IS NOT NULL AND invoice_payment_id IS NULL)
  )
);

DROP TRIGGER IF EXISTS trg_payment_reversal_requests_updated_at ON public.payment_reversal_requests;
CREATE TRIGGER trg_payment_reversal_requests_updated_at
  BEFORE UPDATE ON public.payment_reversal_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_reversal_requests_showroom_status
  ON public.payment_reversal_requests (showroom_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS ux_reversal_pending_invoice_payment
  ON public.payment_reversal_requests (invoice_payment_id)
  WHERE invoice_payment_id IS NOT NULL AND status = 'Pending';

CREATE UNIQUE INDEX IF NOT EXISTS ux_reversal_pending_service_payment
  ON public.payment_reversal_requests (service_charge_payment_id)
  WHERE service_charge_payment_id IS NOT NULL AND status = 'Pending';

-- 6. Persistent Admin Notifications Table
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  showroom_id uuid REFERENCES public.showrooms(id) ON DELETE CASCADE,
  showroom_code text,
  event_type text NOT NULL CHECK (
    event_type IN (
      'invoice_created',
      'invoice_finalized',
      'invoice_edited',
      'payment_recorded',
      'payment_reversal_requested',
      'payment_reversed',
      'delivery_updated',
      'invoice_voided',
      'warranty_complaint'
    )
  ),
  title text NOT NULL,
  message text NOT NULL,
  entity_type text,
  entity_id uuid,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  read_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_unread_created
  ON public.admin_notifications (is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_showroom_created
  ON public.admin_notifications (showroom_id, created_at DESC);

-- 7. Update v_invoice_financials to expose customer_credit_amount when grand_total < paid_amount.
-- NOTE: VAT is intentionally calculated on pre-discount subtotal (pending accountant confirmation).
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
    + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
    + i.delivery_fee
    - i.discount
  )::numeric(12,2) AS grand_total,
  COALESCE(pt.paid_amount, 0)::numeric(12,2) AS paid_amount,
  GREATEST(
    0,
    GREATEST(
      0,
      COALESCE(it.subtotal, 0)
      + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
      + i.delivery_fee
      - i.discount
    ) - COALESCE(pt.paid_amount, 0)
  )::numeric(12,2) AS due_amount,
  CASE
    WHEN GREATEST(
      0,
      COALESCE(it.subtotal, 0)
      + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
      + i.delivery_fee
      - i.discount
    ) <= 0 AND COALESCE(pt.paid_amount, 0) = 0 THEN 'Unpaid'
    WHEN COALESCE(pt.paid_amount, 0) >= GREATEST(
      0,
      COALESCE(it.subtotal, 0)
      + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
      + i.delivery_fee
      - i.discount
    ) THEN 'Paid'
    WHEN COALESCE(pt.paid_amount, 0) > 0 THEN 'Partial'
    ELSE 'Unpaid'
  END AS payment_status,
  GREATEST(
    0,
    COALESCE(pt.paid_amount, 0) - GREATEST(
      0,
      COALESCE(it.subtotal, 0)
      + ROUND(COALESCE(it.subtotal, 0) * (i.vat_rate / 100.0), 2)
      + i.delivery_fee
      - i.discount
    )
  )::numeric(12,2) AS customer_credit_amount,
  i.customer_id
FROM public.invoices i
LEFT JOIN item_totals it ON it.invoice_id = i.id
LEFT JOIN payment_totals pt ON pt.invoice_id = i.id;

-- 8. Warranty expiry view (supports any non-negative integer duration, including > 180 months)
CREATE OR REPLACE VIEW public.v_warranties_with_expiry
WITH (security_invoker = true) AS
SELECT
  w.*,
  CASE
    WHEN w.delivery_date IS NOT NULL AND w.duration_months > 0
      THEN (w.delivery_date + make_interval(months => w.duration_months))::date
    ELSE NULL
  END AS expiry_date,
  (
    w.is_active_record
    AND w.delivery_date IS NOT NULL
    AND w.duration_months > 0
    AND CURRENT_DATE <= (w.delivery_date + make_interval(months => w.duration_months))::date
  ) AS is_currently_valid
FROM public.warranties w;

-- 9. Seed fixed company Master Terms & Conditions if not already seeded
INSERT INTO public.company_settings (
  id, company_name, tagline, default_vat_rate, head_office_phone, head_office_email,
  terms_version, terms_body, warranty_note
) VALUES (
  1,
  'COMFORT FURNITURE SOLUTION',
  'Bespoke Beds, Sofas & Home Furnishings',
  7.50,
  '+880 1700-000000',
  'info@comfortfurnituresolution.com',
  'Master v1.0',
  '{
    "title": "MASTER TERMS & CONDITIONS",
    "clauses": [
      "All custom orders require advance payment before production begins.",
      "Warranty begins strictly on the actual product delivery date and covers manufacturing defects only.",
      "Service charges for out-of-warranty or customer-caused repairs are billed separately from original furniture invoices.",
      "Goods once delivered and signed off cannot be returned except under verified manufacturing defect claims."
    ]
  }'::jsonb,
  'Warranty begins on actual product delivery date. Complaints do not extend or alter warranty dates.'
)
ON CONFLICT (id) DO NOTHING;
