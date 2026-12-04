// Sign-in form (UI audit I04, 30 Nov 2026): the sent state shows a masked address, and errors are tied to the field.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { maskEmail } from "../components/LoginForm";

test("the sent state shows enough of the address to recognise it, not to read it out", () => {
  assert.equal(maskEmail("jane.doe@acme-supply.com"), "j•••@acme-supply.com");
  assert.equal(maskEmail("a@b.co"), "a•••@b.co");
  assert.equal(maskEmail("not-an-email"), "not-an-email", "a value without an @ is shown as typed");
});

test("the email error is the field's own, the browser tooltip is off, and the sent state takes focus", () => {
  const src = readFileSync("components/LoginForm.tsx", "utf8");
  assert.match(src, /noValidate/, "native validation tooltips are replaced by an inline error");
  assert.match(src, /aria-describedby=\{fieldError \? "email-error" : undefined\}/);
  assert.match(src, /aria-invalid=\{fieldError \? true : undefined\}/);
  assert.match(src, /heading\.current\?\.focus\(\)/, "the Check your inbox heading takes focus when the form is replaced");
  assert.match(src, /t\("login\.resend"\)/);
  assert.match(src, /t\("login\.changeEmail"\)/);
});
