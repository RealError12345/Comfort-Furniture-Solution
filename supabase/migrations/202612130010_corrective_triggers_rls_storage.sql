-- Migration 0010: Corrective guardrail triggers, RLS hardening, and storage protections.
-- COMFORT FURNITURE SOLUTION — Corrective Migration (preserves 0001-0008 history)

-- 1. Update guard_invoices_mutation:
--    - Preserve created_by & showroom_id
--    - Allow staff to edit finalized invoices ONLY via audited RPCs (with non-empty reason)
--    - Allow Draft edits directly without a reason
--    - Keep voiding Admin-only; lock voided invoices permanently
CREATE OR REPLACE FUNCTION public.guard_invoices_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_in_rpc boolean := current_setting('cfs.in_rpc', true) = '1';
  v_reason text := NULLIF(trim(COALESCE(current_setting('cfs.edit_reason', true), '')), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'Finalized' THEN
      RAISE EXCEPTION 'Finalized invoices cannot be deleted; use Admin voiding instead.';
    END IF;
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only Admin can delete draft invoices.';
    END IF;
    RETURN OLD;
  END IF;

  -- Preserve immutable identity & ownership fields
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Original invoice creator (created_by) cannot be modified.';
  END IF;
  IF NEW.showroom_id IS DISTINCT FROM OLD.showroom_id THEN
    RAISE EXCEPTION 'Invoice showroom_id cannot be modified.';
  END IF;

  -- Locked once voided
  IF OLD.voided THEN
    RAISE EXCEPTION 'Voided invoices are immutable and cannot be modified.';
  END IF;

  -- Voiding is Admin-only and must happen via rpc_void_invoice
  IF NEW.voided IS DISTINCT FROM OLD.voided
     OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
     OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
     OR NEW.void_reason IS DISTINCT FROM OLD.void_reason THEN
    IF NOT public.is_admin() OR NOT v_in_rpc THEN
      RAISE EXCEPTION 'Only Admin can void an invoice via rpc_void_invoice.';
    END IF;
    RETURN NEW;
  END IF;

  -- Finalization & sequential invoice_no must happen via rpc_finalize_invoice
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.invoice_no IS DISTINCT FROM OLD.invoice_no) THEN
    IF NOT v_in_rpc THEN
      RAISE EXCEPTION 'Invoice status and invoice_no can only be finalized via rpc_finalize_invoice.';
    END IF;
  END IF;

  -- Finalized invoice edits require audited RPC + non-empty reason
  IF OLD.status = 'Finalized' THEN
    IF NOT v_in_rpc OR v_reason IS NULL THEN
      RAISE EXCEPTION 'Finalized invoice edits require a non-empty reason via an audited RPC.';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    NEW.last_edited_by := auth.uid();
    NEW.last_edited_at := now();
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Admin notification trigger on invoice creation
CREATE OR REPLACE FUNCTION public.notify_admin_on_invoice_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sr_code text;
BEGIN
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = NEW.showroom_id;

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name
  ) VALUES (
    NEW.showroom_id,
    v_sr_code,
    'invoice_created',
    'Invoice Created: ' || NEW.invoice_no,
    COALESCE(NULLIF(NEW.salesperson_name, ''), 'Staff') || ' created ' || NEW.invoice_no || ' for ' || NEW.customer_name_snapshot,
    'invoice',
    NEW.id,
    COALESCE(NEW.created_by, auth.uid()),
    COALESCE(NEW.salesperson_name, '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_admin_on_invoice_insert ON public.invoices;
CREATE TRIGGER trg_notify_admin_on_invoice_insert
  AFTER INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_on_invoice_insert();

-- 3. Update guard_invoice_items_mutation:
--    - Allow staff to edit finalized items & delivery dates via audited RPCs (with reason)
--    - Validate referred_by_staff_id belongs to active staff in same showroom (or active admin)
--    - Prevent item_kind change if bed_order_forms or sofa_order_forms row exists
CREATE OR REPLACE FUNCTION public.guard_invoice_items_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv_id uuid;
  v_status text;
  v_voided boolean;
  v_in_rpc boolean := current_setting('cfs.in_rpc', true) = '1';
  v_reason text := NULLIF(trim(COALESCE(current_setting('cfs.edit_reason', true), '')), '');
  v_ref_ok boolean;
BEGIN
  v_inv_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  SELECT status, voided INTO v_status, v_voided
  FROM public.invoices WHERE id = v_inv_id;

  IF v_voided THEN
    RAISE EXCEPTION 'Cannot modify items on a voided invoice.';
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.referred_by_staff_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.staff_profiles sp
      WHERE sp.id = NEW.referred_by_staff_id
        AND sp.status = 'Active'
        AND (sp.role = 'admin' OR sp.showroom_id = NEW.showroom_id)
    ) INTO v_ref_ok;
    IF NOT v_ref_ok THEN
      RAISE EXCEPTION 'Referred staff member must be active and belong to this showroom.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.item_kind IS DISTINCT FROM OLD.item_kind THEN
    IF EXISTS (SELECT 1 FROM public.bed_order_forms WHERE invoice_item_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.sofa_order_forms WHERE invoice_item_id = OLD.id) THEN
      RAISE EXCEPTION 'Cannot change item_kind while an attached Bed or Sofa order form exists.';
    END IF;
  END IF;

  IF v_status = 'Finalized' THEN
    IF TG_OP = 'DELETE' AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only Admin can remove items from a finalized invoice.';
    END IF;
    IF NOT v_in_rpc OR v_reason IS NULL THEN
      RAISE EXCEPTION 'Modifications to finalized invoice items require a non-empty reason via an audited RPC.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Guard bed_order_forms and sofa_order_forms edits on finalized/voided invoices
CREATE OR REPLACE FUNCTION public.guard_order_form_finalized_edit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item_id uuid := COALESCE(NEW.invoice_item_id, OLD.invoice_item_id);
  v_status text;
  v_voided boolean;
  v_in_rpc boolean := current_setting('cfs.in_rpc', true) = '1';
  v_reason text := NULLIF(trim(COALESCE(current_setting('cfs.edit_reason', true), '')), '');
BEGIN
  SELECT i.status, i.voided
    INTO v_status, v_voided
  FROM public.invoice_items ii
  JOIN public.invoices i ON i.id = ii.invoice_id
  WHERE ii.id = v_item_id;

  IF v_voided THEN
    RAISE EXCEPTION 'Cannot modify order forms on a voided invoice.';
  END IF;

  IF v_status = 'Finalized' AND (NOT v_in_rpc OR v_reason IS NULL) THEN
    RAISE EXCEPTION 'Edits to order forms on a finalized invoice require a non-empty reason via an audited RPC.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_bed_form_finalized ON public.bed_order_forms;
CREATE TRIGGER trg_guard_bed_form_finalized
  BEFORE INSERT OR UPDATE OR DELETE ON public.bed_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_form_finalized_edit();

DROP TRIGGER IF EXISTS trg_guard_sofa_form_finalized ON public.sofa_order_forms;
CREATE TRIGGER trg_guard_sofa_form_finalized
  BEFORE INSERT OR UPDATE OR DELETE ON public.sofa_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_form_finalized_edit();

-- 5. Protect warranties from direct client writes (only RPCs may write/update warranties)
CREATE OR REPLACE FUNCTION public.guard_warranties_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('cfs.in_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Warranties can only be created or updated through audited system RPCs.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_warranties_mutation ON public.warranties;
CREATE TRIGGER trg_guard_warranties_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON public.warranties
  FOR EACH ROW EXECUTE FUNCTION public.guard_warranties_mutation();

-- 6. Protect service_charges from lowering charge_amount below paid total & actor spoofing
CREATE OR REPLACE FUNCTION public.guard_service_charges_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paid numeric(12,2);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
      NEW.updated_by := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'service_charges.created_by cannot be modified.';
  END IF;
  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
  END IF;

  SELECT COALESCE(SUM(amount), 0)::numeric(12,2)
    INTO v_paid
  FROM public.service_charge_payments
  WHERE service_charge_id = NEW.id;

  IF NEW.charge_amount < v_paid THEN
    RAISE EXCEPTION 'Service charge amount (BDT %) cannot be less than already collected payments (BDT %).', NEW.charge_amount, v_paid;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_service_charges_mutation ON public.service_charges;
CREATE TRIGGER trg_guard_service_charges_mutation
  BEFORE INSERT OR UPDATE ON public.service_charges
  FOR EACH ROW EXECUTE FUNCTION public.guard_service_charges_mutation();

-- 7. Protect warranty_complaints actor fields, rejection reason, and notify Admin on insert
CREATE OR REPLACE FUNCTION public.guard_warranty_complaints_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
      NEW.updated_by := auth.uid();
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'warranty_complaints.created_by cannot be modified.';
  END IF;
  IF auth.uid() IS NOT NULL THEN
    NEW.updated_by := auth.uid();
  END IF;

  IF NEW.status = 'Rejected' AND NULLIF(trim(COALESCE(NEW.rejection_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A rejection reason is required when rejecting a warranty complaint.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_warranty_complaints_mutation ON public.warranty_complaints;
CREATE TRIGGER trg_guard_warranty_complaints_mutation
  BEFORE INSERT OR UPDATE ON public.warranty_complaints
  FOR EACH ROW EXECUTE FUNCTION public.guard_warranty_complaints_mutation();

CREATE OR REPLACE FUNCTION public.notify_admin_on_complaint_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sr_code text;
BEGIN
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = NEW.showroom_id;
  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id
  ) VALUES (
    NEW.showroom_id,
    v_sr_code,
    'warranty_complaint',
    'Warranty Complaint: ' || NEW.complaint_code,
    'New complaint ' || NEW.complaint_code || ' logged (' || LEFT(NEW.problem_desc, 120) || ')',
    'warranty_complaint',
    NEW.id,
    COALESCE(NEW.created_by, auth.uid())
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_admin_on_complaint_insert ON public.warranty_complaints;
CREATE TRIGGER trg_notify_admin_on_complaint_insert
  AFTER INSERT ON public.warranty_complaints
  FOR EACH ROW EXECUTE FUNCTION public.notify_admin_on_complaint_insert();

-- 8. Tighten RLS policies: revoke direct client INSERT/UPDATE on immutable ledgers, logs, and warranties
DROP POLICY IF EXISTS invoice_payments_insert ON public.invoice_payments;
DROP POLICY IF EXISTS invoice_revisions_insert ON public.invoice_revisions;
DROP POLICY IF EXISTS warranty_complaint_logs_insert ON public.warranty_complaint_logs;
DROP POLICY IF EXISTS service_charge_payments_insert ON public.service_charge_payments;
DROP POLICY IF EXISTS activity_logs_insert ON public.activity_logs;
DROP POLICY IF EXISTS warranties_insert ON public.warranties;
DROP POLICY IF EXISTS warranties_update ON public.warranties;

-- Tighten invoices_insert to force Draft + non-voided + real creator
DROP POLICY IF EXISTS invoices_insert ON public.invoices;
CREATE POLICY invoices_insert ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
    AND status = 'Draft'
    AND voided = false
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- RLS for payment_reversal_requests
ALTER TABLE public.payment_reversal_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reversal_requests_select ON public.payment_reversal_requests;
CREATE POLICY reversal_requests_select ON public.payment_reversal_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  );

-- RLS for admin_notifications (Admin only)
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_notifications_select ON public.admin_notifications;
CREATE POLICY admin_notifications_select ON public.admin_notifications
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS admin_notifications_update ON public.admin_notifications;
CREATE POLICY admin_notifications_update ON public.admin_notifications
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 9. Tighten storage UPDATE policies so staff cannot silently overwrite existing signatures/drawings
DROP POLICY IF EXISTS storage_showroom_update ON storage.objects;
DROP POLICY IF EXISTS order_media_update ON storage.objects;
CREATE POLICY order_media_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'order-media' AND public.is_admin())
  WITH CHECK (bucket_id = 'order-media' AND public.is_admin());

DROP POLICY IF EXISTS warranty_photos_update ON storage.objects;
CREATE POLICY warranty_photos_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'warranty-photos' AND public.is_admin())
  WITH CHECK (bucket_id = 'warranty-photos' AND public.is_admin());
