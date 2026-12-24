import { z } from 'zod';
import { INVITE_ROLES,type InviteRole } from '../invite-roles';
import { ALL_PACKS, VAULT_ROLES } from "../sharing/catalog";
import { IDLE_CHOICES } from "../vault/idle";
export const RELAY_LIMITS = { messageBytes: 16_384, totalBytes: 16_777_216, events: 10_000, devices: 60, epochs: 256, page: 25, responseBytes: 3_145_728 } as const;
export const ZERO_HASH = '0'.repeat(64);
const uuid = z.string().uuid().transform(s => s.toLowerCase());
const counter = z.string().regex(/^(0|[1-9][0-9]{0,8})$/);
const positive = counter.refine(s => s !== '0');
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/).refine(s => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s);
const b64 = (bytes: number) => z.string().max(Math.ceil(bytes / 3) * 4).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/).refine(s => { try { return atob(s).length === bytes && btoa(atob(s)) === s; } catch { return false; } });
const ciphertext = z.string().min(24).max(4 * Math.ceil(RELAY_LIMITS.messageBytes / 3)).refine(s => { try { const n=atob(s).length;return n>=17&&n<=RELAY_LIMITS.messageBytes&&btoa(atob(s))===s; } catch { return false; } });
const ids = z.array(uuid).max(RELAY_LIMITS.devices).refine(a => new Set(a).size===a.length && a.every((v,i)=>i===0||a[i-1]<v));
export const RelayRole = z.enum(['owner','manager','rep','analyst']);
export type RelayRole = z.infer<typeof RelayRole>;
export const DeviceSchema = z.object({v:z.literal('1'),tenantId:uuid,userId:uuid,deviceId:uuid,ecdh:b64(65),signing:b64(65),createdAt:date,signature:b64(64)}).strict();
export type Device = z.infer<typeof DeviceSchema>;
/** `hint` (PR 1.2): the RebateHQ role label the server keeps for this person, sent only to an Owner's device that asks. */
export type DirectoryDevice = Device & {role:RelayRole;label?:string;hint?:InviteRole};
export const WrapSchema = z.object({id:uuid,deviceId:uuid,userId:uuid,role:RelayRole,ecdh:b64(65),signing:b64(65),ephemeral:b64(65),iv:b64(12),wrappedKey:b64(48)}).strict();
export type Wrap = z.infer<typeof WrapSchema>;
const epochFields = {id:uuid,tenantId:uuid,number:positive,previousHash:hash,baseSequence:counter,baseHash:hash,signerUser:uuid,signerDevice:uuid,createdAt:date,members:z.array(WrapSchema).min(1).max(RELAY_LIMITS.devices),signature:b64(64),hash};
const sortedMembers = (e:{members:{deviceId:string}[]}) => new Set(e.members.map(m=>m.deviceId)).size===e.members.length && e.members.every((m,i)=>i===0||e.members[i-1].deviceId<m.deviceId);
// Team sharing S2 (SHARING_DESIGN.md sections 3.3 and 4): epoch format 2 also carries the Owner-signed sharing grid (one
// role table plus the packs each role or person receives) and one wrapped key per data pack for each entitled device.
export const PackId = z.enum(ALL_PACKS);
const packList = z.array(PackId).max(ALL_PACKS.length).refine(a => a.every((p,i)=>i===0||ALL_PACKS.indexOf(a[i-1])<ALL_PACKS.indexOf(p)));
export const GridSchema = z.object({v:z.literal('1'),namedOwner:uuid.nullable(),
 people:z.array(z.object({userId:uuid,role:z.enum(VAULT_ROLES),extras:packList}).strict()).min(1).max(RELAY_LIMITS.devices).refine(a=>a.every((p,i)=>i===0||a[i-1].userId<p.userId)),
 ticks:z.array(z.tuple([z.enum(VAULT_ROLES),packList])).length(VAULT_ROLES.length).refine(a=>a.every(([r],i)=>r===VAULT_ROLES[i])),
 // Simple sharing, part 2b (15 Dec 2026): the Owner's "require a device code check". Present only when on, so a grid
 // without it is unchanged; it is part of the signed body (gridBody), so the server can neither add nor remove it.
 requireCode:z.literal(true).optional(),
 // Stress test plan F3 (15 Dec 2026): automatic joining is opt-in. A grid that says neither (every grid signed before part
 // 2b shipped, and the ones signed by its default) keeps the device code check; only an Owner's explicit choice, signed in
 // the grid as autoJoin, lets approved devices join and receive keys by themselves. New builds always sign one of the two,
 // and sign requireCode (which part 2b builds understand) rather than nothing when the check is on.
 autoJoin:z.literal(true).optional(),
 // PR 1.1 (22 Dec 2026): the Owner's idle lock time, present only when it is not the default. Signed like the rest of the grid,
 // so the server can neither lengthen nor remove it. A build from before this field refuses such a grid until it is reloaded.
 idleMinutes:z.union(IDLE_CHOICES.map(n=>z.literal(n))).optional(),
 // PR 4.6 (24 Dec 2026): the Owner lets people keep an encrypted cloud copy of their own vault. Present only when they do, and signed like the rest.
 // The server reads it too (vault_sync_ready), but a computer sends only when it stands in the list it verified itself.
 vaultCopies:z.literal(true).optional()}).strict().refine(g=>!(g.requireCode&&g.autoJoin),{message:'requireCode and autoJoin together'});
