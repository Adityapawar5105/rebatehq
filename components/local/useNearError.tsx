"use client";
// Stress test plan F5 (15 Dec 2026): an error from a button near the bottom of a long screen used to appear only in the
// page notice at the top, out of view. This shows it right beside the button that caused it and moves focus there, so it is
// seen and read out by a screen reader. The page notice is not used for these errors, so the message appears once.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { msg, say } from "@/lib/i18n";
import { Notice } from "@/components/ui/ui";

export function useNearError(operation: (work: () => Promise<void>) => Promise<void>, testId: string) {
  const [error, setError] = useState(""), [shown, setShown] = useState(0), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!error) return; ref.current?.scrollIntoView?.({ block: "nearest" }); ref.current?.focus({ preventScroll: true }); }, [error, shown]);
  /** Runs work through the page's operation (busy state, progress); a failure is shown here instead of at the top.
   *  onError runs after a failure, for clean-up the screen needs (refreshing the vault status, for example). */
  const run = (work: () => Promise<void>, onError?: () => Promise<void>) => operation(async () => {
    setError("");
    try { await work(); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : msg("common.operationFailed")); setShown(n => n + 1); await onError?.().catch(() => undefined); }
  });
  const node: ReactNode = error ? <div ref={ref} tabIndex={-1} data-testid={testId}><Notice tone="bad" role="alert">{say(error)}</Notice></div> : null;
  return { run, node, clear: () => setError("") };
}
