// Sharing programme PR 5.2 (24 Dec 2026): the "Who sees what" table as a PDF, built in the vault worker in the user's language and the shared
// document format. It holds roles, names and settings only: no price, no customer and no cost.
import type { Engine } from "../vault/engine";
import { Doc, MUTED, LOSS, GAIN, type Cell } from "../pdf/document";
import { documentBrand } from "../quotes/documents";
import { VAULT_ROLES, type AnyPack } from "../sharing/catalog";
import { ROLE_LABEL } from "../roles/access";
import type { SeesCell, SeesRow, WhoSees } from "../roles/who-sees";
import { date, integer, say, translate, type Locale, type MessageKey, type Params } from "../i18n/core";
import { businessToday } from "../vault/today";

const ROW: Record<SeesRow, MessageKey> = { prices: "sees.row.prices", customers: "sees.row.customers", cost: "sees.row.cost", supplier: "sees.row.supplier", results: "sees.row.results", documents: "sees.row.documents", quotes: "sees.row.quotes", reports: "sees.row.reports" };
const CELL: Record<SeesCell["state"], [MessageKey, MessageKey]> = { yes: ["sees.yes", "sees.yesNote"], read: ["sees.read", "sees.readNote"], off: ["sees.off", "sees.offNote"], never: ["sees.never", "sees.neverNote"], later: ["sees.later", "sees.laterNote"] };
export const ROLE_COL = 62, HEAD_SIZE = 6.5;

export async function whoSeesPdf(e: Engine, sees: WhoSees, names: ReadonlyMap<string, string>, locale: Locale, today = businessToday()) {
  const tr = (k: MessageKey, p?: Params) => translate(locale, k, p), n = (x: number) => integer(locale, x), list = (packs: readonly AnyPack[]) => packs.map(p => tr(`share.pack.${p}` as MessageKey)).join(", ");
  const title = tr("sees.heading"), doc = new Doc({ title, kind: "internal", brand: await documentBrand(e), date: date(locale, today),
    labels: { page: (p, of) => tr("report.page", { page: n(p), pages: n(of) }), footer: tr("templates.footerInternal"), contents: tr("report.contents") } });
  doc.start([tr(sees.own ? "sees.own" : "sees.standard")]);
  const text = (c: SeesCell): Cell => ({ text: tr(CELL[c.state][0]) + (c.without.length ? ". " + tr("sees.without", { packs: list(c.without) }) : ""), bold: c.state === "never", color: c.state === "never" ? LOSS : c.state === "yes" ? GAIN : c.state === "read" ? undefined : MUTED });
  doc.table([{ label: tr("sees.data"), width: doc.W - ROLE_COL * VAULT_ROLES.length }, ...VAULT_ROLES.map(r => ({ label: say(locale, ROLE_LABEL[r]), width: ROLE_COL }))],
    sees.rows.map(row => [{ text: tr(ROW[row.id]), bold: true }, ...VAULT_ROLES.map(r => text(row.cells[r]))]), { size: 7, maxLines: 12, wrapHead: HEAD_SIZE });
  if (sees.people.length) { doc.heading(tr("sees.people")); for (const p of sees.people) { const name = names.get(p.userId) ?? p.userId; doc.para(p.named ? tr("sees.named", { name }) : tr("sees.more", { name, packs: list(p.more) })); } }
  doc.heading(tr("sees.legend"));
  for (const k of Object.keys(CELL) as SeesCell["state"][]) doc.para(`${tr(CELL[k][0])}: ${tr(CELL[k][1])}`);
  doc.para(tr("sees.note"), { color: MUTED });
  return { name: "rebatehq-who-sees-what-" + today + ".pdf", bytes: doc.finish({ subject: title }) };
}
