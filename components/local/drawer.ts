"use client";
// The phone-width navigation drawer as a real modal (UI audit I01, 30 Nov 2026; WCAG 2.4.3 and 2.4.7). At 780 px or less:
// - opening moves focus to the drawer's Close button, and the page behind it is inert;
// - Escape, Close or the backdrop close it and return focus to the menu button;
// - while it is closed, the off-screen drawer is inert, so its links are out of the tab order.
// On wider screens the sidebar is an ordinary landmark and none of this applies.
import { useCallback, useEffect, useRef, useState } from "react";

export const DRAWER_QUERY = "(max-width: 780px)";

export function useDrawer() {
  const [open, setOpen] = useState(false), [phone, setPhone] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null), closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = matchMedia(DRAWER_QUERY);
    const update = () => { setPhone(query.matches); if (!query.matches) setOpen(false); };
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  /** Closes the drawer; on a phone, focus goes back to the menu button that opened it. The focus moves in an effect,
   *  after React has taken `inert` off the page: an inert button cannot take focus. */
  const restore = useRef(false);
  const close = useCallback(() => { restore.current = matchMedia(DRAWER_QUERY).matches; setOpen(false); }, []);
  useEffect(() => { if (!open && restore.current) { restore.current = false; menuRef.current?.focus(); } }, [open]);
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => closeRef.current?.focus());
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, close]);
  const modal = phone && open;
  return {
    open, phone, close, menuRef, closeRef,
    openDrawer: () => setOpen(true),
    /** Spread on the drawer element. */
    drawerProps: phone ? (open ? { role: "dialog" as const, "aria-modal": true as const } : { inert: true }) : {},
    /** Spread on everything behind the drawer: inert while the drawer is open on a phone. */
    backgroundProps: modal ? { inert: true } : {},
  };
}