export type Grid = z.infer<typeof GridSchema>;
/** Stress test plan F3: whether a signed grid lets approved devices join without a code. Only an explicit autoJoin does. */
export const autoJoinOn = (g: Grid | null | undefined) => !!g && g.autoJoin === true && !g.requireCode;
/** The explicit field a new grid carries for the Owner's choice; never neither, so the choice is always signed. */
export const copiesOn = (g: Grid | null | undefined) => g?.vaultCopies === true;
export const copiesField = (on: boolean): Pick<Grid, "vaultCopies"> => on ? { vaultCopies: true } : {};
export const codeCheckField = (codeCheck: boolean): Pick<Grid, "requireCode" | "autoJoin"> => codeCheck ? { requireCode: true } : { autoJoin: true };
export const PackWrapSchema = z.object({id:uuid,pack:PackId,deviceId:uuid,ephemeral:b64(65),iv:b64(12),wrappedKey:b64(48)}).strict();
export type PackWrap = z.infer<typeof PackWrapSchema>;
export const EpochV1Schema = z.object({v:z.literal('1'),...epochFields}).strict().refine(sortedMembers);
export const EpochV2Schema = z.object({v:z.literal('2'),...epochFields,grid:GridSchema,packWraps:z.array(PackWrapSchema).max(ALL_PACKS.length*RELAY_LIMITS.devices)}).strict().refine(sortedMembers);
export const EpochSchema = z.union([EpochV1Schema,EpochV2Schema]);
export type Epoch = z.infer<typeof EpochSchema>;
export type EpochV2 = z.infer<typeof EpochV2Schema>;
/** One published version of a pack: a signed, per-pack hash chain whose manifest is encrypted under that pack's key. */
export const PackVersionSchema = z.object({v:z.literal('1'),id:uuid,tenantId:uuid,epochId:uuid,pack:PackId,version:positive,previousHash:hash,kind:z.enum(['snapshot','delta']),baseVersion:counter,senderUser:uuid,senderDevice:uuid,createdAt:date,iv:b64(12),ciphertext,signature:b64(64),hash}).strict();
export type PackVersion = z.infer<typeof PackVersionSchema>;
/** What a pack version's encrypted manifest says: its row count, content hash and the chunks to fetch (release S3). */
export const ManifestSchema = z.object({kind:z.literal('manifest'),rows:counter,contentHash:hash,chunks:z.array(z.object({n:counter,bytes:counter,sha256:hash}).strict()).max(128)}).strict();
export type Manifest = z.infer<typeof ManifestSchema>;
export const EventSchema = z.object({v:z.literal('1'),id:uuid,tenantId:uuid,epochId:uuid,sequence:positive,previousHash:hash,senderUser:uuid,senderDevice:uuid,objectId:uuid,objectKind:z.enum(['quote','price_change','rebate']),recipients:ids,mentions:ids,createdAt:date,iv:b64(12),ciphertext,signature:b64(64),hash}).strict();
export type RelayEvent = z.infer<typeof EventSchema>;
export const ShareInputSchema = z.object({objectKind:EventSchema.shape.objectKind,title:z.string().trim().min(1).max(160),reference:z.string().trim().min(1).max(160),amountMinor:z.string().regex(/^(0|[1-9][0-9]{0,17})$/),currency:z.string().regex(/^[A-Z]{3}$/),preset:z.enum(['standard','conservative'])}).strict();
export type ShareInput = z.infer<typeof ShareInputSchema>;
export const ContentSchema = z.discriminatedUnion('kind',[
 z.object({kind:z.literal('share'),subject:ShareInputSchema}).strict(),
 z.object({kind:z.literal('request'),subjectHash:hash,approvers:z.array(uuid).min(1).max(2)}).strict(),
 z.object({kind:z.literal('decision'),requestId:uuid,requestHash:hash,level:z.enum(['1','2']),decision:z.enum(['approve','reject'])}).strict(),
 z.object({kind:z.literal('comment'),text:z.string().trim().min(1).max(4000)}).strict(),
 // Team chat and record threads (S5a/S5b) were retired on 14 Dec 2026. The app no longer sends this kind, but older relay
 // logs hold it: it must still parse, so those events stay known content (skipped by the fold, never a sync conflict).
 // PR 1.4 (22 Dec 2026): a receiving device could not use version `version` of a pack and asks for a full copy. It carries no data:
 // the pack's name and a number. The publisher's open vault answers with a new snapshot (VaultService.answerResends).
 z.object({kind:z.literal('resend'),pack:PackId,version:positive}).strict(),
 z.object({kind:z.literal('thread'),pack:z.union([PackId,z.literal('team')]),iv:b64(12),body:z.string().min(24).max(12_000).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict(),
]);
export type Content = z.infer<typeof ContentSchema>;
/**
 * PR 3.5: the format of the shared data. A tab opened before this version would send its own copy over what others changed, and cannot read edit
 * times and history. So the server takes data and keys only from, and gives data only to, a tab that names this format; an older one keeps its
 * last good copy, and its unsent edits, until it is reloaded.
 */
export const SHARED_FORMAT='2';
export const PostSchema = z.discriminatedUnion('action',[
 z.object({action:z.literal('register'),device:DeviceSchema}).strict(),
 z.object({action:z.literal('epoch'),epoch:EpochSchema,format:z.literal(SHARED_FORMAT).optional()}).strict(),
 z.object({action:z.literal('pack'),pack:PackVersionSchema,format:z.literal(SHARED_FORMAT).optional()}).strict(),
 z.object({action:z.literal('event'),event:EventSchema}).strict(),
 // Stress test F10 (15 Dec 2026): a publisher drops one pack's versions older than its newest snapshot (`keep`).
 z.object({action:z.literal('compact'),deviceId:uuid,pack:PackId,keep:positive}).strict(),
]);
export type Post = z.infer<typeof PostSchema>;
/** Whether a request to the relay comes from a tab that knows the current format; everything but data and keys is taken from any. */
export const knowsFormat=(post:Post|null,query:URLSearchParams|null)=>post?!['epoch','pack'].includes(post.action)||(post as {format?:string}).format===SHARED_FORMAT:query?.get('mode')!=='packs'||query.get('format')===SHARED_FORMAT;
export type Directory = {devices:DirectoryDevice[];latest:Epoch|null;head:{sequence:string;hash:string}};
// Review R2 (R26): with times=1 the page also carries when the server received each version and the server clock, so a
// receiver measures how long a version has been waiting for its chunks without trusting either device clock.
export const PackPageSchema=z.object({versions:z.array(PackVersionSchema).max(RELAY_LIMITS.page),head:z.object({version:counter,hash}).strict(),
 received:z.record(z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),date).refine(r=>Object.keys(r).length<=RELAY_LIMITS.page).optional(),now:date.optional()}).strict();
export type PackPage = z.infer<typeof PackPageSchema>;
/** PR 3.4: the newest version of every pack this device may read, in one read; a pack that is not named has none it may see. */
export const PackHeadsSchema=z.object({heads:z.record(z.string().regex(/^[a-z_]{1,20}$/),z.object({version:counter,hash}).strict()).refine(r=>Object.keys(r).length<=20),now:date}).strict();
export type PackHeads = z.infer<typeof PackHeadsSchema>;
export type Page = {epochs:Epoch[];events:RelayEvent[];latestEpoch:string;head:{sequence:string;hash:string}};
/** PR 1.5: what a device that is waiting for approval may ask about itself. `owner` is a name to show, never a key. */
/** PR 3.4: whether a computer that sends the team's data is open; null when the server cannot tell. */
export const SenderSchema=z.object({open:z.boolean().nullable()}).strict();
export const DeviceStateSchema=z.object({device:z.enum(['none','pending','active','revoked','ended']),registered:z.boolean(),included:z.boolean(),owner:z.string().max(320).nullable()}).strict();
export type DeviceState=z.infer<typeof DeviceStateSchema>;
/** PR 1.5: the devices waiting in a workspace, for an Owner. `key` is null until that device has registered its sharing key.
 *  `keysFirst` is false on a server without migration 20261223120000, where a computer can register its key only once it is approved. */
export const WaitingSchema=z.object({keysFirst:z.boolean(),waiting:z.array(z.object({deviceId:uuid,userId:uuid,email:z.string().max(320),name:z.string().max(120).nullable(),access:RelayRole,hint:z.enum(INVITE_ROLES).nullable(),since:date,known:z.boolean(),
 /** PR 4.4: they have no other computer now, but one of theirs held the team's keys. Named only when it matters (no key yet), because a tab from before knows no such field. */
 returning:z.literal(true).optional(),key:DeviceSchema.nullable()}).strict()).max(200)}).strict();
export type WaitingDevice=z.infer<typeof WaitingSchema>['waiting'][number];
export const DirectorySchema=z.object({devices:z.array(DeviceSchema.extend({role:RelayRole,label:z.string().max(320).optional(),hint:z.enum(INVITE_ROLES).optional()}).strict()).max(RELAY_LIMITS.devices),latest:EpochSchema.nullable(),head:z.object({sequence:counter,hash}).strict()}).strict();
export const PageSchema=z.object({epochs:z.array(EpochSchema).max(8),events:z.array(EventSchema).max(RELAY_LIMITS.page),latestEpoch:counter,head:z.object({sequence:counter,hash}).strict()}).strict();
export { RelayError, fail, levelsFor } from "./approval-levels";
export const admin = (role:string) => role==='owner'||role==='manager';
