// PR 1.1 (22 Dec 2026): the vault stays unlocked while someone moves around the app, and locks itself after the time the
// workspace Owner chose. The browser half is scripts/test-settings-navigation.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import type { GridChange, Roster } from "../lib/relay/grid-changes";
import { readFileSync, readdirSync } from "node:fs";
import { duckdbConnection } from "./helpers/duckdb-node";
import { SCHEMA_VERSION, schemaSql, tablesFor, upgradeSql } from "../lib/vault/schema";
import { DEFAULT_IDLE_MINUTES, IDLE_CHOICES, idleField, isIdleMinutes, readIdle } from "../lib/vault/idle";
import { VaultService } from "../lib/vault/service";
import { GridSchema, type Grid } from "../lib/relay/protocol";
import { gridBody } from "../lib/relay/crypto";
import { VAULT_ROLES, RECOMMENDED } from "../lib/sharing/catalog";
import { emptyRelay } from "../lib/relay/session";
import { missedByRouter } from "../components/HistoryBridge";

type Row = Record<string, unknown>;
const ticks = () => VAULT_ROLES.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"];
let made = 0;
/** A service over a real in-memory vault at the current schema, with `role` for the person using it. */
async function fixture(role: string, state?: object) {
  const c = await duckdbConnection(), name = `idle_${Date.now().toString(36)}_${made++}`, me = crypto.randomUUID();
  c.query(`ATTACH ':memory:' AS ${name}; USE ${name};`); c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`);
  c.query(`INSERT INTO role_assignments VALUES('${me}','Me','${role}','${me}','2026-01-01')`);
  if (state) c.query(`INSERT INTO relay_state VALUES(1,'${JSON.stringify(state).replace(/'/g, "''")}')`);
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown> & { idleSet(m: unknown): Promise<unknown>; idleMinutes(): number; mirrorGrid(session: unknown, view: unknown): Promise<void>; ownerGrid(u: string[], g: Grid, r: Roster, c: GridChange[], e: () => null): { grid: Grid }; gridBuilder(): Promise<{ build: (u: string[], g: Grid | null, r: Roster) => Grid }> };
  s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId: me, tenantId: "t" };
  s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" }, writable: true };
  s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined; s.status = async () => ({ idleMinutes: s.idleMinutes() });
  const rows = (sql: string) => c.query(sql).toArray() as Row[];
  return { c, s, me, rows, stored: () => rows("SELECT value FROM workspace_prefs WHERE name='idle_minutes'")[0]?.value };
}

test("the idle lock has four choices, thirty minutes unless chosen, and never more than an hour", () => {
  assert.deepEqual([...IDLE_CHOICES], [5, 10, 30, 60]); assert.equal(DEFAULT_IDLE_MINUTES, 30);
  for (const n of IDLE_CHOICES) { assert.equal(isIdleMinutes(n), true); assert.equal(readIdle(String(n)), n); }
  // Nothing outside the list is a setting, and an unreadable one is the default: never "no lock".
  for (const bad of [0, -5, 1, 29, 61, 120, 1e9, Infinity, NaN, "30", null, undefined, {}, [30], true]) assert.equal(isIdleMinutes(bad), false, String(bad));
  for (const bad of ["", "0", "120", "never", null, undefined, Infinity]) assert.equal(readIdle(bad), 30, String(bad));
});

test("only the Owner sets it, only to one of the choices, and it survives in the vault", async () => {
  const owner = await fixture("owner");
  try {
    await owner.s.idleSet(10); assert.equal(owner.stored(), "10"); assert.equal(owner.s.idleMinutes(), 10);
    for (const bad of [0, 61, "10", null, undefined, { minutes: 10 }]) await assert.rejects(owner.s.idleSet(bad), /Choose 5, 10, 30 or 60/);
    assert.equal(owner.stored(), "10", "a refused value changes nothing");
    assert.equal(owner.rows("SELECT count(*)::INT AS n FROM audit_log WHERE action='workspace.idle_lock_set'")[0].n, 1);
  } finally { owner.c.close(); }
  for (const role of ["pricing_owner", "admin", "sales_manager", "accountant", "sales_rep"]) {
    const other = await fixture(role);
    try { await assert.rejects(other.s.idleSet(60), /Only the workspace Owner/, role); assert.equal(other.stored(), undefined); } finally { other.c.close(); }
  }
});

test("the timers run from the person's last activity, so changing the setting never restarts the wait", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  let locked = 0, warned = 0;
  const s = new VaultService(() => { locked++; }, undefined, undefined, undefined, () => { warned++; }) as unknown as Record<string, unknown> & { touch(): unknown; armIdle(): void };
  s.engine = {}; s.touch();
  t.mock.timers.tick(28 * 60_000); assert.deepEqual([warned, locked], [0, 0]);
  t.mock.timers.tick(60_000 + 1); assert.deepEqual([warned, locked], [1, 0], "a minute's warning");
  t.mock.timers.tick(60_000); assert.equal(locked, 1, "locked after thirty minutes");
  s.touch(); t.mock.timers.tick(20 * 60_000); s.idleChoice = 10; s.armIdle(); t.mock.timers.tick(1);
  assert.equal(locked, 2, "twenty idle minutes are already over a ten-minute limit");
});

