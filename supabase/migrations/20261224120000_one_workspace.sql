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
COMMIT;
