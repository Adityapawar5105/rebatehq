-- Sharing programme PR 1.5 (22 Dec 2026): a person sets up their vault and then waits for an Owner's Approve.
-- (1) A device waiting for approval may register its own public sharing key. It grants nothing: the directory, the key wraps, the
--     storage rule and the doorbell rule all still require an approved device, so a waiting one is never given a key to any data.
--     The registration quotas and the server's own receive time apply to it as to an approved device.
-- (2) A member may read the names of the workspace's Owners, for "Waiting for Priya to approve this computer".
-- (3) When a person's computer starts to wait, the server may tell the Owners by email, at most once a day for each person.
-- (4) When a person is removed, the keys of their computers that never joined the team are deleted, so that they do not hold the seat.
-- The app works before this is applied: the key is then registered right after the approval, no name is shown and no email is sent.
BEGIN;

ALTER POLICY relay_device_key_insert ON public.relay_device_key WITH CHECK(
 public.relay_allowed(tenant_id,false) AND user_id=auth.uid() AND EXISTS(SELECT 1 FROM public.licence_device d
  WHERE d.tenant_id=relay_device_key.tenant_id AND d.id=relay_device_key.id AND d.user_id=auth.uid() AND d.status IN ('active','pending')));

-- The insert trigger returned early for a device that is not approved, leaving the refusal to the policy above. Now that the policy admits a
-- waiting device, the trigger must treat it like an approved one, or it would skip the lock, the receive time and every quota. The
-- function is the one from 20261129120000 with that single condition changed; epochs, events and packs still need an approved device.
CREATE OR REPLACE FUNCTION public.relay_check_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE latest public.relay_epoch%ROWTYPE; last_sequence bigint; last_hash bytea;
 eligible uuid[]; eligible_roles text[]; uid uuid; parent_signer uuid; parent_devices uuid[]; parent_format smallint;
 last_version bigint; last_pack_hash bytea; publisher boolean; minute_cap integer;
