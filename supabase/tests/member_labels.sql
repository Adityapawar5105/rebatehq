-- Sharing programme PR 1.2 (migration 20261222120000_member_labels.sql): the invitation's RebateHQ role and a member's name
-- are labels. Uses the relay fixtures: tenant A with A its Owner and R a Sales Rep; tenant B is another workspace.
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  (SELECT prosecdef AND proconfig=ARRAY['search_path=public, pg_temp'] FROM pg_proc WHERE oid='public.set_own_display_name(uuid,text)'::regprocedure)
  AND (SELECT prosecdef AND proconfig=ARRAY['search_path=public, pg_temp'] FROM pg_proc WHERE oid='public.accept_tenant_invite(text)'::regprocedure)
  AND has_function_privilege('rebatehq_app','public.set_own_display_name(uuid,text)','EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_function_privilege(r,'public.set_own_display_name(uuid,text)','EXECUTE')),
 'PR 1.2: set_own_display_name and accept_tenant_invite are pinned SECURITY DEFINER functions that only rebatehq_app may call');
-- Owner is never an invited role, and a name is trimmed, not empty and at most 120 characters.
DO $$ DECLARE bad text; refused int:=0; BEGIN
 FOREACH bad IN ARRAY ARRAY['owner','superuser',''] LOOP
  BEGIN UPDATE public.membership SET rebatehq_role_hint=bad WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
  EXCEPTION WHEN check_violation THEN refused:=refused+1; END;
 END LOOP;
 FOREACH bad IN ARRAY ARRAY['',' Raj','Raj ',repeat('x',121)] LOOP
  BEGIN UPDATE public.membership SET display_name=bad WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
  EXCEPTION WHEN check_violation THEN refused:=refused+1; END;
 END LOOP;
 PERFORM set_config('app.labels_refused',refused::text,true);
END $$;
SELECT extensions.ok(current_setting('app.labels_refused')='7','PR 1.2: Owner and unknown role labels, and blank, padded or over-long names, are refused');
UPDATE public.membership SET rebatehq_role_hint='accountant' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
-- R reads only their own label, cannot change it, and names only themselves, only in their own workspace.
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_R_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE seen text; n int; BEGIN
 IF current_user<>'rebatehq_app' THEN RAISE EXCEPTION 'PR 1.2 unsafe role'; END IF;
 SELECT string_agg(user_id::text||':'||coalesce(rebatehq_role_hint,'-'),',') INTO seen FROM public.membership WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__';
 UPDATE public.membership SET rebatehq_role_hint='pricing_owner' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
 GET DIAGNOSTICS n=ROW_COUNT;
 PERFORM set_config('app.labels_member',seen||'|'||n,true);
 PERFORM public.set_own_display_name('__PHASE1_RELAY_TENANT_A_ID__','  Raj Rep  ');
 BEGIN PERFORM public.set_own_display_name('__PHASE1_RELAY_TENANT_B_ID__','Raj Rep'); PERFORM set_config('app.labels_other','named',true);
 EXCEPTION WHEN insufficient_privilege THEN PERFORM set_config('app.labels_other','refused',true); END;
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(
  current_setting('app.labels_member')='__PHASE1_RELAY_USER_R_ID__:accountant|0' AND current_setting('app.labels_other')='refused'
  AND (SELECT display_name='Raj Rep' AND rebatehq_role_hint='accountant' AND role='rep' FROM public.membership WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__')
  AND NOT EXISTS(SELECT 1 FROM public.membership WHERE display_name='Raj Rep' AND NOT(tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__')),
 'PR 1.2: a member reads only their own label, cannot change it, and sets only their own name in their own workspace');
-- The Owner of the workspace reads every label and may change one; another workspace's member sees none of them.
SELECT pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__');
SET LOCAL ROLE rebatehq_app;
DO $$ DECLARE hint text; n int; BEGIN
 SELECT rebatehq_role_hint INTO hint FROM public.membership WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
 UPDATE public.membership SET rebatehq_role_hint='sales_rep' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id='__PHASE1_RELAY_USER_R_ID__';
 GET DIAGNOSTICS n=ROW_COUNT;
 PERFORM set_config('app.labels_owner',hint||'|'||n||'|'||(SELECT count(*) FROM public.membership WHERE tenant_id='__PHASE1_RELAY_TENANT_B_ID__'),true);
END $$;
RESET ROLE;
SELECT pg_temp.use_identity('');
SELECT extensions.ok(current_setting('app.labels_owner')='accountant|1|0','PR 1.2: the Owner reads and changes a label in their own workspace only');
-- An Owner stores the role on an invitation; accepting it gives the person that label, on a new row and again on their existing one.
DO $$ DECLARE person uuid:=gen_random_uuid(); BEGIN
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(person,person||'@example.invalid',now());
 PERFORM set_config('app.labels_person',person::text,true);
END $$;
DO $$ DECLARE person text:=current_setting('app.labels_person'); step record; hashed text; got text:=''; BEGIN
 FOR step IN SELECT * FROM (VALUES('member-label-1','accountant'),('member-label-2','admin')) v(token,label) LOOP
  hashed:=encode(extensions.digest(step.token,'sha256'),'hex');
  PERFORM pg_temp.use_identity('__PHASE1_RELAY_USER_A_ID__'); SET LOCAL ROLE rebatehq_app;
  INSERT INTO public.invite(tenant_id,email,role,token_hash,invited_by,expires_at,rebatehq_role)
   VALUES('__PHASE1_RELAY_TENANT_A_ID__',person||'@example.invalid','analyst',hashed,'__PHASE1_RELAY_USER_A_ID__',now()+interval '1 day',step.label);
  PERFORM pg_temp.use_identity(person); PERFORM public.accept_tenant_invite(step.token);
  RESET ROLE; PERFORM pg_temp.use_identity('');
  got:=got||(SELECT rebatehq_role_hint||':'||role||':'||status FROM public.membership WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id=person::uuid)||',';
  DELETE FROM public.licence_seat WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id=person::uuid;
  UPDATE public.membership SET status='suspended' WHERE tenant_id='__PHASE1_RELAY_TENANT_A_ID__' AND user_id=person::uuid; -- PR 2.1: a member cannot accept again
 END LOOP;
 PERFORM set_config('app.labels_accepted',got,true);
END $$;
SELECT extensions.ok(current_setting('app.labels_accepted')='accountant:analyst:active,admin:analyst:active,','PR 1.2: accepting an invitation copies its role label to the membership, new or existing');
