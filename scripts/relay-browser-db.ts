// Local browser harness only: production UI + worker + production store/RLS,
// with PGlite transport interception. Authenticated CI uses real HTTP/Supabase.
import {testDatabase} from '../tests/helpers/database';
import {knowsFormat} from '../lib/relay/protocol';
import {relayFixture,asRelay} from '../tests/helpers/relay-fixtures';
import {cancelInvite,changeRole,mayInviteAgain,removeMember} from '../lib/team-admin';
import {inviteLabelColumn,memberLabelColumns} from '../lib/member-labels';
import {senderOpen} from '../lib/sender-open';
import {authorizeSender,relayDeviceState,relayWaiting,relayPost,relayDirectory,relayPage,relayPackPage,relayPackHeads} from '../lib/relay/store';
export async function localRelayDatabase(storageUrl:string){
 const db=await testDatabase(),fixture=await relayFixture(db),objects=new Map<string,Uint8Array>();
 const allowed=async(userId:string,name:string,write:boolean)=>{await db.exec('BEGIN');try{await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[userId]);await db.exec('SET LOCAL ROLE authenticated');return (await db.query('SELECT rebatehq_storage.relay_storage_allowed($1,$2) AS ok',[name,write])).rows[0].ok===true;}finally{await db.exec('ROLLBACK');}};
 let ahead=0;
 let tail:Promise<unknown>=Promise.resolve();
 const serial=<T>(fn:()=>Promise<T>)=>{const p=tail.then(fn);tail=p.catch(()=>undefined);return p;};
 return {actors:fixture.actors.map(v=>({...v.actor,email:v.actor.userId+'@example.invalid'})),
  query:(sql:string,args?:unknown[])=>serial(()=>db.query(sql,args)),close:()=>db.close(),
  /** PR 3.4: the server's clock for "is a sender open", so the test need not wait minutes for the answer to run out. */
  skipAhead:(ms:number)=>{ahead+=ms;},
  /** Team sharing S3: Supabase Storage stand-in for the local harness (the authenticated CI gate uses real Storage). */
  storage:(actor:typeof fixture.actors[0]['actor'],method:string,path:string,body:Uint8Array|null)=>serial(async()=>{
   if(method==='POST'){if(!await allowed(actor.userId,path,true)||objects.has(path))return {status:403,body:null};objects.set(path,new Uint8Array(body!));return {status:200,body:null};}
   if(!await allowed(actor.userId,path,false))return {status:400,body:null};if(!objects.has(path))return {status:400,body:new TextEncoder().encode('{"statusCode":"404","error":"not_found","message":"Object not found"}')};return {status:200,body:objects.get(path)!};
  }),
  /** PR 1.5: the Owner's answer and the person's own name, as their routes run them: the same statements under the same row-level security. */
  setDevice:(actor:typeof fixture.actors[0]['actor'],id:string,status:string)=>serial(()=>asRelay(db,actor,async()=>(await db.query('UPDATE licence_device SET status=$3::text WHERE tenant_id=$1::uuid AND id=$2::uuid',[actor.tenantId,id,status])).affectedRows??0)),
  removeMember:(actor:typeof fixture.actors[0]['actor'],userId:string)=>serial(()=>asRelay(db,actor,()=>removeMember(db,{tenantId:actor.tenantId,userId:actor.userId,actorId:actor.userId} as never,userId))),
  /** PR 5.1a: what /api/users and /api/invites answer and do, with their statements (the email itself is not sent here). */
  people:(actor:typeof fixture.actors[0]['actor'])=>serial(()=>asRelay(db,actor,async()=>(await db.query(`SELECT user_id,email,role,status,created_at,${memberLabelColumns(true)} FROM membership WHERE tenant_id=$1 ORDER BY created_at`,[actor.tenantId])).rows)),
  devices:(actor:typeof fixture.actors[0]['actor'])=>serial(()=>asRelay(db,actor,async()=>(await db.query('SELECT id,user_id,status,created_at FROM licence_device WHERE tenant_id=$1::uuid ORDER BY created_at',[actor.tenantId])).rows)),
  invites:(actor:typeof fixture.actors[0]['actor'])=>serial(()=>asRelay(db,actor,async()=>(await db.query(`SELECT id,email,role,${inviteLabelColumn(true)},expires_at,created_at FROM invite WHERE tenant_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC`,[actor.tenantId])).rows)),
  invite:(actor:typeof fixture.actors[0]['actor'],v:{email:string;role:string;rebatehqRole?:string})=>serial(()=>asRelay(db,actor,async()=>{const admin={tenantId:actor.tenantId,userId:actor.userId,actorId:actor.userId} as never;
   if((await db.query('SELECT 1 FROM invite WHERE tenant_id=$1 AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()',[actor.tenantId,v.email])).rows.length||!await mayInviteAgain(db as never,admin,v.email))return false;
   await db.query("INSERT INTO invite(tenant_id,email,role,token_hash,invited_by,expires_at,rebatehq_role) VALUES($1,$2,$3,$4,$5,now()+interval '7 days',$6)",[actor.tenantId,v.email,v.role,crypto.randomUUID(),actor.userId,v.rebatehqRole??null]);return true;})),
  cancelInvite:(actor:typeof fixture.actors[0]['actor'],id:string)=>serial(()=>asRelay(db,actor,()=>cancelInvite(db as never,{tenantId:actor.tenantId,userId:actor.userId,actorId:actor.userId} as never,id))),
  changeRole:(actor:typeof fixture.actors[0]['actor'],userId:string,v:{role:string;rebatehqRole?:string})=>serial(()=>asRelay(db,actor,()=>changeRole(db as never,{tenantId:actor.tenantId,userId:actor.userId,actorId:actor.userId} as never,userId,v.role as never,(v.rebatehqRole??null) as never))),
  /** Whether the person still belongs to the workspace, as every API route asks first (401 when not). */
  member:async(userId:string)=>((await serial(()=>db.query("SELECT 1 FROM public.membership WHERE user_id=$1::uuid AND status='active'",[userId]))) as {rows:unknown[]}).rows.length===1,
  setName:(actor:typeof fixture.actors[0]['actor'],name:string)=>serial(()=>asRelay(db,actor,async()=>{await db.query('SELECT public.set_own_display_name($1::uuid,$2::text)',[actor.tenantId,name]);})),
  handle:(actor:typeof fixture.actors[0]['actor'],method:string,url:string,body:unknown)=>serial(()=>asRelay<unknown>(db,actor,()=>{
   const u=new URL(url);if(u.searchParams.get('mode')==='token')return Promise.resolve({url:storageUrl,apikey:'local-harness',token:'local-'+actor.userId,expiresAt:new Date(Date.now()+3600_000).toISOString()});
   if(!knowsFormat(method==='POST'?body as never:null,u.searchParams))return Promise.reject(Object.assign(new Error('An older tab'),{code:'NETWORK'}));
   const mode=u.searchParams.get('mode');if(method==='GET'&&mode==='device')return relayDeviceState(db,actor);if(method==='GET'&&mode==='waiting')return relayWaiting(db,actor);if(method==='GET'&&mode==='heads')return relayPackHeads(db,actor);
   if(method==='GET'&&mode==='sender'){const here=u.searchParams.get('open')==='1';return authorizeSender(db,actor,here).then(()=>senderOpen(actor.tenantId,here,Date.now()+ahead));}
   return method==='POST'?relayPost(db,actor,body):u.searchParams.get('mode')==='directory'?relayDirectory(db,actor,u.searchParams.get('hints')==='1'):u.searchParams.get('mode')==='packs'?relayPackPage(db,actor,u.searchParams.get('pack')??'',u.searchParams.get('after')??'0',u.searchParams.get('times')==='1'):relayPage(db,actor,u.searchParams.get('after')??'0',u.searchParams.get('epochAfter')??'0');
  })),
 };
}
