/**
 * Pre-pilot readiness, phase 1 (8 Dec 2026): the public "Request a pilot" form on /walkthrough.
 *
 * The form stores nothing. A valid request becomes one email to the support address through the same Resend settings the
 * invitation email uses. There is no table, no migration and no log of the visitor's words. Everything here is pure so it can
 * be tested without a network.
 */

export const PILOT_FIELDS = ["name", "email", "company", "role", "erp", "volume", "note"] as const;
export type PilotField = (typeof PILOT_FIELDS)[number];
export type PilotRequest = Record<PilotField, string>;

/** The longest each field may be, and whether it may be left empty. The note may span lines; the rest are one line. */
const LIMITS: Record<PilotField, { max: number; required: boolean; multiline?: boolean }> = {
  name: { max: 120, required: true },
  email: { max: 254, required: true },
  company: { max: 120, required: true },
  role: { max: 120, required: false },
  erp: { max: 120, required: false },
  volume: { max: 80, required: false },
  note: { max: 2000, required: false, multiline: true },
};
/** The hidden field that real visitors never see; a bot that fills every input fills this one too. */
export const PILOT_HONEYPOT = "website";
export const PILOT_MAX_BYTES = 16 * 1024;

const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const LINE_BREAK = /[\r\n\u2028\u2029]/;
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/**
 * An optional tag from the link that brought the visitor, such as /walkthrough?ref=pitch-acme or ?ref=test, so support can
 * tell a direct pitch or a test request from the rest. Only letters, digits, "-" and "_" up to 40 characters are kept; anything
 * else is dropped rather than refused, so a mangled link never stops a real request.
 */
export const PILOT_REF = "ref";
const REF = /^[A-Za-z0-9_-]{1,40}$/;
export const pilotRef = (value: string | string[] | null | undefined): string => (typeof value === "string" && REF.test(value.trim()) ? value.trim() : "");

export type PilotParse = { ok: true; request: PilotRequest; ref: string } | { ok: false; reason: "invalid" } | { ok: false; reason: "bot" };

/** Reads the posted form. A filled honeypot is reported as "bot" so the caller can answer as if it had worked. */
export function parsePilotForm(form: URLSearchParams): PilotParse {
  if ((form.get(PILOT_HONEYPOT) ?? "").trim() !== "") return { ok: false, reason: "bot" };
  const request = {} as PilotRequest;
  for (const field of PILOT_FIELDS) {
    const spec = LIMITS[field];
    // Browsers send line breaks in a textarea as CRLF; keep them as one LF so the length limit counts them once.
    const raw = (form.get(field) ?? "").replace(/\r\n?/g, "\n").trim();
    if (!raw) { if (spec.required) return { ok: false, reason: "invalid" }; request[field] = ""; continue; }
    if (raw.length > spec.max || CONTROL.test(raw) || (!spec.multiline && LINE_BREAK.test(raw))) return { ok: false, reason: "invalid" };
    request[field] = raw;
  }
  if (!ADDRESS.test(request.email)) return { ok: false, reason: "invalid" };
  return { ok: true, request, ref: pilotRef(form.get(PILOT_REF)) };
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const LABELS: Record<PilotField, string> = { name: "Name", email: "Work email", company: "Company", role: "Role", erp: "ERP or accounting system", volume: "Roughly how many invoice lines a year", note: "Note" };

/**
 * The email to support. The subject is fixed text plus, at most, the link's tag, which pilotRef has limited to letters, digits,
 * "-" and "_", so nothing else the visitor typed can reach a header; the visitor's address is only the reply-to, and it has
 * already passed the address check above.
 */
export function pilotEmail(request: PilotRequest, from: string, to: string, ref = "") {
  const tag = pilotRef(ref);
  const rows = PILOT_FIELDS.filter(f => request[f]);
  return {
    from, to: [to], reply_to: request.email,
    subject: tag ? `RebateHQ pilot request [${tag}]` : "RebateHQ pilot request",
    text: rows.map(f => `${LABELS[f]}: ${request[f]}`).join("\n") + (tag ? `\nLink tag: ${tag}` : ""),
    html: "<p>A pilot request from the public walkthrough.</p><table>" + rows.map(f => `<tr><th align="left">${escapeHtml(LABELS[f])}</th><td style="white-space:pre-wrap">${escapeHtml(request[f])}</td></tr>`).join("") + (tag ? `<tr><th align="left">Link tag</th><td>${escapeHtml(tag)}</td></tr>` : "") + "</table>",
  };
}

/** The addresses the form page may report back through `?pilot=`; anything else is ignored. */
export const PILOT_STATES = ["sent", "invalid", "busy", "unavailable"] as const;
export type PilotState = (typeof PILOT_STATES)[number];
export const pilotState = (value: string | string[] | undefined): PilotState | null => PILOT_STATES.find(s => s === value) ?? null;
