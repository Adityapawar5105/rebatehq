-- Stress test plan F10 (15 Dec 2026): compaction of shared data packs. A workspace may hold 200,000 pack versions and
-- 256 MB of version manifests (the relay_check_insert quota), and both limits counted every version ever published, so a
-- workspace that kept publishing would one day be refused for good. This lets a publisher drop the versions older than a
-- pack's newest snapshot: the snapshot holds the whole pack, so nothing a device can still use is lost.
--   * public.relay_pack_compact(tenant, device, pack, keep): SECURITY DEFINER, for rebatehq_app only. The caller must be a
--     publisher under the latest signed grid (an Owner, a Pricing Owner or the named Pricing Owner) whose active device
--     holds the pack's key in the latest epoch, exactly the rule for publishing a version. `keep` must be a snapshot
--     signed under the latest epoch, so every device that holds the pack now can open it. Only versions older than
--     `keep` of that one pack are deleted; the head and its hash chain are untouched, so the next version links as before.
--   * One audit row per compaction ('relay_pack_version.compact': pack, kept version, rows removed), metadata only.
--   * The encrypted chunks of removed versions stay in Storage, unreadable (the read rule needs the version row), until
--     the operator script scripts/purge-compacted-pack-chunks.ts deletes them through the Storage API.
-- No table, policy or grant on a table changes. The app treats a missing function (a database not yet migrated) as
-- "nothing compacted".
BEGIN;

CREATE FUNCTION public.relay_pack_compact(p_tenant uuid,p_device uuid,p_pack text,p_keep bigint) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE uid uuid:=auth.uid(); latest public.relay_epoch%ROWTYPE; kept public.relay_pack_version%ROWTYPE; removed integer;
BEGIN
 IF uid IS NULL OR p_tenant IS NULL OR p_device IS NULL OR p_pack IS NULL OR p_keep IS NULL OR NOT public.relay_allowed(p_tenant,false) THEN
  RAISE EXCEPTION 'relay pack compaction not allowed' USING ERRCODE='42501'; END IF;
 -- The same per-workspace lock as relay_check_insert, so a compaction never races a publish of the same workspace.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,7142));
 SELECT * INTO latest FROM public.relay_epoch WHERE tenant_id=p_tenant ORDER BY epoch_number DESC LIMIT 1;
 IF latest.id IS NULL OR latest.format<>2 OR NOT (COALESCE(latest.grid->>'namedOwner'=uid::text,false) OR EXISTS(SELECT 1 FROM jsonb_array_elements(latest.grid->'people') p
   WHERE p->>'userId'=uid::text AND p->>'role' IN ('owner','pricing_owner')))
  OR NOT EXISTS(SELECT 1 FROM public.relay_pack_wrap w JOIN public.licence_device d ON d.tenant_id=w.tenant_id AND d.id=w.recipient_device
   WHERE w.tenant_id=p_tenant AND w.epoch_id=latest.id AND w.pack=p_pack AND w.recipient_device=p_device AND d.user_id=uid AND d.status='active') THEN
  RAISE EXCEPTION 'invalid pack publisher' USING ERRCODE='23514'; END IF;
 SELECT * INTO kept FROM public.relay_pack_version WHERE tenant_id=p_tenant AND pack=p_pack AND version=p_keep;
 IF kept.id IS NULL OR kept.kind<>'snapshot' OR kept.epoch_id<>latest.id THEN
  RAISE EXCEPTION 'relay pack compaction must keep a snapshot of the latest epoch' USING ERRCODE='23514'; END IF;
 DELETE FROM public.relay_pack_version WHERE tenant_id=p_tenant AND pack=p_pack AND version<p_keep;
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed>0 THEN
  PERFORM public.append_control_audit(p_tenant,'relay_pack_version.compact','relay_pack_version',p_pack,NULL,
   jsonb_build_object('pack',p_pack,'kept_version',p_keep,'removed',removed));
 END IF;
 RETURN removed;
END $$;
REVOKE ALL ON FUNCTION public.relay_pack_compact(uuid,uuid,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.relay_pack_compact(uuid,uuid,text,bigint) TO rebatehq_app;
COMMIT;
