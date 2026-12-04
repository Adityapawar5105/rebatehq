"use client";
// The workspace menu in the top bar (UI audit S06 and I08, 4 Dec 2026): who is signed in, to which workspace, and the
// account actions. Theme and language now live in Settings › General; this menu links there instead of repeating
// the pickers in every page's header. A disclosure (a button that shows a list of links), not an ARIA menu: Tab moves
// through it, Escape closes it and returns focus to the button.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import sh from "./shell.module.css";

export type AccountMenuLink = { href: string; label: string; icon: IconName; note?: string };

/** Up to two initials from the workspace name, for the button. */
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0] ?? "").join("").toLocaleUpperCase() || "?";

export function AccountMenu({ label, workspace, email, links, footer }: { label: string; workspace: string; email: string; links: AccountMenuLink[]; footer?: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId(), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return <div className={sh.account} ref={box} onBlur={e => { if (open && !box.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
    <button type="button" ref={button} className={sh.accountButton} aria-expanded={open} aria-controls={id} aria-label={label} title={label} onClick={() => setOpen(o => !o)} data-testid="account-menu">
      <span className={sh.avatar} aria-hidden="true" translate="no">{initials(workspace)}</span><Icon name="chevronDown" size={14}/>
    </button>
    {open && <div id={id} className={sh.accountPanel}>
      <div className={sh.accountWho}><strong translate="no">{workspace}</strong><span translate="no">{email}</span></div>
      <ul>{links.map(l => <li key={l.href}><a href={l.href} onClick={() => setOpen(false)}><Icon name={l.icon} size={16}/><span>{l.label}</span>{l.note && <span className={sh.subNote} aria-hidden="true">↗</span>}</a></li>)}</ul>
      {footer && <div className={sh.accountFoot}>{footer}</div>}
    </div>}
  </div>;
}
