// Overnight sweep (12 Dec 2026), phase 1: small server-side guards.
import test from "node:test";
import assert from "node:assert/strict";
import { crossSiteFetch } from "../lib/request";
import { logSecurityEvent } from "../lib/secure-logger";
import { forgetInviteRoles, rememberInviteRole } from "../lib/invite-roles";

test("cross-site fetches are told apart from same-origin and header-less requests", () => {
  assert.equal(crossSiteFetch(new Headers({ "sec-fetch-site": "cross-site" })), true);
  assert.equal(crossSiteFetch(new Headers({ "sec-fetch-site": "same-site" })), true);
  assert.equal(crossSiteFetch(new Headers({ "sec-fetch-site": "same-origin" })), false);
  assert.equal(crossSiteFetch(new Headers()), false);
});

test("a raw client address is logged only as a hash", () => {
  const records: string[] = [], original = console.info;
  console.info = (line: string) => { records.push(line); };
  try {
    logSecurityEvent("auth.login_email_limited", { ip: "203.0.113.7" });
    logSecurityEvent("auth.login_failed", { ip: "" });
  } finally { console.info = original; }
  const first = JSON.parse(records[0]);
  assert.equal(first.event, "auth.login_email_limited");
  assert.match(first.ip_hash, /^[0-9a-f]{32}$/);
  assert.ok(!records[0].includes("203.0.113.7"));
  assert.equal(JSON.parse(records[1]).ip_hash, undefined);
});

test("signing out forgets remembered invite suggestions and nothing else", () => {
  const data = new Map<string, string>([["other", "1"]]);
  const store = { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  rememberInviteRole(store, "t1", "a@example.test", "accountant");
  rememberInviteRole(store, "t2", "b@example.test", "sales_rep");
  forgetInviteRoles(store);
  assert.deepEqual([...data.keys()], ["other"]);
});
