import { getAppContext, databaseContext } from '@/lib/context';
import { withDatabase } from '@/lib/db';
import { errorResponse, HttpError } from '@/lib/authz';
import { labAssertion, workspaceAssertion } from '@/lib/licence-server';
import { msg } from "../../../lib/i18n/core";
import { rateLimit } from '@/lib/rate-limit';
import { crossSiteFetch } from '@/lib/request';
import { after } from 'next/server';
import { cookies } from 'next/headers';
import { sessionId } from '@/lib/supabase/session-id';
import { DEVICE_COOKIE, bindDevice, deviceCookie, newSecret, presented } from '@/lib/vault-sync/device';
import { sendWaitingEmail, waitingNotice } from '@/lib/waiting-email';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try {
    // A cross-site link must not register a device for a signed-in visitor (overnight sweep, 12 Dec 2026).
    if (crossSiteFetch(request.headers)) throw new HttpError(403, msg('api.licence.signInToYour'));
    const lab = process.env.VAULT_LAB_ENABLED === 'true';
    // The lab harness (/lab/vault, default off) has no sign-in, and may run without Supabase at all.
    const ctx = lab ? await getAppContext(request.headers).catch(() => null) : await getAppContext(request.headers);
    const device = new URL(request.url).searchParams.get('device') ?? '';
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(device)) throw new HttpError(400,msg("api.licence.aDeviceIdIs"));
    if (!ctx && lab) return Response.json(labAssertion(device),{headers:{'Cache-Control':'no-store'}});
    if (!ctx) throw new HttpError(401,msg("api.licence.signInToYour"));
    // Review R2: each call can register a pending device, so one person cannot flood the Owner's approval list; a device refreshes
    // every 5 minutes, and a 429 keeps the saved licence inside its offline allowance.
    if (!(await rateLimit(request,'licence',60,10*60_000,{subject:ctx.userId,memoryFallback:true})).ok) return Response.json({error:msg('api.licence.tooManyRequests')},{status:429,headers:{'Cache-Control':'no-store','Retry-After':'60'}});
    let added=false;
    // PR 4.2: this computer proves itself for its owner's cloud copies, and the sign-in is tied to it.
    const session = process.env.VAULT_SYNC_ENABLED === 'true' && !ctx.impersonated ? await sessionId(ctx.userId) : null, secret = session ? presented((await cookies()).get(DEVICE_COOKIE)?.value) : null;
    const result = await withDatabase(databaseContext(ctx,request.headers), db => workspaceAssertion(db,ctx,device,()=>{added=true;}));
    // In a transaction of its own, after the one that registers a new computer: a fault here costs the cloud copy, never the licence.
    if (session && secret) try { await withDatabase(databaseContext(ctx,request.headers), db => bindDevice(db,{tenantId:ctx.tenantId,userId:ctx.userId,deviceId:device,sessionId:session},secret)); } catch { /* the next check tries again */ }
    // PR 1.5: a computer that just started to wait. The Owners are told after this answer has gone out, from a transaction of its own.
    if(added)after(async()=>{try{const notice=await withDatabase(databaseContext(ctx,request.headers),db=>waitingNotice(db,ctx.tenantId,device));if(notice)await sendWaitingEmail(notice);}catch{/* the Owner still sees the request on Home */}});
    return Response.json(result,{headers:{'Cache-Control':'no-store',...(session?{'Set-Cookie':deviceCookie(secret??newSecret())}:{})}});
  } catch (e) { return errorResponse(e); }
}
