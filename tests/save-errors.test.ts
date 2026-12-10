// QA 10 Dec 2026, RHQ-03: a failed save keeps its cause, and a passing failure is retried before the person is told.
import test from "node:test";
import assert from "node:assert/strict";
import { classifySaveError, publishWithRetry } from "../lib/vault/save-errors";
import { saveMessage } from "../lib/vault/service";
import { plainText } from "../lib/i18n/core";

const named = (name: string) => Object.assign(new Error("message that must never be read"), { name });

test("the cause comes from the error name only", () => {
  assert.equal(classifySaveError(named("QuotaExceededError")), "quota");
  for (const name of ["NoModificationAllowedError", "InvalidStateError", "NotReadableError", "AbortError"]) assert.equal(classifySaveError(named(name)), "busy", name);
  for (const name of ["NotAllowedError", "SecurityError"]) assert.equal(classifySaveError(named(name)), "blocked", name);
  for (const value of [new Error("simulated quota failure"), named("TypeError"), "QuotaExceededError", null, undefined, 7]) assert.equal(classifySaveError(value), "other");
  // The message is never consulted: a quota-sounding message on another error stays "other".
  assert.equal(classifySaveError(Object.assign(new Error("QuotaExceededError disk full"), { name: "Error" })), "other");
});

test("each cause has its own message, and every one still says the change could not be saved", () => {
  const texts = (["quota", "busy", "blocked", "other"] as const).map(kind => plainText(saveMessage(kind)));
  assert.equal(new Set(texts).size, 4);
  for (const text of texts) assert.match(text, /could not be saved/);
  assert.match(texts[0], /private or guest window/);
  assert.match(texts[1], /another tab or window/);
  assert.match(texts[2], /site storage/);
});

test("a busy failure is retried after a wait and then succeeds; the waits grow", async () => {
  const waits: number[] = []; let calls = 0;
  const result = await publishWithRetry(async () => { if (++calls < 3) throw named("NoModificationAllowedError"); return "saved"; }, async ms => { waits.push(ms); });
  assert.deepEqual([result, calls, waits], ["saved", 3, [300, 1200]]);
});

test("it gives up after the last wait and throws the last error unchanged", async () => {
  let calls = 0; const failure = named("InvalidStateError");
  await assert.rejects(publishWithRetry(async () => { calls++; throw failure; }, async () => undefined), error => error === failure);
  assert.equal(calls, 3, "one try and two retries");
});

test("a full store or a refusal is not retried, and an unknown error is", async () => {
  for (const name of ["QuotaExceededError", "NotAllowedError", "SecurityError"]) {
    let calls = 0;
    await assert.rejects(publishWithRetry(async () => { calls++; throw named(name); }, async () => { throw new Error("must not wait"); }));
    assert.equal(calls, 1, name);
  }
  let other = 0;
  await assert.rejects(publishWithRetry(async () => { other++; throw new Error("anything else"); }, async () => undefined));
  assert.equal(other, 3);
});
