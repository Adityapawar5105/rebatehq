import { MAX_CLOCK_SKEW_MS, licenceTimeProblem, licenceWritable, lowerTier, type LicenceClaims, type LicenceEnvelope, type LicenceProblem } from '../licence-policy';
import { licenceCheckCode, verifyLicence } from '../licence-verify';
import { VaultError, type Action, type Scope, type Tier } from './protocol';
import { msg } from "../i18n/core";
import { licenceReasonCode, type LicenceReason } from "../licence-reasons";
// Roadmap 9.3: read or write is marked beside each command's capability in lib/roles/access.ts (ACTIONS); this re-export keeps old imports working.
export { READ_ONLY_ACTIONS } from "../roles/access";
import { ACTIONS } from "../roles/access";
/** What the device says for each reason a vault is read-only (pre-pilot plan 4). `readonly` uses the server's own reason. */
const PROBLEM_TEXT: Record<Exclude<LicenceProblem, 'readonly'>, () => string> = {
  noReply: () => msg("licence.problem.noReply"),
  refused: () => msg("licence.problem.refused"),
  unsupported: () => msg("licence.problem.unsupported"),
  signature: () => msg("licence.problem.signature"),
  scope: () => msg("licence.problem.scope"),
  clock: () => msg("licence.problem.clock"),
  expired: () => msg("licence.problem.expired"),
};
/** The server's reason in this device's language when it is one RebateHQ knows; otherwise the server's own words. */
const REASON_TEXT: Record<LicenceReason, () => string> = {
  noLicence: () => msg("licence.reason.noLicence"),
  noSeat: () => msg("licence.reason.noSeat"),
  devicePending: () => msg("licence.reason.devicePending"),
  deviceRevoked: () => msg("licence.reason.deviceRevoked"),
  renew: () => msg("licence.reason.renew"),
  tooManyPending: () => msg("licence.reason.tooManyPending"),
};
/** A reason this device does not know is shown in the server's words, but never as a bare identifier such as "seatMissing" (stress test S10). */
function readonlyText(reason: string | undefined) { const code = licenceReasonCode(reason); return code ? REASON_TEXT[code]() : reason && !/^[A-Za-z0-9_.:-]+$/.test(reason.trim()) ? reason : msg("licence.yourLicenceIsUnavailable"); }
export class VaultLicence {
  claims: LicenceClaims | null = null;
  offline = false;
  /** Why the last licence was refused or missing, when there are no claims. */
  problem: LicenceProblem = 'noReply';
  /**
   * Server time minus device time, measured on each freshly received licence (pre-pilot plan 4). A device whose clock is
   * minutes or hours off (a wrong time zone on a manually set clock) still checks the licence on the server's clock. Beyond
   * MAX_CLOCK_SKEW_MS no correction is made and the device is told to fix its clock.
   * Stress test S5 (17 Dec 2026): the server's clock is the reply's Date header (`serverTime`), no longer the licence's own
   * issue time. Measuring from the issue time made an old licence current again: one issued two hours ago that ran out an
   * hour ago moved this device's clock back two hours and stayed writable. Without a server time the device's own clock
   * is used, so an expired licence is never made writable by its own dates.
   */
  private skew = 0;
  private clockOff = false;
  private highWater = 0;
  /** Open Playground (blueprint item 44): the built-in demo entitlement is held, and no signed licence can replace it. */
  demoMode = false;
  constructor(private key: string) {}
  now() { return Date.now() + this.skew; }
  /** Holds the demo entitlement (Scale, this tab only). Only the demo worker calls this, after its origin check. */
  demo(claims: LicenceClaims) { this.demoMode = true; this.claims = claims; this.offline = false; this.problem = 'noReply'; this.highWater = claims.issued; }
  async set(envelope: LicenceEnvelope | null, scope: Scope, device: string, offline: boolean, problem: LicenceProblem | '' = '', serverTime?: number) {
    if (this.demoMode) throw new VaultError('DEMO', msg("demo.blocked"));
    if (!envelope) { this.claims = null; this.offline = offline; this.problem = problem || 'noReply'; return; }
    let c: LicenceClaims;
    try { c = await verifyLicence(envelope,this.key,{userId:scope.userId,workspaceId:scope.tenantId},device); }
    catch (e) { this.claims = null; this.offline = offline; this.problem = licenceCheckCode(e); throw new VaultError('LICENCE', PROBLEM_TEXT[this.problem as Exclude<LicenceProblem,'readonly'>]()); }
    // Another tab's slower reply can bring an older licence: keep the newer one this vault already holds.
    if (c.issued < this.highWater) return;
    this.highWater = c.issued; this.claims = c; this.offline = offline; this.problem = 'noReply';
    if (!offline) { const skew = typeof serverTime === 'number' && Number.isFinite(serverTime) ? serverTime - Date.now() : 0; this.clockOff = Math.abs(skew) > MAX_CLOCK_SKEW_MS; this.skew = this.clockOff ? 0 : skew; }
  }
  get writable() { return licenceWritable(this.claims,this.now(),this.offline); }
  get tier(): Tier { return this.claims?.tier ?? 'starter'; }
  effective(tier:Tier) { return lowerTier(tier,this.tier); }
  /** Why the vault is read-only, or '' when it is writable. */
  code(): LicenceProblem | '' {
    if (this.writable) return '';
    if (!this.claims) return this.problem;
    if (this.claims.state !== 'active') return 'readonly';
    return this.clockOff ? 'clock' : licenceTimeProblem(this.claims,this.now(),this.offline) || 'expired';
  }
  reason() { const code = this.code(); return !code ? '' : code === 'readonly' ? readonlyText(this.claims?.reason) : PROBLEM_TEXT[code](); }
  /**
   * PR 1.5: the server signed that this computer only waits for an Owner's approval; everything else about the licence is in order.
   * Such a computer may set up its own empty vault and register its key (`whileWaiting`), and nothing else: every other write
   * still asks for a writable licence. An unsigned, refused, expired or offline answer is never "waiting".
   */
  get awaiting() { return !!this.claims && !this.offline && !this.clockOff && this.claims.state === 'readonly' && licenceReasonCode(this.claims.reason) === 'devicePending' && !licenceTimeProblem(this.claims, this.now(), false); }
  private settingUp = false;
  async whileWaiting<T>(work: () => Promise<T>): Promise<T> { this.settingUp = this.awaiting; try { return await work(); } finally { this.settingUp = false; } }
  assert() { if (this.settingUp && this.awaiting) return; if (!this.writable) throw new VaultError('LICENCE',this.reason() || msg("licence.yourLicenceIsUnavailable")); }
  guard(action:Action) { if((action==="create"||action==="deviceWait")&&this.awaiting)return; if(ACTIONS[action].mode==="write")this.assert(); }
  view() { return {writable:this.writable,tier:this.tier,offline:this.offline,until:this.claims ? String((this.offline?this.claims.offlineUntil:this.claims.expires)*1000) : null,reason:this.reason(),problem:this.code(),awaiting:this.awaiting}; }
}

export function capacitySql(tier:Tier){if(!["starter","professional","scale"].includes(tier))throw new VaultError("LICENCE",msg("licence.unsupportedLicensedTier"));return "UPDATE vault_meta SET tier='"+tier+"' WHERE id=1";}
