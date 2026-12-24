// Sharing programme PR 2.2 (22 Dec 2026): the 6-digit code of the sign-in email, signing out everywhere, and the session length.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { CODE_TRIES, CodeSchema, signInWithCode, type CodeSteps } from "../lib/sign-in-code";
import { msg } from "../lib/i18n/core";
import { EVENTS, logSecurityEvent } from "../lib/secure-logger";
import { rateLimit } from "../lib/rate-limit";
import { AUTH_COOKIE_MAX_AGE, authCookie, sessionSeconds } from "../lib/supabase/cookies";

const RIGHT = "123456";
function steps(over: Partial<CodeSteps> = {}) {
  const seen = { verified: [] as string[], failed: [] as string[], finished: [] as (string | null)[], limits: [] as string[] };
  const all: CodeSteps = {
    limit: async (action, _limit, _ms, subject) => { seen.limits.push(action + (subject ? ":" + subject : "")); return { ok: true }; },
    verify: async (email, code) => { seen.verified.push(email + " " + code); return { error: code === RIGHT && email === "maria@example.test" ? null : { status: 403, name: "AuthApiError" } }; },
    failed: async (email, reason) => { seen.failed.push(email + " " + reason); }, finish: async invite => { seen.finished.push(invite); return "/home"; }, ...over };
  return { seen, all };
}

test("a code signs in, typed with spaces and an address in capitals, and carries the invitation", async () => {
  const s = steps(), token = "t".repeat(43);
  assert.deepEqual(await signInWithCode({ email: " Maria@Example.TEST ", code: "123 456", inviteToken: token }, s.all), { status: 200, body: { next: "/home" } });
  assert.deepEqual(s.seen.verified, ["maria@example.test 123456"]); assert.deepEqual(s.seen.finished, [token]); assert.deepEqual(s.seen.failed, []);
});

test("a wrong code, an expired one and an address without an account get the same answer, and nobody is signed in", async () => {
  const answers = [];
  for (const body of [{ email: "maria@example.test", code: "000000" }, { email: "nobody@example.test", code: RIGHT }]) { const s = steps(); answers.push(await signInWithCode(body, s.all)); assert.deepEqual(s.seen.finished, []); assert.equal(s.seen.failed.length, 1); }
  assert.deepEqual(answers[0], answers[1]); assert.deepEqual(answers[0], { status: 400, body: { error: msg("api.login.codeWrong") } });
});

test("what is not a code never reaches the sign-in service", async () => {
  for (const body of [null, "x", {}, { email: "maria@example.test" }, { email: "maria@example.test", code: "12345" }, { email: "maria@example.test", code: "1234567" }, { email: "maria@example.test", code: "12a456" }, { email: "maria@example.test", code: 123456 }, { email: "not an address", code: RIGHT }, { email: "maria@example.test", code: RIGHT, type: "recovery" }]) {
    const s = steps(); assert.equal((await signInWithCode(body, s.all)).status, 400); assert.deepEqual(s.seen.verified, [], JSON.stringify(body));
  }
  assert.equal(CodeSchema.safeParse({ email: "a@b.co", code: "１２３４５６" }).success, false, "only plain digits");
});

test("tries are counted for the network and for the address, before anything is checked", async () => {
  const network = steps({ limit: async action => ({ ok: action !== "login-code" }) }), address = steps({ limit: async action => ({ ok: action !== "login-code-address" }) });
  assert.deepEqual(await signInWithCode({ email: "maria@example.test", code: RIGHT }, network.all), { status: 429, body: { error: msg("api.login.tooManySignIn") } });
  assert.deepEqual(await signInWithCode({ email: "maria@example.test", code: RIGHT }, address.all), { status: 429, body: { error: msg("api.login.codeTooMany") } });
  assert.deepEqual([...network.seen.verified, ...address.seen.verified], []);
  // With the real limiter: many networks guessing one address stop after ten tries, and another address is not affected.
  const guess = (n: number, email: string) => { const request = new Request("https://app.example/api/auth/code", { headers: { "x-forwarded-for": `203.0.113.${n}` } }), s = steps({ limit: (action, limit, ms, subject) => rateLimit(request, action, limit, ms, { subject }) }); return signInWithCode({ email, code: "000000" }, s.all); };
  for (let n = 1; n <= CODE_TRIES.address; n++) assert.equal((await guess(n, "target@example.test")).status, 400);
  assert.equal((await guess(200, "TARGET@example.test")).status, 429); assert.equal((await guess(201, "other@example.test")).status, 400);
});

