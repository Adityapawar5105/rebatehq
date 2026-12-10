"use client";
// The sidebar tree (23 Nov 2026, blueprint section 22, item 36): each section's sub-pages sit under it instead of a row
// of tabs above the page. Only the open section shows its sub-pages; a section with one page shows none. The vault and
// the account pages both use this, so there is one sidebar everywhere. When the sidebar is collapsed to icons, the open
// section's sub-pages appear as a flyout on hover or keyboard focus.
import { AppLink } from "@/components/ui/AppLink";
import { Icon, type IconName } from "@/components/ui/Icon";
import sh from "./shell.module.css";

export type SideNavChild = { href: string; label: string; current: boolean; testId?: string; /** A plain-language note on the link (its tooltip). */ note?: string; /** Starts a labelled group (UI audit S08). */ group?: string };
export type SideNavItem = { href: string; label: string; icon: IconName; current: boolean; children: SideNavChild[]; /** Inbox (8 Dec 2026): an unread count beside the link. */ badge?: { count: number; label: string } };

export function SideNav({ label, items, collapsed = false, onNavigate }: { label: string; items: SideNavItem[]; collapsed?: boolean; onNavigate?: (href: string) => void }) {
  return <nav aria-label={label} className={sh.nav}>{items.map(item => {
    const tree = item.children.length > 1, open = item.current && tree;
    return <div key={item.href} className={sh.navGroup} data-open={open ? "yes" : undefined}>
      <AppLink href={item.href} className={sh.navLink} data-active={item.current ? "yes" : undefined} aria-current={item.current && !open ? "page" : undefined}
        title={collapsed ? item.label : undefined} onClick={() => onNavigate?.(item.href)}>
        <Icon name={item.icon}/><span className={sh.label}>{item.label}</span>{item.badge && <span className={sh.navBadge} data-testid="nav-badge" aria-label={item.badge.label}>{item.badge.count > 99 ? "99+" : item.badge.count}</span>}{tree &&<Icon name="chevronRight" size={14} className={sh.chevron}/>}
      </AppLink>
      {open && <ul className={sh.subnav}>
        {collapsed && <li className={sh.subnavTitle} aria-hidden="true">{item.label}</li>}
        {item.children.map(c => <li key={c.href} className={c.group ? sh.subGroupStart : undefined}>{c.group && <span className={sh.subGroup}>{c.group}</span>}<AppLink href={c.href} className={sh.subLink} aria-current={c.current ? "page" : undefined} data-testid={c.testId} title={c.note ? `${c.label}: ${c.note}` : c.label} onClick={() => onNavigate?.(c.href)}>{c.label}{c.note && <span className={sh.subNote} aria-hidden="true"> ↗</span>}</AppLink></li>)}
      </ul>}
    </div>;
  })}</nav>;
}