BEGIN
 -- Operator fixtures/restores use the same reviewed privilege boundary as
 -- verified_request_actor. A restricted runtime login cannot enter this path.
 IF COALESCE(current_setting('role',true),'none') IN ('none','') AND EXISTS
 (SELECT 1 FROM pg_roles WHERE rolname=session_user AND (rolsuper OR rolbypassrls)) THEN RETURN NEW; END IF;
 -- Let WITH CHECK produce a real RLS violation for unauthorised rows; do not
 -- replace it with a missing-table privilege error or leak another tenant's head.
 IF NOT public.relay_allowed(NEW.tenant_id,TG_TABLE_NAME IN ('relay_epoch','relay_key_wrap','relay_pack_wrap')) THEN RETURN NEW; END IF;
 uid:=auth.uid();
 IF TG_TABLE_NAME='relay_device_key' THEN
  IF NEW.user_id<>uid OR NOT EXISTS(SELECT 1 FROM public.licence_device d WHERE d.tenant_id=NEW.tenant_id AND d.id=NEW.id AND d.user_id=uid AND d.status IN ('active','pending')) THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME='relay_epoch' THEN
  IF NEW.signer_user<>uid OR NOT EXISTS(SELECT 1 FROM public.licence_device d WHERE d.tenant_id=NEW.tenant_id AND d.id=NEW.signer_device AND d.user_id=uid AND d.status='active') THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME IN ('relay_event','relay_pack_version') THEN
  IF NEW.sender_user<>uid OR NOT EXISTS(SELECT 1 FROM public.licence_device d WHERE d.tenant_id=NEW.tenant_id AND d.id=NEW.sender_device AND d.user_id=uid AND d.status='active') THEN RETURN NEW; END IF;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.tenant_id::text,7142));
 NEW.received_at:=clock_timestamp();
 IF TG_TABLE_NAME='relay_device_key' THEN
   IF NEW.user_id<>uid THEN RETURN NEW; END IF;
   IF (SELECT count(*) FROM public.relay_device_key k JOIN public.licence_device d ON d.tenant_id=k.tenant_id AND d.id=k.id AND d.user_id=k.user_id
       WHERE k.tenant_id=NEW.tenant_id AND d.status='active')>=1000
    OR (SELECT count(*) FROM public.relay_device_key WHERE tenant_id=NEW.tenant_id)>=10000
    OR (SELECT count(*) FROM public.relay_device_key WHERE tenant_id=NEW.tenant_id AND user_id=uid AND received_at>clock_timestamp()-interval '1 minute')>=10 THEN
    RAISE EXCEPTION 'relay registration quota exceeded' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO latest FROM public.relay_epoch WHERE tenant_id=NEW.tenant_id ORDER BY epoch_number DESC LIMIT 1;
 SELECT array_agg(k.id ORDER BY k.id),array_agg(m.role::text ORDER BY k.id) INTO eligible,eligible_roles
 FROM public.relay_device_key k JOIN public.membership m ON m.tenant_id=k.tenant_id AND m.user_id=k.user_id
 JOIN public.licence_seat s ON s.tenant_id=m.tenant_id AND s.user_id=m.user_id
 JOIN public.licence_device d ON d.tenant_id=k.tenant_id AND d.id=k.id AND d.user_id=k.user_id
 WHERE k.tenant_id=NEW.tenant_id AND m.status='active' AND d.status='active';
 SELECT sequence,content_hash INTO last_sequence,last_hash FROM public.relay_event WHERE tenant_id=NEW.tenant_id ORDER BY sequence DESC LIMIT 1;
 last_sequence:=COALESCE(last_sequence,0);last_hash:=COALESCE(last_hash,decode(repeat('0',64),'hex'));
 IF TG_TABLE_NAME='relay_epoch' THEN
   IF NEW.signer_user<>uid THEN RETURN NEW; END IF;
   IF NEW.epoch_number<>COALESCE(latest.epoch_number,0)+1 OR NEW.previous_hash<>COALESCE(latest.content_hash,decode(repeat('0',64),'hex'))
    OR NEW.base_sequence<>last_sequence OR NEW.base_hash<>last_hash THEN
    RAISE EXCEPTION 'relay head changed' USING ERRCODE='40001'; END IF;
   IF NEW.device_ids IS DISTINCT FROM eligible OR NEW.member_roles IS DISTINCT FROM eligible_roles THEN
    RAISE EXCEPTION 'relay roster changed; verify devices and rotate' USING ERRCODE='23514'; END IF;
   -- A workspace that has signed a sharing grid never goes back to keys without one.
   IF latest.format=2 AND NEW.format<>2 THEN RAISE EXCEPTION 'relay sharing grid required' USING ERRCODE='23514'; END IF;
   -- The signed roles must match server membership: a grid Owner is a workspace owner; a Pricing Owner or the named
   -- Pricing Owner is an owner or manager; and the first grid is signed by its own Owner.
   IF NEW.format=2 AND (EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.grid->'people') p LEFT JOIN public.membership m ON m.tenant_id=NEW.tenant_id AND m.user_id::text=p->>'userId' AND m.status='active'
     WHERE m.user_id IS NULL OR (p->>'role'='owner' AND m.role<>'owner') OR ((p->>'role'='pricing_owner' OR p->>'userId'=NEW.grid->>'namedOwner') AND m.role NOT IN ('owner','manager')))
    OR (COALESCE(latest.format,1)<>2 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.grid->'people') p WHERE p->>'userId'=NEW.signer_user::text AND p->>'role'='owner'))) THEN
    RAISE EXCEPTION 'relay sharing grid does not match membership' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF TG_TABLE_NAME IN ('relay_key_wrap','relay_pack_wrap') THEN
   SELECT signer_user,device_ids,format INTO parent_signer,parent_devices,parent_format FROM public.relay_epoch WHERE tenant_id=NEW.tenant_id AND id=NEW.epoch_id;
   IF parent_signer IS DISTINCT FROM uid THEN RETURN NEW; END IF;
   IF latest.id IS DISTINCT FROM NEW.epoch_id OR NOT NEW.recipient_device=ANY(parent_devices) OR (TG_TABLE_NAME='relay_pack_wrap' AND parent_format<>2) THEN
    RAISE EXCEPTION 'invalid relay key recipient' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.sender_user<>uid THEN RETURN NEW; END IF;
 IF latest.id IS NULL OR latest.id<>NEW.epoch_id OR latest.device_ids IS DISTINCT FROM eligible OR latest.member_roles IS DISTINCT FROM eligible_roles THEN
  RAISE EXCEPTION 'relay key rotation required' USING ERRCODE='23514'; END IF;
 IF (SELECT array_agg(recipient_device ORDER BY recipient_device) FROM public.relay_key_wrap WHERE tenant_id=NEW.tenant_id AND epoch_id=NEW.epoch_id) IS DISTINCT FROM latest.device_ids THEN
  RAISE EXCEPTION 'relay key publication incomplete' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='relay_pack_version' THEN
   -- Only a publisher under the signed grid (Owner, Pricing Owner, named Pricing Owner) whose device holds the pack.
   IF latest.format<>2 OR NOT (COALESCE(latest.grid->>'namedOwner'=NEW.sender_user::text,false) OR EXISTS(SELECT 1 FROM jsonb_array_elements(latest.grid->'people') p
     WHERE p->>'userId'=NEW.sender_user::text AND p->>'role' IN ('owner','pricing_owner')))
    OR NOT EXISTS(SELECT 1 FROM public.relay_pack_wrap w WHERE w.tenant_id=NEW.tenant_id AND w.epoch_id=NEW.epoch_id AND w.pack=NEW.pack AND w.recipient_device=NEW.sender_device) THEN
    RAISE EXCEPTION 'invalid pack publisher' USING ERRCODE='23514'; END IF;
   SELECT version,content_hash INTO last_version,last_pack_hash FROM public.relay_pack_version WHERE tenant_id=NEW.tenant_id AND pack=NEW.pack ORDER BY version DESC LIMIT 1;
   IF NEW.version<>COALESCE(last_version,0)+1 OR NEW.previous_hash<>COALESCE(last_pack_hash,decode(repeat('0',64),'hex')) THEN
    RAISE EXCEPTION 'relay pack head changed' USING ERRCODE='40001'; END IF;
   IF (SELECT count(*) FROM public.relay_pack_version WHERE tenant_id=NEW.tenant_id)>=200000
   OR COALESCE((SELECT sum(ciphertext_bytes) FROM public.relay_pack_version WHERE tenant_id=NEW.tenant_id),0)+NEW.ciphertext_bytes>268435456
   OR (SELECT count(*) FROM public.relay_pack_version WHERE tenant_id=NEW.tenant_id AND sender_device=NEW.sender_device AND received_at>clock_timestamp()-interval '1 minute')>=120 THEN
    RAISE EXCEPTION 'relay pack quota exceeded' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.sequence<>last_sequence+1 OR NEW.previous_hash<>last_hash THEN RAISE EXCEPTION 'relay head changed' USING ERRCODE='40001'; END IF;
 publisher:=COALESCE(latest.format,1)<>2 OR COALESCE(latest.grid->>'namedOwner'=NEW.sender_user::text,false) OR EXISTS(SELECT 1 FROM jsonb_array_elements(latest.grid->'people') p
   WHERE p->>'userId'=NEW.sender_user::text AND p->>'role' IN ('owner','pricing_owner'));
 minute_cap:=CASE WHEN publisher THEN 60 ELSE 20 END;
 IF NOT NEW.sender_device=ANY(latest.device_ids) OR EXISTS(
  SELECT 1 FROM unnest(NEW.recipient_ids||NEW.mention_ids) recipient
  WHERE NOT EXISTS(SELECT 1 FROM public.relay_device_key k WHERE k.tenant_id=NEW.tenant_id AND k.id=ANY(latest.device_ids) AND k.user_id=recipient)) THEN
  RAISE EXCEPTION 'invalid relay participant' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.relay_event WHERE tenant_id=NEW.tenant_id)>=1000000
 OR COALESCE((SELECT sum(ciphertext_bytes) FROM public.relay_event WHERE tenant_id=NEW.tenant_id),0)+NEW.ciphertext_bytes>1073741824
 OR (SELECT count(*) FROM public.relay_event WHERE tenant_id=NEW.tenant_id AND sender_device=NEW.sender_device AND received_at>clock_timestamp()-interval '1 minute')>=minute_cap
 OR (NOT publisher AND (SELECT count(*) FROM public.relay_event WHERE tenant_id=NEW.tenant_id AND sender_device=NEW.sender_device AND received_at>clock_timestamp()-interval '1 day')>=2000) THEN
  RAISE EXCEPTION 'relay message quota exceeded' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.relay_check_insert() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.relay_check_insert() TO CURRENT_USER;

