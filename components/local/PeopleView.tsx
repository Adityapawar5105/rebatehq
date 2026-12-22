"use client";
// Settings › Team and roles › People (25 Nov 2026): one list of everyone on the team. It joins three sources, each kept
// where it belongs:
//   • RebateHQ roles, kept in this encrypted vault and enforced by the worker (roleList, roleSet, roleRemove);
//   • the workspace's members and open invitations (sign-in email, workspace access, status), read by the server page and
//     passed in as props, so this page makes no new request (null in the lab, where there is no server);
//   • what each person receives under the sharing grid (roleList.sharing).
// Invitations and suspension stay on the account Users page, which this page links to. A role change is one confirm (PR 1.2):
// the vault keeps it first, then this page changes the workspace access and role label on the server (PATCH /api/users/:id,
// its only request), and the worker signs and sends the new access seconds later. Until that is done, the page says so.
import { useEffect, useMemo, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { RoleList } from "@/lib/vault/protocol";
import { ROLES, type RoleId } from "@/lib/roles/access";
import { roleConflict, type TeamDirectory, type WorkspaceRole } from "@/lib/team";
import { accessFor, isInviteRole, readInviteRoles, type InviteRole } from "@/lib/invite-roles";
import { COST_PACKS } from "@/lib/sharing/catalog";
import { fmt, msg, say, t, type MessageKey } from "@/lib/i18n";
import { Badge, Button, ButtonLink, Dialog, Field, Notice, Toast } from "@/components/ui/ui";
import { Icon } from "@/components/ui/Icon";
import { DataGrid } from "@/components/ui/DataGrid";
import { WaitingNotice } from "./WaitingNotice";
import p from "./people.module.css";

type Status = "active" | "suspended" | "invited" | "local";
type Row = {
  key: string; userId: string | null; name: string; email: string; role: RoleId | null; assigned: boolean; you: boolean;
  workspace: WorkspaceRole | null; status: Status; joined: string; receives: string[] | null; expires?: string;
  /** The role chosen when this person was invited (remembered in this browser); only a suggestion until it is assigned. */
  suggested?: boolean;
  /** The role label the server keeps for them (PR 1.2). */
  hint: InviteRole | null;
};
const WORKSPACE: Record<WorkspaceRole, MessageKey> = { owner: "users.owner", manager: "users.manager", analyst: "users.analyst", rep: "users.rep" };
const STATUS: Record<Status, MessageKey> = { active: "people.status.active", suspended: "people.status.removed", invited: "people.status.invited", local: "people.status.local" };
const TONE: Record<Status, "ok" | "bad" | "warn" | "info"> = { active: "ok", suspended: "bad", invited: "warn", local: "info" };
const AVATAR = ["a", "b", "c", "d", "e"];
const roleLabel = (r: RoleId) => say(ROLES.find(x => x.id === r)!.label);
const initials = (name: string) => (name.trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?");
const hue = (key: string) => AVATAR[[...key].reduce((a, c) => (a + c.charCodeAt(0)) % 997, 0) % AVATAR.length];

function rowsOf(list: RoleList, team: TeamDirectory | null, invited: Record<string, InviteRole> = {}): Row[] {
  const vault = new Map(list.people.map(x => [x.userId, x])), receives = list.sharing.receives, seen = new Set<string>(), out: Row[] = [];
  for (const m of team?.members ?? []) {
    const v = vault.get(m.userId); seen.add(m.userId);
    const hint = v ? undefined : m.hint ?? invited[m.email.toLowerCase()];
    out.push({ key: m.userId, userId: m.userId, name: v?.name || m.displayName || m.email.split("@")[0] || m.email, email: m.email, hint: m.hint, role: v?.role ?? hint ?? "sales_rep", assigned: !!v, suggested: !!hint, you: v?.you ?? false,
      workspace: m.status === "active" ? m.role : null, status: m.status === "active" ? "active" : "suspended", joined: m.joinedAt, receives: receives?.[m.userId] ?? null });
  }
  for (const v of list.people) if (!seen.has(v.userId))
    out.push({ key: v.userId, userId: v.userId, name: v.name, email: "", hint: null, role: v.role, assigned: true, you: v.you, workspace: null, status: "local", joined: v.assignedAt, receives: receives?.[v.userId] ?? null });
  for (const i of team?.invites ?? [])
    out.push({ key: "invite:" + i.email, userId: null, name: i.email, email: i.email, hint: i.hint, role: i.hint, assigned: false, suggested: !!i.hint, you: false, workspace: i.role, status: "invited", joined: i.sentAt, receives: null, expires: i.expiresAt });
  return out;
}

export function PeopleView({ client, tenantId, busy, list, team, onList, refresh, operation }: {
  client: VaultClient; tenantId?: string; busy: boolean; list: RoleList; team: TeamDirectory | null; onList: (l: RoleList) => void;
  refresh: () => Promise<void>; operation: (f: () => Promise<void>) => Promise<void>;
}) {
  const [search, setSearch] = useState(""), [roleFilter, setRoleFilter] = useState(""), [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState<Row | null>(null), [form, setForm] = useState<{ name: string; role: RoleId }>({ name: "", role: "sales_rep" });
  const [toast, setToast] = useState<{ title: string; body?: string; undo?: () => Promise<RoleList> } | null>(null), [error, setError] = useState("");
  const [byId, setById] = useState({ userId: "", name: "", role: "sales_rep" as RoleId });
  const [invited, setInvited] = useState<Record<string, InviteRole>>({});
  useEffect(() => { if (tenantId) setInvited(readInviteRoles(window.localStorage, tenantId)); }, [tenantId, team]);
  // Workspace access this page changed since the server page was read, so the list shows it without loading the page again.
  const [changed, setChanged] = useState<Record<string, { role: WorkspaceRole; hint: InviteRole | null }>>({});
  const now = useMemo(() => team && { ...team, members: team.members.map(m => changed[m.userId] ? { ...m, ...changed[m.userId] } : m) }, [team, changed]);
  const all = useMemo(() => rowsOf(list, now, invited), [list, now, invited]), sharing = list.sharing, waiting = sharing.waiting;
  // While a confirmed change is on its way, look again until it has gone out (or say why it has not).
  useEffect(() => { if (!waiting) return; let on = true; const id = setTimeout(() => void client.call("roleList", {}).then(l => { if (on) onList(l); }).catch(() => undefined), 3000); return () => { on = false; clearTimeout(id); }; }, [waiting, client, onList]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), 8000); return () => clearTimeout(id); }, [toast]);
  // With sharing on, the signed grid decides roles: an Owner's change goes out by itself, and anyone else's local edit would be
  // overwritten by the next signed grid, so it is not offered.
  const locked = sharing.joined && !sharing.canSign, sends = sharing.joined && sharing.canSign, setsAccess = !!team?.canInvite;
  const q = search.trim().toLowerCase();
  const rows = all.filter(r => (!q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q))
    && (!roleFilter || r.role === roleFilter) && (!statusFilter || r.status === statusFilter));
  const statuses = [...new Set(all.map(r => r.status))];
  const conflict = editing && !setsAccess ? roleConflict(form.role, false, editing.workspace) : null;
  const access = editing?.workspace && setsAccess && accessFor(form.role) !== editing.workspace ? accessFor(form.role) : null;
  const name = (userId: string) => all.find(r => r.userId === userId)?.name ?? userId;

  const act = (work: () => Promise<RoleList>, done: (l: RoleList) => { title: string; body?: string; undo?: () => Promise<RoleList> }) => void operation(async () => {
    setError("");
    try { const l = await work(); onList(l); setToast(done(l)); await refresh(); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : msg("roles.couldNotLoadRoles")); }
  });
  /** Puts the vault role back as it was in the row. */
  const putBack = (row: Row) => row.assigned && row.role ? client.call("roleSet", { userId: row.userId!, name: row.name, role: row.role }) : client.call("roleRemove", { userId: row.userId! });
  /** The workspace access and role label on the server. Sent on every role change, even when the access stays the same: a label
   *  left from an earlier role could give that role back later. */
  const setAccess = async (row: Row, role: WorkspaceRole, label: InviteRole | null) => {
    if (!setsAccess || !row.workspace) return;
    let reply: { error?: string } = {}, ok = false;
    try { const r = await fetch(`/api/users/${row.userId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ role, ...(label ? { rebatehqRole: label } : {}) }) }); ok = r.ok; reply = await r.json().catch(() => ({})) as typeof reply; } catch { /* said below */ }
    if (!ok) throw new Error(reply.error || msg("people.accessFailed"));
    setChanged(c => ({ ...c, [row.userId!]: { role, hint: label } }));
  };
  // The vault first: it keeps the change even if this page closes now. If the server refuses the access, the vault goes back.
  const change = async (row: Row, vault: () => Promise<RoleList>, role: RoleId) => {
    const l = await vault();
    try { await setAccess(row, accessFor(role), isInviteRole(role) ? role : null); } catch (e) { onList(await putBack(row)); throw e; }
    return l;
  };
  const undoOf = (row: Row) => async () => { const l = await putBack(row); await setAccess(row, row.workspace!, row.hint && accessFor(row.hint) === row.workspace ? row.hint : null); return l; };
  const give = (row: Row, name: string, role: RoleId) => act(() => change(row, () => client.call("roleSet", { userId: row.userId!, name, role }), role), () => ({
    title: msg("people.toast.saved", { name, role: roleLabel(role) }), body: sends ? msg("people.toast.sending") : undefined, undo: undoOf(row) }));
  const save = () => { const row = editing!; setEditing(null); give(row, form.name.trim() || row.name, form.role); };
  const remove = (row: Row) => act(() => change(row, () => client.call("roleRemove", { userId: row.userId! }), "sales_rep"),
    () => ({ title: msg("people.toast.removed", { name: row.name }), body: msg("people.toast.removedBody"), undo: undoOf(row) }));
  const undo = () => { const u = toast?.undo; if (!u) return; setToast(null); act(u, () => ({ title: msg("people.undone") })); };
  const open = (row: Row) => { setError(""); setForm({ name: row.name, role: row.role ?? "sales_rep" }); setEditing(row); };

  return <section className={p.people} aria-labelledby="people-heading" data-testid="people">
    <header className={p.head}>
      <div>
        <h3 id="people-heading" className={p.title}>{t("people.title")} <span className={p.count} data-testid="people-count">{fmt.int(String(all.length))}</span></h3>
        <p className={p.intro}>{t("people.intro")}</p>
      </div>
      {team && <div className={p.headActions}>
        <ButtonLink href="/account/users" icon="users" size="sm">{t("people.manageAccess")}</ButtonLink>
        {team.canInvite && <ButtonLink href="/account/users#invite" icon="plus" size="sm" variant="primary">{t("people.invite")}</ButtonLink>}
      </div>}
    </header>
    {locked && <Notice tone="info" data-testid="people-follows-grid">{t("people.followsGrid")}</Notice>}
    {/* PR 1.2: a confirmed change is only in force once it has gone out. Until then the page says so, with the reason. */}
    <WaitingNotice waiting={waiting}/>
    {sharing.oldDraft && <Notice tone="warn" data-testid="people-old-draft" actions={<ButtonLink href="#settings-grid" size="sm">{t("people.reviewOldDraft")}</ButtonLink>}>{t("people.oldDraft")}</Notice>}
    {sharing.defaulted.map(u => { const row = all.find(r => r.userId === u); const hint = row?.hint && row.hint !== "sales_rep" ? row.hint : null;
      // The label comes from the server, so a role with cost waits for this click (lib/relay/grid-changes.ts nextGrid).
      return <Notice key={u} tone="warn" data-testid="people-defaulted" actions={row && <>{hint && <Button size="sm" variant="primary" disabled={busy} data-testid="people-confirm-role" onClick={() => give(row, row.name, hint)}>{t("people.confirmRole", { role: roleLabel(hint) })}</Button>}
        <Button size="sm" disabled={busy} onClick={() => open(row)}>{t("people.changeRole")}</Button></>}>{hint ? t("people.confirmInvited", { name: name(u), role: roleLabel(hint) }) : t("people.defaulted", { name: name(u) })}</Notice>; })}
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
    <div className={p.toolbar} role="search">
      <label className={p.search}><Icon name="search" size={16}/><span className={p.sr}>{t("people.search")}</span>
        <input type="search" value={search} placeholder={t("people.searchPlaceholder")} onChange={e => setSearch(e.target.value)} data-testid="people-search"/></label>
      <label className={p.chip}><Icon name="shield" size={14}/><span className={p.sr}>{t("people.filterRole")}</span>
        <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)} data-testid="people-role-filter"><option value="">{t("people.allRoles")}</option>{ROLES.map(r => <option key={r.id} value={r.id}>{say(r.label)}</option>)}</select></label>
      {statuses.length > 1 && <label className={p.chip}><Icon name="circle" size={14}/><span className={p.sr}>{t("people.filterStatus")}</span>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} data-testid="people-status-filter"><option value="">{t("people.allStatuses")}</option>{statuses.map(s => <option key={s} value={s}>{t(STATUS[s])}</option>)}</select></label>}
      {(q || roleFilter || statusFilter) && <Button size="sm" variant="ghost" onClick={() => { setSearch(""); setRoleFilter(""); setStatusFilter(""); }}>{t("people.clear")}</Button>}
    </div>
    <DataGrid label={t("roles.peopleAndRoles")} testId="roles-people" rows={rows} rowKey={r => r.key} className={p.grid} selectable={false}
      rowProps={r => ({ "data-person": r.userId ?? r.email })} columns={[
      { id: "person", name: t("people.col.person"), value: r => r.name, cell: r => <span className={p.person}>
        <span className={p.avatar} data-hue={hue(r.key)} aria-hidden="true">{initials(r.name)}</span>
        <span className={p.who}><span className={p.name} translate="no">{r.name}{r.you && <span className={p.you} translate="yes">{t("people.you")}</span>}</span>
          {r.email && r.email !== r.name && <span className={p.email} translate="no">{r.email}</span>}</span></span> },
      { id: "role", name: t("people.col.role"), value: r => r.role, label: v => roleLabel(v as RoleId), cell: r => r.role === null ? <span className={p.muted}>{t("people.noRoleYet")}</span>
        : <span className={p.role}>{roleLabel(r.role)}{(!r.assigned || r.status === "invited") && <span className={p.muted}>{t(r.suggested ? "people.fromInvite" : "people.byDefault")}</span>}</span> },
      ...(team ? [{ id: "workspace", name: t("people.col.workspace"), value: (r: Row) => r.workspace, label: (v: string) => t(WORKSPACE[v as WorkspaceRole]),
        cell: (r: Row) => r.workspace ? <span>{t(WORKSPACE[r.workspace])}{r.role && roleConflict(r.role, false, r.workspace) && <Badge tone="warn" icon="alert">{t("people.conflict")}</Badge>}</span> : <span className={p.muted}>—</span> }] : []),
      // Status needs the server's membership; in the lab every person is only on this device, so the column says nothing.
      ...(team ? [{ id: "status", name: t("people.col.status"), value: (r: Row) => r.status, label: (v: string) => t(STATUS[v as Status]), cell: (r: Row) => <span className={p.status} data-tone={TONE[r.status]} title={r.expires ? t("people.expires", { date: fmt.date(r.expires) }) : undefined}><span className={p.dot} aria-hidden="true"/>{t(STATUS[r.status])}</span> }] : []),
      ...(sharing.receives ? [{ id: "receives", name: t("people.col.receives"), value: (r: Row) => r.receives ? String(r.receives.length) : null, type: "int" as const,
        cell: (r: Row) => !r.receives ? <span className={p.muted}>{r.status === "invited" ? "—" : t("people.notInGrid")}</span>
          : <span className={p.receives} title={r.receives.map(x => t(`share.pack.${x}` as MessageKey)).join(", ")}>{t("people.receivesCount", { count: r.receives.length })}
            {!r.receives.some(x => COST_PACKS.includes(x as never)) && <Badge tone="info" icon="lock">{t("people.noCost")}</Badge>}</span> }] : []),
      { id: "joined", name: t("people.col.joined"), type: "date", value: r => r.joined || null },
      { id: "actions", name: t("people.col.actions"), cell: r => r.userId && list.canManage && !r.you ? <span className={p.actions}>
        <Button size="sm" icon="settings" disabled={busy || locked} aria-label={t(r.assigned ? "people.editFor" : "people.assignFor", { name: r.name })} onClick={() => open(r)} data-testid="people-edit">{t(r.assigned ? "people.edit" : "people.assign")}</Button>
        {r.assigned && <Button size="sm" icon="close" disabled={busy || locked} aria-label={t("people.removeFor", { name: r.name })} onClick={() => remove(r)}>{t("people.remove")}</Button>}
      </span> : r.status === "invited" && team ? <ButtonLink href="/account/users" size="sm">{t("people.manage")}</ButtonLink> : null },
    ]}/>
    {!rows.length && <p className={p.empty}>{t("people.empty")}</p>}
    {list.canManage && !team && <details className={p.byId}>
      <summary>{t("people.addById")}</summary>
      <form onSubmit={e => { e.preventDefault(); const f = byId; setById({ ...byId, userId: "", name: "" });
        act(() => client.call("roleSet", f), () => ({ title: msg("people.toast.saved", { name: f.name, role: roleLabel(f.role) }), undo: () => client.call("roleRemove", { userId: f.userId }) })); }}>
        <Field label={t("roles.name")}><input required maxLength={160} value={byId.name} onChange={e => setById({ ...byId, name: e.target.value })}/></Field>
        <Field label={t("roles.signInIdFrom")}><input required maxLength={160} value={byId.userId} onChange={e => setById({ ...byId, userId: e.target.value })}/></Field>
        <Field label={t("roles.role")}><select value={byId.role} onChange={e => setById({ ...byId, role: e.target.value as RoleId })}>{ROLES.map(r => <option key={r.id} value={r.id}>{say(r.label)}</option>)}</select></Field>
        <Button type="submit" variant="primary" disabled={busy || locked || !byId.name.trim() || !byId.userId.trim()}>{t("roles.assignRole")}</Button>
      </form>
    </details>}
    <Dialog open={!!editing} onClose={() => setEditing(null)} labelledBy="people-edit-title">
      {editing && <form className={p.dialog} onSubmit={e => { e.preventDefault(); if (!conflict) save(); }} data-testid="people-dialog">
        <h3 id="people-edit-title">{editing.assigned ? t("people.dialog.title", { name: editing.name }) : t("people.dialog.assignTitle", { name: editing.name })}</h3>
        {editing.email && <p className={p.muted} translate="no">{editing.email}</p>}
        <Field label={t("people.dialog.name")}><input maxLength={160} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></Field>
        <Field label={t("people.dialog.role")} hint={say(ROLES.find(r => r.id === form.role)!.summary)}>
          <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as RoleId })} data-testid="people-dialog-role">{ROLES.map(r => <option key={r.id} value={r.id}>{say(r.label)}</option>)}</select></Field>
        {conflict && <Notice tone="warn" data-testid="people-conflict">{t(conflict)}</Notice>}
        {access && <p data-testid="people-dialog-access">{t("people.dialog.access", { from: t(WORKSPACE[editing.workspace!]), to: t(WORKSPACE[access]) })}</p>}
        {sends && <p className={p.muted}>{t("people.toast.sending")}</p>}
        <div className={p.dialogActions}>
          <Button onClick={() => setEditing(null)}>{t("people.dialog.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy || !!conflict} data-testid="people-dialog-save">{t("people.dialog.save")}</Button>
        </div>
      </form>}
    </Dialog>
    {toast && <Toast testId="people-toast" title={say(toast.title)} body={toast.body ? say(toast.body) : undefined} closeLabel={t("people.close")} onClose={() => setToast(null)}
      actions={toast.undo ? <button type="button" onClick={undo} disabled={busy}>{t("people.undo")}</button> : undefined}/>}
  </section>;
}
