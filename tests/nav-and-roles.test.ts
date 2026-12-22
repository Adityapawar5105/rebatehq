// 8 Dec 2026 team test: the logo no longer locks the vault, and (PR 1.2) a role change needs no publish step.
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

test("PR 1.2: a role change is one confirm; nothing on these screens is a draft or asks for a publish step, and a change that waits says why", () => {
  const people = read("components/local/PeopleView.tsx"), grid = read("components/local/ShareGrid.tsx");
  assert.match(people, /<WaitingNotice waiting=\{waiting\}\/>/); assert.match(grid, /<WaitingNotice waiting=\{state\.waiting\}\/>/);
  for (const [name, catalog] of Object.entries({ en, es, fr }) as [string, Record<string, unknown>][]) {
    for (const reason of ["sending", "device", "access", "offline"]) assert.ok(catalog[`people.waiting.${reason}`], `${name} says why: ${reason}`);
    for (const gone of ["people.draftPending", "people.draftNote", "people.publishKeys", "people.toast.draft", "people.toast.draftBody", "share.grid.saved", "share.grid.draftPending", "share.grid.stale"]) assert.equal(gone in catalog, false, `${name} still has ${gone}`);
  }
  assert.doesNotMatch(people + grid, /draftPending|publishKeys|relayRotate/);
});

test("no message sends people to the Shared inbox or to Inbox › Sharing, which became Settings › Sharing (15 Dec 2026)", () => {
  for (const [name, catalog] of Object.entries({ en, es, fr }) as [string, Record<string, unknown>][]) {
    for (const [key, value] of Object.entries(catalog)) {
      if (typeof value !== "string") continue;
      assert.doesNotMatch(value, /Shared inbox|shared inbox|Bandeja compartida|bandeja compartida|Boîte partagée|boîte partagée|Inbox › |Bandeja › |Bandeja de entrada › |Boîte de réception › |Boîte › /, `${name}.${key}`);
    }
  }
});
