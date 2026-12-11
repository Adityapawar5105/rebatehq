// Playground: a deterministic, fictional "Industrial Valve & Pipe Distributor" with
// planted margin leaks. Pure generator (seeded PRNG, integer cents); the manifest's
// dollar values are exact sums over the generated rows, for the 4D leak finder.
export const PLAYGROUND_PREFIX = "Playground - ";
/**
 * Which files the vault holds (20 Nov 2026, first-run activation): "empty" (no imported file), "only" (only the
 * Playground's sample files), "mixed" (sample files next to real ones) or "none" (real files only). The screens use
 * it for the Home start card, the sample-data banner and the "Sample data" badge. It carries no business data.
 */
export type SampleState = "empty" | "none" | "only" | "mixed";
export const sampleState = (sample: number, real: number): SampleState => sample && real ? "mixed" : sample ? "only" : real ? "none" : "empty";
export const SAMPLE_COUNTS_SQL = `SELECT count(*) FILTER (WHERE starts_with(name, '${PLAYGROUND_PREFIX}'))::VARCHAR AS sample, count(*) FILTER (WHERE NOT starts_with(name, '${PLAYGROUND_PREFIX}'))::VARCHAR AS real FROM source_files`;
export type PlantedLeak = { id: string; type: "below_floor" | "discount_outlier" | "unrecovered_freight" | "negative_margin" | "below_lower_tier"; description: string; lines: number; cents: string; dollars: string };
export type PlaygroundManifest = { seed: number; skus: number; customers: number; tiers: number; lines: number; months: string; costRise: string; leaks: PlantedLeak[] };
const SEED = 20261104, SKUS = 5000, CUSTOMERS = 400, TIERS = 50, LINES = 120_000;
const CATEGORIES: Array<[string, string, number, number]> = [["Valves", "EA", 8000, 60000], ["Fittings", "EA", 300, 3000], ["Pipe", "FT", 200, 1500], ["Flanges", "EA", 2000, 15000], ["Gaskets", "EA", 100, 1500], ["Fasteners", "BX", 500, 4000], ["Pumps", "EA", 50000, 400000], ["Instrumentation", "EA", 10000, 90000]];
/** Order quantity per line by category: [smallest, how many more at most]. */
const QTY: Record<string, [number, number]> = { Valves: [1, 8], Fittings: [4, 40], Pipe: [20, 200], Flanges: [1, 8], Gaskets: [2, 20], Fasteners: [1, 6], Pumps: [1, 2], Instrumentation: [1, 4] };
/** 11 Dec 2026 QA: supplier cost as a share of list, by category, so margins differ the way they do at a real distributor
 *  (commodity pipe and pumps run thin, gaskets and fasteners rich) instead of every category landing at 18%. */
