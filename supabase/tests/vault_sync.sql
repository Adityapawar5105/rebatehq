-- Sharing programme PR 4.1 (migration 20261226120000_vault_sync.sql): a person's own encrypted vault copies. Uses the relay fixtures (tenant A:
-- A an Owner and R a Sales Rep, each with an approved device; tenant B). Requests at the same moment: scripts/test-vault-sync-race.ts.
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok((SELECT count(*)=3 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('public.vault_sync_version'::regclass,'public.vault_sync_head'::regclass,'public.vault_sync_share'::regclass))
 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['vault_sync_version','vault_sync_head','vault_sync_share']) t,unnest(ARRAY['anon','authenticated','service_role','rebatehq_app']) r,unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
  WHERE has_table_privilege(r,'public.'||t,p) AND NOT (r='rebatehq_app' AND p='SELECT' AND t<>'vault_sync_share'))
 AND has_table_privilege('rebatehq_app','public.vault_sync_version','SELECT') AND has_table_privilege('rebatehq_app','public.vault_sync_head','SELECT')
 AND (SELECT array_agg(tablename||':'||cmd ORDER BY tablename)=ARRAY['vault_sync_head:SELECT','vault_sync_version:SELECT'] FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'vault_sync_%'),
 'PR 4.1: forced RLS; the app may only read versions and heads; no role may touch the share');
SELECT extensions.ok((SELECT count(*)=1 FROM storage.buckets WHERE id='vault-sync' AND NOT public AND file_size_limit=1048604 AND allowed_mime_types=ARRAY['application/octet-stream'])
 AND (SELECT array_agg(policyname||':'||cmd||':'||array_to_string(roles,',') ORDER BY policyname)=ARRAY['vault_sync_delete:DELETE:authenticated','vault_sync_read:SELECT:authenticated','vault_sync_write:INSERT:authenticated']
  FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND (coalesce(qual,'')||coalesce(with_check,'')) LIKE '%vault-sync%')
 AND has_function_privilege('authenticated','rebatehq_storage.vault_sync_allowed(text,text)','EXECUTE')
 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','service_role','rebatehq_app']) r WHERE has_function_privilege(r,'rebatehq_storage.vault_sync_allowed(text,text)','EXECUTE')),
 'PR 4.1: the vault-sync bucket is private and capped at one piece; read, insert and delete rules only, nothing can be overwritten');
