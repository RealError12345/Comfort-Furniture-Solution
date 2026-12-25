-- A finalized invoice's total can never be lowered below the money already paid on it.
BEGIN;

CREATE OR REPLACE FUNCTION public._assert_total_covers_paid(
  p_invoice_id uuid, p_old_sub numeric, p_new_sub numeric,
  p_old public.invoices, p_new public.invoices
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old numeric(12,2);
  v_new numeric(12,2);
  v_paid numeric(12,2);
BEGIN
  v_old := GREATEST(0, p_old_sub + ROUND(p_old_sub * (p_old.vat_rate / 100.0), 2) + p_old.delivery_fee - p_old.discount);
  v_new := GREATEST(0, p_new_sub + ROUND(p_new_sub * (p_new.vat_rate / 100.0), 2) + p_new.delivery_fee - p_new.discount);
  SELECT COALESCE(SUM(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = p_invoice_id;
  IF v_new < v_old AND v_new < v_paid THEN
    RAISE EXCEPTION 'The new invoice total (BDT %) is less than the amount already paid (BDT %). Reverse the extra payment first.', v_new, v_paid;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._assert_total_covers_paid(uuid, numeric, numeric, public.invoices, public.invoices) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_invoice_total() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_sub numeric;
BEGIN
  IF NEW.status = 'Finalized' AND NOT NEW.voided THEN
    SELECT COALESCE(SUM(quantity * unit_price), 0) INTO v_sub FROM public.invoice_items WHERE invoice_id = NEW.id;
    PERFORM public._assert_total_covers_paid(NEW.id, v_sub, v_sub, OLD, NEW);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_invoice_item_total() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invoices;
  v_old_sub numeric;
  v_new_sub numeric;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = OLD.invoice_id;
  IF FOUND AND v_inv.status = 'Finalized' AND NOT v_inv.voided THEN
    SELECT COALESCE(SUM(quantity * unit_price), 0) INTO v_old_sub FROM public.invoice_items WHERE invoice_id = OLD.invoice_id;
    v_new_sub := v_old_sub - OLD.quantity * OLD.unit_price;
    IF TG_OP = 'UPDATE' THEN v_new_sub := v_new_sub + NEW.quantity * NEW.unit_price; END IF;
    PERFORM public._assert_total_covers_paid(v_inv.id, v_old_sub, v_new_sub, v_inv, v_inv);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_invoice_total ON public.invoices;
CREATE TRIGGER guard_invoice_total BEFORE UPDATE OF vat_rate, discount, delivery_fee ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_total();
DROP TRIGGER IF EXISTS guard_invoice_item_total ON public.invoice_items;
CREATE TRIGGER guard_invoice_item_total BEFORE UPDATE OF quantity, unit_price OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_item_total();
COMMIT;
