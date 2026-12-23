import {getAppContext,databaseContext} from '@/lib/context';
import {withDatabase} from '@/lib/db';
import {readJsonLimited,crossSiteFetch} from '@/lib/request';
import {errorResponse,HttpError} from '@/lib/authz';
import {authorizeSender,relayDeviceState,relayWaiting,relayDirectory,relayPage,relayPackPage,relayPackHeads,relayPost,type RelayActor} from '@/lib/relay/store';
import {senderOpen} from '@/lib/sender-open';
import {RelayError,PostSchema,knowsFormat} from '@/lib/relay/protocol';
import { msg } from "../../../lib/i18n/core";
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {rateLimit} from '@/lib/rate-limit';
// Review R2 (flaw 3.3): every relay read takes the workspace lock, so one person looping requests could stall a
// workspace; these limits are far above a device's 60-second sync, its doorbell rings and its pack pages.
const READS_PER_MINUTE=240,WRITES_PER_MINUTE=120;
const limited=()=>Response.json({code:'NETWORK',error:msg("api.relay.tooManyRequests")},{status:429,headers:{'Cache-Control':'no-store','Retry-After':'60'}});
export const runtime='nodejs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// PR 3.5: a tab from before this version. To it this is no connection, so it keeps what it has and tries again; after a reload it goes on.
const outdated=()=>Response.json({code:'NETWORK',error:msg("api.relay.reloadTab")},{status:409,headers:{'Cache-Control':'no-store'}});
const json=(body:unknown)=>Response.json(body,{headers:{'Cache-Control':'no-store'}});
function failure(e:unknown){
 if(e instanceof RelayError)return Response.json({code:e.code,error:e.message},{status:e.code==='ACCESS'?403:['ROTATE','CONFLICT'].includes(e.code)?409:400,headers:{'Cache-Control':'no-store'}});
 const code=(e as {code?:string})?.code;
 if(code==='40001'||code==='23505')return Response.json({code:'CONFLICT',error:msg("api.relay.theSharedWorkspaceChanged")},{status:409,headers:{'Cache-Control':'no-store'}});
 // Review R2: a server quota (events, pack versions, device keys) is a limit to wait out, not a reason to rotate keys.
 if(code==='23514'&&/quota exceeded/.test(String((e as {message?:string})?.message)))return Response.json({code:'LIMIT',error:msg("api.relay.tooManyRequests")},{status:429,headers:{'Cache-Control':'no-store','Retry-After':'60'}});
 if(code==='23514')return Response.json({code:'ROTATE',error:msg("api.relay.aKeyRotationOr")},{status:409,headers:{'Cache-Control':'no-store'}});
 return errorResponse(e);
}
export async function GET(request:Request){try{
 if(process.env.RELAY_ENABLED!=='true')throw new HttpError(404,msg("api.relay.workspaceSharingIsNot2"));
 const ctx=await getAppContext(request.headers);if(!ctx)throw new HttpError(401,msg("api.relay.signInToYour2"));
 if(!(await rateLimit(request,'relay-read',READS_PER_MINUTE,60_000,{subject:ctx.userId,memoryFallback:true})).ok)return limited();
 const u=new URL(request.url),deviceId=u.searchParams.get('device')??'',mode=u.searchParams.get('mode');
 if(!uuid.test(deviceId)||!['directory','sync','packs','token','device','waiting','sender','heads'].includes(mode??'')||[...u.searchParams.keys()].some(k=>!['device','mode','after','epochAfter','pack','times','hints','open','format'].includes(k))||(u.searchParams.has('format')&&mode!=='packs')||(u.searchParams.has('open')&&(mode!=='sender'||u.searchParams.get('open')!=='1'))||(u.searchParams.has('hints')&&(mode!=='directory'||u.searchParams.get('hints')!=='1'))||(u.searchParams.has('times')&&(mode!=='packs'||u.searchParams.get('times')!=='1'))||[...u.searchParams.keys()].some(k=>u.searchParams.getAll(k).length!==1))throw new HttpError(400,msg("api.relay.invalidSharingRequest"));
 const actor:RelayActor={tenantId:ctx.tenantId,userId:ctx.userId,deviceId},after=u.searchParams.get('after')??'0',epochAfter=u.searchParams.get('epochAfter')??'0',pack=u.searchParams.get('pack')??'';
 // Team sharing S2: the lifetime limits grew (sequence below 10^9, epochs up to 100,000); packs page by version.
 if(!/^(0|[1-9][0-9]{0,8})$/.test(after)||!/^(0|[1-9][0-9]{0,5})$/.test(epochAfter)||BigInt(epochAfter)>BigInt(100000)||(mode==='packs')!==u.searchParams.has('pack')||(['token','device','waiting','sender','heads'].includes(mode!)&&[...u.searchParams.keys()].some(k=>k!=='device'&&k!=='mode'&&k!=='open')))throw new HttpError(400,msg("api.relay.invalidSharingCursor"));
 if(!knowsFormat(null,u.searchParams))return outdated();
 // Team sharing S3: Storage checks the person's own token against the relay_storage_allowed rule; the token is short-lived,
 // goes only to this person's worker and is never stored.
 // The session token goes only to this site's own worker fetch, never to a cross-site request (overnight sweep, 12 Dec 2026).
 if(mode==='token'&&crossSiteFetch(request.headers))throw new HttpError(403,msg("api.relay.invalidSharingRequest"));
 if(mode==='token'){const {data}=await (await createSupabaseServerClient()).auth.getSession();const s=data.session;
  if(!s||s.user.id!==ctx.userId)throw new HttpError(401,msg("api.relay.signInToYour2"));
  return json({url:process.env.NEXT_PUBLIC_SUPABASE_URL,apikey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,token:s.access_token,expiresAt:new Date((s.expires_at??0)*1000).toISOString()});}
 // PR 3.4: an approved computer says that it sends and is open, or asks whether any such computer is. Nothing reaches the database (lib/sender-open.ts).
 if(mode==='sender'){if(crossSiteFetch(request.headers))throw new HttpError(403,msg("api.relay.invalidSharingRequest"));
  const here=u.searchParams.get('open')==='1';await withDatabase(databaseContext(ctx,request.headers),db=>authorizeSender(db,actor,here));return json(await senderOpen(ctx.tenantId,here));}
 return json(await withDatabase(databaseContext(ctx,request.headers),async db=>mode==='device'?await relayDeviceState(db,actor):mode==='waiting'?await relayWaiting(db,actor):mode==='directory'?await relayDirectory(db,actor,u.searchParams.get('hints')==='1'):mode==='heads'?await relayPackHeads(db,actor):mode==='packs'?await relayPackPage(db,actor,pack,after,u.searchParams.get('times')==='1'):await relayPage(db,actor,after,epochAfter)));
 }catch(e){return failure(e);}}
export async function POST(request:Request){try{
 if(process.env.RELAY_ENABLED!=='true')throw new HttpError(404,msg("api.relay.workspaceSharingIsNot"));
 const ctx=await getAppContext(request.headers);if(!ctx)throw new HttpError(401,msg("api.relay.signInToYour"));
 if(!(await rateLimit(request,'relay-write',WRITES_PER_MINUTE,60_000,{subject:ctx.userId,memoryFallback:true})).ok)return limited();
 const parsed=PostSchema.safeParse(await readJsonLimited(request,1024*1024));if(!parsed.success)throw new HttpError(400,msg("api.relay.theSharingRequestHas"));
 if(!knowsFormat(parsed.data,null))return outdated();
 const p=parsed.data,deviceId=p.action==='register'?p.device.deviceId:p.action==='epoch'?p.epoch.signerDevice:p.action==='pack'?p.pack.senderDevice:p.action==='compact'?p.deviceId:p.event.senderDevice;
 return json(await withDatabase(databaseContext(ctx,request.headers),db=>relayPost(db,{tenantId:ctx.tenantId,userId:ctx.userId,deviceId},p)));
 }catch(e){return failure(e);}}
