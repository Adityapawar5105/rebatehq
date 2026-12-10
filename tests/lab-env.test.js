// QA 10 Dec 2026, RHQ-01: the worker build must find the public licence key in .env.local, not only in the shell.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { licenceKeyForWorker, LICENCE_KEY_NAME } from "../scripts/lab-env.mjs";

const project = (files) => {
  const root = mkdtempSync(path.join(tmpdir(), "lab-env-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
  return root;
};

test("the shell's key wins over the files", () => {
  const root = project({ ".env.local": `${LICENCE_KEY_NAME}=from-file\n` });
  try { assert.deepEqual(licenceKeyForWorker(root, { [LICENCE_KEY_NAME]: "from-shell" }), { key: "from-shell", source: "the environment" }); }
  finally { rmSync(root, { recursive: true, force: true }); }
});

test("a key that exists only in .env.local is found, and .env.local wins over .env", () => {
  const only = project({ ".env.local": `VAULT_LAB_ENABLED=true\n${LICENCE_KEY_NAME}=abc123==\n` });
  const both = project({ ".env.local": `${LICENCE_KEY_NAME}=local\n`, ".env": `${LICENCE_KEY_NAME}=shared\nOTHER=1\n` });
  const shared = project({ ".env": `${LICENCE_KEY_NAME}="quoted"\n` });
  try {
    assert.deepEqual(licenceKeyForWorker(only, {}), { key: "abc123==", source: ".env.local" });
    assert.deepEqual(licenceKeyForWorker(both, {}), { key: "local", source: ".env.local" });
    assert.deepEqual(licenceKeyForWorker(shared, {}), { key: "quoted", source: ".env" });
  } finally { for (const root of [only, both, shared]) rmSync(root, { recursive: true, force: true }); }
});

test("a lab build with no key anywhere stops with a clear message; other builds embed an empty key as before", () => {
  const lab = project({ ".env.local": "VAULT_LAB_ENABLED=true\n" });
  const plain = project({});
  try {
    assert.throws(() => licenceKeyForWorker(lab, {}), /NEXT_PUBLIC_LICENCE_VERIFY_KEY is not set/);
    assert.throws(() => licenceKeyForWorker(plain, { VAULT_LAB_ENABLED: "true" }), /control-plane-keys/);
    assert.deepEqual(licenceKeyForWorker(plain, {}), { key: "", source: "not set" });
    assert.deepEqual(licenceKeyForWorker(lab, { [LICENCE_KEY_NAME]: "k" }), { key: "k", source: "the environment" });
  } finally { for (const root of [lab, plain]) rmSync(root, { recursive: true, force: true }); }
});
