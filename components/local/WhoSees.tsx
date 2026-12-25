"use client";
// Settings › Team and sharing: who sees what, in plain words (sharing programme PR 5.2, 24 Dec 2026). The same table can be saved as a PDF; the
// worker builds that from the settings it holds itself. The cells come from lib/roles/who-sees.ts.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { VAULT_ROLES, type AnyPack } from "@/lib/sharing/catalog";
import { ROLE_LABEL } from "@/lib/roles/access";
import { whoSees, type SeesCell, type SeesRow } from "@/lib/roles/who-sees";
import { Button, Card } from "@/components/ui/ui";
import { getLocale, say, t, type MessageKey } from "@/lib/i18n";
import { shownName, type TeamMember } from "@/lib/team";
import { download } from "./PricingView";
import { useLiveReload } from "./useLiveReload";
import styles from "./vault.module.css";

const ROW: Record<SeesRow, MessageKey> = { prices: "sees.row.prices", customers: "sees.row.customers", cost: "sees.row.cost", supplier: "sees.row.supplier", results: "sees.row.results", documents: "sees.row.documents", quotes: "sees.row.quotes", reports: "sees.row.reports" };
const CELL: Record<SeesCell["state"], MessageKey> = { yes: "sees.yes", read: "sees.read", off: "sees.off", never: "sees.never", later: "sees.later" };
const LEGEND: Record<SeesCell["state"], MessageKey> = { yes: "sees.yesNote", read: "sees.readNote", off: "sees.offNote", never: "sees.neverNote", later: "sees.laterNote" };
const SIGN: Record<SeesCell["state"], string> = { yes: "✓", read: "✓", off: "–", never: "🔒", later: "–" };
const list = (packs: readonly AnyPack[]) => packs.map(p => t(`share.pack.${p}` as MessageKey)).join(", ");

export function WhoSees({ client, busy, operation, version, names }: { client: VaultClient; busy: boolean; operation: (f: () => Promise<void>) => Promise<void>; version: string; names: ReadonlyMap<string, TeamMember> }) {
  const [state, setState] = useState<Results["shareGrid"] | null>(null);
  const load = () => void client.call("shareGrid", {}).then(setState).catch(() => undefined);
  useEffect(load, [client]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveReload(version, busy, load);
  // The table shows what is in force. While a change is on its way it looks again, so that it follows within seconds.
  useEffect(() => { if (!state?.waiting) return; const id = setTimeout(load, 3000); return () => clearTimeout(id); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!state) return null;
  const sees = whoSees(state.signed), name = (u: string) => { const stored = state.people.find(p => p.userId === u)?.name, m = names.get(u); if (!m) return stored ?? u;
    const shown = shownName(stored, m); return shown.toLowerCase() === m.email.toLowerCase() ? m.email : `${shown} (${m.email})`; };
  return <Card headingId="who-sees-heading" title={t("sees.heading")} description={t(sees.own ? "sees.own" : "sees.standard")} data-testid="who-sees"
    actions={<Button size="sm" icon="download" disabled={busy} data-testid="who-sees-pdf" onClick={() => void operation(async () => { const f = await client.call("whoSeesPdf", { locale: getLocale(), names: Object.fromEntries(sees.people.map(p => [p.userId, name(p.userId)])) }); download(f.name, f.blob); })}>{t("sees.pdf")}</Button>}>
    <div className={styles.tableWrap}><table className={`${styles.table} ${styles.sees}`} data-testid="who-sees-table" data-own={sees.own ? "yes" : "no"}>
      <thead><tr><th scope="col">{t("sees.data")}</th>{VAULT_ROLES.map(r => <th key={r} scope="col">{say(ROLE_LABEL[r])}</th>)}</tr></thead>
      <tbody>{sees.rows.map(row => <tr key={row.id}><th scope="row">{t(ROW[row.id])}{row.packs.length > 1 && <><br/><small className={styles.muted}>{list(row.packs)}</small></>}</th>
        {VAULT_ROLES.map(r => { const c = row.cells[r]; return <td key={r} data-testid={`who-sees-${row.id}-${r}`} data-state={c.state}><span aria-hidden="true">{SIGN[c.state]} </span>{t(CELL[c.state])}
          {c.without.length > 0 && <><br/><small className={styles.muted}>{t("sees.without", { packs: list(c.without) })}</small></>}</td>; })}</tr>)}</tbody>
    </table></div>
    {sees.people.length > 0 && <ul className={styles.guardList} data-testid="who-sees-people">{sees.people.map(p => <li key={p.userId}>{p.named ? t("sees.named", { name: name(p.userId) }) : t("sees.more", { name: name(p.userId), packs: list(p.more) })}</li>)}</ul>}
    <details><summary>{t("sees.legend")}</summary><dl>{(Object.keys(CELL) as SeesCell["state"][]).map(k => <div key={k}><dt><strong>{t(CELL[k])}</strong></dt><dd>{t(LEGEND[k])}</dd></div>)}</dl><p className={styles.muted}>{t("sees.note")}</p></details>
  </Card>;
}
