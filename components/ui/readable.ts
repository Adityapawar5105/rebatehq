import type { ReactNode } from "react";
import { say } from "../../lib/i18n";
/**
 * Stress test F17 (15 Dec 2026): a worker message carries its key as invisible Unicode tag characters until say() renders
 * it. Many screens put a caught error straight into a notice; rendering strings here means no hidden characters reach the
 * screen or the clipboard. Text without a message reference is returned unchanged.
 */
export const readable = (node: ReactNode): ReactNode =>
  typeof node === "string" ? say(node) : Array.isArray(node) ? node.map(n => typeof n === "string" ? say(n) : n) : node;