const COST_SHARE: Record<string, [number, number]> = { Valves: [0.58, 0.14], Fittings: [0.5, 0.14], Pipe: [0.68, 0.12], Flanges: [0.58, 0.12], Gaskets: [0.4, 0.14], Fasteners: [0.44, 0.14], Pumps: [0.7, 0.1], Instrumentation: [0.54, 0.12] };
const BRANCHES: Array<[string, string]> = [["North", "Great Lakes"], ["South", "Gulf Coast"], ["West", "Pacific"]];
function prng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const money = (c: number) => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, "0")}`;
const pad = (n: number, w: number) => String(n).padStart(w, "0");
/** Tier discount in basis points: T01 = 30.00% off list ... T50 = 5.50%. */
export const tierDiscountBp = (tier: number) => 3000 - (tier - 1) * 50;
const pct = (cents: number, bp: number) => Math.round(cents * bp / 10000);
/**
 * The 24 months end with the last full month before `today` (the device's local date, decision D4), so the 90-day
 * cash leak on Home is never empty however old the app is. Every fixed date (cost rise, vendor costs, contract window)
 * moves with them, so the planted leaks are the same rows and cents for any `today`.
 * The committed manifest (tests/fixtures/playground-manifest.json) is the output for PLAYGROUND_REFERENCE_DATE.
 */
export const PLAYGROUND_REFERENCE_DATE = new Date(2026, 10, 15);
export function playgroundMonths(today: Date = new Date()) {
  const last = today.getFullYear() * 12 + today.getMonth() - 1, first = last - 23;
  const ym = (k: number) => `${Math.floor((first + k) / 12)}-${pad(((first + k) % 12) + 1, 2)}`;
  const lastDay = (k: number) => { const n = first + k; return `${ym(k)}-${pad(new Date(Math.floor(n / 12), (n % 12) + 1, 0).getDate(), 2)}`; };
  return { months: Array.from({ length: 24 }, (_, k) => ym(k)), costRise: `${ym(12)}-01`, vendorFrom: `${ym(0)}-01`, contractFrom: `${ym(2)}-01`, contractTo: lastDay(25) };
}
// 11 Dec 2026 QA: realistic names instead of "Valve unit 00001", "Customer 0001 Supply" and "Valves Mills". Picked by
// index arithmetic, not by the seeded random sequence, so every row, amount and planted leak is unchanged. No commas or
// quote marks: the files are plain CSV.
const PICK = <T>(list: readonly T[], n: number) => list[((n % list.length) + list.length) % list.length];
const SIZES = ["1/2 in", "3/4 in", "1 in", "1-1/4 in", "1-1/2 in", "2 in", "2-1/2 in", "3 in", "4 in", "6 in", "8 in"];
const NAMES: Record<string, (i: number) => string> = {
  Valves: i => `${PICK(SIZES, i)} ${PICK(["bronze", "brass", "carbon steel", "316 stainless", "ductile iron", "PVC"], i * 7)} ${PICK(["ball valve", "gate valve", "globe valve", "swing check valve", "butterfly valve"], i * 3)} - ${PICK(["threaded", "flanged", "socket weld", "lug style", "grooved"], i * 5)}`,
  Fittings: i => `${PICK(SIZES, i)} ${PICK(["black iron", "galvanized", "copper", "304 stainless", "PVC Sch 80", "forged steel"], i * 7)} ${PICK(["90-degree elbow", "45-degree elbow", "tee", "coupling", "union", "reducer", "cap", "nipple"], i * 3)}`,
  Pipe: i => `${PICK(SIZES, i)} ${PICK(["carbon steel", "304 stainless", "copper type L", "PVC", "CPVC", "ductile iron"], i * 7)} pipe - ${PICK(["Schedule 40", "Schedule 80", "21 ft random length", "plain end", "threaded and coupled"], i * 3)}`,
  Flanges: i => `${PICK(SIZES, i)} ${PICK(["Class 150", "Class 300", "Class 600"], i * 7)} ${PICK(["weld neck", "slip-on", "blind", "threaded", "socket weld", "lap joint"], i * 3)} flange - ${PICK(["A105 carbon", "316 stainless", "304 stainless"], i * 5)}`,
  Gaskets: i => `${PICK(SIZES, i)} ${PICK(["spiral wound", "PTFE envelope", "EPDM full face", "graphite ring", "neoprene ring", "non-asbestos sheet"], i * 7)} gasket - ${PICK(["Class 150", "Class 300", "Class 600"], i * 3)}`,
  Fasteners: i => `${PICK(["1/2-13", "5/8-11", "3/4-10", "7/8-9", "1-8"], i)} x ${PICK(["3 in", "4 in", "5 in", "6 in"], i * 7)} ${PICK(["B7 stud bolt", "hex bolt", "heavy hex nut", "U-bolt", "anchor bolt"], i * 3)} - box of ${PICK(["25", "50", "100"], i * 5)}`,
  Pumps: i => `${PICK(["1/2", "3/4", "1", "1-1/2", "2", "3", "5", "7-1/2", "10"], i)} HP ${PICK(["end suction centrifugal", "close coupled", "inline circulator", "submersible sump", "vertical multistage", "diaphragm"], i * 7)} pump`,
  Instrumentation: i => `${PICK(["pressure gauge", "pressure transmitter", "bimetal thermometer", "temperature transmitter", "magnetic flow meter", "level switch", "pressure switch"], i)} ${PICK(["0-100 psi", "0-300 psi", "0-1000 psi", "0-250 F", "4-20 mA", "2 in line size", "NEMA 4X"], i * 3)}`,
};
const VENDORS: Record<string, string> = { Valves: "Keystone Valve Works", Fittings: "Summit Fittings Co", Pipe: "Great Lakes Pipe & Tube", Flanges: "Ironbridge Flange", Gaskets: "Sealtek Gasket", Fasteners: "Anchor Bolt & Nut", Pumps: "Crestline Pumps", Instrumentation: "Northgate Instruments" };
const PLACES = ["Ridgeline", "Bayside", "Tri-County", "Keystone", "Lakeshore", "Ironwood", "Summit", "Riverbend", "Granite State", "Prairie", "Cascade", "Harbor Point", "Blue Ridge", "Redstone", "Clearwater", "Pinecrest", "Sterling", "Northfield", "Gulfport", "Copper Canyon", "Eastgate", "Westfield", "Oakmont", "Silver Creek", "Highland", "Bluewater", "Maple Grove", "Stonebridge", "Union", "Liberty", "Pioneer", "Heritage", "Frontier", "Sandhill", "Timberline", "Riverside", "Brookside", "Fairview", "Crescent", "Delta", "Coastal", "Midland", "Capital City", "Great Plains", "Valley", "Twin Rivers", "Hillcrest", "Ashford", "Cedar Point", "Lone Star"];
const TRADES = ["Mechanical", "Plumbing & Heating", "Utilities", "Fire Protection", "Industrial Services", "Water Works", "HVAC", "Process Systems"];
/** Customer k (0-based) of 400: every PLACES x TRADES pair once. */
const customerName = (k: number) => `${PLACES[k % PLACES.length]} ${TRADES[(Math.floor(k / PLACES.length) + (k % PLACES.length) * 3) % TRADES.length]}`;
export function generatePlayground(today: Date = new Date()) {
  const { months, costRise, vendorFrom, contractFrom, contractTo } = playgroundMonths(today);
  const r = prng(SEED), sku = (i: number) => `P-${pad(i, 5)}`, cust = (i: number) => `C-${pad(i, 4)}`;
  const products = Array.from({ length: SKUS }, (_, k) => {
    const i = k + 1, [category, uom, lo, hi] = CATEGORIES[k % CATEGORIES.length], list = Math.round(lo + r() * (hi - lo));
    return { id: sku(i), category, uom, list, cost: Math.round(list * (COST_SHARE[category][0] + r() * COST_SHARE[category][1])), description: NAMES[category](Math.floor(k / CATEGORIES.length)) };
  });
  // L4: twenty Valves SKUs priced on thin margin whose supplier cost rises 12% at the start of month 13 (costRise).
  const thin = new Set(products.filter((p, k) => p.category === "Valves" && k >= 1000).slice(0, 20).map(p => p.id));
  for (const p of products) if (thin.has(p.id)) p.cost = Math.round(p.list * (1 - tierDiscountBp(25) / 10000) * 0.92);
  const customers = Array.from({ length: CUSTOMERS }, (_, k) => { const i = k + 1, [branch, region] = BRANCHES[k % 3]; return { id: cust(i), name: customerName(k), tier: ((i * 7) % TIERS) + 1, branch, region, terms: i % 4 === 0 ? "Net 45" : "Net 30" }; });
  const byId = new Map(customers.map(c => [c.id, c]));
  byId.get("C-0123")!.tier = 40; // L5: assigned T40 but billed at T05
  const GROWTH = new Set(customers.filter((c, k) => k % 7 === 4 && !["C-0007", "C-0042", "C-0123"].includes(c.id)).map(c => c.id));
  const leak = { below_floor: [0, 0], discount_outlier: [0, 0], unrecovered_freight: [0, 0], negative_margin: [0, 0], below_lower_tier: [0, 0] } as Record<PlantedLeak["type"], [number, number]>;
  const sales = ["line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount"];
  let invoice = 100000, left = 0, invCustomer = customers[0], invDate = "";
  for (let line = 1; line <= LINES; line++) {
    if (left === 0) { invoice++; left = 1 + Math.floor(r() * 7); invCustomer = customers[Math.floor(r() * r() * CUSTOMERS)]; const month = months[Math.floor(line / LINES * 24)]; invDate = `${month}-${pad(1 + Math.floor(r() * 28), 2)}`; }
    left--;
    const p = products[Math.floor(r() * SKUS)], c = invCustomer;
    // 11 Dec 2026 QA: quantities by category, so a line looks like a real order (a pump or two, not forty) and the
    // distributor sells about $50 million a year. One random draw per line, as before.
    const [qtyMin, qtySpan] = QTY[p.category], qty = qtyMin + Math.floor(r() * qtySpan);
    const list = p.list * qty, tierBp = tierDiscountBp(c.tier);
    let discount = pct(list, tierBp);
    if (c.id === "C-0007" && p.category === "Valves") { const extra = pct(list, 1800); discount += extra; leak.below_floor[0]++; leak.below_floor[1] += extra; }
    // L2 (revised in 4D): 32% sits off the tier schedule (T01 = 30% is the deepest), so it is an outlier,
    // not a better tier's rate. At 25% it equalled T11's rate exactly and could not be told apart from L5.
    if (c.id === "C-0042") { const want = pct(list, 3200); if (want > discount) { leak.discount_outlier[0]++; leak.discount_outlier[1] += want - discount; discount = want; } }
    if (c.id === "C-0123") { const billed = pct(list, tierDiscountBp(5)); leak.below_lower_tier[0]++; leak.below_lower_tier[1] += billed - discount; discount = billed; }
    let freight = pct(list, 200);
    if (list < 10000) { freight = 1500; leak.unrecovered_freight[0]++; leak.unrecovered_freight[1] += freight; }
    // 11 Dec 2026 QA: about one customer in seven is on a contractor growth rebate of 6% of list. On a deep tier that
    // eats the whole margin, so the whale curve has customers who lose money, as a real distributor's does.
    const rebate = pct(list, (c.tier <= 10 ? 100 : 0) + (GROWTH.has(c.id) ? 600 : 0));
    const raised = thin.has(p.id) && invDate >= costRise, unitCost = raised ? Math.round(p.cost * 1.12) : p.cost, cost = unitCost * qty;
    if (raised) { const loss = cost - (list - discount - freight - rebate); if (loss > 0) { leak.negative_margin[0]++; leak.negative_margin[1] += loss; } }
    sales.push(`${line},INV-${invoice},${p.id},${c.id},${invDate},${qty},${money(list)},${money(discount)},${money(freight)},${money(rebate)},${money(cost)}`);
  }
  // 11 Dec 2026 QA: a real export is never perfectly clean, so the sample brings work for Fix Later. 30 returns (negative
  // quantity and amounts, loadable as credits) and 6 lines with a day that does not exist wait there after the import.
  // They use their own random stream after the 120,000 lines, so the loaded lines and the planted leaks are unchanged.
  const x = prng(SEED + 1), recent = months.slice(-3), thirty = [...months].reverse().find(m => ["04", "06", "09", "11"].includes(m.slice(5)))!;
  for (let k = 0; k < 36; k++) {
    const p = products[Math.floor(x() * SKUS)], c = customers[Math.floor(x() * x() * CUSTOMERS)], qty = QTY[p.category][0] + Math.floor(x() * 2);
    const list = p.list * qty, discount = pct(list, tierDiscountBp(c.tier)), cost = p.cost * qty, day = pad(1 + Math.floor(x() * 28), 2);
    const neg = (cents: number) => cents ? `-${money(cents)}` : "0.00";
    sales.push(k < 30
      ? `${LINES + 1 + k},CR-${pad(5001 + k, 5)},${p.id},${c.id},${recent[k % 3]}-${day},-${qty},${neg(list)},${neg(discount)},0.00,0.00,${neg(cost)}`
      : `${LINES + 1 + k},INV-${invoice + 1 + k},${p.id},${c.id},${thirty}-31,${qty},${money(list)},${money(discount)},${money(pct(list, 200))},0.00,${money(cost)}`);
  }
  const items = ["product_id,description,category,uom,current_cost,list_price", ...products.map(p => `${p.id},${p.description},${p.category},${p.uom},${money(p.cost)},${money(p.list)}`)];
  const custs = ["customer_id,name,tier,branch,region,payment_terms", ...customers.map(c => `${c.id},${c.name},T${pad(c.tier, 2)},${c.branch},${c.region},${c.terms}`)];
  const vendors = ["vendor,product_id,cost,effective_date", ...products.map(p => `${VENDORS[p.category]},${p.id},${money(p.cost)},${vendorFrom}`), ...products.filter(p => thin.has(p.id)).map(p => `${VENDORS[p.category]},${p.id},${money(Math.round(p.cost * 1.12))},${costRise}`)];
  const prices = ["product_id,customer_id,tier,price,valid_from,valid_to", ...products.slice(0, 200).map((p, k) => `${p.id},${cust(k + 1)},,${money(p.list - pct(p.list, tierDiscountBp(byId.get(cust(k + 1))!.tier) + 200))},${contractFrom},${contractTo}`)];
  const describe: Record<PlantedLeak["type"], string> = {
    below_floor: "C-0007 gets an extra 18 points of discount on every Valves line, below its tier floor.",
    discount_outlier: "C-0042 is discounted 32% on everything: far above its tier's peers and deeper than any tier's schedule.",
    unrecovered_freight: "Lines under $100 list carry a flat $15.00 freight that is never billed back.",
    negative_margin: `Twenty thin-margin Valves SKUs keep their price after a 12% supplier cost rise on ${costRise}.`,
    below_lower_tier: "C-0123 is assigned tier T40 but billed at the T05 discount.",
  };
  const manifest: PlaygroundManifest = { seed: SEED, skus: SKUS, customers: CUSTOMERS, tiers: TIERS, lines: LINES, months: `${months[0]} to ${months[23]}`, costRise,
    leaks: (Object.keys(leak) as PlantedLeak["type"][]).map((type, k) => ({ id: `L${k + 1}`, type, description: describe[type], lines: leak[type][0], cents: String(leak[type][1]), dollars: money(leak[type][1]) })) };
  const files = [
    { name: `${PLAYGROUND_PREFIX}item master.csv`, text: items.join("\n") + "\n" },
    { name: `${PLAYGROUND_PREFIX}customers.csv`, text: custs.join("\n") + "\n" },
    { name: `${PLAYGROUND_PREFIX}vendor costs.csv`, text: vendors.join("\n") + "\n" },
    { name: `${PLAYGROUND_PREFIX}price list.csv`, text: prices.join("\n") + "\n" },
    { name: `${PLAYGROUND_PREFIX}sales history ${months[0]} to ${months[23]}.csv`, text: sales.join("\n") + "\n" },
  ];
  return { files, manifest };
}

/**
 * 11 Dec 2026 QA: three customer rebate programs for the last 12 months of the sample, so Customer rebates has
 * something true to show. CR-1013-GROWTH mirrors the website's example (2% from $250,000 and 3% from $400,000 of spend,
 * retroactive) and C-0013 has reached the second tier; C-0064 has just passed the $300,000 loyalty threshold; C-0045
 * is about $13,000 short of its volume program's second tier. The programs are "additional" (not on invoices), so they
 * lower these customers' pocket margin. The three customers never buy the 20 Valves SKUs whose cost rose (planted leak
 * L4), so the planted leaks stay exactly as the manifest states. Loaded only where customer rebates exist (not Starter).
 */
export function playgroundRebateFile(today: Date = new Date()) {
  const { months } = playgroundMonths(today), from = `${months[12]}-01`, last = months[23], [y, m] = last.split("-").map(Number);
  const to = `${last}-${pad(new Date(y, m, 0).getDate(), 2)}`;
  const row = (id: string, party: string, rate: string, threshold: string, upTo: string, mode: string) => `${id},${party},customer,${rate},${threshold},${upTo},${from},${to},${mode},additional`;
  const text = ["program_id,party,party_type,rate_percent,threshold_amount,to_amount,period_start,period_end,calculation_mode,rebate_treatment",
    row("CR-1013-GROWTH", "C-0013", "2", "250000.00", "400000.00", "retroactive"), row("CR-1013-GROWTH", "C-0013", "3", "400000.00", "", "retroactive"),
    row("CR-1045-VOLUME", "C-0045", "1", "0.00", "300000.00", "incremental"), row("CR-1045-VOLUME", "C-0045", "1.5", "300000.00", "", "incremental"),
    row("CR-1064-LOYALTY", "C-0064", "2.5", "300000.00", "", "retroactive")].join("\n") + "\n";
  return { name: `${PLAYGROUND_PREFIX}customer rebate agreements.csv`, text };
}
