import test from "node:test";
import assert from "node:assert/strict";
import { recoveryUntil } from "../lib/recovery-session";

test("recovery UI requires recent email sign-in for the same account", () => {
  const claims = { sub:"a", exp:2000, amr:[{method:"otp", timestamp:1000}] };
  assert.equal(recoveryUntil(claims,"a",1000000),1600000);
  assert.equal(recoveryUntil(claims,"b",1000000),0);
  assert.equal(recoveryUntil(claims,"a",1600000),0);
  assert.equal(recoveryUntil(claims,"a",999000),0);
  assert.equal(recoveryUntil({...claims,exp:1100},"a",1100000),0);
  assert.equal(recoveryUntil({...claims,amr:[{method:"password",timestamp:1000}]},"a",1000000),0);
  assert.equal(recoveryUntil(undefined,"a",1000000),0);
});
