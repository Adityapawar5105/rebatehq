// Sign-in form (UI audit I04, 30 Nov 2026): the sent state shows a masked address, and errors are tied to the field.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { maskEmail } from "../lib/mask-email";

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

test("the sign-in page offers Sign in and Create account as two tabs; an invitation link has none", () => {
  const src = readFileSync("components/LoginForm.tsx", "utf8");
  assert.match(src, /testId: "login-tab-signin"/);
  assert.match(src, /testId: "login-tab-create"/);
  assert.match(src, /if \(!modes\) return form;/, "without the modes flag (the invitation page) the form is returned alone");
  for (const key of ["login.createTitle", "login.createIntro", "login.emailMeCreate", "login.sentToCreate", "login.tabSignIn", "login.tabCreate"])
    assert.ok(src.includes(`"${key}"`), `${key} is used by the form`);
  const page = readFileSync("app/login/page.tsx", "utf8");
  assert.match(page, /<LoginForm modes initialMode=\{params\.mode==="create"\?"create":"signin"\}/, "?mode=create opens the Create account tab");
  assert.ok(!/inviteToken/.test(page), "the sign-in page itself carries no invitation");
  const invite = readFileSync("app/invite/[token]/page.tsx", "utf8");
  assert.ok(!/<LoginForm[^>]*modes/.test(invite), "the invitation page keeps its single path");
});

test("both tabs call the same endpoint, so the page cannot tell whether an address has an account", () => {
  const src = readFileSync("components/LoginForm.tsx", "utf8");
  assert.equal((src.match(/fetch\("\/api\/auth\/login"/g) ?? []).length, 1, "one request for both tabs");
  assert.ok(!/mode[^;]{0,40}body:/.test(src.replace(/\n/g, " ")), "the mode is not sent to the server");
});
