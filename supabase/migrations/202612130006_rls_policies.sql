-- Migration 0006: Row Level Security (RLS) Policies (Idempotent / Safely Rerunnable)
-- COMFORT FURNITURE SOLUTION — Supabase PostgreSQL Foundation

-- Enable RLS on every public table
ALTER TABLE public.showrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.showroom_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bed_order_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sofa_order_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranty_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranty_complaint_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_charge_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- 1. Showrooms & Sequences
DROP POLICY IF EXISTS showrooms_select_active ON public.showrooms;
CREATE POLICY showrooms_select_active ON public.showrooms
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS showrooms_admin_write ON public.showrooms;
CREATE POLICY showrooms_admin_write ON public.showrooms
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS showroom_sequences_select ON public.showroom_sequences;
CREATE POLICY showroom_sequences_select ON public.showroom_sequences
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS showroom_sequences_admin_write ON public.showroom_sequences;
CREATE POLICY showroom_sequences_admin_write ON public.showroom_sequences
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Staff Profiles (Staff can view own profile + active colleagues in same showroom; Admin manages all)
DROP POLICY IF EXISTS staff_profiles_select ON public.staff_profiles;
CREATE POLICY staff_profiles_select ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR id = auth.uid()
    OR (public.is_active_staff() AND status = 'Active' AND showroom_id = public.current_showroom_id())
  );

DROP POLICY IF EXISTS staff_profiles_admin_insert ON public.staff_profiles;
CREATE POLICY staff_profiles_admin_insert ON public.staff_profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS staff_profiles_admin_update ON public.staff_profiles;
CREATE POLICY staff_profiles_admin_update ON public.staff_profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS staff_profiles_admin_delete ON public.staff_profiles;
CREATE POLICY staff_profiles_admin_delete ON public.staff_profiles
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 3. Company Settings & Product Catalogue
DROP POLICY IF EXISTS company_settings_select ON public.company_settings;
CREATE POLICY company_settings_select ON public.company_settings
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS company_settings_admin_write ON public.company_settings;
CREATE POLICY company_settings_admin_write ON public.company_settings
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS product_templates_select ON public.product_templates;
CREATE POLICY product_templates_select ON public.product_templates
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS product_templates_admin_write ON public.product_templates;
CREATE POLICY product_templates_admin_write ON public.product_templates
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. Shared Customers (shared across all showrooms)
DROP POLICY IF EXISTS customers_select ON public.customers;
CREATE POLICY customers_select ON public.customers
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS customers_insert ON public.customers;
CREATE POLICY customers_insert ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_staff());

DROP POLICY IF EXISTS customers_update ON public.customers;
CREATE POLICY customers_update ON public.customers
  FOR UPDATE TO authenticated
  USING (public.is_active_staff())
  WITH CHECK (public.is_active_staff());

DROP POLICY IF EXISTS customers_admin_delete ON public.customers;
CREATE POLICY customers_admin_delete ON public.customers
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 5. Invoices, Items & Order Forms (strictly showroom-scoped for Staff; all for Admin)
-- Staff can edit both Draft and Finalized non-voided invoices in their assigned showroom;
-- audited RPC + trigger guardrails enforce edit reasons and revision history on Finalized records.
DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS invoices_insert ON public.invoices;
CREATE POLICY invoices_insert ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
    AND status = 'Draft'
    AND voided = false
    AND (created_by IS NULL OR created_by = auth.uid())
  );

DROP POLICY IF EXISTS invoices_update ON public.invoices;
CREATE POLICY invoices_update ON public.invoices
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id() AND NOT voided))
  WITH CHECK (
    public.is_admin()
    OR (
      public.is_active_staff()
      AND showroom_id = public.current_showroom_id()
      AND NOT voided
    )
  );

DROP POLICY IF EXISTS invoices_admin_delete ON public.invoices;
CREATE POLICY invoices_admin_delete ON public.invoices
  FOR DELETE TO authenticated
  USING (public.is_admin() AND status = 'Draft');

DROP POLICY IF EXISTS invoice_items_select ON public.invoice_items;
CREATE POLICY invoice_items_select ON public.invoice_items
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS invoice_items_insert ON public.invoice_items;
CREATE POLICY invoice_items_insert ON public.invoice_items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS invoice_items_update ON public.invoice_items;
CREATE POLICY invoice_items_update ON public.invoice_items
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS invoice_items_delete ON public.invoice_items;
CREATE POLICY invoice_items_delete ON public.invoice_items
  FOR DELETE TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_staff()
      AND showroom_id = public.current_showroom_id()
      AND EXISTS (
        SELECT 1
        FROM public.invoices i
        WHERE i.id = invoice_items.invoice_id
          AND i.status = 'Draft'
          AND NOT i.voided
      )
    )
  );

