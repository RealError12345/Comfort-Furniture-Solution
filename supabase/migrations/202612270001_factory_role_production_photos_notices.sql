-- ============================================================================
-- Migration 202612270001:
--   1. Factory Manager role (strictly zero financial data exposure via RLS + RPCs)
--   2. Production Status tracking (Not Started / In Progress / Completed)
--      + immutable production_status_logs + separate 'Out for Delivery' status
--   3. Multi-Photo Reference Attachments (up to 10 per SO form) with linked notes
--   4. Staff + Admin Production Notifications & Idempotent Daily Admin Digest
--   5. Measurement Requests & Branch-Scoped Daily Operations Notices RPC
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Roles on staff_profiles & strictly scoped RLS role helpers
-- ----------------------------------------------------------------------------
ALTER TABLE public.staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_role_check;
ALTER TABLE public.staff_profiles
  ADD CONSTRAINT staff_profiles_role_check
  CHECK (role IN ('admin', 'staff', 'factory_manager', 'demo'));

ALTER TABLE public.staff_profiles DROP CONSTRAINT IF EXISTS chk_staff_requires_showroom;
ALTER TABLE public.staff_profiles
  ADD CONSTRAINT chk_staff_requires_showroom
  CHECK (role IN ('admin', 'factory_manager') OR showroom_id IS NOT NULL);

-- Keep is_active_staff() strictly restricted to ('admin', 'staff') so neither
-- factory_manager nor demo can ever pass existing financial/business table RLS policies!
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
      AND role IN ('admin', 'staff')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_factory_manager()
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
      AND role = 'factory_manager'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_demo_user()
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
      AND role = 'demo'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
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

-- Allow demo users (practice workspace only) to read product catalog & showroom metadata;
-- keep factory_manager blocked from base_price & monthly_target by serving non-financial
-- showroom/order data strictly through rpc_get_factory_orders().
DROP POLICY IF EXISTS showrooms_select_active ON public.showrooms;
CREATE POLICY showrooms_select_active ON public.showrooms
  FOR SELECT TO authenticated
  USING (public.is_active_staff() OR public.is_demo_user());

DROP POLICY IF EXISTS company_settings_select ON public.company_settings;
CREATE POLICY company_settings_select ON public.company_settings
  FOR SELECT TO authenticated
  USING (public.is_active_staff() OR public.is_demo_user());

DROP POLICY IF EXISTS product_templates_select ON public.product_templates;
CREATE POLICY product_templates_select ON public.product_templates
  FOR SELECT TO authenticated
  USING (public.is_active_staff() OR public.is_demo_user());

-- Allow Factory Managers read-only signed URL access to order-media (SO photos & signatures)
DROP POLICY IF EXISTS storage_showroom_select ON storage.objects;
CREATE POLICY storage_showroom_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('order-media', 'warranty-photos')
    AND (
      public.is_admin()
      OR (
        public.is_active_staff()
        AND (storage.foldername(name))[1] = public.current_showroom_code()
      )
      OR (
        bucket_id = 'order-media'
        AND public.is_factory_manager()
      )
      OR (
        bucket_id = 'order-media'
        AND public.is_demo_user()
        AND (storage.foldername(name))[1] = 'DEMO'
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Separate Production & Delivery Statuses + Immutable Production History
-- ----------------------------------------------------------------------------
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS production_status text NOT NULL DEFAULT 'Not Started',
  ADD COLUMN IF NOT EXISTS production_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS production_updated_by uuid,
  ADD COLUMN IF NOT EXISTS production_updated_by_name text,
  ADD COLUMN IF NOT EXISTS production_note text NOT NULL DEFAULT '';

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_production_status_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_production_status_check
  CHECK (production_status IN ('Not Started', 'In Progress', 'Completed'));

-- Expand delivery_status checks cleanly on invoices & invoice_items to include 'Out for Delivery'
DO $$
DECLARE v_con text;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'invoices'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%delivery_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.invoices DROP CONSTRAINT %I', v_con);
  END LOOP;

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'invoice_items'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%delivery_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.invoice_items DROP CONSTRAINT %I', v_con);
  END LOOP;
END $$;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_delivery_status_check
  CHECK (delivery_status IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue'));

ALTER TABLE public.invoice_items
  ADD CONSTRAINT invoice_items_delivery_status_check
  CHECK (delivery_status IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue'));

CREATE TABLE IF NOT EXISTS public.production_status_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  previous_status text CHECK (
    previous_status IS NULL OR previous_status IN ('Not Started', 'In Progress', 'Completed')
  ),
  new_status text NOT NULL CHECK (new_status IN ('Not Started', 'In Progress', 'Completed')),
  note text NOT NULL DEFAULT '',
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('factory_manager', 'admin')),
  is_admin_correction boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_production_logs_invoice_created
  ON public.production_status_logs (invoice_id, created_at DESC);

ALTER TABLE public.production_status_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS production_status_logs_select ON public.production_status_logs;
CREATE POLICY production_status_logs_select ON public.production_status_logs
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.is_factory_manager()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  );

-- Prevent UPDATE or DELETE on production_status_logs (append-only audit trail)
CREATE OR REPLACE FUNCTION public.prevent_production_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Production status logs are immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_production_log_mutation ON public.production_status_logs;
CREATE TRIGGER trg_prevent_production_log_mutation
  BEFORE UPDATE OR DELETE ON public.production_status_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_production_log_mutation();

-- Ensure invoices.production_* columns cannot be altered outside rpc_update_production_status
CREATE OR REPLACE FUNCTION public.guard_invoices_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_in_rpc boolean := current_setting('cfs.in_rpc', true) = '1';
  v_in_prod_rpc boolean := current_setting('cfs.in_production_rpc', true) = '1';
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

  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Original invoice creator (created_by) cannot be modified.';
  END IF;
  IF NEW.showroom_id IS DISTINCT FROM OLD.showroom_id THEN
    RAISE EXCEPTION 'Invoice showroom_id cannot be modified.';
  END IF;

  IF OLD.voided THEN
    RAISE EXCEPTION 'Voided invoices are immutable and cannot be modified.';
  END IF;

  IF NEW.voided IS DISTINCT FROM OLD.voided
     OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
     OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
     OR NEW.void_reason IS DISTINCT FROM OLD.void_reason THEN
    IF NOT public.is_admin() OR NOT v_in_rpc THEN
      RAISE EXCEPTION 'Only Admin can void an invoice via rpc_void_invoice.';
    END IF;
    RETURN NEW;
  END IF;

  IF (
    NEW.production_status IS DISTINCT FROM OLD.production_status
    OR NEW.production_updated_at IS DISTINCT FROM OLD.production_updated_at
    OR NEW.production_updated_by IS DISTINCT FROM OLD.production_updated_by
    OR NEW.production_updated_by_name IS DISTINCT FROM OLD.production_updated_by_name
    OR NEW.production_note IS DISTINCT FROM OLD.production_note
  ) AND NOT v_in_prod_rpc THEN
    RAISE EXCEPTION 'Production status can only be updated through rpc_update_production_status.';
  END IF;

  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.invoice_no IS DISTINCT FROM OLD.invoice_no) THEN
    IF NOT v_in_rpc THEN
      RAISE EXCEPTION 'Invoice status and invoice_no can only be finalized via rpc_finalize_invoice.';
    END IF;
  END IF;

  IF OLD.status = 'Finalized' AND NOT v_in_prod_rpc THEN
    IF NOT v_in_rpc OR v_reason IS NULL THEN
      RAISE EXCEPTION 'Finalized invoice edits require a non-empty reason via an audited RPC.';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT v_in_prod_rpc THEN
    NEW.last_edited_by := auth.uid();
    NEW.last_edited_at := now();
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Multi-Photo Reference Attachments (up to 10) + Validation Constraint
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_reference_photos_jsonb(p_photos jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_elem jsonb;
BEGIN
  IF p_photos IS NULL OR jsonb_typeof(p_photos) <> 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(p_photos) > 10 THEN
    RETURN false;
  END IF;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_photos)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RETURN false;
    END IF;
    IF NULLIF(trim(COALESCE(v_elem->>'storage_path', '')), '') IS NULL THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

ALTER TABLE public.bed_order_forms
  ADD COLUMN IF NOT EXISTS reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.sofa_order_forms
  ADD COLUMN IF NOT EXISTS reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS reference_photos jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.bed_order_forms DROP CONSTRAINT IF EXISTS chk_bed_reference_photos_valid;
ALTER TABLE public.bed_order_forms
  ADD CONSTRAINT chk_bed_reference_photos_valid
  CHECK (public.validate_reference_photos_jsonb(reference_photos));

ALTER TABLE public.sofa_order_forms DROP CONSTRAINT IF EXISTS chk_sofa_reference_photos_valid;
ALTER TABLE public.sofa_order_forms
  ADD CONSTRAINT chk_sofa_reference_photos_valid
  CHECK (public.validate_reference_photos_jsonb(reference_photos));

ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS chk_item_reference_photos_valid;
ALTER TABLE public.invoice_items
  ADD CONSTRAINT chk_item_reference_photos_valid
  CHECK (public.validate_reference_photos_jsonb(reference_photos));

-- Preserve existing single reference_image_path rows into reference_photos[0]
-- Run inside an audited transaction context so guard_order_form_finalized_edit()
-- and guard_invoice_items_mutation() permit backfilling finalized invoices safely,
-- while skipping voided invoices and stale deactivated referrals (frontend already
-- falls back to reference_image_path transparently when reference_photos is empty).
DO $$
BEGIN
  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', 'Migration backfill: legacy reference_image_path -> reference_photos', true);

  UPDATE public.bed_order_forms bf
  SET reference_photos = jsonb_build_array(
    jsonb_build_object(
      'id', 'legacy-' || bf.invoice_item_id::text,
      'name', COALESCE(NULLIF(bf.reference_image_name, ''), 'Reference Photo'),
      'storage_path', bf.reference_image_path,
      'note', '',
      'sort_order', 0
    )
  )
  WHERE bf.reference_photos = '[]'::jsonb
    AND NULLIF(trim(COALESCE(bf.reference_image_path, '')), '') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices i ON i.id = ii.invoice_id
      WHERE ii.id = bf.invoice_item_id
        AND i.voided = true
    );

  UPDATE public.sofa_order_forms sf
  SET reference_photos = jsonb_build_array(
    jsonb_build_object(
      'id', 'legacy-' || sf.invoice_item_id::text,
      'name', COALESCE(NULLIF(sf.reference_image_name, ''), 'Reference Photo'),
      'storage_path', sf.reference_image_path,
      'note', '',
      'sort_order', 0
    )
  )
  WHERE sf.reference_photos = '[]'::jsonb
    AND NULLIF(trim(COALESCE(sf.reference_image_path, '')), '') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices i ON i.id = ii.invoice_id
      WHERE ii.id = sf.invoice_item_id
        AND i.voided = true
    );

  UPDATE public.invoice_items ii
  SET reference_photos = jsonb_build_array(
    jsonb_build_object(
      'id', 'legacy-' || ii.id::text,
      'name', COALESCE(NULLIF(ii.reference_image_name, ''), 'Reference Photo'),
      'storage_path', ii.reference_image_path,
      'note', '',
      'sort_order', 0
    )
  )
  WHERE ii.item_kind = 'other'
    AND ii.reference_photos = '[]'::jsonb
    AND NULLIF(trim(COALESCE(ii.reference_image_path, '')), '') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoices i
      WHERE i.id = ii.invoice_id
        AND i.voided = true
    )
    AND (
      ii.referred_by_staff_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.staff_profiles sp
        WHERE sp.id = ii.referred_by_staff_id
          AND sp.status = 'Active'
          AND (sp.role = 'admin' OR sp.showroom_id = ii.showroom_id)
      )
    );

  PERFORM set_config('cfs.in_rpc', '0', true);
  PERFORM set_config('cfs.edit_reason', '', true);
