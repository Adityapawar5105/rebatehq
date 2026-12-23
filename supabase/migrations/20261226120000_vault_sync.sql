-- Sharing programme PR 4.1 (23 Dec 2026): the server side of a person's own vault on their own computers. Nothing uses it yet: the
-- routes (PR 4.2) answer 404 until VAULT_SYNC_ENABLED is on, and until the workspace's Owner allows it in the signed grid.
--
-- What is stored: copies of the vault as this computer already encrypts it for its own disk (passphrase or recovery code), wrapped once
-- more under a key made from vault_sync_share. The bytes are in the private bucket vault-sync, at
--   <tenant>/<user>/<version id>/<piece number>
-- The version id is made by the server for each upload. (The plan had the sequence number there: an upload that broke off could then
-- never be repeated, because a piece is never overwritten, and two computers could mix their pieces in one copy.)
--
-- One writer at a time: vault_sync_begin and vault_sync_advance name the sequence the computer last saw, and are refused when it moved.
-- Kept: the newest three copies, fewer when they are large (Professional 1 GiB in all, Scale 2 GiB); never less than the newest.
-- Which computer asks: a computer's id is no secret (a person can list their own), so a request that only names one proves nothing. Every
-- browser holds a random secret in a cookie that no script can read; the first use of a computer's id, soon after a sign-in, fixes its hash here
-- (vault_sync_device). With it, and only with it, a sign-in is tied to that computer (vault_sync_session), once and for good. The server and
-- Storage both read the sign-in's id from the token that Supabase Auth signed. So neither a computer that was removed and is still signed
-- in, nor a new one where the person has just signed in, can pass for the approved one.
-- A computer that was approved may remember a share. So when a computer loses its approval the person gets a new share (a new generation), and every
-- copy from then on needs that one. The copies before it stay as they were: they may be all the person has left.
BEGIN;

CREATE TABLE public.vault_sync_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenant(tenant_id),
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','saved','dropped')),
  sequence bigint CHECK(sequence>0),
  -- Pieces are 1 MiB of the encrypted vault plus 28 bytes (nonce and tag); lib/vault-sync/limits.ts holds the same numbers.
  chunks integer NOT NULL CHECK(chunks BETWEEN 1 AND 513),
  -- Which share the pieces were encrypted with.
  generation integer NOT NULL CHECK(generation>0),
  bytes bigint NOT NULL CHECK(bytes>(chunks-1)::bigint*1048604+28 AND bytes<=chunks::bigint*1048604),
  manifest_hash bytea CHECK(octet_length(manifest_hash)=32),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  saved_at timestamptz,
  CHECK(state<>'saved' OR (sequence IS NOT NULL AND manifest_hash IS NOT NULL AND saved_at IS NOT NULL)),
  UNIQUE(tenant_id,user_id,sequence)
);

CREATE TABLE public.vault_sync_head (
  tenant_id uuid NOT NULL REFERENCES public.tenant(tenant_id),
  user_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK(sequence>=0),
  -- Empty when the person deleted their cloud copy. The sequence goes on from where it was, so a number never means two copies.
  version_id uuid REFERENCES public.vault_sync_version(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,user_id)
);

-- The server's half of the key. No role may read this table; vault_sync_share_for gives it to an approved computer of its owner.
CREATE TABLE public.vault_sync_share (
  tenant_id uuid NOT NULL REFERENCES public.tenant(tenant_id),
  user_id uuid NOT NULL,
  generation integer NOT NULL CHECK(generation>0),
  share bytea NOT NULL CHECK(octet_length(share)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,user_id,generation)
);

-- What proves that a request comes from this computer: SHA-256 of its secret with the workspace, person and computer. No role may read it.
CREATE TABLE public.vault_sync_device (
  tenant_id uuid NOT NULL REFERENCES public.tenant(tenant_id),
  device_id uuid NOT NULL,
  user_id uuid NOT NULL,
  secret_hash bytea NOT NULL CHECK(octet_length(secret_hash)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,device_id)
);

