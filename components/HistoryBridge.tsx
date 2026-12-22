"use client";
// PR 1.1 (22 Dec 2026): browser Back from an account page to the vault. The vault's own links are plain "#page" anchors, so the
// browser writes those history entries without the router's state, and the Next.js router ignores a Back or Forward that lands on
// one: the address changed to the vault's while the account page stayed on screen, and the reload people then tried locked the
// vault. When the address names another page than the one shown, this moves the router there.
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { hasVaultClient } from "@/lib/vault/shared-client";

/** Whether a Back or Forward landed on another page's entry that the router will ignore (it has no router state). */
export const missedByRouter = (state: unknown, address: string, shown: string) => !state && address !== shown;

export function HistoryBridge() {
  const router = useRouter(), shown = usePathname();
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (!missedByRouter(event.state, location.pathname, shown)) return;
      // With no vault running there is nothing to keep, and a page load gives the page its own security headers (AppLink).
      if (hasVaultClient()) router.replace(location.pathname + location.search + location.hash); else location.reload();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [router, shown]);
  return null;
}