END $$;

-- ----------------------------------------------------------------------------
-- 4. Update Notifications Table for Staff + Admin Recipients & Daily Digest
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_notifications
  ADD COLUMN IF NOT EXISTS recipient_role text NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS target_staff_id uuid,
  ADD COLUMN IF NOT EXISTS dedupe_key text;

ALTER TABLE public.admin_notifications DROP CONSTRAINT IF EXISTS admin_notifications_recipient_role_check;
ALTER TABLE public.admin_notifications
  ADD CONSTRAINT admin_notifications_recipient_role_check
  CHECK (recipient_role IN ('admin', 'staff', 'all'));

CREATE UNIQUE INDEX IF NOT EXISTS ux_admin_notifications_dedupe
  ON public.admin_notifications (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_admin_notifications_recipient
  ON public.admin_notifications (recipient_role, target_staff_id, created_at DESC);

ALTER TABLE public.admin_notifications DROP CONSTRAINT IF EXISTS admin_notifications_event_type_check;
ALTER TABLE public.admin_notifications
  ADD CONSTRAINT admin_notifications_event_type_check CHECK (
    event_type IN (
      'invoice_created', 'invoice_finalized', 'invoice_edited', 'payment_recorded',
      'payment_reversal_requested', 'payment_reversed', 'delivery_updated', 'invoice_voided',
      'warranty_complaint',
      'document_deleted', 'document_restored', 'staff_deleted', 'showroom_deleted',
      'attendance_flagged',
      'production_updated', 'daily_summary', 'measurement_request'
    )
  );

DROP POLICY IF EXISTS admin_notifications_select ON public.admin_notifications;
CREATE POLICY admin_notifications_select ON public.admin_notifications
  FOR SELECT TO authenticated
  USING (
    (public.is_admin() AND recipient_role IN ('admin', 'all'))
    OR (
      public.is_active_staff()
      AND NOT public.is_admin()
      AND recipient_role IN ('staff', 'all')
      AND showroom_id = public.current_showroom_id()
      AND (target_staff_id IS NULL OR target_staff_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS admin_notifications_update ON public.admin_notifications;
CREATE POLICY admin_notifications_update ON public.admin_notifications
  FOR UPDATE TO authenticated
  USING (
    (public.is_admin() AND recipient_role IN ('admin', 'all'))
    OR (
      public.is_active_staff()
      AND NOT public.is_admin()
      AND recipient_role IN ('staff', 'all')
      AND showroom_id = public.current_showroom_id()
      AND (target_staff_id IS NULL OR target_staff_id = auth.uid())
    )
  )
  WITH CHECK (
    (public.is_admin() AND recipient_role IN ('admin', 'all'))
    OR (
      public.is_active_staff()
      AND NOT public.is_admin()
      AND recipient_role IN ('staff', 'all')
      AND showroom_id = public.current_showroom_id()
      AND (target_staff_id IS NULL OR target_staff_id = auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Measurement Requests (for Daily Notices / Operations Updates)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.measurement_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code text NOT NULL UNIQUE,
  showroom_id uuid NOT NULL REFERENCES public.showrooms(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  preferred_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Dhaka')::date),
  preferred_time text NOT NULL DEFAULT '',
  product_summary text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Scheduled', 'Completed', 'Cancelled')),
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_by_name text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_measurement_requests_sr_date
  ON public.measurement_requests (showroom_id, preferred_date DESC, status);

DROP TRIGGER IF EXISTS trg_measurement_requests_updated_at ON public.measurement_requests;
CREATE TRIGGER trg_measurement_requests_updated_at
  BEFORE UPDATE ON public.measurement_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.measurement_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS measurement_requests_select ON public.measurement_requests;
CREATE POLICY measurement_requests_select ON public.measurement_requests
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  );

DROP POLICY IF EXISTS measurement_requests_insert ON public.measurement_requests;
CREATE POLICY measurement_requests_insert ON public.measurement_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  );

DROP POLICY IF EXISTS measurement_requests_update ON public.measurement_requests;
CREATE POLICY measurement_requests_update ON public.measurement_requests
  FOR UPDATE TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_active_staff() AND showroom_id = public.current_showroom_id())
  );

-- ----------------------------------------------------------------------------
-- 6. RPCs: Production Status, Factory Orders (Non-Financial), Daily Notices,
--          Delivery Updates ('Out for Delivery'), Multi-Photo Form Edits
-- ----------------------------------------------------------------------------

-- 6A. Factory Manager + Admin Production Status Update (separate from Delivery)
CREATE OR REPLACE FUNCTION public.rpc_update_production_status(
  p_invoice_id uuid,
  p_status text,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
  v_note text := trim(COALESCE(p_note, ''));
  v_is_correction boolean := false;
  v_staff_recipient uuid;
  v_log public.production_status_logs%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_actor
  FROM public.staff_profiles
  WHERE id = v_actor_id AND status = 'Active';

  IF NOT FOUND OR v_actor.role NOT IN ('factory_manager', 'admin') THEN
    RAISE EXCEPTION 'Only Factory Managers or Central Admin can update production status.' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('Not Started', 'In Progress', 'Completed') THEN
    RAISE EXCEPTION 'Invalid production status: %', p_status;
  END IF;

  IF v_actor.role = 'admin' AND v_note = '' THEN
    RAISE EXCEPTION 'Admin manual production status correction requires a reason/note.';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot update production status on a voided invoice.';
  END IF;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Production tracking applies only to finalized invoices.';
  END IF;

  v_is_correction := (v_actor.role = 'admin');

  PERFORM set_config('cfs.in_production_rpc', '1', true);

  INSERT INTO public.production_status_logs (
    invoice_id, showroom_id, previous_status, new_status, note,
    actor_id, actor_name, actor_role, is_admin_correction
  ) VALUES (
    v_inv.id, v_inv.showroom_id, v_inv.production_status, p_status, v_note,
    v_actor_id, v_actor.full_name, v_actor.role, v_is_correction
  )
  RETURNING * INTO v_log;

  UPDATE public.invoices
  SET production_status = p_status,
      production_updated_at = now(),
      production_updated_by = v_actor_id,
      production_updated_by_name = v_actor.full_name,
      production_note = v_note
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  -- Admin notification
  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message,
    entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id,
    v_sr_code,
    'production_updated',
    'Production ' || p_status || ': ' || v_inv.invoice_no,
    v_actor.full_name || CASE WHEN v_is_correction THEN ' (Admin correction)' ELSE ' (Factory Manager)' END
      || ' updated ' || v_inv.invoice_no || ' to ' || p_status
      || CASE WHEN v_note <> '' THEN ' — ' || v_note ELSE '' END,
    'invoice',
    v_inv.id,
    v_actor_id,
    v_actor.full_name,
    'admin'
  );

  -- Staff notification for invoice owner / showroom
  v_staff_recipient := COALESCE(v_inv.salesperson_id, v_inv.created_by);
  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message,
    entity_type, entity_id, actor_id, actor_name, recipient_role, target_staff_id
  ) VALUES (
    v_inv.showroom_id,
    v_sr_code,
    'production_updated',
    'Production ' || p_status || ': ' || v_inv.invoice_no,
    v_actor.full_name || ' updated ' || v_inv.invoice_no || ' (' || v_inv.customer_name_snapshot || ') to '
      || p_status || CASE WHEN v_note <> '' THEN ' — ' || v_note ELSE '' END,
    'invoice',
    v_inv.id,
    v_actor_id,
    v_actor.full_name,
    'staff',
    v_staff_recipient
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id,
    v_actor.full_name,
    v_inv.showroom_id,
    COALESCE(v_sr_code, 'HQ'),
    'form',
    CASE WHEN v_is_correction THEN 'corrected production status to ' ELSE 'updated production status to ' END
      || p_status || ' on ' || v_inv.invoice_no
      || CASE WHEN v_note <> '' THEN ' (' || v_note || ')' ELSE '' END,
    v_inv.id,
    v_inv.invoice_no
  );

  RETURN jsonb_build_object(
    'invoice_id', v_inv.id,
    'production_status', p_status,
    'production_updated_at', now(),
    'production_updated_by_name', v_actor.full_name,
    'production_note', v_note,
    'log', to_jsonb(v_log)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_production_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_production_status(uuid, text, text) TO authenticated;

-- 6B. Strictly Non-Financial Factory Orders RPC (ALL showrooms; ZERO prices/payments)
CREATE OR REPLACE FUNCTION public.rpc_get_factory_orders()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR (NOT public.is_factory_manager() AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Only Factory Managers or Central Admin may query factory production orders.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'invoice_no', i.invoice_no,
        'showroom_id', i.showroom_id,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'salesperson_name', i.salesperson_name,
        'invoice_date', i.invoice_date,
        'expected_delivery_date', i.expected_delivery_date,
        'actual_delivery_date', i.actual_delivery_date,
        'delivery_time', i.delivery_time,
        'delivery_status', i.delivery_status,
        'delivery_notes', i.delivery_notes,
        'production_status', i.production_status,
        'production_updated_at', i.production_updated_at,
        'production_updated_by_name', i.production_updated_by_name,
        'production_note', i.production_note,
        'customer_name', i.customer_name_snapshot,
        'customer_phone', i.customer_phone_snapshot,
        'customer_address', i.customer_address_snapshot,
        'customer_email', i.customer_email_snapshot,
        'additional_details', jsonb_build_object(
          'customerRequests', COALESCE(i.additional_details->>'customerRequests', ''),
          'specialSpecs', COALESCE(i.additional_details->>'specialSpecs', ''),
          'additionalDescriptions', COALESCE(i.additional_details->>'additionalDescriptions', ''),
          'agreedModifications', COALESCE(i.additional_details->>'agreedModifications', ''),
          'deliveryInstructions', COALESCE(i.additional_details->>'deliveryInstructions', '')
        ),
        'items', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', ii.id,
              'sort_order', ii.sort_order,
              'item_kind', ii.item_kind,
              'other_category', ii.other_category,
              'product_type', ii.product_type,
              'product_name', ii.product_name,
              'product_title', ii.product_title,
              'description', ii.description,
              'additional_specs', ii.additional_specs,
              'product_notes', ii.product_notes,
              'quantity', ii.quantity,
              'delivery_status', ii.delivery_status,
              'actual_delivery_date', ii.actual_delivery_date,
              'delivery_note', ii.delivery_note,
              'reference_photos', ii.reference_photos,
              'reference_image_name', ii.reference_image_name,
              'reference_image_path', ii.reference_image_path,
              'customer_signature_path', ii.customer_signature_path,
              'staff_signature_path', ii.staff_signature_path,
              'acknowledged', ii.acknowledged,
              'sign_date', ii.sign_date,
              'bed_form', (SELECT to_jsonb(bf) FROM public.bed_order_forms bf WHERE bf.invoice_item_id = ii.id),
              'sofa_form', (SELECT to_jsonb(sf) FROM public.sofa_order_forms sf WHERE sf.invoice_item_id = ii.id)
            )
            ORDER BY ii.sort_order ASC
          )
          FROM public.invoice_items ii
          WHERE ii.invoice_id = i.id
        ), '[]'::jsonb),
        'production_logs', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', pl.id,
              'previous_status', pl.previous_status,
              'new_status', pl.new_status,
              'note', pl.note,
              'actor_name', pl.actor_name,
              'actor_role', pl.actor_role,
              'is_admin_correction', pl.is_admin_correction,
              'created_at', pl.created_at
            )
            ORDER BY pl.created_at DESC
          )
          FROM public.production_status_logs pl
          WHERE pl.invoice_id = i.id
        ), '[]'::jsonb)
      )
      ORDER BY i.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_result
  FROM public.invoices i
  JOIN public.showrooms sr ON sr.id = i.showroom_id
  WHERE i.status = 'Finalized'
    AND NOT i.voided;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_factory_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_factory_orders() TO authenticated;

