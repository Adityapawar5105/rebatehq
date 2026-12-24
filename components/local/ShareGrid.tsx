"use client";
// Team sharing S3a (SHARING_DESIGN.md section 3; blueprint section 22, item 38): who receives which data. The Owner ticks
// packs per role, adds extras for one person, previews a person's view and sees what changes before saving; the
// worker signs and sends what was saved within seconds (PR 1.2). The worker checks every rule again (cost locks, Owner-only edits).
import { useEffect, useMemo, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { Grid } from "@/lib/relay/protocol";
import { ALL_PACKS, RECOMMENDED, VAULT_ROLES, packsFor, publisherRole, type AnyPack, type RoleId } from "@/lib/sharing/catalog";
import { ROLE_LABEL } from "@/lib/roles/access";
import { BUILT_PACKS, packLocked } from "@/lib/roles/matrix";
import { Button, Field, Notice } from "@/components/ui/ui";
import { msg, say, t, type MessageKey } from "@/lib/i18n";
import { WaitingNotice } from "./WaitingNotice";
import { diffGrid, ontoNewest } from "@/lib/relay/grid-changes";
import { useLiveReload } from "./useLiveReload";
import { shownName, type TeamMember } from "@/lib/team";
import styles from "./vault.module.css";

const PACK_NAME: Record<AnyPack, MessageKey> = { items: "share.pack.items", customers: "share.pack.customers", book: "share.pack.book", contracts: "share.pack.contracts", guards: "share.pack.guards", cost: "share.pack.cost", cost_floors: "share.pack.cost_floors", supplier: "share.pack.supplier", rules: "share.pack.rules", competitors: "share.pack.competitors", documents: "share.pack.documents", results: "share.pack.results" };
/** Packs this release can send; the rest are shown but cannot be changed yet. */
const BUILT = BUILT_PACKS, locked = packLocked;
const fixed = (role: RoleId) => publisherRole(role, false);
const order = (packs: AnyPack[]) => ALL_PACKS.filter(p => packs.includes(p));
type State = Results["shareGrid"];

export function ShareGrid({ client, busy, operation, version, refresh, names }: { names?: ReadonlyMap<string, TeamMember>; client: VaultClient; busy: boolean; operation: (f: () => Promise<void>) => Promise<void>; version: string; refresh: () => Promise<void> }) {
  const [state, setState] = useState<State | null>(null), [grid, setGrid] = useState<Grid | null>(null), [note, setNote] = useState(""), [who, setWho] = useState("");
  // The table shows a draft that an earlier version left. It can hold role changes as well, so all of it is saved.
  const [draft, setDraft] = useState(false);
  useEffect(() => { let on = true; void client.call("shareGrid", {}).then(s => { if (!on) return; setState(s); setGrid(s.grid); }).catch(() => { if (on) setNote(msg("share.loadFailed")); }); return () => { on = false; }; }, [client]);
  // PR 5.1b: the people stand on the same page, so a role given there shows here too. What was ticked and not saved yet stays.
  const newest = (s: State) => { setGrid(g => g && state?.grid && s.grid ? ontoNewest(state.grid, g, s.grid, draft) : s.grid); setState(s); };
  useLiveReload(version, busy, () => void client.call("shareGrid", {}).then(newest).catch(() => undefined));
  // While a saved change is on its way, look again until it has gone out (or say why it has not). Edits on screen are kept.
  useEffect(() => { if (!state?.waiting) return; let on = true; const id = setTimeout(() => void client.call("shareGrid", {}).then(s => { if (on) { newest(s); setNote(""); } }).catch(() => undefined), 3000); return () => { on = false; clearTimeout(id); }; }, [state, client, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const ticks = useMemo(() => Object.fromEntries(grid?.ticks ?? []) as Record<RoleId, AnyPack[]>, [grid]);
  if (!state) return null;
  if (!grid) return <p data-testid="share-grid">{t("share.grid.notJoined")}</p>;
  const edit = state.canSign && !busy, name = (u: string) => { const stored = state.people.find(p => p.userId === u)?.name, m = names?.get(u); if (!m) return stored ?? u;
    // People give their own names, and this table hands out access, so the address the server knows them by stands beside it.
    const shown = shownName(stored, m); return shown.toLowerCase() === m.email.toLowerCase() ? m.email : `${shown} (${m.email})`; };
  const setTicks = (next: Record<RoleId, AnyPack[]>) => setGrid({ ...grid, ticks: VAULT_ROLES.map(r => [r, order(fixed(r) ? [...ALL_PACKS] : next[r].filter(p => !locked(r, p)))]) as Grid["ticks"] });
  const toggle = (role: RoleId, pack: AnyPack, on: boolean) => setTicks({ ...ticks, [role]: on ? [...ticks[role], pack] : ticks[role].filter(p => p !== pack) });
  const preset = (kind: "recommended" | "open" | "strict") => setTicks(Object.fromEntries(VAULT_ROLES.map(r => [r, kind === "recommended" ? [...RECOMMENDED[r]] : kind === "open" ? [...ALL_PACKS] : ["items", "book"]])) as Record<RoleId, AnyPack[]>);
  const extra = (userId: string, pack: AnyPack, on: boolean) => setGrid({ ...grid, people: grid.people.map(p => p.userId !== userId ? p : { ...p, extras: order(on ? [...p.extras, pack] : p.extras.filter(x => x !== pack)) }) });
  const gets = (g: Grid, userId: string) => { const p = g.people.find(x => x.userId === userId); return p ? packsFor(p.role, g.namedOwner === userId, Object.fromEntries(g.ticks), p.extras) : []; };
  const list = (packs: AnyPack[]) => packs.length ? packs.map(p => t(PACK_NAME[p])).join(", ") : t("share.grid.none");
  const now = state.grid, changes = now ? grid.people.flatMap(p => {
    const before = gets(now, p.userId), after = gets(grid, p.userId), gain = after.filter(x => !before.includes(x)), lose = before.filter(x => !after.includes(x));
    return [...(gain.length ? [t("share.grid.gains", { name: name(p.userId), packs: list(gain) })] : []), ...(lose.length ? [t("share.grid.loses", { name: name(p.userId), packs: list(lose) })] : [])];
  }) : [];
  // A draft may change more than the table shows. Everything else it would change is written out before anyone saves it.
  if (now && draft) for (const e of diffGrid(now, grid)) {
    if (e.kind === "role") changes.push(t("share.grid.toRole", { name: name(e.userId), role: say(ROLE_LABEL[e.role]) }));
    else if (e.kind === "named") changes.push(t("share.grid.toNamed", { name: name(e.userId) }));
    else if (e.kind === "code") changes.push(t(e.required ? "share.grid.codeOn" : "share.grid.codeOff"));
    else if (e.kind === "idle") changes.push(t("share.grid.toIdle", { minutes: e.minutes }));
  }
  const preview = grid.people.find(p => p.userId === who);
  return <div data-testid="share-grid">
    <p>{t("share.grid.body")}</p>
    <p role="status">{say(note)}</p>
    {!state.canSign && <Notice tone="info">{t("share.grid.readOnly")}</Notice>}
    <WaitingNotice waiting={state.waiting}/>
    {state.oldDraft && state.canSign && <Notice tone="warn" data-testid="share-grid-old-draft" actions={<><Button size="sm" variant="primary" disabled={!edit} onClick={() => { setGrid(ontoNewest(state.signed!, state.oldDraft!, now!, true)); setDraft(true); }}>{t("share.grid.showOldDraft")}</Button>
      <Button size="sm" disabled={!edit} onClick={() => void operation(async () => { const s = await client.call("shareGridDiscard", {}); setState(s); setGrid(s.grid); setDraft(false); })}>{t("share.grid.discard")}</Button></>}>{t("share.grid.oldDraft")}</Notice>}
    {state.canSign && <p><span className={styles.muted}>{t("share.grid.presets")}: </span>
      <Button size="sm" disabled={!edit} onClick={() => preset("recommended")}>{t("share.grid.recommended")}</Button>{" "}
      <Button size="sm" disabled={!edit} onClick={() => preset("open")}>{t("share.grid.open")}</Button>{" "}
      <Button size="sm" disabled={!edit} onClick={() => preset("strict")}>{t("share.grid.strict")}</Button>{" "}
      <Button size="sm" disabled={!edit || !now} onClick={() => { setGrid(now); setDraft(false); }}>{t("share.grid.reset")}</Button></p>}
    <div className={styles.tableWrap}><table className={styles.table} data-testid="share-grid-table">
      <thead><tr><th scope="col">{t("share.grid.pack")}</th>{VAULT_ROLES.map(r => <th key={r} scope="col">{say(ROLE_LABEL[r])}</th>)}</tr></thead>
      <tbody>{ALL_PACKS.map(p => <tr key={p}><th scope="row">{t(PACK_NAME[p])}{BUILT.includes(p) ? "" : " " + t("share.grid.later")}</th>
        {VAULT_ROLES.map(r => <td key={r}>{locked(r, p) ? <span title={t("share.grid.locked")} aria-label={t("share.grid.locked")} data-testid={`share-grid-lock-${r}-${p}`}>🔒</span> :
          <input type="checkbox" aria-label={t("share.grid.cell", { pack: t(PACK_NAME[p]), role: say(ROLE_LABEL[r]) })} data-testid={`share-grid-${r}-${p}`}
            checked={fixed(r) || ticks[r]?.includes(p)} disabled={!edit || fixed(r) || !BUILT.includes(p)} onChange={e => toggle(r, p, e.target.checked)}/>}</td>)}</tr>)}</tbody>
    </table></div>
    <p className={styles.muted}>{t("share.grid.lockNote")}</p>
    <details><summary>{t("share.grid.extras")}</summary>{grid.people.filter(p => !fixed(p.role)).map(p => <fieldset key={p.userId}><legend>{name(p.userId)} · {say(ROLE_LABEL[p.role])}</legend>
      {BUILT.filter(x => !locked(p.role, x)).map(x => <label key={x} className={styles.row}><input type="checkbox" disabled={!edit} checked={p.extras.includes(x)} onChange={e => extra(p.userId, x, e.target.checked)}/>{t(PACK_NAME[x])}</label>)}</fieldset>)}</details>
    <Field label={t("share.grid.preview")}><select value={who} onChange={e => setWho(e.target.value)} data-testid="share-grid-preview"><option value="">—</option>{grid.people.map(p => <option key={p.userId} value={p.userId}>{name(p.userId)}</option>)}</select></Field>
    {preview && <p data-testid="share-grid-preview-result">{t("share.grid.previewGets", { name: name(preview.userId), packs: list(gets(grid, preview.userId)) })}</p>}
    <h3>{t("share.grid.changes")}</h3>
    <ul className={styles.guardList} data-testid="share-grid-changes">{changes.length ? changes.map((c, i) => <li key={i}>{c}</li>) : <li>{t("share.grid.noChanges")}</li>}</ul>
    {/* PR 1.4: edits go to the team by themselves, so there is nothing to press. */}
    {state.canPublish && <p className={styles.muted} data-testid="share-sends-itself">{t("share.grid.sendsNote")}</p>}
    {state.canSign && <p><Button variant="primary" disabled={!edit} data-testid="share-grid-save" onClick={() => void operation(async () => { const fresh = await client.call("shareGrid", {}), s = await client.call("shareGridSave", { grid: state.grid && fresh.grid ? ontoNewest(state.grid, grid, fresh.grid, draft) : grid }); setState(s); setGrid(s.grid); setDraft(false); setNote(msg("share.grid.sent")); await refresh(); })}>{t("share.grid.save")}</Button></p>}
  </div>;
}
