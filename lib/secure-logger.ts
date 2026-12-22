import { createHash } from "node:crypto";
export const EVENTS: ReadonlySet<string> = new Set(["auth.callback_failed", "auth.callback_membership_error", "auth.code_failed", "auth.login_email_limited", "auth.login_failed", "auth.magic_link_requested"]);
const REASONS = new Set(["AuthApiError", "AuthUnknownError", "AuthRetryableFetchError", "AuthSessionMissingError", "Error", "unknown"]);
export function logSecurityEvent(event:string,fields:Record<string,unknown>={}){
 // Allow fields, rather than trying to redact arbitrary nested user payloads.
 const safe:Record<string,unknown>={event:EVENTS.has(event)?event:"auth.unknown_event",at:new Date().toISOString()};
 if(typeof fields.email==="string")safe.email_hash=createHash("sha256").update(fields.email.trim().toLowerCase()).digest("hex");
 if(typeof fields.ip_hash==="string"&&/^[0-9a-f]{24,64}$/.test(fields.ip_hash))safe.ip_hash=fields.ip_hash;
 // Overnight sweep (12 Dec 2026): callers pass the raw client address as `ip`; only its hash is ever logged.
 else if(typeof fields.ip==="string"&&fields.ip)safe.ip_hash=createHash("sha256").update(fields.ip.trim()).digest("hex").slice(0,32);
 if(typeof fields.reason==="string")safe.reason=REASONS.has(fields.reason)?fields.reason:"OtherError";
 console.info(JSON.stringify(safe));
}
