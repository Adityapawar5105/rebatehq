// Stress test S27 follow-up (18 Dec 2026, CI on PR #159): focus put back after an action is dropped once a newer
// action has started, so an older action's timer cannot move focus while the next button is being pressed.
import test from "node:test";
import assert from "node:assert/strict";
import { keepFocus, nextFocusTurn } from "../components/local/focus";

class FakeElement { focused = 0; isConnected = true; matches() { return false; } focus() { this.focused++; doc.activeElement = this as never; } }
const body = {} as never;
const doc: { activeElement: unknown; body: unknown; documentElement: unknown; getElementById: (id: string) => FakeElement | null } = { activeElement: body, body, documentElement: {}, getElementById: () => content };
const content = new FakeElement();
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test("focus goes back to the control when the action ends with focus on the body", async () => {
  Object.assign(globalThis, { document: doc, HTMLElement: FakeElement });
  const button = new FakeElement();
  doc.activeElement = body;
  keepFocus(button as never, 5, nextFocusTurn());
  await wait(20);
  assert.equal(button.focused, 1);
});

test("a newer action cancels the focus put back for an earlier one", async () => {
  Object.assign(globalThis, { document: doc, HTMLElement: FakeElement });
  const addLine = new FakeElement();
  const first = nextFocusTurn();
  doc.activeElement = body;
  keepFocus(addLine as never, 5, first);
  nextFocusTurn(); // Submit pressed before the first action's timer fired; its disabled button left focus on the body.
  await wait(20);
  assert.equal(addLine.focused, 0, "an earlier action moved focus during a later one");
  assert.equal(content.focused, 0);
});

test("focus that the action moved on purpose is left alone", async () => {
  Object.assign(globalThis, { document: doc, HTMLElement: FakeElement });
  const button = new FakeElement(), error = new FakeElement();
  doc.activeElement = error;
  keepFocus(button as never, 5, nextFocusTurn());
  await wait(20);
  assert.equal(button.focused, 0);
});
