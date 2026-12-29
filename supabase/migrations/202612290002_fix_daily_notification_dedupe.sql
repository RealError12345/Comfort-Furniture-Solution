-- ux_admin_notifications_dedupe is a partial index, so ON CONFLICT must repeat its WHERE clause.
-- Without it rpc_sync_daily_admin_notifications() fails every time it tries to insert.
DO $$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.rpc_sync_daily_admin_notifications()'::regprocedure);
  v_def := replace(v_def, 'ON CONFLICT (dedupe_key) DO NOTHING',
                          'ON CONFLICT (dedupe_key) WHERE (dedupe_key IS NOT NULL) DO NOTHING');
  EXECUTE v_def;
END $$;
