// Focus after an action (stress test S27). Kept apart from VaultApp so it can be tested without the app shell.
/**
 * Stress test S27 (17 Dec 2026): controls are disabled while an action runs, and the browser drops focus from a disabled
 * control to the page body, so a keyboard user started again from the top. Once the action has finished and the controls
 * are back, focus returns to the control that started it, or to the content when that control is gone. Focus that the
 * action moved somewhere on purpose (an error beside its button, a dialog) is left alone.
 *
 * Each action takes a turn, and a focus put back for an earlier action is dropped once a newer one has started. In
 * Firefox the button an action disables drops focus to the body, and an older action's timer could then move focus into
 * the Add line type-ahead while the next button was being pressed (CI on PR #159).
 */
let focusTurn = 0;
export function nextFocusTurn() { return ++focusTurn; }
export function keepFocus(before: Element | null, delay = 60, turn = focusTurn) {
  setTimeout(() => {
    if (turn !== focusTurn) return;
    const now = document.activeElement;
    if (now && now !== document.body && now !== document.documentElement) return;
    if (before instanceof HTMLElement && before.isConnected && !before.matches(":disabled") && before !== document.body) before.focus({ preventScroll: true });
    else document.getElementById("local-content")?.focus({ preventScroll: true });
  }, delay);
}
