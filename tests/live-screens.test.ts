// Sharing programme PR 3.1 (22 Dec 2026): open pages follow a colleague's change by themselves.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrivals, seenBooks, together, type SeenBook } from "../lib/sharing/live";

const book = (pack: string, version: string, publisher = "Priya", receivedAt = "2026-12-22T10:00:00.000Z", via = "relay"): SeenBook => ({ pack, version, publisher, receivedAt, via });

test("only a copy that is new since the page last looked is news", () => {
  const seen = seenBooks([book("book", "3"), book("guards", "1"), book("items", "9", "File", undefined, "file")]);
  assert.deepEqual([...seen], [["book", "3"], ["guards", "1"]]); assert.equal(arrivals(seen, [book("book", "3"), book("guards", "1")]), null);
  assert.deepEqual(arrivals(seen, [book("book", "4", "Priya", "2026-12-22T10:05:00.000Z"), book("guards", "1")]), { packs: ["book"], publishers: ["Priya"], at: "2026-12-22T10:05:00.000Z" });
  assert.equal(arrivals(seen, [book("items", "10", "File", undefined, "file")]), null, "a file the person imported is not a colleague's change");
  assert.deepEqual(arrivals(seen, [book("book", "3"), book("guards", "1"), book("contracts", "1")])?.packs, ["contracts"], "a pack they did not have before counts");
  assert.equal(arrivals(new Map(), [book("book", "1"), book("items", "1")]), null, "a new member's first data is not a change");
});

test("a second change before the first notice is dismissed joins it, with the newer time and each name once", () => {
  const had = new Map([["items", "1"]]), one = arrivals(had, [book("book", "4", "Priya", "2026-12-22T10:05:00.000Z")])!, two = arrivals(had, [book("guards", "2", "Priya", "2026-12-22T10:01:00.000Z"), book("book", "5", "Adi", "2026-12-22T10:02:00.000Z")])!;
  assert.deepEqual(together(null, one), one); assert.deepEqual(together(one, two), { packs: ["book", "guards"], publishers: ["Priya", "Adi"], at: "2026-12-22T10:05:00.000Z" });
});

test("Pricing and Quotes read again when the vault changes, quietly, and nobody is sent to an Owner-only page for the changes", () => {
  const read = (f: string) => readFileSync("components/local/" + f, "utf8");
  for (const f of ["PricingView.tsx", "PricingTools.tsx", "PricingOps.tsx", "QuotesView.tsx"]) assert.match(read(f), /useLiveReload\(version, ?busy,/, f);
  const app = read("VaultApp.tsx"); for (const view of ["PricingView", "QuotesView", "LiveUpdate"]) assert.match(app, new RegExp(`<${view}[^>]*version=\\{`), view);
  assert.ok(!read("SharedBanner.tsx").includes("#settings-grid"), "the sharing page is for Owners; the change list is on the page itself");
  assert.match(read("LiveUpdate.tsx"), /<div role="status">/);
});
