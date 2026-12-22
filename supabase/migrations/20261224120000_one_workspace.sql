-- Sharing programme PR 2.1 (22 Dec 2026): an account belongs to one live workspace at a time, held by the database.
-- Until now only the "Create workspace" route checked it, before writing, so two requests at the same moment could make two
-- workspaces, and accepting an invitation did not check at all. The rule needs two tables (a membership is active; its workspace is
-- not deleted), so it is a trigger and not a unique index. SQLSTATE RB001 is this rule and nothing else; the app turns it into words.
-- Existing rows are neither checked nor changed. The app works the same before this is applied, without the guarantee.
BEGIN;
CREATE FUNCTION public.one_live_workspace() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 -- One change at a time for each person. The query after the lock sees what the change before it committed.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.user_id::text,2101));
 IF EXISTS(SELECT 1 FROM public.tenant WHERE tenant_id=NEW.tenant_id AND deleted_at IS NULL)
  AND EXISTS(SELECT 1 FROM public.membership m JOIN public.tenant t ON t.tenant_id=m.tenant_id
   WHERE m.user_id=NEW.user_id AND m.tenant_id<>NEW.tenant_id AND m.status='active' AND t.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'one live workspace per account' USING ERRCODE='RB001'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.one_live_workspace() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.one_live_workspace() TO CURRENT_USER;
-- AFTER, so that row-level security answers first: a write into someone else's workspace is refused as that, not as this rule.
CREATE TRIGGER membership_one_live_workspace AFTER INSERT OR UPDATE OF status,user_id,tenant_id ON public.membership
 FOR EACH ROW WHEN (NEW.status='active') EXECUTE FUNCTION public.one_live_workspace();

-- An operator who brings a deleted workspace back must not give someone a second live one either.
CREATE FUNCTION public.one_live_workspace_on_restore() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE person uuid;
BEGIN
 FOR person IN SELECT user_id FROM public.membership WHERE tenant_id=NEW.tenant_id AND status='active' ORDER BY user_id LOOP
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(person::text,2101));
  IF EXISTS(SELECT 1 FROM public.membership m JOIN public.tenant t ON t.tenant_id=m.tenant_id
   WHERE m.user_id=person AND m.tenant_id<>NEW.tenant_id AND m.status='active' AND t.deleted_at IS NULL)
  THEN RAISE EXCEPTION 'one live workspace per account' USING ERRCODE='RB001'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.one_live_workspace_on_restore() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.one_live_workspace_on_restore() TO CURRENT_USER;
CREATE TRIGGER tenant_one_live_workspace AFTER UPDATE OF deleted_at ON public.tenant
 FOR EACH ROW WHEN (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL) EXECUTE FUNCTION public.one_live_workspace_on_restore();

-- A removed person comes back by accepting an invitation, never without being asked: under this rule, access given back silently
-- would keep them out of any other workspace. A person whose computer had joined team sharing still holds their seat, so the
-- function from 20261222120000 changes only for a person the workspace already knows, found by account and not by an email address that may have changed:
-- a member cannot use an invitation (it would replace their role, the last Owner's too); an invitation from before a removal is no
-- way back; a computer the removal left approved (an expired licence prevents the revocation) is revoked; a seat still held is kept.
CREATE OR REPLACE FUNCTION public.accept_tenant_invite(p_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE inv public.invite%ROWTYPE; email_address text; before_status text;
BEGIN
 IF public.verified_request_actor() IS NULL THEN RAISE EXCEPTION 'verified sign-in required' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO email_address FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL;
 SELECT * INTO inv FROM public.invite WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE;
 IF inv.id IS NULL OR inv.email<>email_address OR email_address IS NULL THEN RAISE EXCEPTION 'invalid invitation' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.workspace_licence WHERE tenant_id=inv.tenant_id FOR UPDATE;
 SELECT status INTO before_status FROM public.membership WHERE tenant_id=inv.tenant_id AND user_id=auth.uid() FOR UPDATE;
 IF before_status='active' THEN RAISE EXCEPTION 'already a member' USING ERRCODE='42501'; END IF;
 IF before_status='suspended' THEN
  IF inv.created_at<(SELECT max(created_at) FROM public.audit_log WHERE tenant_id=inv.tenant_id AND action='membership.removed' AND entity_id=auth.uid()::text) THEN RAISE EXCEPTION 'invalid invitation' USING ERRCODE='42501'; END IF;
  UPDATE public.licence_device SET status='revoked' WHERE tenant_id=inv.tenant_id AND user_id=auth.uid() AND status<>'revoked'; END IF;
 INSERT INTO public.membership(tenant_id,user_id,email,role,rebatehq_role_hint) VALUES(inv.tenant_id,auth.uid(),email_address,inv.role,inv.rebatehq_role)
   ON CONFLICT(tenant_id,user_id) DO UPDATE SET status='active',role=EXCLUDED.role,email=EXCLUDED.email,rebatehq_role_hint=EXCLUDED.rebatehq_role_hint;
 IF NOT EXISTS(SELECT 1 FROM public.licence_seat WHERE tenant_id=inv.tenant_id AND user_id=auth.uid()) THEN INSERT INTO public.licence_seat(tenant_id,user_id) VALUES(inv.tenant_id,auth.uid()); END IF;
 UPDATE public.invite SET accepted_at=now() WHERE id=inv.id;
 RETURN inv.tenant_id;
END $$;
REVOKE ALL ON FUNCTION public.accept_tenant_invite(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.accept_tenant_invite(text) TO rebatehq_app;
COMMIT;
