-- Production status rules: note required, no going back after Completed, locked after Delivered.
-- Runs inside a rolled-back transaction.
BEGIN;

CREATE TEMP TABLE _p (fm uuid, adm uuid, inv uuid) ON COMMIT DROP;
GRANT SELECT ON _p TO authenticated;

DO $$
DECLARE
  v_sr uuid := gen_random_uuid(); v_fm uuid := gen_random_uuid(); v_adm uuid := gen_random_uuid();
  v_cust uuid := gen_random_uuid(); v_inv uuid := gen_random_uuid(); v_tag text := upper(substr(md5(random()::text),1,4));
BEGIN
  INSERT INTO auth.users (id, email, aud, role) VALUES
    (v_fm, 'fm'||lower(v_tag)||'@cfs.local','authenticated','authenticated'),
    (v_adm,'ad'||lower(v_tag)||'@cfs.local','authenticated','authenticated');
  INSERT INTO public.showrooms (id, code, name, address, phone, email) VALUES (v_sr, 'P'||v_tag, 'Prod Test', 'x', '01700000000', 'p'||lower(v_tag)||'@x.com');
  INSERT INTO public.staff_profiles (id, full_name, initials, username, login_email, role, role_title, showroom_id) VALUES
    (v_fm,'Fac Mgr','FM','fm'||lower(v_tag),'fm'||lower(v_tag)||'@cfs.local','factory_manager','Factory Manager',NULL),
    (v_adm,'Adm','AD','ad'||lower(v_tag),'ad'||lower(v_tag)||'@cfs.local','admin','Admin',NULL);
  INSERT INTO public.customers (id, name, phone, address) VALUES (v_cust, 'C', '01711111111', 'a');
  INSERT INTO public.invoices (id, invoice_no, showroom_id, customer_id, salesperson_name, created_by, expected_delivery_date,
      customer_name_snapshot, customer_phone_snapshot, status)
  VALUES (v_inv, 'INV-'||v_tag, v_sr, v_cust, 'S', v_adm, CURRENT_DATE + 2, 'C', '01711111111', 'Finalized');
  INSERT INTO _p VALUES (v_fm, v_adm, v_inv);
END $$;

DO $$
DECLARE
  v_fm uuid; v_adm uuid; v_inv uuid; v_ok boolean;
BEGIN
  SELECT fm, adm, inv INTO v_fm, v_adm, v_inv FROM _p;
  PERFORM set_config('request.jwt.claim.sub', v_fm::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
END $$;
SET LOCAL ROLE authenticated;

-- 1. note required
DO $$ DECLARE v_inv uuid; BEGIN SELECT inv INTO v_inv FROM _p;
  BEGIN PERFORM public.rpc_update_production_status(v_inv, 'In Progress', '  ');
    RAISE EXCEPTION 'FAIL: blank note accepted';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE 'A progress note is required%' THEN RAISE; END IF; END;
  -- 2. valid forward moves
  PERFORM public.rpc_update_production_status(v_inv, 'In Progress', 'Frame assembly started');
  -- 3. no going back to Not Started
  BEGIN PERFORM public.rpc_update_production_status(v_inv, 'Not Started', 'back');
    RAISE EXCEPTION 'FAIL: backward accepted';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%cannot be moved backward%' THEN RAISE; END IF; END;
  PERFORM public.rpc_update_production_status(v_inv, 'Completed', 'All items finished and wrapped');
  -- 4. Completed is final for the factory manager
  BEGIN PERFORM public.rpc_update_production_status(v_inv, 'In Progress', 'reopen');
    RAISE EXCEPTION 'FAIL: reopen after Completed accepted';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%already Completed%' THEN RAISE; END IF; END;
END $$;

-- 5. Admin may correct before delivery (reason required)
DO $$ DECLARE v_inv uuid; v_adm uuid; BEGIN SELECT inv, adm INTO v_inv, v_adm FROM _p;
  PERFORM set_config('request.jwt.claim.sub', v_adm::text, true);
  PERFORM public.rpc_update_production_status(v_inv, 'In Progress', 'Admin correction: wrong tap');
END $$;

-- 6. After delivery nobody can change it
RESET ROLE;
UPDATE public.invoices SET delivery_status = 'Delivered' WHERE id = (SELECT inv FROM _p);
SET LOCAL ROLE authenticated;
DO $$ DECLARE v_inv uuid; BEGIN SELECT inv INTO v_inv FROM _p;
  BEGIN PERFORM public.rpc_update_production_status(v_inv, 'Completed', 'admin after delivery');
    RAISE EXCEPTION 'FAIL: change after delivery accepted';
  EXCEPTION WHEN others THEN IF SQLERRM NOT LIKE '%already Delivered%' THEN RAISE; END IF; END;
END $$;

SELECT 'production rules OK' AS result;
ROLLBACK;
