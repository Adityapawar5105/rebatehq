"use client";
import Link from "next/link";
import type { AnchorHTMLAttributes } from "react";
import { hasVaultClient } from "@/lib/vault/shared-client";

/**
 * A link inside the app. A path ("/account/users") moves with the client router while a vault is running, so the page is not
 * reloaded and the vault stays unlocked (11 Dec 2026 team test: opening an account page from Settings and coming back asked for
 * the passphrase again). With no vault running (a page opened directly), it is an ordinary page load, so each page keeps its own
 * security headers. A hash ("#home") or an address outside the app stays a plain anchor. Prefetching is off: the account pages
 * read the database, and nothing should fetch them before they are opened.
 */
export function AppLink({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  if (!href.startsWith("/") || href.startsWith("//")) return <a href={href} onClick={onClick} {...rest} />;
  return <Link href={href} prefetch={false} {...rest} onClick={e => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || hasVaultClient()) return;
    e.preventDefault(); window.location.assign(href);
  }} />;
}
