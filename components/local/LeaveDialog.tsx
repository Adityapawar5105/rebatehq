"use client";
// Sharing programme PR 4.7: signing out can take the vault along ("Also remove this vault from this computer"), for a borrowed computer. The box is ticked by
// itself only when the worker has just heard from the server that the cloud copy holds this very vault (leaveCheck). Nobody is signed out before the vault
// is gone, because afterwards nothing could be sent, checked or said any more. It is a dialog above everything: removing locks the vault, which closes the menu.
import { useEffect, useRef, useState } from "react";
import { VaultClientError, type VaultClient } from "@/lib/vault/client";
import type { Leaving, Scope, VaultStatus } from "@/lib/vault/protocol";
import { say, t, useLocale, type MessageKey } from "@/lib/i18n";
import { forgetInviteRoles } from "@/lib/invite-roles";
import { Button, ButtonLink, Checkbox, Dialog, Field, Notice } from "@/components/ui/ui";
import ui from "@/components/ui/ui.module.css";
import { clearOfflineCopy } from "./OfflineMode";

/** Ends the session of this browser. The offline copy goes first, as at every sign-out. */
export async function signOutHere() {
  try { forgetInviteRoles(localStorage); } catch { /* storage blocked */ } await clearOfflineCopy();
  const form = document.createElement("form"); form.method = "post"; form.action = "/api/auth/logout"; document.body.append(form); form.submit();
}
/**
 * What this browser keeps beside the vault for this person: the saved licence, recent searches and what was seen; never anything of a colleague who uses the
 * same browser (the automated review of the commit found a match on the workspace alone). Theme, language and layout stay. This computer's id stays too when
 * the cloud copy holds the vault, because its sharing key is in there: it opens here again without a new approval. Otherwise that key is lost and the id with it.
 */
export function forgetPerson(scope: Scope, keepComputer: boolean) {
  try {
    const both = `${scope.tenantId}:${scope.userId}`;
    for (const key of Object.keys(localStorage)) if (key.startsWith("rebatehq") && (key.includes(both) || key === "rebatehq.replacedSeen:" + scope.userId) && !(keepComputer && key.startsWith("rebatehq-device-v1:"))) localStorage.removeItem(key);
  } catch { /* storage blocked */ }
}
const SAYS: Record<Exclude<Leaving, "none">, MessageKey> = { safe: "leave.safe", unsent: "leave.unsent", team: "leave.team", behind: "leave.behind", noCopy: "leave.noCopy", unknown: "leave.unknown", locked: "leave.locked" };
/** These lose something unless the person first unlocks, or connects. What is only waiting to be sent is sent. */
const LOSES: readonly Leaving[] = ["behind", "noCopy", "unknown", "locked"];

