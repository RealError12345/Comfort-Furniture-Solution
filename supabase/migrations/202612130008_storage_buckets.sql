-- Migration 0008: Private Storage Buckets & Showroom-Scoped Storage RLS
-- COMFORT FURNITURE SOLUTION — Supabase Storage Foundation

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'order-media',
    'order-media',
    false,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  ),
  (
    'warranty-photos',
    'warranty-photos',
    false,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS on storage.objects:
-- Path convention: {SHOWROOM_CODE}/invoices/{invoice_id}/... or {SHOWROOM_CODE}/complaints/{complaint_id}/...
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
    )
  );

CREATE POLICY storage_showroom_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('order-media', 'warranty-photos')
    AND (
      public.is_admin()
      OR (
        public.is_active_staff()
        AND (storage.foldername(name))[1] = public.current_showroom_code()
      )
    )
  );

CREATE POLICY storage_showroom_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('order-media', 'warranty-photos')
    AND (
      public.is_admin()
      OR (
        public.is_active_staff()
        AND (storage.foldername(name))[1] = public.current_showroom_code()
      )
    )
  )
  WITH CHECK (
    bucket_id IN ('order-media', 'warranty-photos')
    AND (
      public.is_admin()
      OR (
        public.is_active_staff()
        AND (storage.foldername(name))[1] = public.current_showroom_code()
      )
    )
  );

CREATE POLICY storage_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('order-media', 'warranty-photos')
    AND public.is_admin()
  );
