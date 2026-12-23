// Shared by the PR 3.5 tests: an Owner, a Pricing Owner and a Sales Rep who all hold the same five prices.
import { rows as q } from "./duckdb-node";
import { due, workspace } from "./send-workspace";

export type Workspace = Awaited<ReturnType<typeof workspace>>; export type Person = Workspace["people"][number];
export const count = (p: Person, table: string, where = "TRUE") => Number(q(p.c, `SELECT count(*) AS n FROM ${table} WHERE ${where}`)[0].n);
export const prices = (p: Person) => count(p, "price_matrix");
export const value = (p: Person, id: string) => q(p.c, `SELECT price::VARCHAR AS p FROM price_matrix WHERE product_id='${id}'`)[0]?.p;
/** Sends what is waiting now. */
export const send = async (p: Person) => { due(p.s); await p.tick(); };
/** One edit command: the change, then what the dispatcher does after it. */
export const change = async (p: Person, sql: string) => { p.c.query(sql); await p.s.sharedChanged(); };
export const setPrice = (p: Person, id: string, cents: number) => change(p, `UPDATE price_matrix SET price=${cents} WHERE product_id='${id}'`);
/** Everyone looks twice, so what one sends reaches the others. */
export const settle = async (w: Workspace) => { for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); };
export const start = async (roles: Parameters<typeof workspace>[0] = ["owner", "pricing_owner", "sales_rep"]) => { const w = await workspace(roles); await settle(w); return w; };
/** The history a vault holds for a pack: who, before and after. */
export const history = (p: Person, pack = "book", part = 2) => q(p.c, `SELECT row_json FROM shared_pack_rows WHERE pack='${pack}' AND part=${part}`).map(r => JSON.parse(String(r.row_json)) as (string | null)[]).sort((a, b) => Number(a[3]) - Number(b[3])).map(r => ({ by: r[5], kind: r[7], before: r[8] ? JSON.parse(r[8])[0]?.[5] : null, after: r[9] ? JSON.parse(r[9])[0]?.[5] : null, at: Number(r[3]) }));
/** How many versions were ever sent, so a test can say that nothing new was: old ones are dropped, the numbers go on. */
export const sentCount = async (w: Workspace) => Number((await w.db.query("SELECT sum(v)::int AS n FROM (SELECT max(version) AS v FROM public.relay_pack_version GROUP BY pack) x")).rows[0].n);
