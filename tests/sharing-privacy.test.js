// The privacy scan of the two-account test (scripts/sharing-privacy.mjs) must end, and must still find a marker, when a page is left while
// its requests are open: the browser never reports the full headers of those (PR 3.5).
const test = require("node:test"), assert = require("node:assert/strict"), { EventEmitter } = require("node:events");

const MARK = "SHAREMARK-TEST-1A2B", NEVER = new Promise(() => {});
const setUp = async (limit) => {
  const { observe } = await import("../scripts/sharing-privacy.mjs"), context = new EventEmitter(), page = new EventEmitter(), main = { page: () => page }; page.mainFrame = () => main; context.pages = () => []; context.cookies = async () => [];
  const verify = observe(context, [MARK], limit); context.emit("page", page);
  const request = (headers, full, navigation = false) => context.emit("request", { url: () => "http://localhost/api", method: () => "GET", headers: () => headers, allHeaders: () => full, postDataBuffer: () => null, frame: () => main, isNavigationRequest: () => navigation });
  const upload = body => context.emit("request", { url: () => "http://localhost/storage/v1/object/relay-packs/t/book/v/0", method: () => "POST", headers: () => ({}), allHeaders: async () => ({}), postDataBuffer: () => body, frame: () => main, isNavigationRequest: () => false });
  return { request, upload, verify, leave() { request({}, Promise.resolve({}), true); page.emit("domcontentloaded"); } };
};
const said = verify => verify(null, "t").then(() => "", e => e.message), quiet = async f => { const real = console.error; console.error = () => {}; try { return await f(); } finally { console.error = real; } };

test("a request that was open when its page was left is not waited for, and what it sent is scanned", { timeout: 20000 }, () => quiet(async () => {
  const a = await setUp(10000); a.request({ "x-a": "1" }, NEVER); a.leave(); assert.doesNotMatch(await said(a.verify), /could not complete|headers/);
  const b = await setUp(10000); b.request({ "x-a": MARK }, NEVER); b.leave(); assert.match(await said(b.verify), /appeared in request headers/);
}));

test("a request of the page that is open must end: it fails the check by name, and the full headers of the others are scanned", { timeout: 20000 }, () => quiet(async () => {
  const a = await setUp(1500); a.leave(); a.request({}, NEVER); assert.match(await said(a.verify), /inspection could not complete/);
  const c = await setUp(1500); c.upload(null); assert.match(await said(c.verify), /upload of shared data could not be looked into/); const d = await setUp(1500); d.upload(Buffer.from(MARK)); assert.match(await said(d.verify), /request body|request bodies/);
  const b = await setUp(1500); b.request({}, Promise.resolve({ authorization: MARK })); assert.match(await said(b.verify), /appeared in request headers/);
}));
