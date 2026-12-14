// 8 Dec 2026 team test: the logo no longer locks the vault, and a role change says it is only a draft and where to publish it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { en } from "../lib/i18n/locales/en";
import { es } from "../lib/i18n/locales/es";
import { fr } from "../lib/i18n/locales/fr";

const read = (path: string) => readFileSync(path, "utf8");

test("the logo in the vault shell stays in the app (a full-page link to /home reloads the page and locks the vault)", () => {
  const src = read("components/local/VaultApp.tsx");
  assert.doesNotMatch(src, /<a href="\/home" className=\{sh\.brand\}/, "no full-page link on the logo");
  assert.match(src, /<a href="#home" className=\{sh\.brand\} data-testid="brand-home" onClick=\{\(\) => navigate\("#home"\)\}/);
});

test("a pending role draft is announced with a link to the publish step, here and on the sharing grid", () => {
  const people = read("components/local/PeopleView.tsx");
  assert.match(people, /sharing\.draft\s*\n?\s*\? <Notice tone="warn" data-testid="people-draft-pending"/);
  assert.match(people, /href="#settings-sharing"/);
  const grid = read("components/local/ShareGrid.tsx");
  assert.match(grid, /data-testid="share-grid-draft" actions=\{<ButtonLink href="#settings-sharing"/);
  for (const [name, catalog] of Object.entries({ en, es, fr }) as [string, Record<string, unknown>][]) {
    assert.equal(typeof catalog["people.draftPending"], "string", `${name} has people.draftPending`);
    assert.equal(typeof catalog["people.publishKeys"], "string", `${name} has people.publishKeys`);
  }
});

test("no message sends people to the Shared inbox or to Inbox › Sharing, which became Settings › Sharing (15 Dec 2026)", () => {
  for (const [name, catalog] of Object.entries({ en, es, fr }) as [string, Record<string, unknown>][]) {
    for (const [key, value] of Object.entries(catalog)) {
      if (typeof value !== "string") continue;
      assert.doesNotMatch(value, /Shared inbox|shared inbox|Bandeja compartida|bandeja compartida|Boîte partagée|boîte partagée|Inbox › |Bandeja › |Bandeja de entrada › |Boîte de réception › |Boîte › /, `${name}.${key}`);
    }
  }
  assert.match(String(en["people.draftNote"]), /Settings › Sharing/);
});