-- The computer each sign-in was made on. session_id is Supabase Auth's (auth.sessions). No role may read this table.
CREATE TABLE public.vault_sync_session (
  tenant_id uuid NOT NULL REFERENCES public.tenant(tenant_id),
  session_id uuid NOT NULL,
  user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,session_id)
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['vault_sync_version','vault_sync_head','vault_sync_share','vault_sync_device','vault_sync_session'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
END $$;
REVOKE ALL ON public.vault_sync_version,public.vault_sync_head,public.vault_sync_share,public.vault_sync_device,public.vault_sync_session FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
-- A person sees their own copies, nobody else's: not an Owner, not a colleague. Every change goes through the functions below.
GRANT SELECT ON public.vault_sync_version,public.vault_sync_head TO rebatehq_app;
CREATE POLICY vault_sync_version_select ON public.vault_sync_version FOR SELECT TO rebatehq_app USING(user_id=auth.uid() AND public.control_member(tenant_id,false));
CREATE POLICY vault_sync_head_select ON public.vault_sync_head FOR SELECT TO rebatehq_app USING(user_id=auth.uid() AND public.control_member(tenant_id,false));

-- The share must never reach the append-only audit log. The function is the one from 20261125120000 with the new tables in the list of
-- those whose rows are logged by id only.
CREATE OR REPLACE FUNCTION public.audit_row_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE b jsonb; a jsonb; tid uuid; eid text; actor uuid;
BEGIN
 actor:=public.verified_request_actor();
 IF TG_OP<>'INSERT' THEN b:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN a:=to_jsonb(NEW); END IF;
 tid:=COALESCE((a->>'tenant_id')::uuid,(b->>'tenant_id')::uuid);
 eid:=COALESCE(a->>'id',b->>'id',a->>'user_id',b->>'user_id',tid::text);
 IF TG_TABLE_NAME='connector_secret' THEN b:=b-'ciphertext'-'nonce'-'auth_tag'; a:=a-'ciphertext'-'nonce'-'auth_tag'; END IF;
 IF TG_TABLE_NAME IN ('relay_device_key','relay_epoch','relay_key_wrap','relay_event','relay_pack_wrap','relay_pack_version',
  'vault_sync_version','vault_sync_head','vault_sync_share','vault_sync_device','vault_sync_session') THEN
  IF b IS NOT NULL THEN b:=jsonb_build_object('tenant_id',tid,'id',eid); END IF;
  IF a IS NOT NULL THEN a:=jsonb_build_object('tenant_id',tid,'id',eid); END IF;
 END IF;
 INSERT INTO public.audit_log(tenant_id,actor_id,action,entity_type,entity_id,before,after,ip,user_agent)
 VALUES(tid,actor,TG_TABLE_NAME||'.'||lower(TG_OP),TG_TABLE_NAME,eid,b,a,NULLIF(current_setting('app.client_ip',true),'')::inet,left(current_setting('app.user_agent',true),1000));
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.audit_row_change() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.audit_row_change() TO CURRENT_USER;
-- One line for each copy that was saved, and for each start and end of a person's cloud copy; not for every step of every upload.
CREATE TRIGGER vault_sync_version_audit_row AFTER UPDATE ON public.vault_sync_version FOR EACH ROW WHEN (NEW.state='saved' AND OLD.state='open') EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER vault_sync_head_audit_row AFTER INSERT OR DELETE ON public.vault_sync_head FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER vault_sync_share_audit_row AFTER INSERT OR DELETE ON public.vault_sync_share FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER vault_sync_device_audit_row AFTER INSERT ON public.vault_sync_device FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER vault_sync_session_audit_row AFTER INSERT ON public.vault_sync_session FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- One change at a time for each person, also before their first copy, when there is no row to lock.
CREATE FUNCTION public.vault_sync_lock(p_tenant uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||auth.uid()::text,4101))
$$;
REVOKE ALL ON FUNCTION public.vault_sync_lock(uuid) FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.vault_sync_lock(uuid) TO CURRENT_USER;

