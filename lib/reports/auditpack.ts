// Chunk 8C-1: the audit and compliance pack, built in the vault worker. A ZIP holding the hash-chained audit log, its
// verification result, approvals, exports and role changes as language-neutral CSV (codes and IDs only, formula-safe),
// a machine-readable verification.json, and a cover PDF in the user's language. Row notes, cost and prices are never
// read; audit details are the code-and-ID payloads the vault records.
import JSZip from "jszip";
import Papa from "papaparse";
import type { Engine } from "../vault/engine";
import { verifyAudit, GENESIS } from "../vault/audit";
import { Doc, type Brand } from "../pdf/document";
import { documentBrand } from "../quotes/documents";
import { date, dateTime, integer, translate, type Locale, type MessageKey, type Params } from "../i18n/core";

const rows = async (e: Engine, sql: string) => (await e.conn.query(sql)).toArray().map(r => ({ ...r }) as Record<string, unknown>);
const S = (v: unknown) => v === null || v === undefined ? "" : String(v);
const csv = (fields: string[], data: unknown[][]) => Papa.unparse({ fields, data: data.map(r => r.map(S)) }, { newline: "\n", escapeFormulae: true }) + "\n";
export const PACK_FORMAT = "rebatehq-audit-pack/1";
export const HASH_RULE = "SHA-256 (hex) of the JSON array [sequence, id, occurred_at, action, details, previous_hash]; previous_hash of entry 1 is 64 zeros; each entry's previous_hash is the hash of the entry before it.";

export async function auditPack(e: Engine, locale: Locale, at = new Date().toISOString()) {
  const check = await verifyAudit(e), meta = (await rows(e, "SELECT schema_version::VARCHAR AS v, audit_count::VARCHAR AS n, audit_tip AS tip FROM vault_meta WHERE id=1"))[0];
  const log: unknown[][] = [];
  for (let after = BigInt(0); ;) {
    const batch = await rows(e, `SELECT sequence::VARCHAR AS sequence,id,occurred_at,action,details,previous_hash,hash FROM audit_log WHERE audit_log.sequence>${after} ORDER BY audit_log.sequence LIMIT 5000`);
    if (!batch.length) break;
    for (const r of batch) { after = BigInt(String(r.sequence)); log.push([r.sequence, r.id, r.occurred_at, r.action, r.details, r.previous_hash, r.hash]); }
  }
  const approvals = [
    ...(await rows(e, `SELECT 'price_change' AS kind, v.id, v.snapshot_id AS reference, coalesce(r.approved_by, v.created_by) AS decided_by, v.created_at AS decided_at, 'approved' AS decision,
 v.diff_summary FROM price_versions v LEFT JOIN rule_runs r ON r.id=v.snapshot_id ORDER BY v.created_at, v.id`)).map(r => {
      // DuckDB-Wasm has no JSON extension (and the vault never downloads one): the summary is parsed here.
      let n = ""; try { n = S((JSON.parse(S(r.diff_summary)) as { rows?: unknown }).rows); } catch { n = ""; } return { ...r, rows: n } as Record<string, unknown>;
    }),
    ...(await rows(e, `SELECT 'quote_exception' AS kind, id, number AS reference, decided_by, decided_at, status AS decision, NULL AS rows FROM quotes WHERE decided_at IS NOT NULL ORDER BY decided_at, id`)),
  ].map(r => [r.kind, r.id, r.reference, r.decided_by, r.decided_at, r.decision, r.rows]);
  const exportEvents = log.filter(r => /export|pdf/.test(String(r[3])) || String(r[3]) === "pricing.exported");
  const receipts = (await rows(e, "SELECT id, run_id, profile, created_at, content_hash FROM price_export_receipts ORDER BY created_at, id")).map(r => [r.id, r.run_id, r.profile, r.created_at, r.content_hash]);
  const roleEvents = log.filter(r => String(r[3]).startsWith("roles.") || String(r[3]) === "pricing.owner_set");
  const current = (await rows(e, "SELECT user_id, role, assigned_by, assigned_at FROM role_assignments ORDER BY user_id")).map(r => [r.user_id, r.role, r.assigned_by, r.assigned_at]);
  const first = log.length ? S(log[0][2]) : null, last = log.length ? S(log[log.length - 1][2]) : null;
  const verification = { format: PACK_FORMAT, generated_at: at, schema_version: Number(meta.v), entries: check.entries, expected_entries: S(meta.n), chain_valid: check.valid, tip_hash: S(meta.tip), genesis_hash: GENESIS,
    first_entry_at: first, last_entry_at: last, hash_rule: HASH_RULE, counts: { approvals: approvals.length, export_events: exportEvents.length, export_receipts: receipts.length, role_events: roleEvents.length, current_roles: current.length },
    files: ["cover.pdf", "audit-log.csv", "approvals.csv", "exports.csv", "export-receipts.csv", "role-changes.csv", "current-roles.csv", "verification.json"] };
  const zip = new JSZip(), auditFields = ["sequence", "id", "occurred_at", "action", "details", "previous_hash", "hash"];
  zip.file("audit-log.csv", csv(auditFields, log));
  zip.file("approvals.csv", csv(["kind", "id", "reference", "decided_by", "decided_at", "decision", "rows"], approvals));
  zip.file("exports.csv", csv(auditFields, exportEvents));
  zip.file("export-receipts.csv", csv(["id", "run_id", "profile", "created_at", "content_hash"], receipts));
  zip.file("role-changes.csv", csv(auditFields, roleEvents));
  zip.file("current-roles.csv", csv(["user_id", "role", "assigned_by", "assigned_at"], current));
  zip.file("verification.json", JSON.stringify(verification, null, 2) + "\n");
  zip.file("cover.pdf", cover(verification, locale, await documentBrand(e)));
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { name: `rebatehq-audit-pack-${at.slice(0, 10)}.zip`, bytes, verification };
}

