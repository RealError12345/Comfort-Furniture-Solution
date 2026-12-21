-- Migration 0005: Indexes, Role Helper Functions, and Integrity Guardrail Triggers
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- ============================================================================
-- 1. PERFORMANCE & SEARCH INDEXES
-- ============================================================================
CREATE INDEX idx_customers_normalized_phone ON public.customers (normalized_phone);
CREATE INDEX idx_customers_name_trgm ON public.customers USING gin (name gin_trgm_ops);
CREATE INDEX idx_customers_address_trgm ON public.customers USING gin (address gin_trgm_ops);

CREATE INDEX idx_staff_profiles_showroom_status ON public.staff_profiles (showroom_id, status);

CREATE INDEX idx_invoices_showroom_date ON public.invoices (showroom_id, invoice_date DESC);
CREATE INDEX idx_invoices_customer ON public.invoices (customer_id);
CREATE INDEX idx_invoices_delivery_active ON public.invoices (delivery_status) WHERE NOT voided;
CREATE INDEX idx_invoices_status ON public.invoices (status);

CREATE INDEX idx_invoice_items_invoice_sort ON public.invoice_items (invoice_id, sort_order);
CREATE INDEX idx_invoice_items_ref_staff ON public.invoice_items (referred_by_staff_id);
CREATE INDEX idx_invoice_items_showroom ON public.invoice_items (showroom_id);

CREATE INDEX idx_invoice_payments_invoice_date ON public.invoice_payments (invoice_id, payment_date DESC);
CREATE INDEX idx_invoice_payments_showroom ON public.invoice_payments (showroom_id, created_at DESC);
CREATE INDEX idx_invoice_revisions_invoice_date ON public.invoice_revisions (invoice_id, revision_date DESC);

CREATE INDEX idx_warranties_showroom_delivery ON public.warranties (showroom_id, delivery_date);
CREATE INDEX idx_warranties_invoice ON public.warranties (invoice_id);
CREATE INDEX idx_warranties_customer ON public.warranties (customer_id);

CREATE INDEX idx_warranty_complaints_showroom_status ON public.warranty_complaints (showroom_id, status, complaint_date DESC);
CREATE INDEX idx_warranty_complaints_warranty ON public.warranty_complaints (warranty_id);
CREATE INDEX idx_warranty_complaint_logs_complaint ON public.warranty_complaint_logs (complaint_id, created_at DESC);

CREATE INDEX idx_service_charges_showroom ON public.service_charges (showroom_id, created_at DESC);
CREATE INDEX idx_service_charge_payments_charge ON public.service_charge_payments (service_charge_id, created_at DESC);

CREATE INDEX idx_activity_logs_showroom_created ON public.activity_logs (showroom_id, created_at DESC);
CREATE INDEX idx_activity_logs_type_created ON public.activity_logs (event_type, created_at DESC);

-- ============================================================================
-- 2. SECURITY DEFINER ROLE & SHOWROOM HELPERS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles
    WHERE id = auth.uid()
      AND status = 'Active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles
    WHERE id = auth.uid()
      AND status = 'Active'
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_showroom_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT showroom_id
  FROM public.staff_profiles
  WHERE id = auth.uid()
    AND status = 'Active';
$$;

CREATE OR REPLACE FUNCTION public.current_showroom_code()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sr.code
  FROM public.staff_profiles sp
  JOIN public.showrooms sr ON sr.id = sp.showroom_id
  WHERE sp.id = auth.uid()
    AND sp.status = 'Active';
$$;

-- ============================================================================
-- 3. INTEGRITY & BUSINESS-RULE GUARDRAIL TRIGGERS
-- ============================================================================

-- A. Prevent Staff from changing own role, showroom, status, username, or email
CREATE OR REPLACE FUNCTION public.guard_staff_profile_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.showroom_id IS DISTINCT FROM OLD.showroom_id
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.username IS DISTINCT FROM OLD.username
       OR NEW.login_email IS DISTINCT FROM OLD.login_email THEN
      RAISE EXCEPTION 'Only Central Admin can modify staff role, showroom assignment, status, or login identity.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_staff_profile_update
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_staff_profile_update();

-- B. Invoice guardrails (void lock, showroom immutability, delivery date lock, draft-only delete)
CREATE OR REPLACE FUNCTION public.guard_invoices_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only Central Admin can delete draft invoices.';
    END IF;
    IF OLD.status <> 'Draft' THEN
      RAISE EXCEPTION 'Only Draft invoices can be deleted. Finalized invoices must be Voided.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.voided THEN
      RAISE EXCEPTION 'Voided invoices are immutable and cannot be modified.';
    END IF;

    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      IF NEW.showroom_id IS DISTINCT FROM OLD.showroom_id THEN
        RAISE EXCEPTION 'Staff cannot move an invoice to another showroom.';
      END IF;
      IF NEW.invoice_no IS DISTINCT FROM OLD.invoice_no AND OLD.status = 'Finalized' THEN
        RAISE EXCEPTION 'Finalized invoice numbers are locked.';
      END IF;
      IF NEW.voided IS DISTINCT FROM OLD.voided AND NEW.voided = true THEN
        RAISE EXCEPTION 'Only Central Admin can void an invoice.';
      END IF;
      IF OLD.delivery_status = 'Delivered' AND OLD.actual_delivery_date IS NOT NULL THEN
        IF NEW.delivery_status <> 'Delivered' OR NEW.actual_delivery_date IS DISTINCT FROM OLD.actual_delivery_date THEN
          RAISE EXCEPTION 'Only Central Admin can correct a confirmed actual delivery date.';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_invoices_mutation
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_invoices_mutation();

