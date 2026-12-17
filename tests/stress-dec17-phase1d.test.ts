// Stress test of 17 Dec 2026, Phase 1d: S15 (a page opened at the scroll position of the page before).
// The browser half (sidebar pages, the Home leak button and back, the Create new menu at 500 and 320 px) is in the
// Playground gate, checks openAtTop and createMenuInView.
import { test } from "node:test";
import assert from "node:assert/strict";

type Call = { top: number; left: number };
/** A window that records scrollTo, and a document holding the ids given (each records its own scrollIntoView). */
function page(ids: Set<string>) {
  const calls: Call[] = [], intoView: string[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = { scrollTo: (o: Call) => calls.push(o) };
  g.document = { getElementById: (id: string) => ids.has(id) ? { id, tabIndex: 0, hasAttribute: () => true, setAttribute() {}, focus() {}, scrollIntoView: () => intoView.push(id) } : null };
  return { calls, intoView };
}

test("S15: a page change scrolls to the top when no section was asked for", async () => {
  const { calls } = page(new Set());
  const { openAtTop } = await import("../components/local/scroll");
  openAtTop();
  assert.deepEqual(calls.map(c => [c.top, c.left]), [[0, 0]]);
});

test("S15: a section link that has not landed is left alone, and the hold runs out", async t => {
  const { calls } = page(new Set());
  const { openAtTop, scrollToHeading } = await import("../components/local/scroll");
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  scrollToHeading("leaks-heading"); // not mounted yet: it registers and retries
  openAtTop();
  assert.equal(calls.length, 0, "the top scroll undid a section link");
  t.mock.timers.tick(3_600);
  openAtTop();
  assert.equal(calls.length, 1, "the hold never ran out");
});

test("S15: the section is already there when the page changes: it stays in view, not the top", async () => {
  const ids = new Set(["leaks-heading"]), { calls, intoView } = page(ids);
  const { openAtTop, expectAnchor } = await import("../components/local/scroll");
  expectAnchor(() => { const el = document.getElementById("leaks-heading"); el?.scrollIntoView(); return !!el; });
  openAtTop();
  assert.deepEqual([calls.length, intoView], [0, ["leaks-heading"]]);
});

test("S15: after the section link landed, the next page (without that section) opens at the top", async () => {
  const ids = new Set(["leaks-heading"]), { calls } = page(ids);
  const { openAtTop, scrollToHeading } = await import("../components/local/scroll");
  scrollToHeading("leaks-heading"); // lands at once
  ids.delete("leaks-heading");      // the person opens Home straight away
  openAtTop();
  assert.equal(calls.length, 1);
});