type Verification = { generated_at: string; schema_version: number; entries: string; chain_valid: boolean; tip_hash: string; first_entry_at: string | null; last_entry_at: string | null; counts: Record<string, number> };
/**
 * The cover page (30 Nov 2026 document format): the company's name in the header and the RebateHQ mark in the footer,
 * the verification result in a coloured panel, the facts an auditor checks, the files in the pack, and how to check
 * the chain independently, with what it does and does not prove.
 */
function cover(v: Verification, locale: Locale, brand: Brand | null) {
  const tr = (k: MessageKey, p?: Params) => translate(locale, k, p), n = (x: number | string) => integer(locale, x), title = tr("auditpack.title");
  const doc = new Doc({ title, kind: "internal", brand, date: date(locale, v.generated_at.slice(0, 10)),
    labels: { page: (pg, of) => tr("report.page", { page: n(pg), pages: n(of) }), footer: tr("auditpack.footer"), contents: tr("report.contents") } });
  const { pdf, L, W } = doc;
  doc.start([tr("auditpack.generated", { at: dateTime(locale, v.generated_at, true) + " UTC" })]);
  doc.callout(tr(v.chain_valid ? "auditpack.valid" : "auditpack.invalid", { entries: n(v.entries) }), { tone: v.chain_valid ? "brand" : "loss", size: 11, bold: true });
  const top = doc.y + 6;
  const h = doc.details(L, top, W, [[tr("auditpack.col.entries"), n(v.entries)], [tr("auditpack.col.first"), v.first_entry_at ? dateTime(locale, v.first_entry_at, true) : "-"],
    [tr("auditpack.col.last"), v.last_entry_at ? dateTime(locale, v.last_entry_at, true) : "-"], [tr("auditpack.col.schema"), n(v.schema_version)]], { labelW: 150 });
  doc.y = top - h - 22;
  doc.para(tr("auditpack.tip"), { size: 8.5, after: 2 });
  pdf.rect(L, doc.y - 5, W, 16, [0.957, 0.965, 0.969]); pdf.text(L + 8, doc.y, v.tip_hash, 7.6, true, [0.11, 0.13, 0.16]); doc.y -= 24;
  doc.heading(tr("auditpack.contents"), 90);
  for (const [key, count] of [["auditpack.approvals", v.counts.approvals], ["auditpack.exportEvents", v.counts.export_events], ["auditpack.receipts", v.counts.export_receipts], ["auditpack.roleEvents", v.counts.role_events], ["auditpack.currentRoles", v.counts.current_roles]] as const)
    doc.para("•  " + tr(key, { count: n(count) }), { size: 9.5, after: 2 });
  doc.space(4).heading(tr("auditpack.howTo"), 80);
  doc.para(tr("auditpack.howToBody"), { size: 9 });
  doc.para(tr("auditpack.limits"), { size: 9 });
  doc.para(tr("auditpack.neutral"), { size: 8, color: [0.42, 0.45, 0.49] });
  return doc.finish({ subject: title });
}