import { createPrivateKey, sign } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { AppContext } from './context';
import { LICENCE_REASONS, MAX_PENDING_DEVICES } from './licence-reasons';
import { ASSERTION_SECONDS, OFFLINE_GRACE_SECONDS, type LicenceClaims, type LicenceEnvelope } from './licence-policy';
export function signLicence(claims: LicenceClaims): LicenceEnvelope {
  const secret = process.env.LICENCE_SIGNING_KEY;
  if (!secret) throw Error('Licence signing is not configured.');
  const payload = JSON.stringify(claims);
  return { payload, signature: sign(null, Buffer.from(payload), createPrivateKey({ key: Buffer.from(secret,'base64'), format: 'der', type: 'pkcs8' })).toString('base64') };
}
/** The lab harness scope (app/lab/vault). Real users and workspaces have Supabase UUIDs, so this never matches one. */
export const LAB_SCOPE = { userId: 'synthetic-lab-user', tenantId: 'synthetic-lab-workspace' } as const;
/**
 * A short-lived Scale licence for the synthetic lab vault only, used when VAULT_LAB_ENABLED=true and nobody is
 * signed in. The licence is bound to the lab user, workspace and device, so it cannot unlock a real vault.
 */
export function labAssertion(device: string): LicenceEnvelope {
  if (process.env.VAULT_LAB_ENABLED !== 'true') throw Error('The lab harness is disabled.');
  const issued = Math.floor(Date.now() / 1000);
  return signLicence({ v: 1, sub: LAB_SCOPE.userId, workspace: LAB_SCOPE.tenantId, device, tier: 'scale', state: 'active', issued, expires: issued + ASSERTION_SECONDS, offlineUntil: issued + OFFLINE_GRACE_SECONDS, reason: '' });
}
export async function workspaceAssertion(db: PoolClient, ctx: AppContext, device: string, onWaiting?: () => void) {
  const l = (await db.query("SELECT tier,status,valid_until FROM workspace_licence WHERE tenant_id=$1::uuid",[ctx.tenantId])).rows[0];
  const seat = (await db.query("SELECT 1 FROM licence_seat WHERE tenant_id=$1::uuid AND user_id=$2::uuid",[ctx.tenantId,ctx.userId])).rowCount;
  let d = (await db.query("SELECT status,user_id FROM licence_device WHERE tenant_id=$1::uuid AND id=$2::uuid",[ctx.tenantId,device])).rows[0];
  // Stress test S24 (17 Dec 2026): a new device is registered only while the person has fewer than MAX_PENDING_DEVICES waiting,
  // so one person cannot fill the Owner's approval list (the rate limit alone let 60 through in 10 minutes).
  let crowded = false;
  if (l?.status === 'active' && new Date(l.valid_until).getTime() > Date.now() && seat && !d) {
    const waiting = Number((await db.query("SELECT count(*)::int AS n FROM licence_device WHERE tenant_id=$1::uuid AND user_id=$2::uuid AND status='pending'",[ctx.tenantId,ctx.userId])).rows[0]?.n ?? 0);
    if (waiting >= MAX_PENDING_DEVICES) crowded = true;
    else d = (await db.query("INSERT INTO licence_device(id,tenant_id,user_id) VALUES($1::uuid,$2::uuid,$3::uuid) RETURNING status,user_id",[device,ctx.tenantId,ctx.userId])).rows[0];
    if (!crowded && d?.status === 'pending') onWaiting?.();
  }
  const issued = Math.floor(Date.now()/1000), active = !!l && l.status === 'active' && new Date(l.valid_until).getTime() > Date.now() && !!seat && d?.status === 'active' && d.user_id === ctx.userId;
  const end = active ? Math.floor(new Date(l.valid_until).getTime()/1000) : issued + ASSERTION_SECONDS;
  return signLicence({v:1,sub:ctx.userId,workspace:ctx.tenantId,device,tier:l?.tier ?? 'starter',state:active?'active':'readonly',issued,expires:Math.min(issued+ASSERTION_SECONDS,end),offlineUntil:Math.min(issued+OFFLINE_GRACE_SECONDS,end),reason:active?'':!l?LICENCE_REASONS.noLicence:!(l.status==='active'&&new Date(l.valid_until).getTime()>Date.now())?LICENCE_REASONS.renew:!seat?LICENCE_REASONS.noSeat:d?.status==='revoked'||(d&&d.user_id!==ctx.userId)?LICENCE_REASONS.deviceRevoked:crowded?LICENCE_REASONS.tooManyPending:LICENCE_REASONS.devicePending});
}
