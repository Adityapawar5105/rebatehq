// Scroll to an on-page section heading once it exists. After a hash change the section may still be mounting,
// so this retries for up to three seconds. Used by the command palette and the Home work list (20 Nov 2026).
// Since 30 Nov 2026 (UI audit S11) it also moves keyboard focus to the heading, so a screen reader and the next Tab
// start from the section that was opened.
export function scrollToHeading(anchor: string, tries = 30) {
  if (tries === 30) expectAnchor(() => { const at = document.getElementById(anchor); at?.scrollIntoView({ block: "start" }); return !!at; });
  const el = document.getElementById(anchor);
  if (el) { anchorDone(); el.scrollIntoView({ block: "start" }); if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: true }); }
  else if (tries) setTimeout(() => scrollToHeading(anchor, tries - 1), 100);
}
/** 11 Dec 2026 QA: open a page by its hash, then bring one section into view, as one step. Used by the Home hero's
 *  "See the biggest leak" button and the Playground tour, so a click never lands on the top of a long page. */
export function goTo(href: string, anchor?: string) {
  if (location.hash !== href) location.hash = href;
  if (anchor) scrollToHeading(anchor);
}
/** Stress test S15 (17 Dec 2026): a page that opens keeps no scroll position from the page before; the shell scrolls the
 *  window to the top (`openAtTop`). A navigation that brings a section of the new page into view registers itself here
 *  first (`scrollToHeading`, the Playground tour), with a function that brings its target into view if it is mounted. */
type Pending = { until: number; done: boolean; bring: () => boolean };
let pending: Pending | null = null;
export function expectAnchor(bring: () => boolean, ms = 3500) { pending = { until: Date.now() + ms, done: false, bring }; }
/** The section link reached its target. */
export function anchorDone() { if (pending) pending.done = true; }
/** Called by the shell when the page changes. A section link still in time keeps its target in view (or waits for it to
 *  mount, if it has not landed yet); anything else opens at the top. */
export function openAtTop() {
  const p = pending; pending = null;
  if (p && Date.now() < p.until) { if (p.bring()) return; if (!p.done) { pending = p; return; } }
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}