-- The Owner's yes in the newest signed grid of tenant A, given here by the operator; then a copy of R's vault, through the functions.
UPDATE public.relay_epoch SET grid=COALESCE(grid,'{}'::jsonb)||'{"vaultCopies":true}'::jsonb WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND epoch_number=(SELECT max(epoch_number) FROM public.relay_epoch WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__');
UPDATE public.licence_device SET status='active' WHERE id IN ('__PHASE1_RELAY_DEVICE_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__') AND status<>'active';
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_R_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE s bytea; v uuid; n integer; BEGIN
 IF current_user<>'rebatehq_app' THEN RAISE EXCEPTION 'PR 4.1 unsafe role'; END IF;
 v:=public.vault_sync_begin('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__',0,2,1048704); PERFORM set_config('app.sync_upload',v::text,true);
 s:=public.vault_sync_share_for('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__',v);
 IF octet_length(s)<>32 OR s<>public.vault_sync_share_for('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__',v) THEN RAISE EXCEPTION 'PR 4.1 the share changed'; END IF;
 PERFORM set_config('app.sync_share',encode(s,'hex'),true);
 BEGIN PERFORM public.vault_sync_share_for('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_A_ID__',v); RAISE EXCEPTION 'PR 4.1 a share for another person''s computer'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.vault_sync_share_for('__PHASE1_RELAY_TENANT_B_ID__','__PHASE1_RELAY_DEVICE_R_ID__',v); RAISE EXCEPTION 'PR 4.1 a share in another workspace'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.vault_sync_begin('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__',1,1,100); RAISE EXCEPTION 'PR 4.1 an unknown sequence accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.vault_sync_advance('__PHASE1_RELAY_TENANT_A_ID__','__PHASE1_RELAY_DEVICE_R_ID__',v,0,decode(repeat('5a',32),'hex')); RAISE EXCEPTION 'PR 4.1 a copy without its pieces was saved'; EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 SELECT count(*) INTO n FROM public.vault_sync_version; IF n<>1 THEN RAISE EXCEPTION 'PR 4.1 a person cannot see their own upload (%)',n; END IF;
END $$;
RESET ROLE;
SELECT extensions.ok(true,'PR 4.1: one share for each person, for their own approved computer; an upload needs the sequence it follows and all its pieces');
SET LOCAL ROLE authenticated;
DO $$ DECLARE p text:='__PHASE1_RELAY_TENANT_A_ID__/__PHASE1_RELAY_USER_R_ID__/'||current_setting('app.sync_upload')||'/'; BEGIN
 IF current_user<>'authenticated' THEN RAISE EXCEPTION 'PR 4.1 unsafe storage role'; END IF;
 IF NOT rebatehq_storage.vault_sync_allowed(p||'0','write') OR NOT rebatehq_storage.vault_sync_allowed(p||'1','write') OR NOT rebatehq_storage.vault_sync_allowed(p||'0','read') THEN RAISE EXCEPTION 'PR 4.1 a person cannot upload their own copy'; END IF;
 IF rebatehq_storage.vault_sync_allowed(p||'2','write') OR rebatehq_storage.vault_sync_allowed(p||'0','delete') OR rebatehq_storage.vault_sync_allowed(p||'0','update') OR rebatehq_storage.vault_sync_allowed('../'||p||'0','read') THEN RAISE EXCEPTION 'PR 4.1 too much is allowed'; END IF;
 IF rebatehq_storage.vault_sync_allowed('__PHASE1_RELAY_TENANT_A_ID__/__PHASE1_RELAY_USER_R_ID__/'||gen_random_uuid()||'/0','write') THEN RAISE EXCEPTION 'PR 4.1 a piece without an upload'; END IF;
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__');
SET LOCAL ROLE authenticated;
DO $$ DECLARE p text:='__PHASE1_RELAY_TENANT_A_ID__/__PHASE1_RELAY_USER_R_ID__/'||current_setting('app.sync_upload')||'/0'; BEGIN
 IF rebatehq_storage.vault_sync_allowed(p,'read') OR rebatehq_storage.vault_sync_allowed(p,'write') OR rebatehq_storage.vault_sync_allowed(p,'delete') THEN RAISE EXCEPTION 'PR 4.1 an Owner reaches a colleague''s copy'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE n integer; BEGIN SELECT (SELECT count(*) FROM public.vault_sync_version)+(SELECT count(*) FROM public.vault_sync_head) INTO n; IF n<>0 THEN RAISE EXCEPTION 'PR 4.1 an Owner sees a colleague''s copy'; END IF; END $$;
RESET ROLE;
SELECT extensions.ok(true,'PR 4.1: Storage takes only the announced pieces of the person''s own open upload; an Owner neither sees nor reaches a colleague''s copy');
SELECT pg_temp.use_identity('');
SELECT extensions.ok(EXISTS(SELECT 1 FROM public.audit_log WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND action='vault_sync_share.insert' AND entity_id='__PHASE1_RELAY_USER_R_ID__')
 AND NOT EXISTS(SELECT 1 FROM public.audit_log a WHERE position(current_setting('app.sync_share') IN to_jsonb(a)::text)>0 OR (a.entity_type LIKE 'vault_sync_%' AND (COALESCE(a.after,'{}'::jsonb)||COALESCE(a.before,'{}'::jsonb))-'tenant_id'-'id'<>'{}'::jsonb)),
 'PR 4.1: the audit log says that a share was made, by id only, and never holds the share');
UPDATE public.membership SET status='suspended' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
SELECT extensions.ok(NOT EXISTS(SELECT 1 FROM public.vault_sync_share WHERE user_id='__PHASE1_RELAY_USER_R_ID__') AND NOT EXISTS(SELECT 1 FROM public.vault_sync_version WHERE user_id='__PHASE1_RELAY_USER_R_ID__')
 AND (SELECT tgenabled='O' FROM pg_trigger WHERE tgrelid='public.membership'::regclass AND tgname='membership_vault_sync_left'),
 'PR 4.1: when a person is removed, their share and copies are gone at once');
UPDATE public.membership SET status='active' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
