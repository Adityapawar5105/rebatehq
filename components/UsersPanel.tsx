"use client";
import { useEffect, useState } from "react";
import { t, msg, useLocale, say, fmt } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n";
import p from "./local/people.module.css";
const MEMBER_ROLE: Record<string, MessageKey> = { owner: "users.owner", manager: "users.manager", analyst: "users.analyst", rep: "users.rep" };
type Member={user_id:string;email:string;role:"owner"|"manager"|"analyst"|"rep";status:string;created_at:string};
type Removed={email:string;devicesRevoked:number;seatReleased:boolean;seatKept:boolean};
const AVATAR = ["a", "b", "c", "d", "e"];
/** The membership row has no name column, so the display name is the address's local part; the full address stays on its own line. */
const displayName = (email: string) => (email.split("@")[0] ?? "").trim() || email;
const initials = (name: string) => (name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?");
const hue = (k: string) => AVATAR[[...k].reduce((a, c) => (a + c.charCodeAt(0)) % 997, 0) % AVATAR.length];
async function send(url:string,init:RequestInit,fallback:MessageKey){const response=await fetch(url,init);const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||msg(fallback));return result.data;}
/** Account › Users and invitations: workspace members and their workspace access (styled like Settings › Team and roles,
 *  25 Nov 2026). The select's value is the role itself, so it always shows the member's current access.
 *  Stress test plan F2 (15 Dec 2026): an Owner removes a member, after a confirm step, or invites a removed one again. */
export function UsersPanel({members,self="",canManage=false}:{members:Member[];self?:string;canManage?:boolean}) {useLocale();
  // The server-rendered button cannot handle keyboard input until hydration.
  const [interactive,setInteractive]=useState(false);
  useEffect(()=>setInteractive(true),[]);
  const [choices,setChoices]=useState<Record<string,string>>({});
  const [rows,setRows]=useState(members); const [message,setMessage]=useState(""); const [busy,setBusy]=useState(""); const [confirming,setConfirming]=useState("");
  async function update(userId:string,role:Member["role"]){setBusy(userId);setMessage("");try{const response=await fetch(`/api/users/${userId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({role})});const result=await response.json();if(!response.ok)throw new Error(result.error||msg("users.roleCouldNotBe2"));setRows(current=>current.map(member=>member.user_id===userId?{...member,role}:member));setMessage(msg("users.roleUpdatedFor", { email: result.data.email }))}catch(error){setMessage(error instanceof Error?error.message:t("users.roleCouldNotBe"))}finally{setBusy("")}}
  function cancelRemoval(id:string) {
    setConfirming("");
    requestAnimationFrame(()=>document.getElementById("remove-"+id)?.focus());
  }
  async function remove(userId:string){setBusy(userId);setMessage("");try{const data:Removed=await send(`/api/users/${userId}`,{method:"DELETE"},"users.removeFailed");setRows(current=>current.map(member=>member.user_id===userId?{...member,status:"suspended"}:member));setConfirming("");
    setMessage(msg(data.seatKept?"users.removedSeatKept":"users.removedDone",{email:data.email,devices:data.devicesRevoked}))}catch(error){setMessage(error instanceof Error?error.message:msg("users.removeFailed"))}finally{setBusy("")}}
  /** PR 2.1: a removed person is invited again and comes back when they accept; the row stays Removed until then. */
  async function restore(member:Member){const role=choices[member.user_id];if(!role)return;setBusy(member.user_id);setMessage("");try{await send("/api/invites",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:member.email,role})},"users.restoreFailed");setChoices({});setMessage(msg("users.restoredDone",{email:member.email}))}catch(error){setMessage(error instanceof Error?error.message:msg("users.restoreFailed"))}finally{setBusy("")}}
  return <>{message&&<p role="status" className="form-message" data-testid="users-message">{say(message)}</p>}<div className="data-table" tabIndex={0}><table style={{minWidth:"46rem"}}><thead><tr><th scope="col">{t("users.member")}</th><th scope="col">{t("users.role")}</th><th scope="col">{t("users.status")}</th><th scope="col">{t("users.joined")}</th><th scope="col">{t("users.changeRole")}</th>{canManage&&<th scope="col">{t("users.access")}</th>}</tr></thead><tbody>{rows.map(member=>{const active=member.status==="active";const name=displayName(member.email);const isSelf=Boolean(self)&&member.user_id===self;return <tr key={member.user_id} data-testid="users-row" data-email={member.email} data-status={member.status}>
    <td><span className={p.person}><span className={p.avatar} data-hue={hue(member.user_id)} aria-hidden="true">{initials(name)}</span><span className={p.who}><span className={p.name} translate="no">{name}</span>{name!==member.email&&<span className={p.email} translate="no">{member.email}</span>}</span>{isSelf&&<span className={p.you} data-testid="users-you">{t("users.you")}</span>}</span></td>
    <td>{active?t(MEMBER_ROLE[member.role] ?? "users.rep"):"—"}</td>
    <td><span className={p.status} data-tone={active?"ok":"bad"}><span className={p.dot} aria-hidden="true"/>{t(active?"people.status.active":"people.status.removed")}</span></td>
    <td>{fmt.date(member.created_at)}</td>
    <td><select style={{minWidth:"9rem"}} aria-label={t("users.roleFor", { email: member.email })} className="input" value={active?member.role:choices[member.user_id]??""} disabled={!canManage||(active&&member.role==="owner")||Boolean(busy)} onChange={e=>active?void update(member.user_id,e.target.value as Member["role"]):setChoices({...choices,[member.user_id]:e.target.value})}>{active?<option value="owner">{t("users.owner")}</option>:<option value="">{t("users.chooseRestoreRole")}</option>}<option value="manager">{t("users.manager")}</option><option value="analyst">{t("users.analyst")}</option><option value="rep">{t("users.rep")}</option></select></td>
    {canManage&&<td>{member.user_id===self?<span className="muted">{t("users.you")}</span>
      :!active?<button type="button" data-testid="users-restore" disabled={!choices[member.user_id]||Boolean(busy)} onClick={()=>void restore(member)}>{t("users.restore")}</button>
      :confirming===member.user_id?<div className="stack" role="group" onKeyDown={e=>{if(e.key==="Escape"&&!busy){e.preventDefault();cancelRemoval(member.user_id);}}} aria-label={t("users.removeFor",{email:member.email})}>
        <span className="small" id={"removal-note-"+member.user_id}>{t("users.removeConfirm",{email:member.email})}</span>
        <span className="row-actions"><button type="button" className="danger" data-testid="users-remove-confirm" aria-describedby={"removal-note-"+member.user_id} disabled={Boolean(busy)} onClick={()=>void remove(member.user_id)}>{t("users.removeYes")}</button><button type="button" autoFocus data-testid="users-keep" aria-describedby={"removal-note-"+member.user_id} disabled={Boolean(busy)} onClick={()=>cancelRemoval(member.user_id)}>{t("users.keep")}</button></span></div>
      :<button type="button" className="danger" data-testid="users-remove" id={"remove-"+member.user_id} aria-label={t("users.removeFor",{email:member.email})} disabled={!interactive || Boolean(busy)} onClick={()=>setConfirming(member.user_id)}>{t("users.remove")}</button>}</td>}</tr>;})}</tbody></table></div></>;
}
