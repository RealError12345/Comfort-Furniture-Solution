-- ============================================================================
-- Migration 202612290001: Production status rules
--  * every production status update needs a written progress note
--  * Factory Manager can never move status backward; Completed is final
--  * once the invoice is Delivered, production status is locked for everyone
--  * Admin may still correct (with a reason) until the order is delivered
-- Only rpc_update_production_status is replaced; nothing else is touched.
-- ============================================================================

BEGIN;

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

  IF length(v_note) < 3 THEN
    RAISE EXCEPTION 'A progress note is required for every production status update.';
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

  -- Locked after delivery (everyone) and after Completed (Factory Manager; Admin may correct before delivery)
  IF v_inv.delivery_status = 'Delivered' THEN
    RAISE EXCEPTION 'This order is already Delivered. Production status is locked.';
  END IF;
  IF v_actor.role = 'factory_manager' THEN
    IF v_inv.production_status = 'Completed' THEN
      RAISE EXCEPTION 'Production is already Completed and cannot be changed again.';
    END IF;
    IF (CASE p_status WHEN 'Not Started' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END)
       < (CASE v_inv.production_status WHEN 'Not Started' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END) THEN
      RAISE EXCEPTION 'Production status cannot be moved backward.';
    END IF;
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

COMMIT;
