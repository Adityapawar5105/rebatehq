// Only signed control metadata is cached here; never business data or passphrases.
import { REFRESH_MS, type LicenceEnvelope, type LicenceProblem } from './licence-policy';
import type { Scope } from './vault/protocol';
import { licenceCheckCode, verifyLicence } from './licence-verify';
const deviceKey='rebatehq-device-v1';
export function deviceId(scope:Scope) { const scopedKey=deviceKey+':'+scope.tenantId+':'+scope.userId;let id=localStorage.getItem(scopedKey);if(!id){id=crypto.randomUUID();localStorage.setItem(scopedKey,id);}return id; }
/** PR 4.4: this browser asks for approval as a new computer. Needed when it was approved before cloud copies: which computer a sign-in belongs to is settled when a computer registers. */
export function forgetDevice(scope:Scope){const of=scope.tenantId+':'+scope.userId,id=localStorage.getItem(deviceKey+':'+of);localStorage.removeItem(deviceKey+':'+of);if(id)localStorage.removeItem('rebatehq-licence-v1:'+of+':'+id);}
/**
 * What a failed licence reply means (audit B-2, 20 Nov 2026). A refusal (4xx: signed out, no seat, bad device id)
 * is a real answer and clears the saved licence. A server error, a rate limit or a timeout (5xx, 429, 408) says
 * nothing about the licence, so the vault keeps the saved one inside its offline allowance, as when the network drops.
 */
export function failedReply(status:number):'refused'|'offline'{return status>=400&&status<500&&status!==408&&status!==429?'refused':'offline';}
/** The signed issue time of a saved envelope, or 0 when it cannot be read. */
function issuedOf(envelope:LicenceEnvelope|null):number{try{const n=(JSON.parse(envelope?.payload||'null') as {issued?:unknown}|null)?.issued;return typeof n==='number'?n:0;}catch{return 0;}}
/**
 * One licence check. `problem` says why there is no envelope (pre-pilot plan 4): noReply (no answer and nothing saved),
 * refused (a 4xx), or the verifier's code (unsupported browser, signature, scope). It is '' when an envelope is returned.
 */
export async function refreshLicence(scope:Scope, device:string):Promise<{envelope:LicenceEnvelope|null;offline:boolean;problem:LicenceProblem|'';serverTime?:number}> {
  const key='rebatehq-licence-v1:'+scope.tenantId+':'+scope.userId+':'+device;
  const saved=():LicenceEnvelope|null=>{try{return JSON.parse(localStorage.getItem(key)||'null') as LicenceEnvelope|null;}catch{return null;}};
  const cached=()=>{const envelope=saved();return {envelope,offline:true,problem:envelope?'' as const:'noReply' as const};};
  let response:Response;
  try{response=await fetch('/api/licence?device='+encodeURIComponent(device),{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});}
  catch{return cached();} // the network itself failed, or the reply took longer than 8 seconds
  if(!response.ok){if(failedReply(response.status)==='offline')return cached();localStorage.removeItem(key);return {envelope:null,offline:false,problem:'refused'};}
  let envelope:LicenceEnvelope;
  try{envelope=await response.json() as LicenceEnvelope;}catch{return cached();} // a proxy or error page, not a licence reply
  try{await verifyLicence(envelope,process.env.NEXT_PUBLIC_LICENCE_VERIFY_KEY||'',{userId:scope.userId,workspaceId:scope.tenantId},device);}
  catch(e){localStorage.removeItem(key);return {envelope:null,offline:false,problem:licenceCheckCode(e)};} // invalid signatures never get the offline allowance
  // A known revocation replaces the active cache; it cannot silently fall back on the old one. Two tabs share this key:
  // a slower reply never overwrites a newer licence the other tab saved, so neither vault is handed an older one later.
  if(issuedOf(envelope)>=issuedOf(saved()))localStorage.setItem(key,JSON.stringify(envelope));
  // Stress test S5 (17 Dec 2026): the reply's Date header is the server's clock when it answered. The vault checks the
  // licence against it, not against the licence's own issue time, so an old licence handed over again is not made current.
  const serverTime=Date.parse(response.headers.get('date')||'');
  return Number.isFinite(serverTime)?{envelope,offline:false,problem:'',serverTime}:{envelope,offline:false,problem:''};
}
export { REFRESH_MS };