-- Ties the caller's sign-in to the computer it is on, which its secret proves. True when it is tied to that one, now or before. A sign-in never
-- changes computers: one that is tied to another gets false, and the person signs in again. A computer gets its first secret
-- within ten minutes of registering, normally in the request that registers it, so the Owner's approval covers the secret. One that has none by
-- then, approved or waiting, registers again. And only from a sign-in of the last hour: an older one that is tied to
-- nothing may be that of a computer that was removed.
CREATE FUNCTION public.vault_sync_bind(p_tenant uuid,p_device uuid,p_session uuid,p_secret_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE tied uuid; known bytea; since timestamptz; d public.licence_device%ROWTYPE;
BEGIN
 PERFORM public.vault_sync_lock(p_tenant);
 SELECT a.created_at INTO since FROM auth.sessions a WHERE a.id=p_session AND a.user_id=auth.uid();
 SELECT * INTO d FROM public.licence_device WHERE tenant_id=p_tenant AND id=p_device AND user_id=auth.uid() AND status IN ('pending','active');
 IF auth.uid() IS NULL OR since IS NULL OR d.id IS NULL OR octet_length(p_secret_hash) IS DISTINCT FROM 32 OR NOT public.control_member(p_tenant,false) THEN RETURN false; END IF;
 SELECT device_id INTO tied FROM public.vault_sync_session WHERE tenant_id=p_tenant AND session_id=p_session AND user_id=auth.uid();
 IF tied IS NOT NULL THEN
  IF tied<>p_device THEN RETURN false; END IF;
  -- This sign-in has proved itself. When the browser holds another secret by now (two tabs opened at once), that one counts from here on.
  UPDATE public.vault_sync_device SET secret_hash=p_secret_hash WHERE tenant_id=p_tenant AND device_id=p_device AND user_id=auth.uid() AND secret_hash<>p_secret_hash;
  RETURN true;
 END IF;
 SELECT secret_hash INTO known FROM public.vault_sync_device WHERE tenant_id=p_tenant AND device_id=p_device;
 IF known<>p_secret_hash THEN RETURN false; END IF;
 IF known IS NULL AND (since<clock_timestamp()-interval '1 hour' OR d.created_at<clock_timestamp()-interval '10 minutes') THEN RETURN false; END IF;
 IF known IS NULL THEN INSERT INTO public.vault_sync_device(tenant_id,device_id,user_id,secret_hash) VALUES(p_tenant,p_device,auth.uid(),p_secret_hash); END IF;
 -- Sign-ins that ended are forgotten here.
 DELETE FROM public.vault_sync_session x WHERE x.tenant_id=p_tenant AND x.user_id=auth.uid() AND NOT EXISTS(SELECT 1 FROM auth.sessions a WHERE a.id=x.session_id);
 INSERT INTO public.vault_sync_session(tenant_id,session_id,user_id,device_id) VALUES(p_tenant,p_session,auth.uid(),p_device);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_bind(uuid,uuid,uuid,bytea) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_bind(uuid,uuid,uuid,bytea) TO rebatehq_app;

-- Is this sign-in still open, tied to this computer, and is the computer approved?
CREATE FUNCTION public.vault_sync_here(p_tenant uuid,p_device uuid,p_session uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM public.vault_sync_session x JOIN public.licence_device d ON d.tenant_id=x.tenant_id AND d.id=x.device_id AND d.user_id=x.user_id
  WHERE x.tenant_id=p_tenant AND x.session_id=p_session AND x.device_id=p_device AND x.user_id=auth.uid() AND d.status='active')
  AND EXISTS(SELECT 1 FROM auth.sessions a WHERE a.id=p_session AND a.user_id=auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_here(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_here(uuid,uuid,uuid) TO rebatehq_app;

-- May this person's computer keep a cloud copy now? A sign-in on an approved computer of a seated member, a live workspace with a Professional or Scale
-- licence, and the Owner's yes: `vaultCopies` in the newest signed grid. A workspace that never started sharing has no grid; there only an
-- Owner may, because that is whose decision it is.
CREATE FUNCTION public.vault_sync_ready(p_tenant uuid,p_device uuid,p_session uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.relay_allowed(p_tenant,false)
 AND EXISTS(SELECT 1 FROM public.tenant w WHERE w.tenant_id=p_tenant AND w.deleted_at IS NULL)
 AND public.vault_sync_here(p_tenant,p_device,p_session)
 AND COALESCE((SELECT COALESCE(e.grid->'vaultCopies','false'::jsonb)='true'::jsonb FROM public.relay_epoch e WHERE e.tenant_id=p_tenant ORDER BY e.epoch_number DESC LIMIT 1),
  EXISTS(SELECT 1 FROM public.membership m WHERE m.tenant_id=p_tenant AND m.user_id=auth.uid() AND m.role='owner'))
$$;
REVOKE ALL ON FUNCTION public.vault_sync_ready(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.vault_sync_ready(uuid,uuid,uuid) TO rebatehq_app;

-- The share of one version (an upload that is open, or a copy to open). Refused for a version that was replaced: its share may be gone.
CREATE FUNCTION public.vault_sync_share_for(p_tenant uuid,p_device uuid,p_session uuid,p_version uuid) RETURNS bytea
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s bytea;
BEGIN
 IF NOT public.vault_sync_ready(p_tenant,p_device,p_session) THEN RAISE EXCEPTION 'vault copies are not allowed here' USING ERRCODE='42501'; END IF;
 SELECT k.share INTO s FROM public.vault_sync_version v JOIN public.vault_sync_share k ON k.tenant_id=v.tenant_id AND k.user_id=v.user_id AND k.generation=v.generation
  WHERE v.id=p_version AND v.tenant_id=p_tenant AND v.user_id=auth.uid() AND v.state<>'dropped';
 IF s IS NULL THEN RAISE EXCEPTION 'no such vault copy' USING ERRCODE='42501'; END IF;
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_share_for(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_share_for(uuid,uuid,uuid,uuid) TO rebatehq_app;

-- A new share after the newest one, and after every number a row still names: two shares never answer to one number.
CREATE FUNCTION public.vault_sync_new_share(p_tenant uuid,p_user uuid) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 INSERT INTO public.vault_sync_share(tenant_id,user_id,generation,share)
 SELECT p_tenant,p_user,1+GREATEST((SELECT COALESCE(max(generation),0) FROM public.vault_sync_share WHERE tenant_id=p_tenant AND user_id=p_user),
  (SELECT COALESCE(max(generation),0) FROM public.vault_sync_version WHERE tenant_id=p_tenant AND user_id=p_user)),extensions.gen_random_bytes(32)
 RETURNING generation
$$;
REVOKE ALL ON FUNCTION public.vault_sync_new_share(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.vault_sync_new_share(uuid,uuid) TO CURRENT_USER;

CREATE FUNCTION public.vault_sync_device_lost() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 -- The same lock as vault_sync_lock, for the person whose computer it is (an Owner may be the one who revokes it).
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(OLD.tenant_id::text||OLD.user_id::text,4101));
 IF EXISTS(SELECT 1 FROM public.vault_sync_share WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id) THEN
  PERFORM public.vault_sync_new_share(OLD.tenant_id,OLD.user_id);
  -- An upload that is under way still uses the share before: it starts again.
  UPDATE public.vault_sync_version SET state='dropped' WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id AND state='open';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_device_lost() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.vault_sync_device_lost() TO CURRENT_USER;
CREATE TRIGGER licence_device_vault_sync_lost AFTER UPDATE OF status ON public.licence_device
 FOR EACH ROW WHEN (OLD.status='active' AND NEW.status<>'active') EXECUTE FUNCTION public.vault_sync_device_lost();
-- A released seat deletes the rows of its computers.
CREATE TRIGGER licence_device_vault_sync_gone AFTER DELETE ON public.licence_device
 FOR EACH ROW WHEN (OLD.status='active') EXECUTE FUNCTION public.vault_sync_device_lost();

-- Reserves an upload. Storage takes a piece only for an open reservation, so without this call nobody can put a byte in the bucket.
CREATE FUNCTION public.vault_sync_begin(p_tenant uuid,p_device uuid,p_session uuid,p_expected bigint,p_chunks integer,p_bytes bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cap bigint; seen bigint; v uuid; g integer;
BEGIN
 -- The lock first: a removal or a revocation that is under way ends before the question whether this is allowed.
 PERFORM public.vault_sync_lock(p_tenant);
 IF NOT public.vault_sync_ready(p_tenant,p_device,p_session) THEN RAISE EXCEPTION 'vault copies are not allowed here' USING ERRCODE='42501'; END IF;
 SELECT sequence INTO seen FROM public.vault_sync_head WHERE tenant_id=p_tenant AND user_id=auth.uid();
 IF p_expected IS DISTINCT FROM COALESCE(seen,0) THEN RAISE EXCEPTION 'a newer vault copy exists' USING ERRCODE='40001'; END IF;
 -- An upload this computer left unfinished is over. Another computer's goes on until one of them is saved.
 UPDATE public.vault_sync_version SET state='dropped' WHERE tenant_id=p_tenant AND user_id=auth.uid() AND state='open'
  AND (device_id=p_device OR started_at<clock_timestamp()-interval '2 days');
 SELECT CASE tier WHEN 'scale' THEN 2147483648 ELSE 1073741824 END INTO cap FROM public.workspace_licence WHERE tenant_id=p_tenant;
 -- Everything of this person that may still be in Storage counts, replaced copies too until their pieces are gone.
 IF p_bytes>cap OR p_bytes+COALESCE((SELECT sum(bytes) FROM public.vault_sync_version WHERE tenant_id=p_tenant AND user_id=auth.uid()),0)>3*cap
  OR (SELECT count(*) FROM public.vault_sync_version WHERE tenant_id=p_tenant AND user_id=auth.uid())>=200 THEN
  RAISE EXCEPTION 'vault copy quota exceeded' USING ERRCODE='23514'; END IF;
 SELECT max(generation) INTO g FROM public.vault_sync_share WHERE tenant_id=p_tenant AND user_id=auth.uid();
 IF g IS NULL THEN g:=public.vault_sync_new_share(p_tenant,auth.uid()); END IF;
 INSERT INTO public.vault_sync_version(tenant_id,user_id,device_id,generation,chunks,bytes) VALUES(p_tenant,auth.uid(),p_device,g,p_chunks,p_bytes) RETURNING id INTO v;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_begin(uuid,uuid,uuid,bigint,integer,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_begin(uuid,uuid,uuid,bigint,integer,bigint) TO rebatehq_app;

-- Makes an upload the newest copy, if every piece arrived and nobody saved one in between. Returns its sequence.
CREATE FUNCTION public.vault_sync_advance(p_tenant uuid,p_device uuid,p_session uuid,p_upload uuid,p_expected bigint,p_manifest bytea) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cap bigint; seen bigint; u public.vault_sync_version%ROWTYPE; here integer; size numeric; prefix text;
BEGIN
 -- The lock first: a removal or a revocation that is under way ends before the question whether this is allowed.
 PERFORM public.vault_sync_lock(p_tenant);
 IF NOT public.vault_sync_ready(p_tenant,p_device,p_session) THEN RAISE EXCEPTION 'vault copies are not allowed here' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM public.vault_sync_version WHERE id=p_upload AND tenant_id=p_tenant AND user_id=auth.uid() AND device_id=p_device;
 IF u.id IS NULL THEN RAISE EXCEPTION 'no such upload' USING ERRCODE='42501'; END IF;
 -- The answer to this call may have been lost: asked again about the same copy, it says the same.
 IF u.state='saved' AND u.manifest_hash=p_manifest AND u.sequence=p_expected+1 THEN RETURN u.sequence; END IF;
 SELECT sequence INTO seen FROM public.vault_sync_head WHERE tenant_id=p_tenant AND user_id=auth.uid();
 IF u.state<>'open' OR p_expected IS DISTINCT FROM COALESCE(seen,0) THEN RAISE EXCEPTION 'a newer vault copy exists' USING ERRCODE='40001'; END IF;
 prefix:=p_tenant::text||'/'||auth.uid()::text||'/'||p_upload::text||'/';
 -- Named one by one, not by a pattern: a piece counts only under its own number.
 SELECT count(*),sum((o.metadata->>'size')::numeric) INTO here,size FROM storage.objects o
  WHERE o.bucket_id='vault-sync' AND o.name IN (SELECT prefix||n FROM generate_series(0,u.chunks-1) n);
 IF here<>u.chunks OR size IS DISTINCT FROM u.bytes THEN RAISE EXCEPTION 'the vault copy is not complete' USING ERRCODE='55000'; END IF;
 UPDATE public.vault_sync_version SET state='saved',sequence=p_expected+1,manifest_hash=p_manifest,saved_at=clock_timestamp() WHERE id=p_upload;
 INSERT INTO public.vault_sync_head(tenant_id,user_id,sequence,version_id) VALUES(p_tenant,auth.uid(),p_expected+1,p_upload)
  ON CONFLICT(tenant_id,user_id) DO UPDATE SET sequence=EXCLUDED.sequence,version_id=EXCLUDED.version_id,updated_at=clock_timestamp();
 -- Uploads of other computers started from the copy before this one. Copies beyond three, or beyond the plan's size, go; the newest stays.
 SELECT CASE tier WHEN 'scale' THEN 2147483648 ELSE 1073741824 END INTO cap FROM public.workspace_licence WHERE tenant_id=p_tenant;
 UPDATE public.vault_sync_version v SET state='dropped' WHERE v.tenant_id=p_tenant AND v.user_id=auth.uid() AND v.id<>p_upload AND (v.state='open'
  OR v.id IN (SELECT id FROM (SELECT id,row_number() OVER w AS n,sum(bytes) OVER w AS total FROM public.vault_sync_version
   WHERE tenant_id=p_tenant AND user_id=auth.uid() AND state='saved' WINDOW w AS (ORDER BY sequence DESC)) k WHERE k.n>3 OR k.total>cap));
 RETURN p_expected+1;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_advance(uuid,uuid,uuid,uuid,bigint,bytea) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_advance(uuid,uuid,uuid,uuid,bigint,bytea) TO rebatehq_app;

-- "Delete my cloud copy" (p_all), or only the copies before the newest: after a passphrase change those still open with the old one.
-- A person may always delete what is theirs: also with an expired licence, a smaller plan or the Owner's setting off. But only from an
-- approved computer: one that was lost may still be signed in, and these copies may be all the person has left.
CREATE FUNCTION public.vault_sync_drop(p_tenant uuid,p_device uuid,p_session uuid,p_all boolean) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE newest uuid; n integer;
BEGIN
 PERFORM public.vault_sync_lock(p_tenant);
 IF auth.uid() IS NULL OR NOT public.control_member(p_tenant,false) OR NOT public.vault_sync_here(p_tenant,p_device,p_session) THEN RAISE EXCEPTION 'an approved computer is required' USING ERRCODE='42501'; END IF;
 SELECT version_id INTO newest FROM public.vault_sync_head WHERE tenant_id=p_tenant AND user_id=auth.uid();
 IF p_all THEN
  UPDATE public.vault_sync_head SET version_id=NULL,updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND user_id=auth.uid();
  -- Without the share no copy that is still somewhere can be opened, whoever has it.
  DELETE FROM public.vault_sync_share WHERE tenant_id=p_tenant AND user_id=auth.uid();
 END IF;
 UPDATE public.vault_sync_version SET state='dropped' WHERE tenant_id=p_tenant AND user_id=auth.uid() AND state<>'dropped' AND (p_all OR (state='saved' AND id IS DISTINCT FROM newest));
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_drop(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_drop(uuid,uuid,uuid,boolean) TO rebatehq_app;

-- Forgets replaced copies whose pieces are gone from Storage (the person's own computer deletes those pieces), and shares that no copy needs
-- any more. Returns how many replaced copies are left.
CREATE FUNCTION public.vault_sync_tidy(p_tenant uuid,p_device uuid,p_session uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 PERFORM public.vault_sync_lock(p_tenant);
 IF auth.uid() IS NULL OR NOT public.control_member(p_tenant,false) OR NOT public.vault_sync_here(p_tenant,p_device,p_session) THEN RAISE EXCEPTION 'an approved computer is required' USING ERRCODE='42501'; END IF;
 DELETE FROM public.vault_sync_version v WHERE v.tenant_id=p_tenant AND v.user_id=auth.uid() AND v.state='dropped' AND NOT EXISTS(SELECT 1 FROM storage.objects o
  WHERE o.bucket_id='vault-sync' AND o.name IN (SELECT p_tenant::text||'/'||v.user_id::text||'/'||v.id::text||'/'||i FROM generate_series(0,v.chunks-1) i));
 DELETE FROM public.vault_sync_share k WHERE k.tenant_id=p_tenant AND k.user_id=auth.uid() AND k.generation<(SELECT max(generation) FROM public.vault_sync_share WHERE tenant_id=p_tenant AND user_id=auth.uid())
  AND NOT EXISTS(SELECT 1 FROM public.vault_sync_version v WHERE v.tenant_id=k.tenant_id AND v.user_id=k.user_id AND v.generation=k.generation AND v.state<>'dropped');
 SELECT count(*) INTO n FROM public.vault_sync_version WHERE tenant_id=p_tenant AND user_id=auth.uid() AND state='dropped'; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_tidy(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.vault_sync_tidy(uuid,uuid,uuid) TO rebatehq_app;

-- A person who leaves the workspace, or is removed, loses the cloud copy at once: without the share nobody can open the bytes. Those are
-- then deleted by scripts/purge-vault-sync-chunks.ts. A workspace that is deleted keeps its rows for the 30 days in which it can come back.
CREATE FUNCTION public.vault_sync_member_left() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 -- The same lock as vault_sync_lock, for the person who leaves: a copy they are saving at this moment ends first and is then deleted too.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(OLD.tenant_id::text||OLD.user_id::text,4101));
 DELETE FROM public.vault_sync_share WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 DELETE FROM public.vault_sync_head WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 DELETE FROM public.vault_sync_version WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 DELETE FROM public.vault_sync_session WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 DELETE FROM public.vault_sync_device WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.vault_sync_member_left() FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION public.vault_sync_member_left() TO CURRENT_USER;
CREATE TRIGGER membership_vault_sync_left AFTER UPDATE OF status ON public.membership
 FOR EACH ROW WHEN (OLD.status='active' AND NEW.status<>'active') EXECUTE FUNCTION public.vault_sync_member_left();

-- Storage calls this as `authenticated`, with the person and the sign-in from their token. All of it needs a sign-in on an approved
-- computer. `read`: a copy of their own. `write`: a piece of an upload that this computer opened.
-- `delete`: a piece of a copy that was replaced; a copy that is kept can never be deleted this way, and nothing can be overwritten.
CREATE FUNCTION rebatehq_storage.vault_sync_allowed(p_name text,p_action text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE a text[]; t uuid; uid uuid; sid text; here uuid; v public.vault_sync_version%ROWTYPE;
BEGIN
 uid:=auth.uid(); sid:=NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id';
 IF uid IS NULL OR p_name IS NULL OR COALESCE(sid,'')!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 a:=string_to_array(p_name,'/');
 IF array_length(a,1)<>4
  OR a[1]!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR a[2]<>uid::text
  OR a[3]!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  OR a[4]!~'^(0|[1-9][0-9]{0,2})$' THEN RETURN false; END IF;
 t:=a[1]::uuid;
 SELECT * INTO v FROM public.vault_sync_version WHERE id=a[3]::uuid AND tenant_id=t AND user_id=uid;
 IF v.id IS NULL OR a[4]::integer>=v.chunks THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.membership m JOIN public.tenant w ON w.tenant_id=m.tenant_id AND w.deleted_at IS NULL
  WHERE m.tenant_id=t AND m.user_id=uid AND m.status='active') THEN RETURN false; END IF;
 SELECT x.device_id INTO here FROM public.vault_sync_session x WHERE x.tenant_id=t AND x.session_id=sid::uuid AND x.user_id=uid;
 IF here IS NULL OR NOT public.vault_sync_here(t,here,sid::uuid) THEN RETURN false; END IF;
 IF p_action='read' THEN RETURN true; END IF;
 IF p_action='delete' THEN RETURN v.state='dropped'; END IF;
 IF p_action<>'write' OR v.state<>'open' OR v.device_id<>here OR v.started_at<clock_timestamp()-interval '2 days' THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM public.workspace_licence l JOIN public.licence_seat s ON s.tenant_id=l.tenant_id AND s.user_id=uid
  WHERE l.tenant_id=t AND l.status='active' AND l.tier IN ('professional','scale') AND l.valid_until>statement_timestamp());
END $$;
REVOKE ALL ON FUNCTION rebatehq_storage.vault_sync_allowed(text,text) FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
GRANT EXECUTE ON FUNCTION rebatehq_storage.vault_sync_allowed(text,text) TO authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('vault-sync','vault-sync',false,1048604,ARRAY['application/octet-stream']);
CREATE POLICY vault_sync_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='vault-sync' AND rebatehq_storage.vault_sync_allowed(name,'read'));
CREATE POLICY vault_sync_write ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='vault-sync' AND rebatehq_storage.vault_sync_allowed(name,'write'));
CREATE POLICY vault_sync_delete ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='vault-sync' AND rebatehq_storage.vault_sync_allowed(name,'delete'));

-- The 30-day purge of a deleted workspace (20261130120000) also removes the four new tables. Only the list of tables changed.
CREATE OR REPLACE FUNCTION rebatehq_private.purge_deleted_tenant(p_tenant uuid, p_after interval DEFAULT interval '30 days')
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE deleted timestamptz; counts jsonb := '{}'::jsonb; n bigint; t text;
BEGIN
  IF NOT COALESCE((SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user), false) THEN
    RAISE EXCEPTION 'The tenant purge needs a migration administrator.' USING ERRCODE = '42501';
  END IF;
  IF p_after IS NULL OR p_after < interval '30 days' THEN
    RAISE EXCEPTION 'A deleted workspace is kept at least 30 days.' USING ERRCODE = '22023';
  END IF;
  SELECT w.deleted_at INTO deleted FROM public.tenant w WHERE w.tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such workspace.' USING ERRCODE = '22023'; END IF;
  IF deleted IS NULL THEN RAISE EXCEPTION 'The workspace is not deleted.' USING ERRCODE = '22023'; END IF;
  IF deleted > now() - p_after THEN RAISE EXCEPTION 'The workspace was deleted less than % ago.', p_after USING ERRCODE = '22023'; END IF;
  -- Children before parents.
  FOREACH t IN ARRAY ARRAY['vault_sync_session','vault_sync_device','vault_sync_share','vault_sync_head','vault_sync_version',
                           'relay_pack_version','relay_pack_wrap','relay_event','relay_key_wrap','relay_epoch','relay_device_key',
                           'bench_consent','licence_device','licence_seat','licence_location','workspace_licence','invite','membership'] LOOP
    EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1', t) USING p_tenant;
    GET DIAGNOSTICS n = ROW_COUNT;
    counts := counts || jsonb_build_object(t, n);
  END LOOP;
  DELETE FROM public.tenant WHERE tenant_id = p_tenant;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN counts || jsonb_build_object('tenant', n);
END $$;
REVOKE ALL ON FUNCTION rebatehq_private.purge_deleted_tenant(uuid,interval) FROM PUBLIC,anon,authenticated,service_role,rebatehq_app;
COMMIT;
