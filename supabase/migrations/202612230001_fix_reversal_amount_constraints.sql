-- Reversal rows store NEGATIVE amounts and are already validated by chk_*_amount_by_type.
-- The original "amount > 0" column checks were meant to be dropped by an earlier migration but its
-- text match missed them on newer Postgres versions, which made approving a payment reversal fail.
BEGIN;
ALTER TABLE public.invoice_payments DROP CONSTRAINT IF EXISTS invoice_payments_amount_check;
ALTER TABLE public.service_charge_payments DROP CONSTRAINT IF EXISTS service_charge_payments_amount_check;
COMMIT;