-- C. Invoice items showroom consistency, finalized deletion lock, and delivery date lock
CREATE OR REPLACE FUNCTION public.guard_invoice_items_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_inv_showroom uuid;
  v_inv_status text;
  v_inv_voided boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT showroom_id, status, voided
      INTO v_inv_showroom, v_inv_status, v_inv_voided
    FROM public.invoices
    WHERE id = OLD.invoice_id;

    IF v_inv_voided THEN
      RAISE EXCEPTION 'Cannot delete items from a voided invoice.';
    END IF;
    IF v_inv_status = 'Finalized' AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Staff cannot remove items from a finalized invoice.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT showroom_id, status, voided
    INTO v_inv_showroom, v_inv_status, v_inv_voided
  FROM public.invoices
  WHERE id = NEW.invoice_id;

  IF v_inv_showroom IS NULL THEN
    RAISE EXCEPTION 'Parent invoice % does not exist.', NEW.invoice_id;
  END IF;
  IF v_inv_voided THEN
    RAISE EXCEPTION 'Cannot add or edit items on a voided invoice.';
  END IF;

  NEW.showroom_id := v_inv_showroom;

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF OLD.delivery_status = 'Delivered' AND OLD.actual_delivery_date IS NOT NULL THEN
      IF NEW.delivery_status <> 'Delivered' OR NEW.actual_delivery_date IS DISTINCT FROM OLD.actual_delivery_date THEN
        RAISE EXCEPTION 'Only Central Admin can correct a confirmed product delivery date.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_invoice_items_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_invoice_items_mutation();

-- D. Enforce form type matching and showroom_id sync for Bed & Sofa Order Forms
CREATE OR REPLACE FUNCTION public.guard_order_form_type()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_kind text;
  v_showroom uuid;
  v_expected_kind text := TG_ARGV[0];
BEGIN
  SELECT item_kind, showroom_id INTO v_kind, v_showroom
  FROM public.invoice_items
  WHERE id = NEW.invoice_item_id;

  IF v_kind IS NULL THEN
    RAISE EXCEPTION 'Parent invoice_item % not found.', NEW.invoice_item_id;
  END IF;
  IF v_kind <> v_expected_kind THEN
    RAISE EXCEPTION 'Order form type mismatch: expected %, got %.', v_expected_kind, v_kind;
  END IF;
  NEW.showroom_id := v_showroom;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_bed_form_type
  BEFORE INSERT OR UPDATE ON public.bed_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_form_type('bed');

CREATE TRIGGER trg_guard_sofa_form_type
  BEFORE INSERT OR UPDATE ON public.sofa_order_forms
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_form_type('sofa');

-- E. Sync showroom_id on invoice_payments and invoice_revisions from parent invoice
CREATE OR REPLACE FUNCTION public.sync_invoice_child_showroom()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_showroom uuid;
  v_voided boolean;
BEGIN
  SELECT showroom_id, voided INTO v_showroom, v_voided
  FROM public.invoices
  WHERE id = NEW.invoice_id;

  IF v_showroom IS NULL THEN
    RAISE EXCEPTION 'Parent invoice % not found.', NEW.invoice_id;
  END IF;
  IF TG_TABLE_NAME = 'invoice_payments' AND v_voided THEN
    RAISE EXCEPTION 'Cannot record payments on a voided invoice.';
  END IF;

  NEW.showroom_id := v_showroom;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_invoice_payment_showroom
  BEFORE INSERT ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION public.sync_invoice_child_showroom();

CREATE TRIGGER trg_sync_invoice_revision_showroom
  BEFORE INSERT ON public.invoice_revisions
  FOR EACH ROW EXECUTE FUNCTION public.sync_invoice_child_showroom();

-- F. Sync showroom_id on warranty_complaints, warranty_complaint_logs, service_charges, service_charge_payments
CREATE OR REPLACE FUNCTION public.sync_warranty_child_showroom()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_showroom uuid;
BEGIN
  IF TG_TABLE_NAME = 'warranty_complaints' THEN
    SELECT showroom_id INTO v_showroom FROM public.warranties WHERE id = NEW.warranty_id;
  ELSIF TG_TABLE_NAME = 'warranty_complaint_logs' THEN
    SELECT showroom_id INTO v_showroom FROM public.warranty_complaints WHERE id = NEW.complaint_id;
  ELSIF TG_TABLE_NAME = 'service_charges' THEN
    SELECT showroom_id INTO v_showroom FROM public.warranty_complaints WHERE id = NEW.complaint_id;
  ELSIF TG_TABLE_NAME = 'service_charge_payments' THEN
    SELECT showroom_id INTO v_showroom FROM public.service_charges WHERE id = NEW.service_charge_id;
  END IF;

  IF v_showroom IS NULL THEN
    RAISE EXCEPTION 'Parent record not found for %.', TG_TABLE_NAME;
  END IF;

  NEW.showroom_id := v_showroom;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_complaint_showroom
  BEFORE INSERT OR UPDATE ON public.warranty_complaints
  FOR EACH ROW EXECUTE FUNCTION public.sync_warranty_child_showroom();

CREATE TRIGGER trg_sync_complaint_log_showroom
  BEFORE INSERT ON public.warranty_complaint_logs
  FOR EACH ROW EXECUTE FUNCTION public.sync_warranty_child_showroom();

CREATE TRIGGER trg_sync_service_charge_showroom
  BEFORE INSERT OR UPDATE ON public.service_charges
  FOR EACH ROW EXECUTE FUNCTION public.sync_warranty_child_showroom();

CREATE TRIGGER trg_sync_service_charge_payment_showroom
  BEFORE INSERT ON public.service_charge_payments
  FOR EACH ROW EXECUTE FUNCTION public.sync_warranty_child_showroom();
