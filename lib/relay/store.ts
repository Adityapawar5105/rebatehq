// Server boundary: public verification and opaque records only. No workspace or
// private device key is accepted here; business content is never decrypted.
import type { PoolClient } from 'pg';
import { PostSchema,RelayError,RELAY_LIMITS,ZERO_HASH,type Device,type DirectoryDevice,type Epoch,type RelayEvent,type Directory,type Page,type Post,type PackVersion,type PackPage,type PackHeads,type DeviceState,type WaitingDevice } from './protocol';
import { base64,unbase64,verifyDevice,verifyEpoch,verifyEvent,verifyPackVersion,fingerprint,epochBody,deviceBody } from './crypto';
import { ALL_PACKS } from '../sharing/catalog';
import { msg } from "../i18n/core";
import { labelsReady,roleHints } from '../member-labels';
import { isInviteRole } from '../invite-roles';
export type RelayDb=Pick<PoolClient,'query'>;
export type RelayActor={tenantId:string;userId:string;deviceId:string};
const blob=(s:string)=>unbase64(s);
const hashBytes=(s:string)=>Uint8Array.from(s.match(/../g)!,v=>parseInt(v,16));
const encoded=(v:Uint8Array)=>base64(new Uint8Array(v));
const hex=(v:Uint8Array)=>Buffer.from(v).toString('hex');
const iso=(v:Date|string)=>new Date(v).toISOString();
type Row=Record<string,any>;
/** `waiting` (PR 1.5): only for registering this device's own public key, which a device still waiting for approval may do. */
export async function authorizeRelay(db:RelayDb,actor:RelayActor,administrator=false,waiting=false){
 const allowed=await db.query('SELECT public.relay_allowed($1::uuid,$2::boolean) AS allowed',[actor.tenantId,administrator]);
 if(!allowed.rows[0]?.allowed)throw new RelayError('ACCESS',msg("relay.store.sharingRequiresAnActive"));
 const device=await db.query("SELECT 1 FROM public.licence_device WHERE tenant_id=$1::uuid AND id=$2::uuid AND user_id=$3::uuid AND status=ANY($4::text[])",[actor.tenantId,actor.deviceId,actor.userId,waiting?['active','pending']:['active']]);
 if(!device.rowCount)throw new RelayError('ACCESS',msg("relay.store.askYourWorkspaceOwner"));
}
export const lockRelay=(db:RelayDb,tenant:string)=>db.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text,7142))',[tenant]);
const deviceFrom=(r:Row,tenant:string):Device=>({v:'1',tenantId:tenant,userId:String(r.user_id),deviceId:String(r.id??r.device_id),ecdh:encoded(r.agreement_public),signing:encoded(r.signing_public),signature:encoded(r.possession_proof),createdAt:iso(r.signed_at)});
export async function relayDevices(db:RelayDb,tenant:string):Promise<DirectoryDevice[]>{
 const rows=await db.query('SELECT * FROM public.relay_directory($1::uuid)',[tenant]);
 return rows.rows.map(r=>({...deviceFrom(r,tenant),role:r.member_role,label:r.email}));
}
// The text alias must not share the column's name: ORDER BY would sort the text, putting "9" after "10" (found 26 Nov 2026
// when a workspace first passed nine events; the same held for a pack's tenth version).
export async function relayHead(db:RelayDb,tenant:string){const rows=await db.query('SELECT sequence::text AS head_sequence,content_hash FROM public.relay_event WHERE tenant_id=$1::uuid ORDER BY sequence DESC LIMIT 1',[tenant]);return rows.rows.length?{sequence:rows.rows[0].head_sequence,hash:hex(rows.rows[0].content_hash)}:{sequence:'0',hash:ZERO_HASH};}
export async function relayEpochs(db:RelayDb,tenant:string,query:{latest?:boolean;id?:string;after?:string}={}):Promise<Epoch[]>{
 const rows=await db.query(`SELECT * FROM public.relay_epoch WHERE tenant_id=$1::uuid AND ($2::uuid IS NULL OR id=$2::uuid) AND ($3::bigint IS NULL OR epoch_number>$3::bigint) ORDER BY epoch_number ${query.latest?'DESC':'ASC'} LIMIT ${query.latest||query.id?'1':'8'}`,[tenant,query.id??null,query.after??null]);
 if(!rows.rows.length)return [];
 const wraps=await db.query('SELECT w.*,k.user_id,k.agreement_public,k.signing_public FROM public.relay_key_wrap w JOIN public.relay_device_key k ON k.tenant_id=w.tenant_id AND k.id=w.recipient_device WHERE w.tenant_id=$1::uuid AND w.epoch_id=ANY($2::uuid[])',[tenant,rows.rows.map(r=>r.id)]);
 // Team sharing S2: format 2 epochs also carry the signed grid and the pack wraps, in canonical order (pack, then device).
 const v2=rows.rows.filter(r=>Number(r.format)===2).map(r=>r.id);
 const packWraps=v2.length?(await db.query('SELECT * FROM public.relay_pack_wrap WHERE tenant_id=$1::uuid AND epoch_id=ANY($2::uuid[])',[tenant,v2])).rows:[];
 return rows.rows.map(e=>{
  const members=(e.device_ids as string[]).map((deviceId,index)=>{
   const w=wraps.rows.find(w=>w.epoch_id===e.id&&w.recipient_device===deviceId);if(!w)throw new RelayError('VERIFY',msg("relay.store.sharedKeyPublicationIs"));
   return {id:w.id,deviceId,userId:w.user_id,role:e.member_roles[index],ecdh:encoded(w.agreement_public),signing:encoded(w.signing_public),ephemeral:encoded(w.ephemeral_public),iv:encoded(w.iv),wrappedKey:encoded(w.ciphertext)};
  });
  const fields={id:e.id,tenantId:tenant,number:String(e.epoch_number),previousHash:hex(e.previous_hash),baseSequence:String(e.base_sequence),baseHash:hex(e.base_hash),signerUser:e.signer_user,signerDevice:e.signer_device,createdAt:iso(e.signed_at),members,signature:encoded(e.signature),hash:hex(e.content_hash)};
  if(Number(e.format)!==2)return {v:'1' as const,...fields};
  const order=(p:string)=>(ALL_PACKS as readonly string[]).indexOf(p);
  const mine=packWraps.filter(w=>w.epoch_id===e.id).sort((a,b)=>order(a.pack)-order(b.pack)||(a.recipient_device<b.recipient_device?-1:a.recipient_device>b.recipient_device?1:0));
  return {v:'2' as const,...fields,grid:e.grid,packWraps:mine.map(w=>({id:w.id,pack:w.pack,deviceId:w.recipient_device,ephemeral:encoded(w.ephemeral_public),iv:encoded(w.iv),wrappedKey:encoded(w.ciphertext)}))};
 });
}
function eventFrom(r:Row):RelayEvent{return {v:'1',id:r.id,tenantId:r.tenant_id,epochId:r.epoch_id,sequence:String(r.sequence),previousHash:hex(r.previous_hash),senderUser:r.sender_user,senderDevice:r.sender_device,objectId:r.object_id,objectKind:r.object_kind,recipients:r.recipient_ids,mentions:r.mention_ids,createdAt:iso(r.signed_at),iv:encoded(r.iv),ciphertext:encoded(r.ciphertext),signature:encoded(r.signature),hash:hex(r.content_hash)};}
/** `hints` (PR 1.2) adds the role labels, for an Owner's device only: anyone else gets the same answer as without it. */
export async function relayDirectory(db:RelayDb,actor:RelayActor,hints=false):Promise<Directory>{await authorizeRelay(db,actor);await lockRelay(db,actor.tenantId);const [devices,epochs,head]=await Promise.all([relayDevices(db,actor.tenantId),relayEpochs(db,actor.tenantId,{latest:true}),relayHead(db,actor.tenantId)]);
 const labels=hints&&devices.some(d=>d.userId===actor.userId&&d.role==='owner')?await roleHints(db,actor.tenantId):{};
 return {devices:devices.map(d=>labels[d.userId]?{...d,hint:labels[d.userId]}:d),latest:epochs[0]??null,head};}
