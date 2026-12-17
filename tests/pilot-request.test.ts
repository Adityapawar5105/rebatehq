// Pre-pilot readiness, phase 1 (8 Dec 2026): the public "Request a pilot" form. It stores nothing and sends one email.
import test from "node:test";
import assert from "node:assert/strict";
import { parsePilotForm, pilotEmail, pilotRef, pilotState, PILOT_HONEYPOT } from "../lib/pilot-request";
import { POST } from "../app/api/pilot-request/route";

const good = { name: "Pat Lee", email: "pat@example.com", company: "Lee Supply", role: "Controller", erp: "NetSuite", volume: "2 million", note: "We want to check supplier credits." };
const form = (over: Record<string, string> = {}) => new URLSearchParams({ ...good, ...over });

test("a complete request is read, and the optional fields may be empty", () => {
  const out = parsePilotForm(form());
  assert.ok(out.ok);
  if (out.ok) assert.equal(out.request.company, "Lee Supply");
  const small = parsePilotForm(new URLSearchParams({ name: "A", email: "a@b.co", company: "C" }));
  assert.ok(small.ok);
  if (small.ok) assert.equal(small.request.note, "");
});

test("a request without a name, company or valid address is refused", () => {
  const cases: Record<string, string>[] = [{ name: "" },{ company: "  " }, { email: "" }, { email: "not-an-address" }, { email: "a@b" }, { email: "a b@c.com" }, { email: "a@b.com\nbcc: x@y.com" }];
  for (const over of cases) {
    const out = parsePilotForm(form(over));
    assert.deepEqual([out.ok, out.ok ? "" : out.reason], [false, "invalid"], JSON.stringify(over));
  }
});

test("line breaks are refused in single-line fields, allowed in the note, and control characters are refused everywhere", () => {
  assert.equal(parsePilotForm(form({ name: "Pat\nLee" })).ok, false);
  assert.equal(parsePilotForm(form({ erp: "Net\u2028Suite" })).ok, false);
  assert.equal(parsePilotForm(form({ note: "line one\r\nline two" })).ok, true);
  assert.equal(parsePilotForm(form({ note: "bad\u0000byte" })).ok, false);
});

test("each field has a length limit", () => {
  assert.equal(parsePilotForm(form({ name: "n".repeat(121) })).ok, false);
  assert.equal(parsePilotForm(form({ name: "n".repeat(120) })).ok, true);
  assert.equal(parsePilotForm(form({ note: "n".repeat(2001) })).ok, false);
  assert.equal(parsePilotForm(form({ note: "n".repeat(2000) })).ok, true);
});

test("a filled hidden field is read as a bot", () => {
  const out = parsePilotForm(form({ [PILOT_HONEYPOT]: "https://spam.example" }));
  assert.deepEqual([out.ok, out.ok ? "" : out.reason], [false, "bot"]);
});

test("the email has a fixed subject, escapes the visitor's words, and replies to the visitor", () => {
  const out = parsePilotForm(form({ name: "<b>Pat</b>", note: "a & b <script>alert(1)</script>" }));
  assert.ok(out.ok);
  if (!out.ok) return;
  const mail = pilotEmail(out.request, "RebateHQ <hello@mail.rebatehq.app>", "support@rebatehq.app");
  assert.equal(mail.subject, "RebateHQ pilot request");
  assert.equal(mail.reply_to, "pat@example.com");
  assert.deepEqual(mail.to, ["support@rebatehq.app"]);
  assert.ok(!mail.html.includes("<script>") && !mail.html.includes("<b>Pat"));
  assert.ok(mail.html.includes("&lt;script&gt;") && mail.html.includes("a &amp; b"));
  assert.ok(mail.text.includes("Name: <b>Pat</b>"), "the plain text keeps the words as typed");
});

test("a link tag is kept only when it is short and plain, and it marks the subject and body", () => {
  assert.equal(pilotRef("pitch-acme_2"), "pitch-acme_2");
  assert.equal(pilotRef(" test "), "test");
  for (const bad of ["", "a b", "x\r\nBcc: y@z.com", "<b>", "t".repeat(41), "é"]) assert.equal(pilotRef(bad), "", JSON.stringify(bad));
  assert.equal(pilotRef(["test", "x"]), "");
  assert.equal(pilotRef(undefined), "");
  const tagged = parsePilotForm(form({ ref: "test" }));
  assert.ok(tagged.ok);
  if (!tagged.ok) return;
  assert.equal(tagged.ref, "test");
  const mail = pilotEmail(tagged.request, "RebateHQ <hello@mail.rebatehq.app>", "support@rebatehq.app", tagged.ref);
  assert.equal(mail.subject, "RebateHQ pilot request [test]");
  assert.equal(mail.reply_to, "pat@example.com");
  assert.ok(mail.text.endsWith("Link tag: test") && mail.html.includes("Link tag"));
  // A mangled tag never refuses a real request; it is dropped and the subject stays fixed.
  const mangled = parsePilotForm(form({ ref: "x\nBcc: y@z.com" }));
  assert.ok(mangled.ok);
  if (mangled.ok) {
    assert.equal(mangled.ref, "");
    assert.equal(pilotEmail(mangled.request, "a@b.co", "c@d.co", mangled.ref).subject, "RebateHQ pilot request");
  }
});