export function LeaveDialog({ client, scope, workspace, onStatus, onClose }: { client: VaultClient; scope: Scope; workspace: string; onStatus?: (s: VaultStatus) => void; onClose: () => void }) {
  useLocale();
  const [state, setState] = useState<Leaving | null>(null), [remove, setRemove] = useState(false), [typed, setTyped] = useState(""), [working, setWorking] = useState(false), [refused, setRefused] = useState(false), [error, setError] = useState(""), [owner, setOwner] = useState(false);
  const [halted, setHalted] = useState(false), stopping = useRef(false), touched = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; void client.call("status", {}).then(s => { if (alive.current) setOwner(s.access?.role === "owner"); }, () => undefined); void client.call("leaveCheck", {}).then(r => { if (!alive.current) return; setState(r.state); if (r.state === "safe" && !touched.current) setRemove(true); }, () => { if (alive.current) setState("unknown"); }); return () => { alive.current = false; }; }, [client]);
  // After a removal that did not go through, what is still missing is known: then only the workspace name lets it go anyway.
  const loses = !!state && state !== "safe" && state !== "none" && (refused || LOSES.includes(state)), named = typed.trim() === workspace.trim() && !!workspace.trim();
  const halt = async () => { setHalted(true); setRefused(false); setState(await client.call("leaveCheck", {}).then(r => r.state, () => "unknown" as const)); };
  const leave = async () => {
    setError(""); setWorking(true); setHalted(false); stopping.current = false;
    try {
      if (remove) { const r = await client.call("leaveRemove", { lose: loses && named }); if (!r.removed && stopping.current) { await halt(); return; } if (!r.removed && r.state !== "none") { setState(r.state); setRefused(true); setTyped(""); onStatus?.(await client.call("status", {})); return; } forgetPerson(scope, r.state === "safe"); }
      await signOutHere();
    } catch (e) { if (stopping.current && e instanceof VaultClientError && e.code === "CANCELLED") { await halt(); return; } setError(e instanceof Error ? e.message : ""); await client.call("status", {}).then(s => onStatus?.(s), () => undefined); }
    finally { if (alive.current) setWorking(false); }
  };
  return <Dialog open onClose={() => { if (!working) onClose(); }} labelledBy="leave-title"><div className={ui.stack} data-testid="leave" data-state={state ?? "asking"}>
    <h2 id="leave-title">{t("leave.title")}</h2>
    <Checkbox data-testid="leave-remove" label={t("leave.remove")} checked={remove} disabled={working} onChange={e => { touched.current = true; setRemove(e.target.checked); }}/>
    {!remove ? <p>{t("leave.stays")}</p> : <>
      {halted && !working && <p role="status" data-testid="leave-stopped">{t("leave.stopped")}</p>}
      <p role="status" data-testid="leave-says">{working ? t("leave.saving") : !state ? t("leave.asking") : state !== "none" && t(refused && (state === "unsent" || state === "team") ? state === "team" ? "leave.teamStill" : "leave.unsentStill" : SAYS[state])}</p>
      <p>{t("leave.files")}{loses && <> {t("leave.approval")}</>}</p>
      {loses && !working && <Notice tone="warn">{owner && <p data-testid="leave-owner">{t("leave.owner")}</p>}<p>{t("leave.lose")}</p><Field label={t("shell.reset.confirmLabel", { workspace })}><input value={typed} autoComplete="off" data-testid="leave-name" onChange={e => setTyped(e.target.value)}/></Field></Notice>}
    </>}
    {error && <Notice tone="bad" role="alert" data-testid="leave-error">{say(error)}</Notice>}
    <p className={ui.row}>
      <Button variant={remove && loses ? "danger" : "primary"} disabled={working || remove && (!state || loses && !named)} data-testid="leave-go" onClick={() => void leave()}>{t(remove ? "leave.goRemove" : "shell.signOut")}</Button>
      {refused && !working && <Button data-testid="leave-again" onClick={() => { setTyped(""); setRefused(false); void client.call("leaveCheck", {}).then(r => setState(r.state), () => setState("unknown")); }}>{t("cloud.again")}</Button>}
      {remove && !working && (loses || !!error) && <Button data-testid="leave-keep" onClick={() => { setWorking(true); void signOutHere(); }}>{t("leave.keep")}</Button>}
      {working ? <Button variant="ghost" data-testid="leave-stop" onClick={() => { stopping.current = true; void client.call("cancel", {}).catch(() => undefined); }}>{t("leave.stop")}</Button> : <Button variant="ghost" data-testid="leave-cancel" onClick={onClose}>{t("people.dialog.cancel")}</Button>}
    </p>
  </div></Dialog>;
}

/** On an account page that was loaded by itself no vault can run (its page policy allows no worker), so the question is asked on the vault page. */
export function LeaveElsewhere({ onClose }: { onClose: () => void }) {
  useLocale();
  return <Dialog open onClose={onClose} labelledBy="leave-title"><div className={ui.stack} data-testid="leave-elsewhere">
    <h2 id="leave-title">{t("leave.title")}</h2><p>{t("leave.elsewhere")}</p>
    <p className={ui.row}><Button variant="primary" data-testid="leave-go" onClick={() => void signOutHere()}>{t("shell.signOut")}</Button><ButtonLink href="/home">{t("leave.open")}</ButtonLink><Button variant="ghost" onClick={onClose}>{t("people.dialog.cancel")}</Button></p>
  </div></Dialog>;
}