-- Drop legacy FOR ALL policy if present from an earlier setup
DROP POLICY IF EXISTS bed_order_forms_write ON public.bed_order_forms;

DROP POLICY IF EXISTS bed_order_forms_select ON public.bed_order_forms;
CREATE POLICY bed_order_forms_select ON public.bed_order_forms
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS bed_order_forms_insert ON public.bed_order_forms;
CREATE POLICY bed_order_forms_insert ON public.bed_order_forms
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS bed_order_forms_update ON public.bed_order_forms;
CREATE POLICY bed_order_forms_update ON public.bed_order_forms
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS bed_order_forms_delete ON public.bed_order_forms;
CREATE POLICY bed_order_forms_delete ON public.bed_order_forms
  FOR DELETE TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_staff()
      AND showroom_id = public.current_showroom_id()
      AND EXISTS (
        SELECT 1
        FROM public.invoice_items ii
        JOIN public.invoices i ON i.id = ii.invoice_id
        WHERE ii.id = bed_order_forms.invoice_item_id
          AND i.status = 'Draft'
          AND NOT i.voided
      )
    )
  );

-- Drop legacy FOR ALL policy if present from an earlier setup
DROP POLICY IF EXISTS sofa_order_forms_write ON public.sofa_order_forms;

DROP POLICY IF EXISTS sofa_order_forms_select ON public.sofa_order_forms;
CREATE POLICY sofa_order_forms_select ON public.sofa_order_forms
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS sofa_order_forms_insert ON public.sofa_order_forms;
CREATE POLICY sofa_order_forms_insert ON public.sofa_order_forms
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS sofa_order_forms_update ON public.sofa_order_forms;
CREATE POLICY sofa_order_forms_update ON public.sofa_order_forms
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS sofa_order_forms_delete ON public.sofa_order_forms;
CREATE POLICY sofa_order_forms_delete ON public.sofa_order_forms
  FOR DELETE TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_staff()
      AND showroom_id = public.current_showroom_id()
      AND EXISTS (
        SELECT 1
        FROM public.invoice_items ii
        JOIN public.invoices i ON i.id = ii.invoice_id
        WHERE ii.id = sofa_order_forms.invoice_item_id
          AND i.status = 'Draft'
          AND NOT i.voided
      )
    )
  );

-- 6. Immutable Ledgers (Payments & Revisions: SELECT only; writes exclusively via SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS invoice_payments_insert ON public.invoice_payments;
DROP POLICY IF EXISTS invoice_payments_select ON public.invoice_payments;
CREATE POLICY invoice_payments_select ON public.invoice_payments
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

-- Invoice revision/audit history is visible to Central Admin only
DROP POLICY IF EXISTS invoice_revisions_insert ON public.invoice_revisions;
DROP POLICY IF EXISTS invoice_revisions_select ON public.invoice_revisions;
CREATE POLICY invoice_revisions_select ON public.invoice_revisions
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 7. Warranties, Complaints & Service Charges
-- Warranties are managed exclusively by SECURITY DEFINER RPCs; clients have SELECT only.
DROP POLICY IF EXISTS warranties_insert ON public.warranties;
DROP POLICY IF EXISTS warranties_update ON public.warranties;
DROP POLICY IF EXISTS warranties_select ON public.warranties;
CREATE POLICY warranties_select ON public.warranties
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS warranty_complaints_select ON public.warranty_complaints;
CREATE POLICY warranty_complaints_select ON public.warranty_complaints
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS warranty_complaints_insert ON public.warranty_complaints;
CREATE POLICY warranty_complaints_insert ON public.warranty_complaints
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS warranty_complaints_update ON public.warranty_complaints;
CREATE POLICY warranty_complaints_update ON public.warranty_complaints
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS warranty_complaint_logs_insert ON public.warranty_complaint_logs;
DROP POLICY IF EXISTS warranty_complaint_logs_select ON public.warranty_complaint_logs;
CREATE POLICY warranty_complaint_logs_select ON public.warranty_complaint_logs
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS service_charges_select ON public.service_charges;
CREATE POLICY service_charges_select ON public.service_charges
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS service_charges_insert ON public.service_charges;
CREATE POLICY service_charges_insert ON public.service_charges
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS service_charges_update ON public.service_charges;
CREATE POLICY service_charges_update ON public.service_charges
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()))
  WITH CHECK (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

DROP POLICY IF EXISTS service_charge_payments_insert ON public.service_charge_payments;
DROP POLICY IF EXISTS service_charge_payments_select ON public.service_charge_payments;
CREATE POLICY service_charge_payments_select ON public.service_charge_payments
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_staff() AND showroom_id = public.current_showroom_id()));

-- 8. Activity Logs (Admin-only audit trail; writes exclusively via SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS activity_logs_insert ON public.activity_logs;
DROP POLICY IF EXISTS activity_logs_select ON public.activity_logs;
CREATE POLICY activity_logs_select ON public.activity_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());