-- Sharing programme PR 2.1 (migration 20261224120000_one_workspace.sql): one live workspace per account.
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  (SELECT count(*)=2 AND bool_and(prosecdef AND proconfig=ARRAY['search_path=public, pg_temp']) FROM pg_proc WHERE oid IN ('public.one_live_workspace()'::regprocedure,'public.one_live_workspace_on_restore()'::regprocedure))
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role','rebatehq_app']) r WHERE has_function_privilege(r,'public.one_live_workspace()','EXECUTE') OR has_function_privilege(r,'public.one_live_workspace_on_restore()','EXECUTE'))
  AND (SELECT count(*)=2 AND bool_and(tgenabled='O') FROM pg_trigger WHERE (tgrelid='public.membership'::regclass AND tgname='membership_one_live_workspace') OR (tgrelid='public.tenant'::regclass AND tgname='tenant_one_live_workspace')),
 'PR 2.1: the two one-workspace triggers are on, and nobody may call their functions');
DO $$ DECLARE person uuid:=gen_random_uuid(); first uuid; got text:=''; hashed text:=encode(extensions.digest('one-workspace-invite','sha256'),'hex'); BEGIN
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(person,person||'@example.invalid',now());
 PERFORM pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__'); SET LOCAL ROLE rebatehq_app;
 INSERT INTO public.invite(tenant_id,email,role,token_hash,invited_by,expires_at) VALUES('__PHASE1_RELAY_TENANT_A_ID__',person||'@example.invalid','rep',hashed,'__PHASE1_RELAY_USER_A_ID__',now()+interval '1 day');
 PERFORM pg_temp.use_identity(person::text);
 first:=public.create_tenant_with_owner('One workspace fixture');
 BEGIN PERFORM public.create_tenant_with_owner('A second one'); got:='allowed'; EXCEPTION WHEN SQLSTATE 'RB001' THEN got:='refused'; END;
 PERFORM set_config('app.one_create',got,true);
 BEGIN PERFORM public.accept_tenant_invite('one-workspace-invite'); got:='allowed'; EXCEPTION WHEN SQLSTATE 'RB001' THEN got:='refused'; END;
 RESET ROLE; PERFORM pg_temp.use_identity('');
 PERFORM set_config('app.one_accept',got||'|'||(SELECT accepted_at IS NULL FROM public.invite WHERE token_hash=hashed)||'|'||(SELECT count(*) FROM public.membership WHERE user_id=person AND status='active')||'|'||(SELECT count(*) FROM public.licence_seat WHERE user_id=person),true);
 UPDATE public.tenant SET deleted_at=now() WHERE tenant_id=first;
 PERFORM pg_temp.use_identity(person::text); SET LOCAL ROLE rebatehq_app; PERFORM public.create_tenant_with_owner('After deleting the first'); RESET ROLE; PERFORM pg_temp.use_identity('');
 BEGIN UPDATE public.tenant SET deleted_at=NULL WHERE tenant_id=first; got:='allowed'; EXCEPTION WHEN SQLSTATE 'RB001' THEN got:='refused'; END;
 PERFORM set_config('app.one_back',got,true);
END $$;
SELECT extensions.ok(current_setting('app.one_create')='refused','PR 2.1: an account with a live workspace cannot create another');
SELECT extensions.ok(current_setting('app.one_accept')='refused|true|1|0','PR 2.1: nor accept an invitation to another; the invitation stays open and no seat is taken');
SELECT extensions.ok(current_setting('app.one_back')='refused','PR 2.1: a deleted workspace does not count, and cannot come back while its Owner has another');
