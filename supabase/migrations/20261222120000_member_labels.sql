-- Sharing programme PR 1.2 (22 Dec 2026): the RebateHQ role chosen on an invitation travels with it, and a member has a name.
-- Both are labels. They grant nothing on the server: membership.role still decides server access, and the Owner-signed sharing
-- grid inside the encrypted relay still decides which data a person receives. Read rules are unchanged: a member reads only
-- their own membership row and an Owner every row of the workspace (policy membership_select), and only an Owner reads or
-- writes invitations. The app works without these columns until this migration is applied (lib/member-labels.ts).
BEGIN;
ALTER TABLE public.invite ADD COLUMN rebatehq_role text
 CHECK (rebatehq_role IN ('pricing_owner','pricing_manager','sales_manager','sales_rep','accountant','admin'));
ALTER TABLE public.membership ADD COLUMN rebatehq_role_hint text
 CHECK (rebatehq_role_hint IN ('pricing_owner','pricing_manager','sales_manager','sales_rep','accountant','admin'));
ALTER TABLE public.membership ADD COLUMN display_name text
 CHECK (display_name=btrim(display_name) AND length(display_name) BETWEEN 1 AND 120);

-- The 5B function with one change: the invitation's role label is copied to the membership.
CREATE OR REPLACE FUNCTION public.accept_tenant_invite(p_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE inv public.invite%ROWTYPE; email_address text;
BEGIN
 IF public.verified_request_actor() IS NULL THEN RAISE EXCEPTION 'verified sign-in required' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO email_address FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL;
 SELECT * INTO inv FROM public.invite WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE;
 IF inv.id IS NULL OR inv.email<>email_address OR email_address IS NULL THEN RAISE EXCEPTION 'invalid invitation' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.workspace_licence WHERE tenant_id=inv.tenant_id FOR UPDATE;
 INSERT INTO public.membership(tenant_id,user_id,email,role,rebatehq_role_hint) VALUES(inv.tenant_id,auth.uid(),email_address,inv.role,inv.rebatehq_role)
   ON CONFLICT(tenant_id,user_id) DO UPDATE SET status='active',role=EXCLUDED.role,email=EXCLUDED.email,rebatehq_role_hint=EXCLUDED.rebatehq_role_hint;
 INSERT INTO public.licence_seat(tenant_id,user_id) VALUES(inv.tenant_id,auth.uid());
 UPDATE public.invite SET accepted_at=now() WHERE id=inv.id;
 RETURN inv.tenant_id;
END $$;
REVOKE ALL ON FUNCTION public.accept_tenant_invite(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.accept_tenant_invite(text) TO rebatehq_app;

-- A member sets the name their team sees. Only an Owner may update membership rows, so this narrow function writes the one
-- column, on the caller's own active row in a live workspace.
CREATE FUNCTION public.set_own_display_name(p_tenant uuid, p_name text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE saved text;
BEGIN
 IF public.verified_request_actor() IS NULL THEN RAISE EXCEPTION 'verified sign-in required' USING ERRCODE='42501'; END IF;
 UPDATE public.membership m SET display_name=btrim(p_name) FROM public.tenant t
  WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.status='active' AND t.tenant_id=m.tenant_id AND t.deleted_at IS NULL
  RETURNING m.display_name INTO saved;
 IF saved IS NULL THEN RAISE EXCEPTION 'not an active member' USING ERRCODE='42501'; END IF;
 RETURN saved;
END $$;
REVOKE ALL ON FUNCTION public.set_own_display_name(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_own_display_name(uuid,text) TO rebatehq_app;
COMMIT;