test("a busy sign-in service is said as such, and is not a failed try of the person", async () => {
  const s = steps({ verify: async () => ({ error: { status: 429, name: "AuthApiError" } }) }); assert.equal((await signInWithCode({ email: "maria@example.test", code: RIGHT }, s.all)).status, 429); assert.deepEqual(s.seen.failed, []);
});

test("a browser stays signed in for 30 days unless the operator chose 1 to 90", () => {
  for (const [value, days] of [[undefined, 30], ["", 30], ["7", 7], ["90", 90], ["0", 30], ["91", 30], ["-1", 30], ["1.5", 30], ["abc", 30]] as const) assert.equal(sessionSeconds(value), days * 24 * 60 * 60, String(value));
  assert.equal(authCookie({}).maxAge, AUTH_COOKIE_MAX_AGE); assert.equal(authCookie({ maxAge: 0 }).maxAge, 0, "a removal stays a removal");
});

test("the sign-in email has the code, a link for any device, and the invitation's way back", () => {
  const html = readFileSync("supabase/templates/sign-in.html", "utf8"), config = readFileSync("supabase/config.toml", "utf8"), setup = readFileSync("PRODUCTION_SETUP.md", "utf8").replace(/\r\n/g, "\n");
  assert.ok(html.includes("{{ .Token }}")); assert.ok(html.includes('href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}"')); assert.ok(!html.includes("ConfirmationURL"));
  assert.equal((config.match(/content_path = "\.\/supabase\/templates\/sign-in\.html"/g) ?? []).length, 2, "for a first sign-in and a later one"); assert.match(config, /otp_length = 6\r?\n/);
  assert.ok(setup.includes(html.replace(/\r\n/g, "\n").trim()), "PRODUCTION_SETUP.md shows the same text for the operator to paste");
  assert.match(readFileSync(".github/workflows/restore-drill.yml", "utf8"), /cp -R supabase\/templates/, "the drill's second stack reads the same config");
});

test("signing out is of this browser unless every device was asked for", () => {
  const route = readFileSync("app/api/auth/logout/route.ts", "utf8"), form = readFileSync("components/SignOut.tsx", "utf8");
  const app = readFileSync("components/local/VaultApp.tsx", "utf8"); assert.match(app, /const signOut = !demo && \(!lab \|\| labFlag\("signOut"\)\) && <SignOut everywhere ask=/); assert.match(app, /className=\{sh\.authAccount\}>.*\{signOut\}/, "every device can be signed out from a locked vault too"); assert.match(app, /footer=\{signOut \|\| undefined\}/);
  assert.match(route, /get\("everywhere"\)==="yes"/); assert.match(route, /everywhere\?"global":"local"/); assert.match(form, /all && <input type="hidden" name="everywhere" value="yes"\/>/);
});

test("every security event the code writes is one the log keeps by name, and a code sign-in is recorded as one", () => {
  const files = ["app", "lib"].flatMap(dir => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(f => /\.tsx?$/.test(f)).map(f => dir + "/" + f)).concat("proxy.ts");
  const used = files.flatMap(f => [...readFileSync(f, "utf8").matchAll(/logSecurityEvent\(\s*"([^"]+)"/g)].map(m => m[1]!)); assert.ok(used.includes("auth.code_failed") && used.length >= 7);
  for (const event of used) assert.ok(EVENTS.has(event), event + " would be logged as auth.unknown_event");
  const lines: string[] = [], real = console.info; console.info = (line: string) => { lines.push(line); }; try { logSecurityEvent("auth.code_failed", { email: "maria@example.test", ip: "203.0.113.9", reason: "AuthApiError" }); } finally { console.info = real; }
  assert.equal(JSON.parse(lines[0]!).event, "auth.code_failed"); assert.ok(!/maria|203\.0/.test(lines[0]!));
  assert.match(readFileSync("app/api/auth/code/route.ts", "utf8"), /finishSignIn\(request, invite, "email_code"\)/); assert.match(readFileSync("app/auth/callback/route.ts", "utf8"), /finishSignIn\(request,invite,"magic_link"\)/);
});