/** PR 1.5: this device's own state, for the screen that waits for an Owner's Approve. Read every few seconds, so it takes no workspace
 *  lock and returns no key, no roster and nothing about anyone else but an Owner's name. */
export async function relayDeviceState(db:RelayDb,actor:RelayActor):Promise<DeviceState>{
 const allowed=await db.query('SELECT public.relay_allowed($1::uuid,false) AS allowed',[actor.tenantId]);
 if(!allowed.rows[0]?.allowed)throw new RelayError('ACCESS',msg("relay.store.sharingRequiresAnActive"));
 const own=(await db.query('SELECT status FROM public.licence_device WHERE tenant_id=$1::uuid AND id=$2::uuid AND user_id=$3::uuid',[actor.tenantId,actor.deviceId,actor.userId])).rows[0];
 const registered=!!(await db.query('SELECT 1 FROM public.relay_device_key WHERE tenant_id=$1::uuid AND id=$2::uuid AND user_id=$3::uuid',[actor.tenantId,actor.deviceId,actor.userId])).rowCount;
 const latest=(await db.query('SELECT $2::uuid=ANY(device_ids) AS included FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1',[actor.tenantId,actor.deviceId])).rows[0];
 const names=await waitingReady(db)?(await db.query('SELECT owner_name FROM public.workspace_owner_names($1::uuid)',[actor.tenantId])).rows:[];
 return {device:own?.status??'none',registered,included:latest?.included===true,owner:names[0]?.owner_name??null};
}
/** Whether migration 20261223120000 is applied. Only "yes" is remembered, as for the role labels. */
let ready=false;
export async function waitingReady(db:RelayDb){return ready||=!!(await db.query("SELECT to_regprocedure('public.workspace_owner_names(uuid)') IS NOT NULL AS ok")).rows[0]?.ok;}
export const forgetWaitingReady=()=>{ready=false;};
/** PR 1.5: the devices waiting for approval, for an Owner on an approved device. The public key is included so that the Owner's own
 *  device works out the code to compare and later wraps keys for exactly that key. */