-- 6C. Update delivery RPCs to support 'Out for Delivery' without touching production_status
CREATE OR REPLACE FUNCTION public.rpc_update_item_delivery(
  p_invoice_item_id uuid,
  p_delivery_date date,
  p_status text,
  p_delivery_note text DEFAULT NULL
)
RETURNS public.invoice_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_any_out boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
  v_old_status text;
  v_old_delivery_date date;
  v_reason text := NULLIF(trim(COALESCE(p_delivery_note, '')), '');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue') THEN
    RAISE EXCEPTION 'Invalid delivery status: %', p_status;
  END IF;
  IF p_status = 'Delivered' AND p_delivery_date IS NULL THEN
    RAISE EXCEPTION 'Actual delivery date is required when marking Delivered.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_item FROM public.invoice_items WHERE id = p_invoice_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_invoice_item_id;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_item.invoice_id FOR UPDATE;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot update delivery on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  v_old_status := v_item.delivery_status;
  v_old_delivery_date := v_item.actual_delivery_date;

  IF p_status IN ('Out for Delivery', 'Delivered')
     AND COALESCE(v_inv.production_status, 'Not Started') <> 'Completed'
     AND NOT (public.is_admin() AND v_old_status = 'Delivered' AND p_status = 'Delivered') THEN
    RAISE EXCEPTION 'Products cannot be marked % until Factory Manager sets production status to Completed.', p_status;
  END IF;

  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', COALESCE(v_reason, 'Draft delivery update'), true);

  UPDATE public.invoice_items
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      delivery_note = COALESCE(NULLIF(trim(COALESCE(p_delivery_note, '')), ''), delivery_note)
  WHERE id = p_invoice_item_id
  RETURNING * INTO v_item;

  UPDATE public.warranties
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE invoice_item_id = p_invoice_item_id AND is_active_record = true;

  SELECT
    BOOL_AND(delivery_status = 'Delivered'),
    BOOL_OR(delivery_status = 'Overdue'),
    BOOL_OR(delivery_status = 'Out for Delivery'),
    BOOL_AND(delivery_status = 'Pending'),
    MAX(actual_delivery_date)
  INTO v_all_delivered, v_any_overdue, v_any_out, v_all_pending, v_max_delivered_date
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  IF COALESCE(v_all_delivered, false) THEN
    v_next_inv_status := 'Delivered';
  ELSIF COALESCE(v_any_overdue, false) THEN
    v_next_inv_status := 'Overdue';
  ELSIF COALESCE(v_any_out, false) THEN
    v_next_inv_status := 'Out for Delivery';
  ELSIF COALESCE(v_all_pending, false) THEN
    v_next_inv_status := 'Pending';
  ELSE
    v_next_inv_status := 'Scheduled';
  END IF;

  UPDATE public.invoices
  SET delivery_status = v_next_inv_status,
      actual_delivery_date = CASE WHEN v_next_inv_status = 'Delivered' THEN v_max_delivered_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id,
    'Item "' || v_item.product_name || '" delivery -> ' || p_status
      || COALESCE(' (' || p_delivery_date::text || ')', '')
      || COALESCE(' [' || v_reason || ']', ''),
    v_actor_id, v_actor_name,
    jsonb_build_object(
      'target', 'item_delivery',
      'item_id', v_item.id,
      'old_status', v_old_status,
      'new_status', p_status,
      'old_delivery_date', v_old_delivery_date,
      'new_delivery_date', v_item.actual_delivery_date,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'updated delivery for ' || v_item.product_name || ' on ' || v_inv.invoice_no || ' -> ' || p_status,
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' updated ' || v_item.product_name || ' delivery -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name, 'admin'
  );

  RETURN v_item;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_invoice_delivery(
  p_invoice_id uuid,
  p_delivery_date date,
  p_status text DEFAULT 'Delivered',
  p_note text DEFAULT NULL
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_sr_code text;
  v_old_status text;
  v_old_delivery_date date;
  v_reason text := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Out for Delivery', 'Delivered', 'Overdue') THEN
    RAISE EXCEPTION 'Invalid delivery status: %', p_status;
  END IF;
  IF p_status = 'Delivered' AND p_delivery_date IS NULL THEN
    RAISE EXCEPTION 'Actual delivery date is required when marking Delivered.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot update delivery on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;
  v_old_status := v_inv.delivery_status;
  v_old_delivery_date := v_inv.actual_delivery_date;

  IF p_status IN ('Out for Delivery', 'Delivered')
     AND COALESCE(v_inv.production_status, 'Not Started') <> 'Completed'
     AND NOT (public.is_admin() AND v_old_status = 'Delivered' AND p_status = 'Delivered') THEN
    RAISE EXCEPTION 'Products cannot be marked % until Factory Manager sets production status to Completed.', p_status;
  END IF;

  IF v_inv.status = 'Finalized' AND v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to update delivery on a finalized invoice.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', COALESCE(v_reason, 'Draft bulk delivery update'), true);

  UPDATE public.invoice_items
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      delivery_note = COALESCE(v_reason, delivery_note)
  WHERE invoice_id = p_invoice_id;

  UPDATE public.warranties
  SET delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END
  WHERE invoice_id = p_invoice_id AND is_active_record = true;

  UPDATE public.invoices
  SET delivery_status = p_status,
      actual_delivery_date = CASE WHEN p_status = 'Delivered' THEN p_delivery_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_inv;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id,
    'Invoice delivery -> ' || p_status || COALESCE(' (' || p_delivery_date::text || ')', '') || COALESCE(' [' || v_reason || ']', ''),
    v_actor_id, v_actor_name,
    jsonb_build_object(
      'target', 'invoice_delivery',
      'old_status', v_old_status,
      'new_status', p_status,
      'old_delivery_date', v_old_delivery_date,
      'new_delivery_date', v_inv.actual_delivery_date,
      'reason', v_reason
    )
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'updated invoice delivery on ' || v_inv.invoice_no || ' -> ' || p_status, v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'delivery_updated',
    'Invoice Delivery Updated: ' || v_inv.invoice_no,
    v_actor_name || ' marked ' || v_inv.invoice_no || ' delivery -> ' || p_status,
    'delivery', v_inv.id, v_actor_id, v_actor_name, 'admin'
  );

  RETURN v_inv;
