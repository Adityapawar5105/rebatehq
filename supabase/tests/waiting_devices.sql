-- Sharing programme PR 1.5 (migration 20261223120000_waiting_devices.sql): a device waiting for approval may register its own public
-- key, and a member may read the Owners' names. Uses the relay fixtures: tenant A with A its Owner and R a Sales Rep.
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  (SELECT prosecdef AND proconfig=ARRAY['search_path=public, pg_temp'] FROM pg_proc WHERE oid='public.forget_unused_device_keys(uuid,uuid)'::regprocedure) AND has_function_privilege('rebatehq_app','public.forget_unused_device_keys(uuid,uuid)','EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_function_privilege(r,'public.forget_unused_device_keys(uuid,uuid)','EXECUTE'))
  AND (SELECT count(*)=2 AND bool_and(prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=public, pg_temp']) FROM pg_proc WHERE oid IN ('public.workspace_owner_names(uuid)'::regprocedure,'public.waiting_device_notice(uuid,uuid)'::regprocedure))
  AND has_function_privilege('rebatehq_app','public.workspace_owner_names(uuid)','EXECUTE') AND has_function_privilege('rebatehq_app','public.waiting_device_notice(uuid,uuid)','EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_function_privilege(r,'public.workspace_owner_names(uuid)','EXECUTE') OR has_function_privilege(r,'public.waiting_device_notice(uuid,uuid)','EXECUTE')),
 'PR 1.5: workspace_owner_names, waiting_device_notice and forget_unused_device_keys are pinned SECURITY DEFINER functions that only rebatehq_app may call');
-- R has a second computer waiting, and one that was revoked.
DO $$ DECLARE waiting uuid:=gen_random_uuid(); gone uuid:=gen_random_uuid(); BEGIN
 INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES(waiting,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__','pending'),(gone,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__','pending');
 UPDATE public.licence_device SET status='revoked' WHERE id=gone;
 PERFORM set_config('app.waiting_device',waiting::text,true); PERFORM set_config('app.gone_device',gone::text,true);
END $$;
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_R_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE point bytea:=decode('04'||repeat('11',64),'hex'); got text:=''; BEGIN
 INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at)
  VALUES(current_setting('app.waiting_device')::uuid,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__',point,point,decode(repeat('22',64),'hex'),now());
 got:='registered';
 BEGIN INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at)
  VALUES(current_setting('app.gone_device')::uuid,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__',point,point,decode(repeat('22',64),'hex'),now()); got:=got||',revoked allowed';
 EXCEPTION WHEN insufficient_privilege THEN got:=got||',revoked refused'; END;
 got:=got||','||CASE WHEN EXISTS(SELECT 1 FROM public.relay_directory('__PHASE1_RELAY_TENANT_A_ID__') WHERE device_id=current_setting('app.waiting_device')::uuid) THEN 'listed' ELSE 'not listed' END;
 PERFORM set_config('app.waiting_result',got,true);
 PERFORM set_config('app.waiting_names',(SELECT count(*) FROM public.workspace_owner_names('__PHASE1_RELAY_TENANT_A_ID__'))::text||'|'||(SELECT count(*) FROM public.workspace_owner_names('__PHASE1_RELAY_TENANT_B_ID__'))::text,true);
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(current_setting('app.waiting_result')='registered,revoked refused,not listed','PR 1.5: a waiting device registers its key, a revoked one cannot, and a waiting one is not in the sharing directory');
SELECT extensions.ok(split_part(current_setting('app.waiting_names'),'|',1)::int>=1 AND split_part(current_setting('app.waiting_names'),'|',2)='0','PR 1.5: a member reads the Owner names of their own workspace only');
-- Twelve computers waiting: the quota of ten registrations a minute holds for them too, and the server sets the receive time.
DO $$ BEGIN FOR i IN 1..12 LOOP INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES(('00000000-0000-4000-9000-'||lpad(i::text,12,'0'))::uuid,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__','pending'); END LOOP; END $$;
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_R_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE point bytea:=decode('04'||repeat('11',64),'hex'); refused int:=0; BEGIN
 FOR i IN 1..12 LOOP
  BEGIN INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at,received_at)
   VALUES(('00000000-0000-4000-9000-'||lpad(i::text,12,'0'))::uuid,'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_USER_R_ID__',point,point,decode(repeat('22',64),'hex'),now(),'2000-01-01');
  EXCEPTION WHEN check_violation THEN refused:=refused+1; END;
 END LOOP;
 PERFORM set_config('app.waiting_refused',refused::text,true);
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(current_setting('app.waiting_refused')::int>=2 AND NOT EXISTS(SELECT 1 FROM public.relay_device_key WHERE received_at<'2001-01-01'),'PR 1.5: the registration quota and the server receive time apply to a waiting device');
DELETE FROM public.relay_device_key WHERE id::text LIKE '00000000-0000-4000-9000-%';
DELETE FROM public.licence_device WHERE id::text LIKE '00000000-0000-4000-9000-%';
DELETE FROM public.relay_device_key WHERE id=current_setting('app.waiting_device')::uuid;
DELETE FROM public.licence_device WHERE id IN (current_setting('app.waiting_device')::uuid,current_setting('app.gone_device')::uuid);
