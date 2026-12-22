// Sharing programme PR 1.5 (22 Dec 2026): one email to the Owners when a person's computer starts to wait for approval. It holds a name,
// the workspace's name and a link, and no shared data. The database decides whether there is anyone to tell (waiting_device_notice, at
// most one a day for each person). It is sent after the licence answer is stored, and a failure never reaches the person waiting.
import type { PoolClient } from "pg";
import { resendEmailsUrl } from "./email-endpoint";
import { translate } from "./i18n/core";

export type WaitingNotice = { to: string[]; person: string; workspace: string };
export async function waitingNotice(db: Pick<PoolClient, "query">, tenantId: string, device: string): Promise<WaitingNotice | null> {
  const there = (await db.query("SELECT to_regprocedure('public.waiting_device_notice(uuid,uuid)') IS NOT NULL AS ok")).rows[0]?.ok; if (!there) return null;
  const rows = (await db.query("SELECT owner_email,person,workspace FROM public.waiting_device_notice($1::uuid,$2::uuid)", [tenantId, device])).rows;
  return rows.length ? { to: rows.map(r => String(r.owner_email)).filter(Boolean), person: String(rows[0].person ?? ""), workspace: String(rows[0].workspace ?? "") } : null;
}
const html = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]!));
/** One line, so a name can never add a header or a second line to the subject. */
const line = (v: string) => v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, 120);
export function waitingEmail(n: WaitingNotice, base: string) {
  const person = line(n.person), workspace = line(n.workspace), link = new URL("/home", base).href;
  const body = translate("en", "devices.email.body", { person, workspace });
  return { subject: translate("en", "devices.email.subject", { person }), text: `${body}\n\n${link}`, html: `<p>${html(body)}</p><p><a href="${html(link)}">${html(translate("en", "devices.email.open"))}</a></p>` };
}
export async function sendWaitingEmail(n: WaitingNotice, env: Record<string, string | undefined> = process.env, send: typeof fetch = fetch): Promise<boolean> {
  const key = env.RESEND_API_KEY, from = env.EMAIL_FROM, base = env.APP_BASE_URL; if (!key || !from || !base || !n.to.length) return false;
  try {
    const mail = waitingEmail(n, base), results = await Promise.all(n.to.map(to => send(resendEmailsUrl(env), { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], ...mail }), signal: AbortSignal.timeout(10_000) })));
    return results.every(r => r.ok);
  } catch { return false; }
}