END;
$$;

-- 6D. Extend finalized order-form & item RPCs to save reference_photos JSONB
CREATE OR REPLACE FUNCTION public.rpc_add_finalized_item(
  p_invoice_id uuid,
  p_item jsonb,
  p_form jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.invoice_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_inv public.invoices%ROWTYPE;
  v_item public.invoice_items%ROWTYPE;
  v_sr_code text;
  v_war_code text;
  v_kind text := COALESCE(p_item->>'item_kind', '');
  v_ref_staff_id uuid := NULLIF(trim(COALESCE(p_item->>'referred_by_staff_id', '')), '')::uuid;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_any_out boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required when adding an item to a finalized invoice.';
  END IF;
  IF v_kind NOT IN ('bed', 'sofa', 'other') THEN
    RAISE EXCEPTION 'Invalid item_kind: %', v_kind;
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id;
  END IF;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_add_finalized_item only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot add items to a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  INSERT INTO public.invoice_items (
    invoice_id, showroom_id, sort_order, item_kind, other_category, product_type,
    product_name, product_title, description, additional_specs, product_notes,
    quantity, unit_price, warranty_months, referred_by_staff_id, referred_by_staff_name,
    delivery_status, expected_delivery_date, actual_delivery_date, delivery_note,
    drawing_path, reference_image_name, reference_image_path, reference_photos,
    acknowledged, customer_signature_path, staff_signature_path, sign_date
  ) VALUES (
    v_inv.id, v_inv.showroom_id, COALESCE((p_item->>'sort_order')::integer, 0),
    v_kind, CASE WHEN v_kind = 'other' THEN p_item->>'other_category' ELSE NULL END,
    COALESCE(p_item->>'product_type', ''), COALESCE(p_item->>'product_name', ''),
    NULLIF(p_item->>'product_title', ''), COALESCE(p_item->>'description', ''),
    NULLIF(p_item->>'additional_specs', ''), NULLIF(p_item->>'product_notes', ''),
    GREATEST(1, COALESCE((p_item->>'quantity')::integer, 1)),
    GREATEST(0, COALESCE((p_item->>'unit_price')::numeric(12,2), 0)),
    GREATEST(0, COALESCE((p_item->>'warranty_months')::integer, 0)),
    v_ref_staff_id, NULLIF(p_item->>'referred_by_staff_name', ''),
    COALESCE(NULLIF(p_item->>'delivery_status', ''), 'Pending'),
    NULLIF(p_item->>'expected_delivery_date', '')::date,
    CASE WHEN COALESCE(p_item->>'delivery_status', '') = 'Delivered' THEN NULLIF(p_item->>'actual_delivery_date', '')::date ELSE NULL END,
    NULLIF(p_item->>'delivery_note', ''),
    NULLIF(p_item->>'drawing_path', ''), NULLIF(p_item->>'reference_image_name', ''),
    NULLIF(p_item->>'reference_image_path', ''), COALESCE(p_item->'reference_photos', '[]'::jsonb),
    COALESCE((p_item->>'acknowledged')::boolean, false),
    NULLIF(p_item->>'customer_signature_path', ''), NULLIF(p_item->>'staff_signature_path', ''),
    NULLIF(p_item->>'sign_date', '')::date
  )
  RETURNING * INTO v_item;

  IF v_kind = 'bed' THEN
    INSERT INTO public.bed_order_forms (
      invoice_item_id, showroom_id, form_status, ready_stock, customised,
      bed_size, length, width, size_note, height_from_floor, leg_height, leg_type,
      bedhead_mode, bedhead_height, bedhead_thickness, bedhead_design, bedhead_swing, bedhead_width, bedhead_other,
      slat_mode, slat_height, slat_thickness, slat_mattress_space, slat_other,
      fabric_body, fabric_seat, fabric_back_cushion, fabric_small_cushion,
      bed_storage, storage_left, storage_right, storage_location_note,
      drawing_path, reference_image_name, reference_image_path, reference_photos,
      acknowledged, customer_signature_path, staff_signature_path, sign_date
    ) VALUES (
      v_item.id, v_inv.showroom_id, COALESCE(p_form->>'form_status', 'Unfinished'),
      COALESCE((p_form->>'ready_stock')::boolean, false), COALESCE((p_form->>'customised')::boolean, false),
      COALESCE(p_form->>'bed_size', ''), COALESCE(p_form->>'length', ''), COALESCE(p_form->>'width', ''),
      COALESCE(p_form->>'size_note', ''), COALESCE(p_form->>'height_from_floor', ''), COALESCE(p_form->>'leg_height', ''),
      COALESCE(p_form->>'leg_type', ''), COALESCE(p_form->>'bedhead_mode', ''), COALESCE(p_form->>'bedhead_height', ''),
      COALESCE(p_form->>'bedhead_thickness', ''), COALESCE(p_form->>'bedhead_design', ''), COALESCE(p_form->>'bedhead_swing', ''),
      COALESCE(p_form->>'bedhead_width', ''), COALESCE(p_form->>'bedhead_other', ''), COALESCE(p_form->>'slat_mode', ''),
      COALESCE(p_form->>'slat_height', ''), COALESCE(p_form->>'slat_thickness', ''), COALESCE(p_form->>'slat_mattress_space', ''),
      COALESCE(p_form->>'slat_other', ''), COALESCE(p_form->>'fabric_body', ''), COALESCE(p_form->>'fabric_seat', ''),
      COALESCE(p_form->>'fabric_back_cushion', ''), COALESCE(p_form->>'fabric_small_cushion', ''),
      COALESCE(p_form->>'bed_storage', ''), COALESCE((p_form->>'storage_left')::boolean, false),
      COALESCE((p_form->>'storage_right')::boolean, false), COALESCE(p_form->>'storage_location_note', ''),
      NULLIF(p_form->>'drawing_path', ''), NULLIF(p_form->>'reference_image_name', ''), NULLIF(p_form->>'reference_image_path', ''),
      COALESCE(p_form->'reference_photos', '[]'::jsonb), COALESCE((p_form->>'acknowledged')::boolean, false),
      NULLIF(p_form->>'customer_signature_path', ''), NULLIF(p_form->>'staff_signature_path', ''),
      NULLIF(p_form->>'sign_date', '')::date
    );
  ELSIF v_kind = 'sofa' THEN
    INSERT INTO public.sofa_order_forms (
      invoice_item_id, showroom_id, form_status, ready_stock, customised,
      seating_config, sofa_types, sofa_details, divan_spec, seater_rows,
      seat_height, frame_spec, leg_spec, foam_spec, cushion_spec,
      fabric_body, fabric_seat, fabric_back_pillow, fabric_cushion, extra_note,
      drawing_path, reference_image_name, reference_image_path, reference_photos,
      acknowledged, customer_signature_path, staff_signature_path, sign_date
    ) VALUES (
      v_item.id, v_inv.showroom_id, COALESCE(p_form->>'form_status', 'Unfinished'),
      COALESCE((p_form->>'ready_stock')::boolean, false), COALESCE((p_form->>'customised')::boolean, false),
      COALESCE(p_form->>'seating_config', ''), COALESCE(p_form->'sofa_types', '[]'::jsonb),
      COALESCE(p_form->'sofa_details', '{}'::jsonb), COALESCE(p_form->'divan_spec', '{}'::jsonb),
      COALESCE(p_form->'seater_rows', '[]'::jsonb), COALESCE(p_form->>'seat_height', ''),
      COALESCE(p_form->'frame_spec', '{}'::jsonb), COALESCE(p_form->'leg_spec', '{}'::jsonb),
      COALESCE(p_form->'foam_spec', '{}'::jsonb), COALESCE(p_form->'cushion_spec', '{}'::jsonb),
      COALESCE(p_form->>'fabric_body', ''), COALESCE(p_form->>'fabric_seat', ''),
      COALESCE(p_form->>'fabric_back_pillow', ''), COALESCE(p_form->>'fabric_cushion', ''),
      COALESCE(p_form->>'extra_note', ''),
      NULLIF(p_form->>'drawing_path', ''), NULLIF(p_form->>'reference_image_name', ''), NULLIF(p_form->>'reference_image_path', ''),
      COALESCE(p_form->'reference_photos', '[]'::jsonb), COALESCE((p_form->>'acknowledged')::boolean, false),
      NULLIF(p_form->>'customer_signature_path', ''), NULLIF(p_form->>'staff_signature_path', ''),
      NULLIF(p_form->>'sign_date', '')::date
    );
  END IF;

  IF v_item.warranty_months > 0 THEN
    v_war_code := public._next_showroom_code(v_inv.showroom_id, 'warranty');
    INSERT INTO public.warranties (
      warranty_code, invoice_id, invoice_item_id, showroom_id, customer_id,
      product_name, product_spec, duration_months, delivery_date, is_active_record
    ) VALUES (
      v_war_code, v_inv.id, v_item.id, v_inv.showroom_id, v_inv.customer_id,
      COALESCE(NULLIF(trim(v_item.product_title), ''), v_item.product_name),
      COALESCE(NULLIF(v_item.additional_specs, ''), v_item.description, v_item.product_type),
      v_item.warranty_months,
      CASE WHEN v_item.delivery_status = 'Delivered' THEN v_item.actual_delivery_date ELSE NULL END,
      true
    );
  END IF;

  SELECT
    BOOL_AND(delivery_status = 'Delivered'),
    BOOL_OR(delivery_status = 'Overdue'),
    BOOL_OR(delivery_status = 'Out for Delivery'),
    BOOL_AND(delivery_status = 'Pending'),
    MAX(actual_delivery_date)
  INTO v_all_delivered, v_any_overdue, v_any_out, v_all_pending, v_max_delivered_date
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  IF COALESCE(v_all_delivered, false) THEN
    v_next_inv_status := 'Delivered';
  ELSIF COALESCE(v_any_overdue, false) THEN
    v_next_inv_status := 'Overdue';
  ELSIF COALESCE(v_any_out, false) THEN
    v_next_inv_status := 'Out for Delivery';
  ELSIF COALESCE(v_all_pending, false) THEN
    v_next_inv_status := 'Pending';
  ELSE
    v_next_inv_status := 'Scheduled';
  END IF;

  UPDATE public.invoices
  SET delivery_status = v_next_inv_status,
      actual_delivery_date = CASE WHEN v_next_inv_status = 'Delivered' THEN v_max_delivered_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', 'add_item', 'item_id', v_item.id, 'product_name', v_item.product_name, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'added item ' || v_item.product_name || ' to ' || v_inv.invoice_no || ' (' || v_reason || ')',
    v_inv.id, v_inv.invoice_no
  );

  RETURN v_item;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_edit_finalized_item(
  p_item_id uuid,
  p_patch jsonb,
  p_reason text
)
RETURNS public.invoice_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_old public.invoice_items%ROWTYPE;
  v_new public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
  v_war_code text;
  v_diff jsonb := '{}'::jsonb;
  v_all_delivered boolean;
  v_any_overdue boolean;
  v_any_out boolean;
  v_all_pending boolean;
  v_next_inv_status text;
  v_max_delivered_date date;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required for every edit to a finalized invoice item.';
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_old FROM public.invoice_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_item_id;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_old.invoice_id FOR UPDATE;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_edit_finalized_item only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot edit items on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  UPDATE public.invoice_items
  SET product_name = CASE WHEN p_patch ? 'product_name' THEN p_patch->>'product_name' ELSE product_name END,
      product_title = CASE WHEN p_patch ? 'product_title' THEN COALESCE(p_patch->>'product_title', '') ELSE product_title END,
      product_type = CASE WHEN p_patch ? 'product_type' THEN p_patch->>'product_type' ELSE product_type END,
      other_category = CASE WHEN p_patch ? 'other_category' THEN p_patch->>'other_category' ELSE other_category END,
      description = CASE WHEN p_patch ? 'description' THEN COALESCE(p_patch->>'description', '') ELSE description END,
      additional_specs = CASE WHEN p_patch ? 'additional_specs' THEN COALESCE(p_patch->>'additional_specs', '') ELSE additional_specs END,
      product_notes = CASE WHEN p_patch ? 'product_notes' THEN COALESCE(p_patch->>'product_notes', '') ELSE product_notes END,
      quantity = CASE WHEN p_patch ? 'quantity' THEN (p_patch->>'quantity')::integer ELSE quantity END,
      unit_price = CASE WHEN p_patch ? 'unit_price' THEN (p_patch->>'unit_price')::numeric(12,2) ELSE unit_price END,
      warranty_months = CASE WHEN p_patch ? 'warranty_months' THEN (p_patch->>'warranty_months')::integer ELSE warranty_months END,
      referred_by_staff_id = CASE WHEN p_patch ? 'referred_by_staff_id' THEN NULLIF(p_patch->>'referred_by_staff_id', '')::uuid ELSE referred_by_staff_id END,
      referred_by_staff_name = CASE WHEN p_patch ? 'referred_by_staff_name' THEN p_patch->>'referred_by_staff_name' ELSE referred_by_staff_name END,
      expected_delivery_date = CASE WHEN p_patch ? 'expected_delivery_date' THEN (p_patch->>'expected_delivery_date')::date ELSE expected_delivery_date END,
      actual_delivery_date = CASE WHEN p_patch ? 'actual_delivery_date' THEN (p_patch->>'actual_delivery_date')::date ELSE actual_delivery_date END,
      delivery_status = CASE WHEN p_patch ? 'delivery_status' THEN p_patch->>'delivery_status' ELSE delivery_status END,
      delivery_note = CASE WHEN p_patch ? 'delivery_note' THEN COALESCE(p_patch->>'delivery_note', '') ELSE delivery_note END,
      drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN NULLIF(p_patch->>'drawing_path', '') ELSE drawing_path END,
      reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN NULLIF(p_patch->>'reference_image_name', '') ELSE reference_image_name END,
      reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN NULLIF(p_patch->>'reference_image_path', '') ELSE reference_image_path END,
      reference_photos = CASE WHEN p_patch ? 'reference_photos' THEN COALESCE(p_patch->'reference_photos', '[]'::jsonb) ELSE reference_photos END,
      acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN COALESCE((p_patch->>'acknowledged')::boolean, false) ELSE acknowledged END,
      customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN NULLIF(p_patch->>'customer_signature_path', '') ELSE customer_signature_path END,
      staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN NULLIF(p_patch->>'staff_signature_path', '') ELSE staff_signature_path END,
      sign_date = CASE WHEN p_patch ? 'sign_date' THEN NULLIF(p_patch->>'sign_date', '')::date ELSE sign_date END
  WHERE id = p_item_id
  RETURNING * INTO v_new;

  IF v_old.unit_price IS DISTINCT FROM v_new.unit_price THEN
    v_diff := v_diff || jsonb_build_object('unit_price', jsonb_build_object('old', v_old.unit_price, 'new', v_new.unit_price));
  END IF;
  IF v_old.quantity IS DISTINCT FROM v_new.quantity THEN
    v_diff := v_diff || jsonb_build_object('quantity', jsonb_build_object('old', v_old.quantity, 'new', v_new.quantity));
  END IF;
  IF v_old.delivery_status IS DISTINCT FROM v_new.delivery_status THEN
    v_diff := v_diff || jsonb_build_object('delivery_status', jsonb_build_object('old', v_old.delivery_status, 'new', v_new.delivery_status));
  END IF;

  IF v_new.warranty_months > 0 THEN
    IF EXISTS (SELECT 1 FROM public.warranties WHERE invoice_item_id = v_new.id) THEN
      UPDATE public.warranties
      SET duration_months = v_new.warranty_months,
          product_name = v_new.product_name,
          product_spec = COALESCE(NULLIF(v_new.additional_specs, ''), v_new.description, ''),
          delivery_date = CASE WHEN v_new.delivery_status = 'Delivered' THEN v_new.actual_delivery_date ELSE NULL END,
          is_active_record = true
      WHERE invoice_item_id = v_new.id;
    ELSE
      v_war_code := public._next_showroom_code(v_inv.showroom_id, 'warranty');
      INSERT INTO public.warranties (
        warranty_code, invoice_id, invoice_item_id, showroom_id, customer_id,
        product_name, product_spec, duration_months, delivery_date, is_active_record
      ) VALUES (
        v_war_code, v_inv.id, v_new.id, v_inv.showroom_id, v_inv.customer_id,
        v_new.product_name, COALESCE(NULLIF(v_new.additional_specs, ''), v_new.description, ''),
        v_new.warranty_months,
        CASE WHEN v_new.delivery_status = 'Delivered' THEN v_new.actual_delivery_date ELSE NULL END,
        true
      );
    END IF;
  ELSE
    UPDATE public.warranties
    SET is_active_record = false
    WHERE invoice_item_id = v_new.id AND is_active_record = true;
  END IF;

  SELECT
    BOOL_AND(delivery_status = 'Delivered'),
    BOOL_OR(delivery_status = 'Overdue'),
    BOOL_OR(delivery_status = 'Out for Delivery'),
    BOOL_AND(delivery_status = 'Pending'),
    MAX(actual_delivery_date)
  INTO v_all_delivered, v_any_overdue, v_any_out, v_all_pending, v_max_delivered_date
  FROM public.invoice_items
  WHERE invoice_id = v_inv.id;

  IF COALESCE(v_all_delivered, false) THEN
    v_next_inv_status := 'Delivered';
  ELSIF COALESCE(v_any_overdue, false) THEN
    v_next_inv_status := 'Overdue';
  ELSIF COALESCE(v_any_out, false) THEN
    v_next_inv_status := 'Out for Delivery';
  ELSIF COALESCE(v_all_pending, false) THEN
    v_next_inv_status := 'Pending';
  ELSE
    v_next_inv_status := 'Scheduled';
  END IF;

  UPDATE public.invoices
  SET delivery_status = v_next_inv_status,
      actual_delivery_date = CASE WHEN v_next_inv_status = 'Delivered' THEN v_max_delivered_date ELSE NULL END,
      last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', 'invoice_item', 'item_id', v_new.id, 'changes', v_diff, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'invoice',
    'edited item ' || v_new.product_name || ' on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Invoice Item Edited: ' || v_inv.invoice_no,
    v_actor_name || ' edited ' || v_new.product_name || ' on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name, 'admin'
  );

  RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_edit_finalized_order_form(
  p_item_id uuid,
  p_form_kind text,
  p_patch jsonb,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_name text;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_item public.invoice_items%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_sr_code text;
  v_old_json jsonb;
  v_new_json jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to edit order form specifications on a finalized invoice.';
  END IF;
  IF p_form_kind NOT IN ('bed', 'sofa') THEN
    RAISE EXCEPTION 'Invalid form kind: %', p_form_kind;
  END IF;

  PERFORM set_config('cfs.in_rpc', '1', true);
  PERFORM set_config('cfs.edit_reason', v_reason, true);

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_actor_id;

  SELECT * INTO v_item FROM public.invoice_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice item % not found.', p_item_id;
  END IF;
  IF v_item.item_kind <> p_form_kind THEN
    RAISE EXCEPTION 'Order form kind (%) does not match item_kind (%).', p_form_kind, v_item.item_kind;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_item.invoice_id FOR UPDATE;
  IF v_inv.status <> 'Finalized' THEN
    RAISE EXCEPTION 'Use rpc_edit_finalized_order_form only on finalized invoices.';
  END IF;
  IF v_inv.voided THEN
    RAISE EXCEPTION 'Cannot edit order forms on a voided invoice.';
  END IF;
  IF NOT public.is_admin() AND v_inv.showroom_id <> public.current_showroom_id() THEN
    RAISE EXCEPTION 'Permission denied for this showroom invoice.';
  END IF;

  IF p_form_kind = 'bed' THEN
    SELECT to_jsonb(b) INTO v_old_json FROM public.bed_order_forms b WHERE b.invoice_item_id = p_item_id FOR UPDATE;
    IF v_old_json IS NULL THEN
      RAISE EXCEPTION 'Bed order form for item % not found.', p_item_id;
    END IF;

    UPDATE public.bed_order_forms
    SET form_status = COALESCE(p_patch->>'form_status', form_status),
        ready_stock = CASE WHEN p_patch ? 'ready_stock' THEN (p_patch->>'ready_stock')::boolean ELSE ready_stock END,
        customised = CASE WHEN p_patch ? 'customised' THEN (p_patch->>'customised')::boolean ELSE customised END,
        bed_size = COALESCE(p_patch->>'bed_size', bed_size),
        length = COALESCE(p_patch->>'length', length),
        width = COALESCE(p_patch->>'width', width),
        size_note = COALESCE(p_patch->>'size_note', size_note),
        height_from_floor = COALESCE(p_patch->>'height_from_floor', height_from_floor),
        leg_height = COALESCE(p_patch->>'leg_height', leg_height),
        leg_type = COALESCE(p_patch->>'leg_type', leg_type),
        bedhead_mode = COALESCE(p_patch->>'bedhead_mode', bedhead_mode),
        bedhead_height = COALESCE(p_patch->>'bedhead_height', bedhead_height),
        bedhead_thickness = COALESCE(p_patch->>'bedhead_thickness', bedhead_thickness),
        bedhead_design = COALESCE(p_patch->>'bedhead_design', bedhead_design),
        bedhead_swing = COALESCE(p_patch->>'bedhead_swing', bedhead_swing),
        bedhead_width = COALESCE(p_patch->>'bedhead_width', bedhead_width),
        bedhead_other = COALESCE(p_patch->>'bedhead_other', bedhead_other),
        slat_mode = COALESCE(p_patch->>'slat_mode', slat_mode),
        slat_height = COALESCE(p_patch->>'slat_height', slat_height),
        slat_thickness = COALESCE(p_patch->>'slat_thickness', slat_thickness),
        slat_mattress_space = COALESCE(p_patch->>'slat_mattress_space', slat_mattress_space),
        slat_other = COALESCE(p_patch->>'slat_other', slat_other),
        fabric_body = COALESCE(p_patch->>'fabric_body', fabric_body),
        fabric_seat = COALESCE(p_patch->>'fabric_seat', fabric_seat),
        fabric_back_cushion = COALESCE(p_patch->>'fabric_back_cushion', fabric_back_cushion),
        fabric_small_cushion = COALESCE(p_patch->>'fabric_small_cushion', fabric_small_cushion),
        bed_storage = COALESCE(p_patch->>'bed_storage', bed_storage),
        storage_left = CASE WHEN p_patch ? 'storage_left' THEN (p_patch->>'storage_left')::boolean ELSE storage_left END,
        storage_right = CASE WHEN p_patch ? 'storage_right' THEN (p_patch->>'storage_right')::boolean ELSE storage_right END,
        storage_location_note = COALESCE(p_patch->>'storage_location_note', storage_location_note),
        drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN p_patch->>'drawing_path' ELSE drawing_path END,
        reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN p_patch->>'reference_image_name' ELSE reference_image_name END,
        reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN p_patch->>'reference_image_path' ELSE reference_image_path END,
        reference_photos = CASE WHEN p_patch ? 'reference_photos' THEN COALESCE(p_patch->'reference_photos', '[]'::jsonb) ELSE reference_photos END,
        acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN (p_patch->>'acknowledged')::boolean ELSE acknowledged END,
        customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN p_patch->>'customer_signature_path' ELSE customer_signature_path END,
        staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN p_patch->>'staff_signature_path' ELSE staff_signature_path END,
        sign_date = CASE WHEN p_patch ? 'sign_date' THEN (p_patch->>'sign_date')::date ELSE sign_date END
    WHERE invoice_item_id = p_item_id;

    SELECT to_jsonb(b) INTO v_new_json FROM public.bed_order_forms b WHERE b.invoice_item_id = p_item_id;
  ELSE
    SELECT to_jsonb(s) INTO v_old_json FROM public.sofa_order_forms s WHERE s.invoice_item_id = p_item_id FOR UPDATE;
    IF v_old_json IS NULL THEN
      RAISE EXCEPTION 'Sofa order form for item % not found.', p_item_id;
    END IF;

    UPDATE public.sofa_order_forms
    SET form_status = COALESCE(p_patch->>'form_status', form_status),
        ready_stock = CASE WHEN p_patch ? 'ready_stock' THEN (p_patch->>'ready_stock')::boolean ELSE ready_stock END,
        customised = CASE WHEN p_patch ? 'customised' THEN (p_patch->>'customised')::boolean ELSE customised END,
        seating_config = COALESCE(p_patch->>'seating_config', seating_config),
        sofa_types = COALESCE(p_patch->'sofa_types', sofa_types),
        sofa_details = COALESCE(p_patch->'sofa_details', sofa_details),
        divan_spec = COALESCE(p_patch->'divan_spec', divan_spec),
        seater_rows = COALESCE(p_patch->'seater_rows', seater_rows),
        seat_height = COALESCE(p_patch->>'seat_height', seat_height),
        frame_spec = COALESCE(p_patch->'frame_spec', frame_spec),
        leg_spec = COALESCE(p_patch->'leg_spec', leg_spec),
        foam_spec = COALESCE(p_patch->'foam_spec', foam_spec),
        cushion_spec = COALESCE(p_patch->'cushion_spec', cushion_spec),
        fabric_body = COALESCE(p_patch->>'fabric_body', fabric_body),
        fabric_seat = COALESCE(p_patch->>'fabric_seat', fabric_seat),
        fabric_back_pillow = COALESCE(p_patch->>'fabric_back_pillow', fabric_back_pillow),
        fabric_cushion = COALESCE(p_patch->>'fabric_cushion', fabric_cushion),
        extra_note = COALESCE(p_patch->>'extra_note', extra_note),
        drawing_path = CASE WHEN p_patch ? 'drawing_path' THEN p_patch->>'drawing_path' ELSE drawing_path END,
        reference_image_name = CASE WHEN p_patch ? 'reference_image_name' THEN p_patch->>'reference_image_name' ELSE reference_image_name END,
        reference_image_path = CASE WHEN p_patch ? 'reference_image_path' THEN p_patch->>'reference_image_path' ELSE reference_image_path END,
        reference_photos = CASE WHEN p_patch ? 'reference_photos' THEN COALESCE(p_patch->'reference_photos', '[]'::jsonb) ELSE reference_photos END,
        acknowledged = CASE WHEN p_patch ? 'acknowledged' THEN (p_patch->>'acknowledged')::boolean ELSE acknowledged END,
        customer_signature_path = CASE WHEN p_patch ? 'customer_signature_path' THEN p_patch->>'customer_signature_path' ELSE customer_signature_path END,
        staff_signature_path = CASE WHEN p_patch ? 'staff_signature_path' THEN p_patch->>'staff_signature_path' ELSE staff_signature_path END,
        sign_date = CASE WHEN p_patch ? 'sign_date' THEN (p_patch->>'sign_date')::date ELSE sign_date END
    WHERE invoice_item_id = p_item_id;

    SELECT to_jsonb(s) INTO v_new_json FROM public.sofa_order_forms s WHERE s.invoice_item_id = p_item_id;
  END IF;

  UPDATE public.invoices
  SET last_edited_by = v_actor_id,
      last_edited_at = now()
  WHERE id = v_inv.id;

  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_inv.showroom_id;

  INSERT INTO public.invoice_revisions (invoice_id, showroom_id, note, actor_id, actor_name, diff_snapshot)
  VALUES (
    v_inv.id, v_inv.showroom_id, v_reason, v_actor_id, v_actor_name,
    jsonb_build_object('target', p_form_kind || '_order_form', 'item_id', p_item_id, 'old', v_old_json, 'new', v_new_json, 'reason', v_reason)
  );

  INSERT INTO public.activity_logs (
    actor_id, actor_name, showroom_id, showroom_code, event_type, message, invoice_id, invoice_no
  ) VALUES (
    v_actor_id, v_actor_name, v_inv.showroom_id, v_sr_code, 'form',
    'edited ' || p_form_kind || ' order form on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    v_inv.id, v_inv.invoice_no
  );

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message, entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_inv.showroom_id, v_sr_code, 'invoice_edited',
    'Order Form Edited: ' || v_inv.invoice_no,
    v_actor_name || ' edited ' || p_form_kind || ' form on ' || v_inv.invoice_no || ' (' || v_reason || ')',
    'invoice', v_inv.id, v_actor_id, v_actor_name, 'admin'
  );

  RETURN v_new_json;
