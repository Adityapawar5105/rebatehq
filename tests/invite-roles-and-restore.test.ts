// 10 Dec 2026 team test (batch B): invitations offer the RebateHQ roles, and Settings can restore a backup into an unlocked vault.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCESS_FOR, INVITE_ROLES, isInviteRole, readInviteRoles, rememberInviteRole } from "../lib/invite-roles";
import { InviteSchema } from "../lib/validators";
import { roleConflict } from "../lib/team";
import { ROLES, ACTIONS } from "../lib/roles/access";
import { GOVERNED } from "../lib/sharing/governed";

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m }; };

test("the invite form offers every RebateHQ role except Owner, and each one maps to workspace access the server accepts", () => {
  assert.deepEqual([...INVITE_ROLES].sort(), ROLES.map(r => r.id).filter(id => id !== "owner").sort(), "six roles, Owner left to a promotion after joining");
  for (const role of INVITE_ROLES) {
    const access = ACCESS_FOR[role];
    assert.ok(InviteSchema.safeParse({ email: "a@b.co", role: access }).success, `${role} maps to ${access}, which the invitation API accepts`);
    assert.equal(roleConflict(role, false, access), null, `${role} is allowed at ${access} access (the signed-grid rule)`);
  }
  assert.equal(ACCESS_FOR.pricing_owner, "manager", "a publishing role needs Owner or Manager access");
});

test("a role the server could not store is remembered per workspace and email, and unreadable or unknown values are ignored", () => {
  const s = store();
  rememberInviteRole(s, "t1", " Jack@Example.com ", "pricing_manager");
  rememberInviteRole(s, "t1", "kim@example.com", "accountant");
  assert.deepEqual(readInviteRoles(s, "t1"), { "jack@example.com": "pricing_manager", "kim@example.com": "accountant" });
  assert.deepEqual(readInviteRoles(s, "t2"), {}, "another workspace has its own suggestions");
  s.raw.set("rebatehq.inviteRoles.t3", JSON.stringify({ "x@y.co": "owner", "z@y.co": "nonsense", "ok@y.co": "sales_rep" }));
  assert.deepEqual(readInviteRoles(s, "t3"), { "ok@y.co": "sales_rep" }, "Owner and unknown roles are never suggested");
  s.raw.set("rebatehq.inviteRoles.t4", "{not json");
  assert.deepEqual(readInviteRoles(s, "t4"), {});
  assert.equal(isInviteRole("owner"), false);
});

test("the people list shows the invited role as a suggestion until a role is assigned", () => {
  const people = readFileSync("components/local/PeopleView.tsx", "utf8");
  assert.match(people, /const hint = v \? undefined : m\.hint \?\? invited\[m\.email\.toLowerCase\(\)\]/, "the server's label first: it is the same in every browser");
  assert.match(people, /suggested: !!hint/);
  assert.match(readFileSync("components/InviteForm.tsx", "utf8"), /await sendInvite\(tenantId, email, role\)/); assert.match(people, /await sendInvite\(tenantId!, email, role\)/);
  const form = readFileSync("lib/team-client.ts", "utf8"); // PR 5.1a: the account page and the People page send the same request
  assert.match(form, /body: JSON\.stringify\(\{ email, role: ACCESS_FOR\[role\], rebatehqRole: role \}\)/, "the server receives the workspace access and the role label");
  assert.match(form, /if \(!x\.roleStored\) rememberInviteRole\(window\.localStorage, tenantId, email, role\)/, "this browser remembers it only while the server cannot");
});

test("restore from Settings: Owner/Admin only, a write, refused on a receiving seat, and ordered so a bad backup changes nothing", () => {
  assert.deepEqual(ACTIONS.backupReplace, { cap: "backup", mode: "write" });
  assert.equal(GOVERNED.backupReplace, "any", "a receiving seat's shared rows must not be wiped");
  const src = readFileSync("lib/vault/service.ts", "utf8");
  const body = src.slice(src.indexOf("async backupReplaceNow("), src.indexOf("async verify()"));
  const at = (needle: string) => { const i = body.indexOf(needle); assert.ok(i > 0, needle); return i; };
  assert.ok(at("decrypt(file, passphrase") < at("await this.dispose()"), "the backup is authenticated before the current vault is closed");
  assert.ok(at("verifyAudit(this.engine)") < at("this.dirty = true; await this.save()"), "the backup is checked before anything is written");
  assert.ok(at("this.dirty = true; await this.save()") < at("dropOlder()"), "older snapshots are removed only after the restored one is saved");
  assert.match(body, /backup\.replaceKeptCurrent/, "an unusable backup leaves the current snapshots and says so");
});

test("the Settings restore needs a safety copy, a file, the backup passphrase and the typed word, in en, es and fr", () => {
  const ui = readFileSync("components/local/BackupReplace.tsx", "utf8");
  assert.match(ui, /const ready = !!generation && copied && !!file && secret\.length > 0 && typed\.trim\(\)\.toLocaleUpperCase\(\) === word\.toLocaleUpperCase\(\)/);
  assert.match(readFileSync("components/local/BackupView.tsx", "utf8"), /<BackupReplace client=\{client\}/);
  for (const [loc, word] of [["en", "REPLACE"], ["es", "REEMPLAZAR"], ["fr", "REMPLACER"]]) {
    assert.match(readFileSync(`lib/i18n/locales/${loc}.ts`, "utf8"), new RegExp(`"backup\\.replace\\.word": "${word}"`), loc);
  }
});

test("a stale safety copy cannot start a vault replacement",async()=>{
  const {VaultService}=await import("../lib/vault/service");
  for(const state of [{generation:"2",dirty:false},{generation:"1",dirty:true}]){
    const service=Object.assign(new VaultService(()=>undefined),state,{requireEngine:()=>({})});
    await assert.rejects(VaultService.prototype.backupReplace.call(service,new Blob(),"unused","1"),/vault changed/i);
  }
});