CREATE FUNCTION public.workspace_owner_names(p_tenant uuid) RETURNS TABLE(owner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT COALESCE(o.display_name,o.email) FROM public.membership o JOIN public.tenant t ON t.tenant_id=o.tenant_id AND t.deleted_at IS NULL
 WHERE o.tenant_id=p_tenant AND o.role='owner' AND o.status='active' AND public.verified_request_actor()=auth.uid()
 AND EXISTS(SELECT 1 FROM public.membership m WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.status='active')
 ORDER BY o.created_at,o.user_id
$$;
REVOKE ALL ON FUNCTION public.workspace_owner_names(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.workspace_owner_names(uuid) TO rebatehq_app;

-- Who to tell that the caller's own computer waits. It answers only for a computer of the caller that is waiting and that the server
-- registered in the last five minutes, and only when it is the caller's first new computer in a day, so nobody can use it to send
-- an Owner more than one email a day or to read addresses at another time. An Owner is not told about their own computer.
CREATE FUNCTION public.waiting_device_notice(p_tenant uuid,p_device uuid) RETURNS TABLE(owner_email text,person text,workspace text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.email,COALESCE(m.display_name,m.email),t.name
 FROM public.licence_device d JOIN public.membership m ON m.tenant_id=d.tenant_id AND m.user_id=d.user_id AND m.status='active'
 JOIN public.tenant t ON t.tenant_id=d.tenant_id AND t.deleted_at IS NULL
 JOIN public.membership o ON o.tenant_id=d.tenant_id AND o.role='owner' AND o.status='active' AND o.user_id<>d.user_id
 WHERE d.tenant_id=p_tenant AND d.id=p_device AND d.user_id=auth.uid() AND public.verified_request_actor()=auth.uid()
 AND d.status='pending' AND d.created_at>statement_timestamp()-interval '5 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.licence_device x WHERE x.tenant_id=d.tenant_id AND x.user_id=d.user_id AND x.id<>d.id AND x.created_at>statement_timestamp()-interval '1 day')
 ORDER BY o.created_at,o.user_id LIMIT 5
$$;
REVOKE ALL ON FUNCTION public.waiting_device_notice(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.waiting_device_notice(uuid,uuid) TO rebatehq_app;

-- Removing a member keeps the seat when one of their devices has a sharing key, because the signed history refers to it. A device that
-- only waited is in no signed team list, so its key may go. Only an Owner, only for a person who is no longer active, and under the
-- same workspace lock as every relay write, so a team list signed at that moment cannot be left pointing at a deleted key.
CREATE FUNCTION public.forget_unused_device_keys(p_tenant uuid,p_user uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 IF public.verified_request_actor() IS DISTINCT FROM auth.uid() OR NOT public.is_tenant_role(p_tenant,ARRAY['owner']) THEN RAISE EXCEPTION 'owner required' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.membership WHERE tenant_id=p_tenant AND user_id=p_user AND status='active') THEN RETURN 0; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,7142));
 DELETE FROM public.relay_device_key k WHERE k.tenant_id=p_tenant AND k.user_id=p_user
  AND NOT EXISTS(SELECT 1 FROM public.relay_epoch e WHERE e.tenant_id=k.tenant_id AND k.id=ANY(e.device_ids));
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.forget_unused_device_keys(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.forget_unused_device_keys(uuid,uuid) TO rebatehq_app;

COMMIT;