END;
$$;

-- 6E. Idempotent Daily Admin Notification Generator (called by pg_cron and safely on Admin load)
CREATE OR REPLACE FUNCTION public.rpc_sync_daily_admin_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Dhaka')::date;
  v_not_started int := 0;
  v_in_progress int := 0;
  v_prod_done_undelivered int := 0;
  v_pending_deliv int := 0;
  v_delivered_today int := 0;
  v_prod_sig text;
  v_deliv_sig text;
  v_inserted int := 0;
BEGIN
  SELECT
    COUNT(*) FILTER (WHERE production_status = 'Not Started'),
    COUNT(*) FILTER (WHERE production_status = 'In Progress'),
    COUNT(*) FILTER (WHERE production_status = 'Completed' AND delivery_status <> 'Delivered'),
    COUNT(*) FILTER (WHERE delivery_status IN ('Pending', 'Scheduled', 'Out for Delivery', 'Overdue')),
    COUNT(*) FILTER (WHERE delivery_status = 'Delivered' AND actual_delivery_date = v_today)
  INTO v_not_started, v_in_progress, v_prod_done_undelivered, v_pending_deliv, v_delivered_today
  FROM public.invoices
  WHERE status = 'Finalized'
    AND NOT voided;

  v_prod_sig := v_not_started::text || '-' || v_in_progress::text || '-' || v_prod_done_undelivered::text;
  IF (v_not_started + v_in_progress + v_prod_done_undelivered) > 0 THEN
    INSERT INTO public.admin_notifications (
      showroom_id, showroom_code, event_type, title, message,
      entity_type, actor_name, recipient_role, dedupe_key
    ) VALUES (
      NULL,
      'ALL',
      'daily_summary',
      'Daily Production Status Summary (' || to_char(v_today, 'DD Mon YYYY') || ')',
      v_not_started || ' not started, ' || v_in_progress || ' in progress, '
        || v_prod_done_undelivered || ' factory-completed awaiting delivery.',
      'daily_production',
      'System Scheduler',
      'admin',
      'daily-prod:' || v_today::text || ':' || v_prod_sig
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
    IF FOUND THEN v_inserted := v_inserted + 1; END IF;
  END IF;

  v_deliv_sig := v_pending_deliv::text || '-' || v_delivered_today::text;
  IF (v_pending_deliv + v_delivered_today) > 0 THEN
    INSERT INTO public.admin_notifications (
      showroom_id, showroom_code, event_type, title, message,
      entity_type, actor_name, recipient_role, dedupe_key
    ) VALUES (
      NULL,
      'ALL',
      'daily_summary',
      'Daily Delivery Digest (' || to_char(v_today, 'DD Mon YYYY') || ')',
      v_pending_deliv || ' pending/scheduled deliveries · ' || v_delivered_today || ' deliveries completed today.',
      'daily_delivery',
      'System Scheduler',
      'admin',
      'daily-deliv:' || v_today::text || ':' || v_deliv_sig
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
    IF FOUND THEN v_inserted := v_inserted + 1; END IF;
  END IF;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_daily_admin_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_sync_daily_admin_notifications() TO authenticated;

-- 6F. Mark notifications read (supports both Admin and Staff recipients)
CREATE OR REPLACE FUNCTION public.rpc_mark_notifications_read(p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cnt integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RETURN 0;
  END IF;

  UPDATE public.admin_notifications
  SET is_read = true,
      read_by = v_uid,
      read_at = now()
  WHERE id = ANY(p_ids)
    AND NOT is_read
    AND (
      (public.is_admin() AND recipient_role IN ('admin', 'all'))
      OR (
        NOT public.is_admin()
        AND recipient_role IN ('staff', 'all')
        AND showroom_id = public.current_showroom_id()
        AND (target_staff_id IS NULL OR target_staff_id = v_uid)
      )
    );
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  RETURN v_cnt;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_mark_notifications_read(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_mark_notifications_read(uuid[]) TO authenticated;

-- 6G. Branch-Scoped Daily Operations Notices RPC (backend-enforced showroom isolation)
CREATE OR REPLACE FUNCTION public.rpc_get_daily_operations_notices(
  p_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_date date := COALESCE(p_date, (now() AT TIME ZONE 'Asia/Dhaka')::date);
  v_is_admin boolean := public.is_admin();
  v_sr_id uuid := public.current_showroom_id();
  v_branches jsonb;
  v_measurements jsonb;
  v_complaints jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized: Showroom Staff or Central Admin login required.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'showroom_id', sr.id,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'deliveries', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'invoice_id', i.id,
              'invoice_no', i.invoice_no,
              'delivery_time', COALESCE(NULLIF(trim(COALESCE(i.delivery_time, '')), ''), 'Flexible'),
              'delivery_status', i.delivery_status,
              'production_status', i.production_status,
              'expected_delivery_date', i.expected_delivery_date,
              'customer_name', i.customer_name_snapshot,
              'customer_phone', i.customer_phone_snapshot,
              'customer_address', i.customer_address_snapshot,
              'payment_note', COALESCE(NULLIF(trim(COALESCE(i.payment_notes, '')), ''), ''),
              'payment_status', COALESCE(vf.payment_status, 'Unpaid'),
              'due_amount', COALESCE(vf.due_amount, 0),
              'delivery_notes', COALESCE(i.delivery_notes, ''),
              'delivery_instructions', COALESCE(i.additional_details->>'deliveryInstructions', ''),
              'customer_requests', COALESCE(i.additional_details->>'customerRequests', '')
            )
            ORDER BY COALESCE(i.delivery_time, '99:99') ASC, i.invoice_no ASC
          )
          FROM public.invoices i
          LEFT JOIN public.v_invoice_financials vf ON vf.invoice_id = i.id
          WHERE i.showroom_id = sr.id
            AND i.status = 'Finalized'
            AND NOT i.voided
            AND (
              i.expected_delivery_date = v_target_date
              OR (i.delivery_status = 'Overdue' AND v_target_date = (now() AT TIME ZONE 'Asia/Dhaka')::date)
            )
        ), '[]'::jsonb)
      )
      ORDER BY sr.code ASC
    ),
    '[]'::jsonb
  ) INTO v_branches
  FROM public.showrooms sr
  WHERE sr.status = 'Active'
    AND (v_is_admin OR sr.id = v_sr_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', mr.id,
        'request_code', mr.request_code,
        'showroom_id', mr.showroom_id,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'customer_name', mr.customer_name,
        'customer_phone', mr.customer_phone,
        'address', mr.address,
        'preferred_date', mr.preferred_date,
        'preferred_time', mr.preferred_time,
        'product_summary', mr.product_summary,
        'notes', mr.notes,
        'status', mr.status,
        'created_by_name', mr.created_by_name
      )
      ORDER BY mr.preferred_date ASC, mr.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_measurements
  FROM public.measurement_requests mr
  JOIN public.showrooms sr ON sr.id = mr.showroom_id
  WHERE mr.status IN ('Pending', 'Scheduled')
    AND (v_is_admin OR mr.showroom_id = v_sr_id);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'complaint_id', wc.id,
        'complaint_code', wc.complaint_code,
        'showroom_code', sr.code,
        'showroom_name', sr.name,
        'invoice_id', w.invoice_id,
        'invoice_no', i.invoice_no,
        'customer_name', c.name,
        'customer_phone', c.phone,
        'product_name', w.product_name,
        'status', wc.status,
        'complaint_date', wc.complaint_date,
        'problem_desc', wc.problem_desc
      )
      ORDER BY wc.complaint_date DESC, wc.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_complaints
  FROM public.warranty_complaints wc
  JOIN public.warranties w ON w.id = wc.warranty_id
  JOIN public.invoices i ON i.id = w.invoice_id
  JOIN public.customers c ON c.id = w.customer_id
  JOIN public.showrooms sr ON sr.id = wc.showroom_id
  WHERE wc.status IN ('New Complaint', 'Accepted / In Progress')
    AND (v_is_admin OR wc.showroom_id = v_sr_id);

  RETURN jsonb_build_object(
    'date', v_target_date,
    'branches', v_branches,
    'measurement_requests', v_measurements,
    'customer_complaints', v_complaints
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_daily_operations_notices(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_daily_operations_notices(date) TO authenticated;

-- 6H. Measurement Request creation/update RPC
CREATE OR REPLACE FUNCTION public.rpc_create_measurement_request(
  p_showroom_id uuid,
  p_customer_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_address text,
  p_preferred_date date,
  p_preferred_time text,
  p_product_summary text,
  p_notes text
)
RETURNS public.measurement_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_sr_id uuid;
  v_sr_code text;
  v_code text;
  v_row public.measurement_requests;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Only active Staff or Admin can create measurement requests.' USING ERRCODE = '42501';
  END IF;

  v_sr_id := CASE WHEN public.is_admin() THEN COALESCE(p_showroom_id, public.current_showroom_id()) ELSE public.current_showroom_id() END;
  SELECT code INTO v_sr_code FROM public.showrooms WHERE id = v_sr_id;
  IF v_sr_code IS NULL THEN
    RAISE EXCEPTION 'Valid showroom is required.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.staff_profiles WHERE id = v_uid;
  v_code := 'MSR-' || v_sr_code || '-' || to_char(now(), 'YYMMDDHH24MISS') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);

  INSERT INTO public.measurement_requests (
    request_code, showroom_id, customer_id, customer_name, customer_phone, address,
    preferred_date, preferred_time, product_summary, notes, created_by, created_by_name
  ) VALUES (
    v_code, v_sr_id, p_customer_id, trim(COALESCE(p_customer_name, '')),
    trim(COALESCE(p_customer_phone, '')), trim(COALESCE(p_address, '')),
    COALESCE(p_preferred_date, (now() AT TIME ZONE 'Asia/Dhaka')::date),
    trim(COALESCE(p_preferred_time, '')), trim(COALESCE(p_product_summary, '')),
    trim(COALESCE(p_notes, '')), v_uid, COALESCE(v_actor_name, 'Showroom Staff')
  )
  RETURNING * INTO v_row;

  INSERT INTO public.admin_notifications (
    showroom_id, showroom_code, event_type, title, message,
    entity_type, entity_id, actor_id, actor_name, recipient_role
  ) VALUES (
    v_sr_id, v_sr_code, 'measurement_request',
    'Measurement Request: ' || v_code,
    COALESCE(v_actor_name, 'Staff') || ' logged measurement request for ' || v_row.customer_name,
    'measurement_request', v_row.id, v_uid, COALESCE(v_actor_name, 'Staff'), 'admin'
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_measurement_request(uuid, uuid, text, text, text, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_measurement_request(uuid, uuid, text, text, text, date, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_update_measurement_status(
  p_id uuid,
  p_status text
)
RETURNS public.measurement_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.measurement_requests;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('Pending', 'Scheduled', 'Completed', 'Cancelled') THEN
    RAISE EXCEPTION 'Invalid measurement status.';
  END IF;

  UPDATE public.measurement_requests
  SET status = p_status, updated_by = v_uid
  WHERE id = p_id
    AND (public.is_admin() OR showroom_id = public.current_showroom_id())
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Measurement request not found or permission denied.';
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_measurement_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_measurement_status(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Schedule reliable daily digest via pg_cron if extension is enabled
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron')
     AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'cron' AND p.proname = 'schedule') THEN
    PERFORM cron.unschedule('cfs-daily-admin-digest')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cfs-daily-admin-digest');

    -- Runs every day at 02:00 UTC (08:00 AM Asia/Dhaka)
    PERFORM cron.schedule(
      'cfs-daily-admin-digest',
      '0 2 * * *',
      'SELECT public.rpc_sync_daily_admin_notifications();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Safe fallback if pg_cron isn't enabled on this Supabase tier
  RAISE NOTICE 'pg_cron not scheduled automatically (%). Admin digest RPC remains callable.', SQLERRM;
END $$;

COMMIT;