test("the page accepts only the four known results from the address", () => {
  assert.equal(pilotState("sent"), "sent");
  assert.equal(pilotState("<img src=x>"), null);
  assert.equal(pilotState(["sent", "busy"]), null);
  assert.equal(pilotState(undefined), null);
});

// The route, with Resend replaced by a function. The proxy's origin check is covered by the browser gate.
const post = (body: string, headers: Record<string, string> = {}) => POST(new Request("http://localhost/api/pilot-request", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", ...headers } }));
const where = (r: Response) => r.headers.get("location");
async function withEnv<T>(env: Record<string, string | undefined>, run: () => Promise<T>) {
  const before = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await run(); } finally { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test("route: a valid request sends one email and answers 303 to the form", async () => {
  const sent: { url: string; init: RequestInit }[] = [], realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response("{}", { status: 200 }); }) as typeof fetch;
  try {
    await withEnv({ RESEND_API_KEY: "test-key", EMAIL_FROM: "RebateHQ <hello@mail.rebatehq.app>", RESEND_API_URL: undefined, PILOT_REQUEST_TO: undefined }, async () => {
      const res = await post(form().toString(), { "x-forwarded-for": "198.51.100.10" });
      assert.equal(res.status, 303);
      assert.equal(where(res), "/walkthrough?pilot=sent#pilot-request");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].url, "https://api.resend.com/emails");
      const mail = JSON.parse(String(sent[0].init.body));
      assert.deepEqual(mail.to, ["support@rebatehq.app"]);
      assert.equal(mail.reply_to, "pat@example.com");
    });
  } finally { globalThis.fetch = realFetch; }
});

test("route: a tagged test request reaches support with the tag in the subject and replies to the visitor", async () => {
  const sent: RequestInit[] = [], realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => { sent.push(init); return new Response("{}", { status: 200 }); }) as typeof fetch;
  try {
    await withEnv({ RESEND_API_KEY: "test-key", EMAIL_FROM: "RebateHQ <hello@mail.rebatehq.app>", RESEND_API_URL: undefined, PILOT_REQUEST_TO: undefined }, async () => {
      const res = await post(form({ ref: "test", email: "visitor@example.com" }).toString(), { "x-forwarded-for": "198.51.100.20" });
      assert.equal(where(res), "/walkthrough?pilot=sent#pilot-request");
      const mail = JSON.parse(String(sent[0].body));
      assert.deepEqual([mail.to, mail.reply_to, mail.subject], [["support@rebatehq.app"], "visitor@example.com", "RebateHQ pilot request [test]"]);
    });
  } finally { globalThis.fetch = realFetch; }
});

test("route: bad input, a bot, a missing email service and a failing provider each answer without sending the wrong thing", async () => {
  const sent: string[] = [], realFetch = globalThis.fetch;
  let status = 200;
  globalThis.fetch = (async (url: string) => { sent.push(url); return new Response("{}", { status }); }) as typeof fetch;
  try {
    await withEnv({ RESEND_API_KEY: "test-key", EMAIL_FROM: "x@mail.rebatehq.app", RESEND_API_URL: undefined }, async () => {
      assert.equal(where(await post(form({ email: "nope" }).toString(), { "x-forwarded-for": "198.51.100.11" })), "/walkthrough?pilot=invalid#pilot-request");
      // A bot is told it worked, and nothing is sent.
      assert.equal(where(await post(form({ [PILOT_HONEYPOT]: "x" }).toString(), { "x-forwarded-for": "198.51.100.12" })), "/walkthrough?pilot=sent#pilot-request");
      assert.equal(where(await post(JSON.stringify(good), { "x-forwarded-for": "198.51.100.13", "content-type": "application/json" })), "/walkthrough?pilot=invalid#pilot-request");
      assert.equal(sent.length, 0);
      status = 500;
      assert.equal(where(await post(form().toString(), { "x-forwarded-for": "198.51.100.14" })), "/walkthrough?pilot=unavailable#pilot-request");
    });
    await withEnv({ RESEND_API_KEY: undefined, EMAIL_FROM: undefined }, async () => {
      assert.equal(where(await post(form().toString(), { "x-forwarded-for": "198.51.100.15" })), "/walkthrough?pilot=unavailable#pilot-request");
    });
  } finally { globalThis.fetch = realFetch; }
});

test("route: the sixth request from one address in an hour is refused before it is read", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response("{}", { status: 200 }); }) as typeof fetch;
  try {
    await withEnv({ RESEND_API_KEY: "test-key", EMAIL_FROM: "x@mail.rebatehq.app", RESEND_API_URL: undefined }, async () => {
      const answers: (string | null)[] = [];
      for (let i = 0; i < 6; i++) answers.push(where(await post(form().toString(), { "x-forwarded-for": "198.51.100.99" })));
      assert.deepEqual(answers.slice(0, 5), Array(5).fill("/walkthrough?pilot=sent#pilot-request"));
      assert.equal(answers[5], "/walkthrough?pilot=busy#pilot-request");
      assert.equal(calls, 5);
    });
  } finally { globalThis.fetch = realFetch; }
});
