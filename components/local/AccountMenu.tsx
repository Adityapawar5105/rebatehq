"use client";
// The workspace menu in the top bar (UI audit S06 and I08, 4 Dec 2026): who is signed in, to which workspace, and the
// account actions. Theme and language left the top bar: Settings › General is their full place, and this menu is the
// shortcut to them (the only one for roles without a Settings section, such as Sales Rep). A disclosure (a button that
// shows a panel), not an ARIA menu: Tab moves through it, Escape closes it and returns focus to the button.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AppLink } from "@/components/ui/AppLink";
import { Icon, type IconName } from "@/components/ui/Icon";
import sh from "./shell.module.css";

export type AccountMenuLink = { href: string; label: string; icon: IconName; note?: string };

/** Up to two initials from the workspace name, for the button. Words without a letter or digit ("&", "-") are
 *  skipped, so "Valve & Pipe Distributor" shows "VP", not "V&". */
export const initials = (name: string) => name.trim().split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map(w => w.match(/[\p{L}\p{N}]/u)![0]).join("").toLocaleUpperCase() || "?";

export function AccountMenu({ label, workspace, email, links, prefs, footer }: { label: string; workspace: string; email: string; links: AccountMenuLink[]; /** The theme and language pickers, under their heading. */ prefs?: ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId(), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return <div className={sh.account} ref={box} onBlur={e => { const to = e.relatedTarget as Node | null; if (open && to && !box.current?.contains(to)) setOpen(false); }}>
    <button type="button" ref={button} className={sh.accountButton} aria-expanded={open} aria-controls={id} aria-label={initials(workspace) + " · " + label} title={label} onClick={() => setOpen(o => !o)} data-testid="account-menu">
      <span className={sh.avatar} aria-hidden="true" translate="no">{initials(workspace)}</span><Icon name="chevronDown" size={14}/>
    </button>
    {open && <div id={id} className={sh.accountPanel}>
      <div className={sh.accountWho}><strong translate="no">{workspace}</strong><span translate="no">{email}</span></div>
      {prefs && <div className={sh.accountPrefs}>{prefs}</div>}
      {links.length > 0 && <ul>{links.map(l => <li key={l.href}>{/* An app link: a plain one reloaded the page, which locked the vault (PR 1.1). */}<AppLink href={l.href} onClick={() => setOpen(false)}><Icon name={l.icon} size={16}/><span>{l.label}</span>{l.note && <span className={sh.subNote} aria-hidden="true">↗</span>}</AppLink></li>)}</ul>}
      {footer && <div className={sh.accountFoot}>{footer}</div>}
    </div>}
  </div>;
}
