"use client";
// Sharing programme PR 3.1: a page that is open when a colleague's change arrives (or this vault changes anywhere else) reads its data
// again by itself. It waits while the page is busy, so it never replaces what the person has just asked for, and it runs the page's own
// quiet load: no busy state, so nobody loses the field they are typing in.
import { useEffect, useRef } from "react";

export function useLiveReload(version: string, busy: boolean, reload: () => void) {
  const done = useRef(version), latest = useRef(reload); latest.current = reload;
  useEffect(() => { if (busy || done.current === version) return; done.current = version; latest.current(); }, [version, busy]);
}
