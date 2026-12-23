import { randomBytes, randomUUID } from 'node:crypto';
import { asRelay } from './relay-fixtures';
import { bindDevice } from '../../lib/vault-sync/device';
type Actor = { tenantId: string; userId: string; deviceId: string };
/** Sign-ins on computers, made as the app makes them: Supabase Auth's session, and this browser's secret through vault_sync_bind. */
export function signIns(db: any) {
  const of = new Map<string, string>(), secrets = new Map<string, string>(), last = new Map<string, string>();
  const session = async (userId: string) => { const id = randomUUID(); await db.query('INSERT INTO auth.sessions(id,user_id) VALUES($1::uuid,$2::uuid)', [id, userId]); return id; };
  const bind = (a: Actor, sessionId: string, secret: string): Promise<boolean> => asRelay(db, a, () => bindDevice(db, { ...a, sessionId }, secret));
  return { session, bind,
    /** The person signs in on this computer. */
    async on(a: Actor) { const secret = secrets.get(a.deviceId) ?? randomBytes(32).toString('base64url'), id = await session(a.userId); if (!await bind(a, id, secret)) throw new Error('not tied'); secrets.set(a.deviceId, secret); of.set(a.deviceId, id); last.set(a.userId, id); return id; },
    /** The sign-in of this computer, or one the server never heard of. */
    id: (a: { deviceId: string }) => of.get(a.deviceId) ?? randomUUID(), byUser: (userId: string) => last.get(userId) ?? randomUUID(), secret: (a: { deviceId: string }) => secrets.get(a.deviceId)! };
}