/** PR 3.4: who may ask whether a sending computer is open (any member on an approved computer), and who may say that theirs is: a person the
 *  newest signed team list lets send, on a computer in it. The rule is the one for publishing a pack (relay_check_insert). */
export async function authorizeSender(db:RelayDb,actor:RelayActor,here:boolean){
 await authorizeRelay(db,actor);if(!here)return;
 const sends=await db.query(`SELECT 1 FROM (SELECT format,grid,device_ids FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1) e
  WHERE e.format=2 AND $3::uuid=ANY(e.device_ids) AND (COALESCE(e.grid->>'namedOwner'=$2::text,false) OR EXISTS(SELECT 1 FROM jsonb_array_elements(e.grid->'people') p WHERE p->>'userId'=$2::text AND p->>'role' IN ('owner','pricing_owner')))`,[actor.tenantId,actor.userId,actor.deviceId]);
 if(!sends.rowCount)throw new RelayError('ACCESS',msg("relay.store.sharingRequiresAnActive"));
}
export async function relayWaiting(db:RelayDb,actor:RelayActor):Promise<{keysFirst:boolean;waiting:WaitingDevice[]}>{
 await authorizeRelay(db,actor);
 const owner=await db.query("SELECT 1 FROM public.membership WHERE tenant_id=$1::uuid AND user_id=$2::uuid AND status='active' AND role='owner'",[actor.tenantId,actor.userId]);
 if(!owner.rowCount)throw new RelayError('ACCESS',msg("relay.store.sharingRequiresAnActive"));
 const labels=await labelsReady(db);
 const rows=(await db.query(`SELECT d.id,d.user_id,d.created_at,m.email,m.role,${labels?'m.display_name,m.rebatehq_role_hint':'NULL::text AS display_name,NULL::text AS rebatehq_role_hint'},
  EXISTS(SELECT 1 FROM public.licence_device o WHERE o.tenant_id=d.tenant_id AND o.user_id=d.user_id AND o.status='active') AS known,
  EXISTS(SELECT 1 FROM public.licence_device o JOIN public.relay_key_wrap w ON w.tenant_id=o.tenant_id AND w.recipient_device=o.id WHERE o.tenant_id=d.tenant_id AND o.user_id=d.user_id AND o.id<>d.id) AS returning_person,k.agreement_public,k.signing_public,k.possession_proof,k.signed_at
  FROM public.licence_device d JOIN public.membership m ON m.tenant_id=d.tenant_id AND m.user_id=d.user_id AND m.status='active'
  JOIN public.licence_seat s ON s.tenant_id=d.tenant_id AND s.user_id=d.user_id
  LEFT JOIN public.relay_device_key k ON k.tenant_id=d.tenant_id AND k.id=d.id AND k.user_id=d.user_id
  WHERE d.tenant_id=$1::uuid AND d.status='pending' ORDER BY d.created_at,d.id LIMIT 200`,[actor.tenantId])).rows;
 return {keysFirst:await waitingReady(db),waiting:rows.map(r=>({deviceId:r.id,userId:r.user_id,email:r.email??'',name:r.display_name,access:r.role,hint:isInviteRole(r.rebatehq_role_hint)?r.rebatehq_role_hint:null,since:iso(r.created_at),known:r.known,...(!r.known&&!r.agreement_public&&r.returning_person?{returning:true as const}:{}),
  key:r.agreement_public?deviceFrom({...r,user_id:r.user_id},actor.tenantId):null}))};
}
export async function relayPage(db:RelayDb,actor:RelayActor,after:string,epochAfter:string):Promise<Page>{
 await authorizeRelay(db,actor);await lockRelay(db,actor.tenantId);
 const epochs=await relayEpochs(db,actor.tenantId,{after:epochAfter}),head=await relayHead(db,actor.tenantId);
 const result=await db.query('SELECT * FROM public.relay_event WHERE tenant_id=$1::uuid AND sequence>$2::bigint ORDER BY sequence LIMIT $3::integer',[actor.tenantId,after,RELAY_LIMITS.page]);
 const latest=await db.query("SELECT COALESCE(max(epoch_number),0)::text AS n FROM public.relay_epoch WHERE tenant_id=$1::uuid",[actor.tenantId]);
 return {epochs,events:result.rows.map(eventFrom),latestEpoch:latest.rows[0].n,head};
}
export async function relayPost(db:RelayDb,actor:RelayActor,input:unknown):Promise<{ok:true;id:string;removed?:string}>{
 const parsed=PostSchema.safeParse(input);if(!parsed.success)throw new RelayError('REQUEST',msg("relay.store.theSharingRequestHas"));
 const p:Post=parsed.data;await authorizeRelay(db,actor,p.action==='epoch',p.action==='register');await lockRelay(db,actor.tenantId);
 if(p.action==='register'){
  const d=await verifyDevice(p.device);
  if(d.tenantId!==actor.tenantId||d.userId!==actor.userId||d.deviceId!==actor.deviceId)throw new RelayError('ACCESS',msg("relay.store.theSharingKeyBelongs"));
  const found=await db.query('SELECT * FROM public.relay_device_key WHERE tenant_id=$1::uuid AND id=$2::uuid',[actor.tenantId,actor.deviceId]);
  if(found.rows.length){const old=deviceFrom(found.rows[0],actor.tenantId);if(JSON.stringify([deviceBody(old),old.signature])!==JSON.stringify([deviceBody(d),d.signature]))throw new RelayError('DEVICE',msg("relay.store.thisDeviceHasDifferent"));return {ok:true,id:d.deviceId};}
  await db.query('INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bytea,$5::bytea,$6::bytea,$7::timestamptz)',[d.deviceId,d.tenantId,d.userId,blob(d.ecdh),blob(d.signing),blob(d.signature),d.createdAt]);
  return {ok:true,id:d.deviceId};
 }
 if(p.action==='epoch'){
  const e=p.epoch;
  if(e.tenantId!==actor.tenantId||e.signerUser!==actor.userId||e.signerDevice!==actor.deviceId)throw new RelayError('ACCESS',msg("relay.store.theSharedKeyPublication"));
  const existing=(await relayEpochs(db,actor.tenantId,{id:e.id}))[0];
  if(existing){if(JSON.stringify(epochBody(existing))!==JSON.stringify(epochBody(e))||existing.signature!==e.signature||existing.hash!==e.hash)throw new RelayError('CONFLICT',msg("relay.store.theSharingIdentifierAlready2"));return {ok:true,id:e.id};}
  const directory=await relayDevices(db,actor.tenantId);
  if(e.members.length!==directory.length||e.members.some((m,i)=>{const d=directory[i];return !d||m.deviceId!==d.deviceId||m.userId!==d.userId||m.role!==d.role||m.ecdh!==d.ecdh||m.signing!==d.signing;}))throw new RelayError('ROTATE',msg("relay.store.theDeviceListChanged"));
  const previous=(await relayEpochs(db,actor.tenantId,{latest:true}))[0]??null,signer=directory.find(d=>d.deviceId===actor.deviceId);
  if(!signer)throw new RelayError('ACCESS',msg("relay.store.registerThisSharingDevice"));
  await verifyEpoch(e,previous,await fingerprint(signer));
  await db.query('INSERT INTO public.relay_epoch(id,tenant_id,epoch_number,previous_hash,base_sequence,base_hash,signer_user,signer_device,device_ids,member_roles,signature,content_hash,signed_at,format,grid) VALUES($1::uuid,$2::uuid,$3::bigint,$4::bytea,$5::bigint,$6::bytea,$7::uuid,$8::uuid,$9::uuid[],$10::text[],$11::bytea,$12::bytea,$13::timestamptz,$14::smallint,$15::jsonb)',[e.id,e.tenantId,e.number,hashBytes(e.previousHash),e.baseSequence,hashBytes(e.baseHash),e.signerUser,e.signerDevice,e.members.map(m=>m.deviceId),e.members.map(m=>m.role),blob(e.signature),hashBytes(e.hash),e.createdAt,e.v==='2'?2:1,e.v==='2'?JSON.stringify(e.grid):null]);
  for(const m of e.members)await db.query('INSERT INTO public.relay_key_wrap(id,tenant_id,epoch_id,recipient_device,ephemeral_public,iv,ciphertext) VALUES($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bytea,$6::bytea,$7::bytea)',[m.id,e.tenantId,e.id,m.deviceId,blob(m.ephemeral),blob(m.iv),blob(m.wrappedKey)]);
  if(e.v==='2')for(const w of e.packWraps)await db.query('INSERT INTO public.relay_pack_wrap(id,tenant_id,epoch_id,pack,recipient_device,ephemeral_public,iv,ciphertext) VALUES($1::uuid,$2::uuid,$3::uuid,$4::text,$5::uuid,$6::bytea,$7::bytea,$8::bytea)',[w.id,e.tenantId,e.id,w.pack,w.deviceId,blob(w.ephemeral),blob(w.iv),blob(w.wrappedKey)]);
  return {ok:true,id:e.id};
 }
 if(p.action==='pack')return relayPackPost(db,actor,p.pack);
 if(p.action==='compact')return relayPackCompact(db,actor,p.deviceId,p.pack,p.keep);
 const e=p.event;
 if(e.tenantId!==actor.tenantId||e.senderUser!==actor.userId||e.senderDevice!==actor.deviceId)throw new RelayError('ACCESS',msg("relay.store.theSharedItemBelongs"));
 const found=await db.query('SELECT * FROM public.relay_event WHERE tenant_id=$1::uuid AND id=$2::uuid',[actor.tenantId,e.id]);
 if(found.rows.length){if(JSON.stringify(eventFrom(found.rows[0]))!==JSON.stringify(e))throw new RelayError('CONFLICT',msg("relay.store.theSharingIdentifierAlready"));return {ok:true,id:e.id};}
 const latest=(await relayEpochs(db,actor.tenantId,{latest:true}))[0];if(!latest||latest.id!==e.epochId)throw new RelayError('ROTATE',msg("relay.store.syncTheNewWorkspace"));
 await verifyEvent(e,latest,await relayHead(db,actor.tenantId));
 await db.query('INSERT INTO public.relay_event(id,tenant_id,epoch_id,sequence,previous_hash,sender_user,sender_device,object_id,object_kind,recipient_ids,mention_ids,iv,ciphertext,ciphertext_bytes,signature,content_hash,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bigint,$5::bytea,$6::uuid,$7::uuid,$8::uuid,$9::text,$10::uuid[],$11::uuid[],$12::bytea,$13::bytea,$14::integer,$15::bytea,$16::bytea,$17::timestamptz)',[e.id,e.tenantId,e.epochId,e.sequence,hashBytes(e.previousHash),e.senderUser,e.senderDevice,e.objectId,e.objectKind,e.recipients,e.mentions,blob(e.iv),blob(e.ciphertext),unbase64(e.ciphertext).length,blob(e.signature),hashBytes(e.hash),e.createdAt]);
 return {ok:true,id:e.id};
}

