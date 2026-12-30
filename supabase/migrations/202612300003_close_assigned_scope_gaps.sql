-- Only narrows what accounts limited to assigned invoices can read. Others are unaffected.
DROP POLICY IF EXISTS assigned_scope ON public.customers;
CREATE POLICY assigned_scope ON public.customers AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_assigned_only() OR created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.invoices i WHERE i.customer_id = customers.id));
DROP POLICY IF EXISTS assigned_scope ON public.warranty_complaint_logs;
CREATE POLICY assigned_scope ON public.warranty_complaint_logs AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_assigned_only()
    OR EXISTS (SELECT 1 FROM public.warranty_complaints c WHERE c.id = warranty_complaint_logs.complaint_id));
DROP POLICY IF EXISTS assigned_scope ON public.service_charge_payments;
CREATE POLICY assigned_scope ON public.service_charge_payments AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT public.is_assigned_only()
    OR EXISTS (SELECT 1 FROM public.service_charges s WHERE s.id = service_charge_payments.service_charge_id));