test("the choice travels in the Owner's signed grid and nowhere else", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const plain: Grid = { v: "1", namedOwner: null, people: [{ userId: id, role: "owner", extras: [] }], ticks: ticks(), autoJoin: true };
  assert.deepEqual(gridBody(plain).at(-1), "autoJoin", "a grid without the choice signs exactly what it did before");
  assert.deepEqual(gridBody({ ...plain, idleMinutes: 10 }).at(-1), ["idleMinutes", 10], "the choice is part of the signature");
  assert.deepEqual([idleField(30), idleField(5)], [{}, { idleMinutes: 5 }]);
  for (const ok of [5, 10, 30, 60]) assert.equal(GridSchema.safeParse({ ...plain, idleMinutes: ok }).success, true);
  for (const bad of [0, 15, 61, 1440, "10", null]) assert.equal(GridSchema.safeParse({ ...plain, idleMinutes: bad }).success, false, String(bad));
});

test("with sharing on, the Owner's choice joins the next signed grid, renewals keep it, and members follow it", async () => {
  const other = crypto.randomUUID();
  const signedFor = (me: string, role: Grid["people"][number]["role"], idle?: 5 | 10 | 60): Grid => ({ v: "1", namedOwner: null, people: [{ userId: me, role, extras: [] as never[] }, { userId: other, role: role === "owner" ? "sales_rep" as const : "owner" as const, extras: [] as never[] }].sort((a, b) => a.userId < b.userId ? -1 : 1), ticks: ticks(), autoJoin: true, ...(idle ? { idleMinutes: idle } : {}) });
  const state = (g: Grid) => ({ ...emptyRelay(), epochs: [{ epoch: { v: "2", grid: g }, key: "k", packs: {} }], identity: {} });
  const owner = await fixture("owner");
  try {
    const grid = signedFor(owner.me, "owner"), users = grid.people.map(p => p.userId);
    owner.c.query(`INSERT INTO relay_state VALUES(1,'${JSON.stringify(state(grid)).replace(/'/g, "''")}')`);
    await owner.s.idleSet(5);
    const waiting = (JSON.parse(String(owner.rows("SELECT payload FROM relay_state")[0].payload)) as { gridChanges: GridChange[] }).gridChanges;
    assert.deepEqual(waiting.map(c => [c.kind, c.kind === "idle" && c.minutes]), [["idle", 5]], "one change, nothing else in the grid moves");
    const roster = new Map(users.map(u => [u, { access: u === owner.me ? "owner" as const : "manager" as const, hint: null }]));
    const next = (await owner.s.gridBuilder()).build(users, grid, roster); assert.equal(next.idleMinutes, 5, "the Owner's next grid carries it"); assert.deepEqual(next.people, grid.people);
    assert.equal(owner.s.ownerGrid(users, { ...grid, idleMinutes: 60 }, roster, [], () => null).grid.idleMinutes, 60, "a key renewal with nothing waiting keeps the signed choice");
  } finally { owner.c.close(); }
  const member = await fixture("sales_rep");
  try {
    const mirror = (g: Grid) => member.s.mirrorGrid({ grid: () => g }, { devices: [] });
    await mirror(signedFor(member.me, "sales_rep", 10)); assert.equal(member.s.idleMinutes(), 10); assert.equal(member.stored(), "10");
    await mirror(signedFor(member.me, "sales_rep")); assert.equal(member.s.idleMinutes(), 30, "back to the default when the grid no longer names a time");
  } finally { member.c.close(); }
});

test("a vault from before this version gains the settings table and keeps everything else", async () => {
  const c = await duckdbConnection(), name = `idle_up_${Date.now().toString(36)}`;
  try {
    c.query(`ATTACH ':memory:' AS ${name}; USE ${name};`); c.query(schemaSql(26));
    c.query("INSERT INTO products(product_id,description) VALUES('P-1','kept')"); c.query(upgradeSql(26));
    assert.deepEqual(tablesFor(27).filter(t => !tablesFor(26).includes(t)), ["workspace_prefs"]);
    assert.equal((c.query("SELECT description FROM products").toArray() as Row[])[0].description, "kept");
    assert.equal(c.query("SELECT * FROM workspace_prefs").toArray().length, 0);
  } finally { c.close(); }
});

test("Back onto a vault address the router would ignore is handed to the router; every other move is left alone", () => {
  assert.equal(missedByRouter(null, "/home", "/account/users"), true);
  assert.equal(missedByRouter(null, "/home", "/home"), false, "a move between the vault's own pages");
  assert.equal(missedByRouter({ __NA: true }, "/home", "/account/users"), false, "an entry the router wrote itself");
});

test("no component links to an account page or the vault with a plain anchor, which would reload and lock", () => {
  const files = ["components", "components/local", "components/ui"].flatMap(d => readdirSync(d).filter(f => f.endsWith(".tsx")).map(f => `${d}/${f}`));
  for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), /<a\b[^>]*\bhref="\/(account|home)/, file);
  assert.match(readFileSync("components/local/AccountMenu.tsx", "utf8"), /<AppLink href=\{l\.href\}/, "the workspace menu keeps the vault open");
  assert.match(readFileSync("app/layout.tsx", "utf8"), /<HistoryBridge\/>/);
});