// ---- Team sharing S2: pack versions. Row-level security returns a pack's rows only to a person whose active device
// holds that pack's key in the latest epoch, so a device without a cost pack never receives its rows or head.
function packFrom(r:Row):PackVersion{return {v:'1',id:r.id,tenantId:r.tenant_id,epochId:r.epoch_id,pack:r.pack,version:String(r.version),previousHash:hex(r.previous_hash),kind:r.kind,baseVersion:String(r.base_version),senderUser:r.sender_user,senderDevice:r.sender_device,createdAt:iso(r.signed_at),iv:encoded(r.iv),ciphertext:encoded(r.ciphertext),signature:encoded(r.signature),hash:hex(r.content_hash)};}
async function packHead(db:RelayDb,tenant:string,pack:string){const r=await db.query('SELECT version::text AS head_version,content_hash FROM public.relay_pack_version WHERE tenant_id=$1::uuid AND pack=$2::text ORDER BY version DESC LIMIT 1',[tenant,pack]);return r.rows.length?{version:r.rows[0].head_version,hash:hex(r.rows[0].content_hash)}:{version:'0',hash:ZERO_HASH};}
/** PR 3.4: every sync asks which packs have something new, once for all of them. The same row-level security as a page: only packs whose key this device holds. */
export async function relayPackHeads(db:RelayDb,actor:RelayActor):Promise<PackHeads>{
 await authorizeRelay(db,actor);await lockRelay(db,actor.tenantId);
 const r=await db.query('SELECT p.pack,h.head_version,h.content_hash FROM unnest($2::text[]) AS p(pack) CROSS JOIN LATERAL (SELECT v.version::text AS head_version,v.content_hash FROM public.relay_pack_version v WHERE v.tenant_id=$1::uuid AND v.pack=p.pack ORDER BY v.version DESC LIMIT 1) h',[actor.tenantId,[...ALL_PACKS]]);
 return {heads:Object.fromEntries(r.rows.map(x=>[String(x.pack),{version:String(x.head_version),hash:hex(x.content_hash)}])),now:new Date().toISOString()};
}
export async function relayPackPage(db:RelayDb,actor:RelayActor,pack:string,after:string,times=false):Promise<PackPage>{
 if(!(ALL_PACKS as readonly string[]).includes(pack)||!/^(0|[1-9][0-9]{0,8})$/.test(after))throw new RelayError('REQUEST',msg("relay.store.theSharingRequestHas"));
 await authorizeRelay(db,actor);await lockRelay(db,actor.tenantId);
 const rows=await db.query('SELECT * FROM public.relay_pack_version WHERE tenant_id=$1::uuid AND pack=$2::text AND version>$3::bigint ORDER BY version LIMIT $4::integer',[actor.tenantId,pack,after,RELAY_LIMITS.page]);
 const page:PackPage={versions:rows.rows.map(packFrom),head:await packHead(db,actor.tenantId,pack)};
 if(times){page.received=Object.fromEntries(rows.rows.map(r=>[String(r.id).toLowerCase(),iso(r.received_at)]));page.now=new Date().toISOString();}
 return page;
}
/**
 * Stress test F10 (15 Dec 2026): drop one pack's versions older than `keep`, a snapshot of the latest epoch. The database
 * function checks the publisher and the snapshot; a database without the function yet (the migration not applied) removes
 * nothing, so a publish never fails for it.
 */
