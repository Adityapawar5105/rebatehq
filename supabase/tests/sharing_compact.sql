-- Stress test plan F10 (migration 20261216120000_stress_f10_pack_compaction.sql): a publisher drops a pack's versions
-- older than its newest snapshot. Uses the S2 fixtures (tenant A: epoch A3, A the grid Owner holding book and cost, R a
-- Sales Rep holding book). Earlier checks changed tenant A's device roster, so the extra versions below are operator rows.
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  (SELECT prosecdef AND proconfig=ARRAY['search_path=public, pg_temp'] FROM pg_proc WHERE oid='public.relay_pack_compact(uuid,uuid,text,bigint)'::regprocedure)
  AND has_function_privilege('rebatehq_app','public.relay_pack_compact(uuid,uuid,text,bigint)','EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_function_privilege(r,'public.relay_pack_compact(uuid,uuid,text,bigint)','EXECUTE')),
 'F10: relay_pack_compact is a pinned SECURITY DEFINER function that only rebatehq_app may call');
-- Book after the S2 version: a delta, then a snapshot, both under A3 by A.
DO $$ DECLARE v bigint; h bytea; BEGIN
 SELECT version,content_hash INTO v,h FROM public.relay_pack_version WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND pack='book' ORDER BY version DESC LIMIT 1;
 INSERT INTO public.relay_pack_version(id,tenant_id,epoch_id,pack,version,previous_hash,kind,base_version,sender_user,sender_device,iv,ciphertext,ciphertext_bytes,signature,content_hash,signed_at)
 VALUES(gen_random_uuid(),'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_SHARE_EPOCH_A3_ID__','book',v+1,h,'delta',v,'__PHASE1_RELAY_USER_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__',decode(repeat('e1',12),'hex'),decode(repeat('e2',40),'hex'),40,decode(repeat('e3',64),'hex'),decode(repeat('e4',32),'hex'),now()),
       (gen_random_uuid(),'__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_SHARE_EPOCH_A3_ID__','book',v+2,decode(repeat('e4',32),'hex'),'snapshot',0,'__PHASE1_RELAY_USER_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__',decode(repeat('e5',12),'hex'),decode(repeat('e6',40),'hex'),40,decode(repeat('e7',64),'hex'),decode(repeat('e8',32),'hex'),now());
 PERFORM set_config('app.f10_keep',(v+2)::text,true);
 PERFORM set_config('app.f10_cost',(SELECT count(*) FROM public.relay_pack_version WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND pack='cost')::text,true);
END $$;
-- R holds book but does not publish; A may not name R's device; nobody keeps a delta or a missing version.
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_R_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ BEGIN
 IF current_user<>'rebatehq_app' THEN RAISE EXCEPTION 'F10 unsafe role'; END IF;
 BEGIN PERFORM public.relay_pack_compact('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__','book',current_setting('app.f10_keep')::bigint); RAISE EXCEPTION 'F10 a Sales Rep compacted a pack';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE k bigint:=current_setting('app.f10_keep')::bigint; BEGIN
 BEGIN PERFORM public.relay_pack_compact('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__','book',k); RAISE EXCEPTION 'F10 compacted for another person''s device';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.relay_pack_compact('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__','book',k-1); RAISE EXCEPTION 'F10 kept a delta';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.relay_pack_compact('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__','book',k+5); RAISE EXCEPTION 'F10 kept a missing version';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.relay_pack_compact('__PHASE1_RELAY_TENANT_B_ID__','__PHASE1_RELAY_DEVICE_A_ID__','book',k); RAISE EXCEPTION 'F10 compacted another workspace';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  (SELECT count(*) FROM public.relay_pack_version WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND pack='book')=current_setting('app.f10_keep')::bigint,
 'F10: a Sales Rep, another person''s device, a delta, a missing version and another workspace are refused, and remove nothing');
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__');
SET LOCAL ROLE rebatehq_app;
SELECT set_config('app.f10_removed',public.relay_pack_compact('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__','book',current_setting('app.f10_keep')::bigint)::text,true);
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  current_setting('app.f10_removed')::bigint=current_setting('app.f10_keep')::bigint-1
  AND (SELECT array_agg(version ORDER BY version) FROM public.relay_pack_version WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND pack='book')=ARRAY[current_setting('app.f10_keep')::bigint]
  AND (SELECT count(*) FROM public.relay_pack_version WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND pack='cost')=current_setting('app.f10_cost')::bigint
  AND (SELECT after FROM public.audit_log WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND action='relay_pack_version.compact' ORDER BY created_at DESC LIMIT 1)
    =jsonb_build_object('pack','book','kept_version',current_setting('app.f10_keep')::bigint,'removed',current_setting('app.f10_keep')::bigint-1),
 'F10: the grid Owner keeps only the newest book snapshot; cost is untouched; one metadata-only audit row records it');
