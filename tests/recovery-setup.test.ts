// Sharing programme PR 2.3 (22 Dec 2026): no vault without a recovery code the person has kept.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confirmsCode, groupedCode, newRecoveryCode, normalizeCode, RECOVERY_CODE } from "../lib/recovery-code";
import { enrolledKey } from "../lib/vault/crypto";
import { dispatch } from "../lib/vault/dispatch";
import { VaultError, type Request } from "../lib/vault/protocol";
import type { VaultService } from "../lib/vault/service";

test("codes are random, 40 characters, and shown in groups that can be typed back in any form", () => {
  const codes = new Set(Array.from({ length: 200 }, newRecoveryCode)); assert.equal(codes.size, 200);
  for (const code of codes) { assert.match(code, RECOVERY_CODE); assert.equal(normalizeCode(groupedCode(code)), code); assert.equal(groupedCode(code).split("-").length, 8); }
  assert.equal(normalizeCode(" abcde-01234 "), "ABCDE01234");
});

test("only the last four characters of this code confirm it", () => {
  const code = "0123456789ABCDEF0123456789ABCDEF0123CDEF";
  for (const typed of ["CDEF", "cdef", " cd-ef "]) assert.equal(confirmsCode(code, typed), true, typed);
  for (const typed of ["", "CDE", "0123", "CDEFF", "3CDEF", code]) assert.equal(confirmsCode(code, typed), false, typed);
  assert.equal(confirmsCode("", ""), false, "no code yet is not a confirmed code"); assert.equal(confirmsCode("CDEF", "CDEF"), false);
});

test("the worker refuses to make a vault without a valid code, before anything is created", async () => {
  let ran = 0; const service = { demoGuard: () => undefined, licenceGuard: () => undefined, behindGuard: async () => undefined, sharedGuard: async () => undefined, guard: async () => undefined, create: async (...args: unknown[]) => { ran++; return args; } } as unknown as VaultService;
  const make = (recovery: unknown) => dispatch(service, { id: "1", action: "create", data: { passphrase: "a long passphrase", tier: "starter", ownerName: "Adi", recovery } } as Request, { signal: () => new AbortController().signal, progress: () => undefined });
  for (const recovery of [undefined, null, "", "CDEF", "a".repeat(40), "A".repeat(39), "A".repeat(41), "G".repeat(40), 7]) await assert.rejects(make(recovery), (e: unknown) => e instanceof VaultError && e.code === "RECOVERY", String(recovery));
  assert.equal(ran, 0); const code = newRecoveryCode(); assert.deepEqual(await make(code), ["a long passphrase", "starter", "Adi", code]);
  await assert.rejects(enrolledKey("a long passphrase", "", "scope"), VaultError, "and the key itself cannot be made without one");
});

test("the set-up form cannot be sent before the code is confirmed, and the code never goes to the server", () => {
  const app = readFileSync("components/local/VaultApp.tsx", "utf8"), recovery = readFileSync("components/local/Recovery.tsx", "utf8");
  assert.match(app, /repeat !== passphrase \|\| !confirmsCode\(recovery, kept\)\)\) return;/); assert.match(app, /disabled=\{busy \|\| \(!status\.exists && \(!ownerName\.trim\(\) \|\| repeat !== passphrase \|\| !confirmsCode\(recovery, kept\)\)\)\}/);
  assert.ok(!/fetch\(|localStorage|sessionStorage/.test(recovery), "the recovery screens keep nothing and send nothing");
});