async function relayPackCompact(db:RelayDb,actor:RelayActor,deviceId:string,pack:string,keep:string):Promise<{ok:true;id:string;removed:string}>{
 if(deviceId!==actor.deviceId)throw new RelayError('ACCESS',msg("relay.store.theSharedItemBelongs"));
 const ready=await db.query("SELECT to_regprocedure('public.relay_pack_compact(uuid,uuid,text,bigint)') IS NOT NULL AS ok",[]);
 if(!ready.rows[0]?.ok)return {ok:true,id:pack,removed:'0'};
 const r=await db.query('SELECT public.relay_pack_compact($1::uuid,$2::uuid,$3::text,$4::bigint)::text AS removed',[actor.tenantId,actor.deviceId,pack,keep]);
 return {ok:true,id:pack,removed:String(r.rows[0].removed)};
}
async function relayPackPost(db:RelayDb,actor:RelayActor,p:PackVersion):Promise<{ok:true;id:string}>{
 if(p.tenantId!==actor.tenantId||p.senderUser!==actor.userId||p.senderDevice!==actor.deviceId)throw new RelayError('ACCESS',msg("relay.store.theSharedItemBelongs"));
 const found=await db.query('SELECT * FROM public.relay_pack_version WHERE tenant_id=$1::uuid AND id=$2::uuid',[actor.tenantId,p.id]);
 if(found.rows.length){if(JSON.stringify(packFrom(found.rows[0]))!==JSON.stringify(p))throw new RelayError('CONFLICT',msg("relay.store.theSharingIdentifierAlready"));return {ok:true,id:p.id};}
 const latest=(await relayEpochs(db,actor.tenantId,{latest:true}))[0];if(!latest||latest.id!==p.epochId)throw new RelayError('ROTATE',msg("relay.store.syncTheNewWorkspace"));
 await verifyPackVersion(p,latest,await packHead(db,actor.tenantId,p.pack));
 await db.query('INSERT INTO public.relay_pack_version(id,tenant_id,epoch_id,pack,version,previous_hash,kind,base_version,sender_user,sender_device,iv,ciphertext,ciphertext_bytes,signature,content_hash,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::text,$5::bigint,$6::bytea,$7::text,$8::bigint,$9::uuid,$10::uuid,$11::bytea,$12::bytea,$13::integer,$14::bytea,$15::bytea,$16::timestamptz)',[p.id,p.tenantId,p.epochId,p.pack,p.version,hashBytes(p.previousHash),p.kind,p.baseVersion,p.senderUser,p.senderDevice,blob(p.iv),blob(p.ciphertext),unbase64(p.ciphertext).length,blob(p.signature),hashBytes(p.hash),p.createdAt]);
 return {ok:true,id:p.id};
}
