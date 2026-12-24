import { plainText } from "../../lib/i18n/core";
import { backupConfig, storeBackupConfig } from "../../lib/vault/backup";
import { dispatch } from "../../lib/vault/dispatch";
// Test-only worker, bundled under test-results and intercepted by Playwright.
// It is never included by the production asset build or exposed by app routes.
import { VaultService as ProductionVaultService } from "../../lib/vault/service";
import { VaultStorage, storageStatus } from "../../lib/vault/storage";
import { openMemory, snapshotBytes, closeMemory, makeWritable } from "../../lib/vault/engine";
import { appendAudit, GENESIS, verifyAudit } from "../../lib/vault/audit";
import { V1_SQL, SCHEMA_VERSION } from "../../lib/vault/schema";
import { sqlText } from "../../lib/spike/exact";
import { deriveKey, encrypt, decrypt } from "../../lib/vault/crypto";
import { ingest } from "../../lib/vault/ingest";
import * as duckdb from "@duckdb/duckdb-wasm";
import JSZip from "jszip";
import * as fx from "../helpers/studio-fixtures";
import { lineFromCents } from "../../lib/margin/engine";
import { rha } from "../../lib/margin/decimal";
import { findLeaks, hitKinds, hitRows } from "../../lib/margin/leaks";
import { REBUILD_SQL, findDifferences } from "../../lib/margin/aggregate";
import { rebuildAccruals } from "../../lib/rebate/store";
import { pickupConfig, storePickupConfig } from "../../lib/vault/folder";
import { moneyText } from "../../lib/spike/exact";
import { ensureParquet } from "../../lib/vault/parquet-engine";
import { printReport, priceListPdf } from "../helpers/converter-fixtures";
import { makePdf } from "../helpers/pdf";
import { copyKey, openPiece } from "../../lib/vault-sync/pieces";
import { SyncError, type SyncTransport } from "../../lib/vault-sync/upload";
// Test-only signed metadata. Private test key is injected into this intercepted test bundle only.
const RECOVERY = "0123456789ABCDEF0123456789ABCDEF01234567";
class VaultService extends ProductionVaultService {
 override create(passphrase:string,tier:Parameters<ProductionVaultService["create"]>[1],ownerName?:string,recovery=RECOVERY){return super.create(passphrase,tier,ownerName,recovery);}
 override async init(scope:import('../../lib/vault/protocol').Scope){
  await super.init(scope);
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(process.env.TEST_LICENCE_PRIVATE_KEY!),c=>c.charCodeAt(0)),'Ed25519',false,['sign']);
  const issued=Math.floor(Date.now()/1000),payload=JSON.stringify({v:1,sub:scope.userId,workspace:scope.tenantId,device:'test-only',tier:'scale',state:'active',issued,expires:issued+3600,offlineUntil:issued+86400,reason:''});
  const bytes=new Uint8Array(await crypto.subtle.sign('Ed25519',key,new TextEncoder().encode(payload)));
  return this.licenceSet({payload,signature:btoa(String.fromCharCode(...bytes))},'test-only',false);
 }
}
const labScope = { userId: "synthetic-lab-user", tenantId: "synthetic-lab-workspace" };
const fixtureScope = { userId: "synthetic-v1-fixture-user", tenantId: "synthetic-v1-fixture-workspace" };
const secret = "synthetic-local-vault-passphrase";
const assert = (value: unknown, message: string) => { if (!value) throw new Error(message); };
async function reset(scope: typeof labScope) {
  const storage = await VaultStorage.open(scope);
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("rebatehq-vaults");
  await root.removeEntry(storage.scope, { recursive: true });
}
async function fixture() {
  const storage = await VaultStorage.open(fixtureScope), engine = await openMemory();
  await engine.conn.query(`${V1_SQL} INSERT INTO vault_meta VALUES (1,1,'starter',${sqlText(storage.scope)},${sqlText(GENESIS)},0)`);
  await appendAudit(engine, "vault.created", { schema_version: "1", fixture: "committed synthetic compatibility fixture" });
  const file = new File(["line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount\n1,1,1,2025-01-01,1,12.50,0.50,0.25,0.00,8.00\n"], "synthetic-v1.csv");
  await ingest(engine, file, "starter", new AbortController().signal, () => undefined);
  const plain = await snapshotBytes(engine), chunks: Uint8Array<ArrayBuffer>[] = [];
  await encrypt(plain, { async write(b) { chunks.push(new Uint8Array(b)); }, async close() {}, async abort() {} }, await deriveKey(secret), storage.scope, "1");
  plain.fill(0); await closeMemory(engine);
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
async function testFixture(bytes: Uint8Array) {
  await reset(fixtureScope);
  const storage = await VaultStorage.open(fixtureScope), name = "snapshot-00000000-0000-4000-8000-000000000001.enc";
  const stream = await (await storage.directory.getFileHandle(name, { create: true })).createWritable(); await stream.write(new Uint8Array(bytes)); await stream.close();
  const head = await (await storage.directory.getFileHandle("head.json", { create: true })).createWritable(); await head.write(JSON.stringify({ format: 1, current: name, previous: null, sequence: "1", savedAt: "2026-11-03T00:00:00Z" })); await head.close();
  const preflight = await decrypt(new Blob([new Uint8Array(bytes)]), secret, storage.scope);
  const probe = await openMemory(preflight.bytes);
  assert((await probe.conn.query("SELECT schema_version FROM vault_meta")).toArray()[0].schema_version === 1, "Committed fixture is not v1");
  assert((await verifyAudit(probe)).valid, "Committed v1 fixture audit failed");
  await closeMemory(probe);
  const service = new VaultService(() => undefined); await service.init(fixtureScope);
  const result = await service.unlock(secret);
  assert(result.schemaVersion === String(SCHEMA_VERSION) && result.lines === "1", "V1 snapshot did not upgrade with its row intact");
  const agg = (await service.engine!.conn.query("SELECT count(*)::VARCHAR AS n, sum(list_cents)::VARCHAR AS l, max(line_kind) AS k FROM agg_cpm")).toArray()[0];
  assert(agg.n === "1" && agg.l === "1250" && agg.k === "sale", "V1 upgrade must build the margin pre-aggregate from existing lines");
  assert((await service.marginWaterfall()).margin === "375", "Upgraded v1 line waterfall wrong");
  assert((await service.verify()).valid, "V1 upgraded chain failed"); await service.lock(); await service.unlock(secret); await service.lock(); await reset(fixtureScope); return result;
}
async function seed(rows: number) {
  assert(rows === 1_000_000 || rows === 2_000_000, "benchmark scope");
  await reset(labScope);
  const service = new VaultService(() => undefined); await service.init(labScope); await service.create(secret, "professional");
  const engine = service.engine!, source = crypto.randomUUID(), start = performance.now();
  await engine.conn.query(`BEGIN;
INSERT INTO products(product_id) SELECT (i+1)::VARCHAR FROM range(100000)t(i);
INSERT INTO customers(customer_id) SELECT (i+1)::VARCHAR FROM range(2000)t(i);
INSERT INTO source_files VALUES('${source}','synthetic-benchmark.csv','sales_history',0,'2026-11-03');
INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('${crypto.randomUUID()}','${source}',${rows},0,'2026-11-03')`);
  for (let at = 0; at < rows; at += 50_000) await engine.conn.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) SELECT '${source}',i+1,((i%100000)+1)::VARCHAR,((i*13%2000)+1)::VARCHAR,(DATE '2024-01-01'+INTERVAL (least(23,(i*24)//${rows})) MONTH)::DATE,(i%5)+1,10000+(i%997)*29,(i%21)*50,100+i%599,CASE WHEN i%7=0 THEN 200 ELSE 0 END,6000+(i%991)*23,i+2 FROM range(${at},${Math.min(rows, at + 50_000)})t(i) ORDER BY 4,5,2`);
  await appendAudit(engine, "fixture.synthetic_benchmark", { rows: String(rows) }); await engine.conn.query("COMMIT");
  // As in the product (commit, then derived totals): rebuilding inside the 2M-line insert transaction cannot spill and exceeds the 512 MB guardrail.
  await engine.conn.query(`BEGIN; ${REBUILD_SQL} COMMIT`);
  (service as unknown as { dirty: boolean }).dirty = true;
  await service.save(); const status = await service.status(); await service.lock();
  return { rows: status.lines, seedAndSaveMs: String(Math.round(performance.now() - start)), storage: await storageStatus() };
}
async function integrity() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  let idle = false;
  // Background warm-up is off here so the injected copy failure hits the synchronous path.
  const service = new VaultService(() => { void service.lock().then(() => { idle = true; }); }, 150, undefined, false);
  await service.init(scope); await service.create(secret, "starter");
  await new Promise(resolve => setTimeout(resolve, 400)); assert(idle && (await service.status()).state === "locked", "Auto-lock failed");
  (service as unknown as { fixedIdleMs: number }).fixedIdleMs = 10000;
  await service.unlock(secret);
  let injected = false;
  // QA 30 Nov 2026: the copy's INSERTs run as pending queries (`send`), so the failure is injected there.
  const send = service.engine!.conn.send.bind(service.engine!.conn);
  service.engine!.conn.send = async function(sql: string) { if (!injected && sql.startsWith("INSERT INTO products SELECT")) { injected = true; throw new Error("simulated first-change copy failure"); } return send(sql); } as typeof send;
  let copyFailed = false; try { await makeWritable(service.engine!); } catch { copyFailed = true; }
  service.engine!.conn.send = send;
  assert(copyFailed && service.engine!.warm !== "writable" && (await service.verify()).valid, "Failed first-change copy altered the readable snapshot");
  await makeWritable(service.engine!);
  const extra = new VaultService(() => undefined, undefined, 500); await extra.init(scope);
  let blocked = false; try { await extra.unlock(secret); } catch (e) { blocked = (e as { code: string }).code === "OTHER_TAB"; }
  assert(blocked, "Second writer was not blocked");
  // A tab reopened right after another closes or crashes waits for the lease instead of failing.
  const waiting = new VaultService(() => undefined, undefined, 5000); await waiting.init(scope);
  const takeover = waiting.unlock(secret); await new Promise(resolve => setTimeout(resolve, 200)); await service.lock();
  await takeover; assert((await waiting.status()).state === "unlocked", "Waiting writer did not take over after the lease was released");
  await waiting.lock(); await service.unlock(secret); await makeWritable(service.engine!);
  await service.engine!.conn.query("UPDATE audit_log SET details='tampered' WHERE sequence=1");
  assert(!(await verifyAudit(service.engine!)).valid, "Audit tampering was not detected");
  await service.lock();
  let wrong = false; try { await service.unlock("deliberately-wrong-passphrase"); } catch { wrong = true; }
  assert(wrong && (await service.status()).state === "locked", "Wrong passphrase was accepted");
  await service.unlock(secret); assert((await service.verify()).valid, "Unsaved tamper altered encrypted snapshot"); await service.lock();
  await service.unlock(secret);
  await makeWritable(service.engine!); await service.engine!.conn.query("BEGIN");
  await appendAudit(service.engine!, "fixture.recovery", { synthetic: "true" }); await service.engine!.conn.query("COMMIT");
  (service as unknown as { dirty: boolean }).dirty = true; await service.save(); await service.lock();
  const head = await service.storage.readHead(), file = await service.storage.file(head!.current), bytes = new Uint8Array(await file.arrayBuffer()); bytes[bytes.length - 1] ^= 1;
  const damaged = await (await service.storage.directory.getFileHandle(head!.current)).createWritable(); await damaged.write(bytes); await damaged.close();
  assert((await service.unlock(secret)).recovered && (await service.verify()).valid, "Corrupt current generation did not recover the retained previous snapshot");
  (service as unknown as { dirty: boolean }).dirty = true;
  service.storage.publish = async () => { throw new Error("simulated quota failure"); };
  assert(await service.autoLock() === false && (await service.status()).state === "locked", "Failed save prevented secure auto-lock");
  await reset(scope);
  return { autoLock: idle, secondWriterBlocked: blocked, tamperDetected: true, wrongPassphraseRejected: wrong, autoLockAfterSaveFailure: true, firstChangeRollback: copyFailed, previousGenerationRecovery: true };
}
async function firstChange(rows: number) {
  // Measurement only: same production unlock, background warm-up, switch and save paths.
  // Updating an existing synthetic product avoids bypassing the import cap.
  const service = new VaultService(() => undefined); await service.init(labScope);
  try {
    const before = await service.unlock(secret), unlocked = performance.now();
    // QA 30 Nov 2026: the copy waits for a quiet moment after unlock; this measurement starts it at once.
    assert(before.lines === String(rows) && service.engine!.warm === "snapshot" && !before.preparing, "First-change benchmark did not start from an untouched read-only snapshot");
    void service.warmNow(); assert((await service.status()).preparing, "The copy for the first change did not start");
    const readStart = performance.now(); assert((await service.status()).lines === String(rows), "Vault not readable during warm-up");
    const readDuringWarmupMs = Math.round(performance.now() - readStart);
    assert(await service.warmup() === true, "Background warm-up failed");
    const warmupMs = Math.round(performance.now() - unlocked); // unlock returned -> background copy done
    const started = performance.now(); await makeWritable(service.engine!);
    await service.engine!.conn.query("BEGIN; UPDATE products SET description='Synthetic first-change measurement' WHERE product_id='1'");
    await appendAudit(service.engine!, "fixture.first_change", { rows: String(rows) }); await service.engine!.conn.query("COMMIT");
    (service as unknown as { dirty: boolean }).dirty = true; await service.save();
    const totalMs = Math.round(performance.now() - started), after = await service.status();
    assert(after.lines === before.lines && after.products === before.products && after.customers === before.customers, "First change altered row counts");
    assert(BigInt(after.auditEntries) === BigInt(before.auditEntries) + BigInt(1) && (await service.verify()).valid, "First change was not audited");
    await service.lock(); await service.unlock(secret);
    const saved = (await service.engine!.conn.query("SELECT description FROM products WHERE product_id='1'")).toArray()[0];
    assert(saved.description === "Synthetic first-change measurement" && (await service.verify()).valid, "First change did not survive encrypted reopen");
    return { rows: String(rows), warmupMs, readDuringWarmupMs, postWarmupFirstChangeMs: totalMs, underTwoSeconds: totalMs < 2000, overTenSeconds: totalMs > 10000, rowCountsUnchanged: true, auditedAndDurable: true };
  } finally { await service.lock(); }
}
const noop = () => undefined, signal = () => new AbortController().signal;
async function rowsOf(service: VaultService, sql: string) { return (await service.engine!.conn.query(sql)).toArray().map(r => ({ ...r })) as Record<string, unknown>[]; }
async function warmup() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "starter");
  await service.studioAdd(fx.monthlyCsvs().slice(0, 2).map(fx.toFile)); await service.studioPlan(signal(), noop); await service.studioCommit(false, noop); await service.lock();
  const status = await service.unlock(secret);
  assert(service.engine!.warm !== "writable" && status.state === "unlocked", "Unlock should return before the background copy finishes");
  // An import started during warm-up waits for it instead of failing.
  await service.studioAdd([fx.toFile(fx.monthlyCsvs()[2])]); await service.studioPlan(signal(), noop);
  const committed = await service.studioCommit(false, noop);
  assert(committed.status.lines === "30" && committed.status.writable && !committed.status.preparing, "Import during warm-up did not commit after the copy");
  await service.lock();
  // A failed background copy falls back to the synchronous copy on first change.
  const original = duckdb.AsyncDuckDB.prototype.connect; let calls = 0;
  duckdb.AsyncDuckDB.prototype.connect = async function (this: duckdb.AsyncDuckDB) { if (++calls === 2) throw new Error("simulated warm-up connection failure"); return original.call(this); };
  try {
    await service.unlock(secret);
    assert(await service.warmup() === false && !(await service.status()).preparing, "Simulated warm-up failure was not reported as settled");
  } finally { duckdb.AsyncDuckDB.prototype.connect = original; }
  await service.studioAdd([fx.toFile(fx.monthlyCsvs()[3])]); await service.studioPlan(signal(), noop);
  const fallback = await service.studioCommit(false, noop);
  assert(fallback.status.lines === "40" && (await service.verify()).valid, "Synchronous fallback after a failed warm-up did not commit");
  await service.lock(); await reset(scope);
  return { importDuringWarmupWaits: true, warmupFailureFallsBack: true };
}
/** Measurement: 1M-line CSV through the full studio path (convert, stage, validate, commit, encrypted save). */
// Separate lab runs so each input shape starts with an empty vault.
async function pilotShape(shape:string) {
  assert(["wide","headers","rejects"].includes(shape),"unknown pilot shape");
  const scope={userId:crypto.randomUUID(),tenantId:crypto.randomUUID()};
  const s=new VaultService(()=>undefined);
  const joined=shape==="headers",wide=shape==="wide",rejects=shape==="rejects";
  const extra=Array.from({length:24},(_,i)=>"detail_"+i);
  const lines=[(joined?"line_id,orderID,product_id,quantity,list_amount,discount_amount,rebate_amount,cost_amount":fx.SALES_HEADER.join(","))+(wide?","+extra.join(","):"")+"\n"];
  const heads=["orderID,customerID,orderDate,freight\n"];
  const suffix=wide?",A12".repeat(extra.length):"";
  for(let i=0;i<1000000;i+=10000){
    let chunk="",orders="";
    for(let j=i;j<i+10000;j++){
      const invoice=Math.floor(j/5)+1;
      if(joined){
        if(j%5===0) orders+=invoice+",C"+invoice%500+",2025-01-01,10\n";
        chunk+=(j+1)+","+invoice+",P"+j%10000+",1,100,10,3,60\n";
      }else{
        chunk+=(j+1)+",P"+j%10000+",C"+invoice%500+",2025-01-01,1,100,10,2,3,"+(rejects&&j%10===9?"INVALID":"60")+suffix+"\n";
      }
    }
    lines.push(chunk);if(joined)heads.push(orders);
  }
  try{
    await s.init(scope);await s.create(secret,"scale","Synthetic operator");
    const files=[new File(lines,"order_details.csv")];
    if(joined)files.push(new File(heads,"orders.csv"));
    lines.length=0;heads.length=0;
    const state=await s.studioAdd(files);
    for(const f of state.files)if(f.needsConfirmation)await s.studioUpdate(f.id,{},undefined,{confirmed:true});
    const report=(await s.studioPlan(signal(),noop)).report!;
    const expected=rejects?900000:1000000;
    assert(report.capOk&&report.usage?.input===1000000&&+report.rejected===1000000-expected,
      "incorrect preflight "+JSON.stringify([report.usage,report.loaded,report.rejected,report.files.map(f=>f.role)]));
    if(rejects){
      let blocked=false;
      try{await s.studioCommit(false,noop);}catch{blocked=true;}
      assert(blocked&&(await s.status()).lines==="0","unacknowledged rejects committed");
    }
    await s.studioCommit(rejects,noop);
    await s.lock();await s.unlock(secret);
    const w=await s.marginWaterfall();
    assert(w.lines===String(expected)&&w.netPocket===String(expected*8500)&&w.margin===String(expected*2500),
      "wrong reopened totals "+JSON.stringify([w.lines,w.netPocket,w.margin]));
    assert((await s.verify()).valid,"invalid audit chain");
    return {shape,bytes:files.reduce((sum,f)=>sum+f.size,0),lines:w.lines,margin:w.margin,rejected:report.rejected};
  }finally{await s.lock().catch(()=>undefined);await reset(scope);}
}

/** Opt-in Scale lifecycle with synthetic data. */
async function scaleLifecycle(mixed = false, single?: number) {
  if (single !== undefined && (mixed || ![100000,500000,1000000].includes(single))) throw Error("Unsupported restore size");
  const batchSize=single??1000000;
  const scope = {userId:"capacity-"+crypto.randomUUID(),tenantId:"capacity-"+crypto.randomUUID()};
  let s = new VaultService(()=>undefined);
  const timings: Record<string,number> = {};
  let stage = "create", start = performance.now();
  const mark = (name:string) => { timings[stage]=Math.round(performance.now()-start);stage=name;start=performance.now(); };
  const verify = async (n:number) => {
    const w=await s.marginWaterfall();
    const signed = mixed && n===2000000 ? 1900000 : n;
    assert(w.lines===String(n) && w.netPocket===String(signed*8500) && w.margin===String(signed*2500), "unreconciled "+JSON.stringify([w.lines,w.netPocket,w.margin]));
    const filtered=await s.marginWaterfall({by:[],to:"2025-12"});
    assert(filtered.lines===String(batchSize) && filtered.margin===String(batchSize*2500),"filtered margin");
    assert((await s.verify()).valid,"invalid audit chain");
  };
  try {
    await s.init(scope); await s.create(secret,"scale","Capacity owner");
    for (const batch of single ? [0] : [0,1,2]) {
      mark("generate"+batch);
      const parts=[fx.SALES_HEADER.join(",")+"\n"];
      const n=batch===2?1:batchSize;
      for(let i=0;i<n;i+=10000) {
        let block="";
        for(let j=i;j<Math.min(n,i+10000);j++) block+=(batch*1000000+j+1)+",P"+j%10000+",C"+j%500+",202"+(5+batch)+"-01-01,"+(mixed && batch===1 && j%20===0?"-1,-100,-10,-2,-3,-60":"1,100,10,2,3,60")+"\n";
        parts.push(block);
      }
      const file=new File(parts, "batch-"+batch+".csv");parts.length=0;
      mark("review"+batch);await s.studioAdd([file]);
      const report=(await s.studioPlan(signal(),noop)).report!;
      if(batch===2) {
        assert(!report.capOk,"line 2,000,001 accepted");await s.studioClear();break;
      }
      const returns=mixed && batch===1 ? 50000 : 0;
      assert(report.usage?.batch===1000000 && report.usage.input===n && report.usage.projected===(batch+1)*n-returns,"preflight count mismatch");
      assert(report.files[0].groups?.reduce((sum,g)=>sum+g.count,0)===returns,"groups must include issues beyond the visible sample");
      assert(report.capOk && report.loaded===String(n-returns) && Number(report.files[0].credits)===returns,report.capMessage??"rows missing");
      mark("save"+batch);const committed=await s.studioCommit(!!returns,noop);
      if(returns){
        mark("credits");
        const candidate=committed.result.returns?.[0];
        assert(candidate && Number(candidate.count)===returns,"missing return offer");
        const result=await s.creditsLoad(candidate!.sourceId);
        assert(Number(result.loaded)===returns && result.stillRejected==="0","credit recovery failed");
      }
      mark("reopen"+batch);await s.lock();await s.unlock(secret);
      mark("verify"+batch);await verify((batch+1)*n);
    }
    mark("backup");
    const backup=new Blob([await (await s.backupExport()).blob.arrayBuffer()]);
    await s.lock();await reset(scope);
    if(single){
      const samples:number[]=[];
      for(let trial=0;trial<3;trial++){
        mark("restore"+trial);
        s=new VaultService(()=>undefined);await s.init(scope);
        await s.backupRestore(backup,secret);
        await verify(single);mark("reset"+trial);
        samples.push(timings["restore"+trial]);
        await s.lock();await reset(scope);
      }
      return {stored:single,bytes:backup.size,samples,medianMs:[...samples].sort((a,b)=>a-b)[1],marginCents:String(single*2500)};
    }
    mark("restore");
    s=new VaultService(()=>undefined);await s.init(scope);
    await s.backupRestore(backup,secret);
    await verify(2000000);mark("done");
    return {timings,bytes:backup.size,stored:2000000,marginCents:mixed?"4750000000":"5000000000",credits:mixed?50000:0,overCapRejected:true};
  } catch(e) {throw Error(stage+" "+JSON.stringify(timings)+" "+String(e));}
  finally {await s.lock().catch(()=>undefined);await reset(scope);}
}

async function studioBenchmark(rows: number) {
  assert(rows === 1_000_000, "benchmark scope");
  const scope = { userId: "bench-" + crypto.randomUUID(), tenantId: "bench-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "professional");
  const parts = [fx.SALES_HEADER.join(",") + "\n"];
  for (let i = 1; i <= rows; i++) parts.push(`${i},P-${i % 90000},C-${i % 2000},2025-${String(1 + i % 12).padStart(2, "0")}-${String(1 + i % 28).padStart(2, "0")},${1 + i % 5},${100 + i % 997}.50,${i % 21}.00,1.25,0.00,${60 + i % 991}.10\n`);
  const file = new File(parts, "synthetic-1m.csv"); parts.length = 0;
  try {
    const t0 = performance.now(); await service.studioAdd([file]); const addMs = Math.round(performance.now() - t0);
    // QA 30 Nov 2026: time each step of the plan, and the slowest SQL statements, so the slowest step is known.
    const conn = service.engine!.conn, original = conn.query.bind(conn), spans: Array<[number, string]> = [];
    conn.query = (async (sql: string) => { const t = performance.now(); try { return await original(sql); } finally { spans.push([performance.now() - t, sql.replace(/\s+/g, " ").slice(0, 90)]); } }) as typeof conn.query;
    let planMs = 0, steps: Record<string, number> = {}, slowest: string[] = [];
    let plan: Awaited<ReturnType<typeof service.studioPlan>>["report"];
    try {
      const t1 = performance.now(); plan = (await service.studioPlan(signal(), noop)).report!; planMs = Math.round(performance.now() - t1);
      steps = { ...(service as unknown as { studio: { timings: Record<string, number> } }).studio.timings };
      slowest = spans.sort((a, b) => b[0] - a[0]).slice(0, 8).map(([ms, sql]) => `${Math.round(ms)}ms ${sql}`);
    } finally { conn.query = original as typeof conn.query; }
    const t2 = performance.now(); const out = await service.studioCommit(false, noop); const commitMs = Math.round(performance.now() - t2);
    assert(plan!.loaded === String(rows) && out.status.lines === String(rows), "1M studio import incomplete");
    return { rows: String(rows), bytes: String(file.size), addMs, convertStageValidateMs: planMs, steps, slowest, commitAndEncryptedSaveMs: commitMs, totalMs: addMs + planMs + commitMs, parseAndLoadUnder10s: addMs + planMs < 10000 };
  } finally { await service.lock(); await reset(scope); }
}
async function studio() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "professional");
  const result: Record<string, unknown> = {};
  const audited = async (step: string) => assert((await service.verify()).valid, `Audit chain invalid after ${step}`);
  // 1. Twelve monthly CSVs plus one XLSX, combined with source tracking.
  const monthly = fx.monthlyCsvs();
  let state = await service.studioAdd([...monthly.map(fx.toFile), fx.toFile(fx.salesXlsx())]);
  assert(state.files.length === 13 && state.files.every(f => f.role === "sales_history" && f.loadable), "Thirteen sales files were not detected as loadable sales history");
  const xlsx = state.files.find(f => f.kind === "xlsx")!;
  assert(xlsx.headerRowNumber === 3 && xlsx.sheets.join() === "Q1 2026,Notes", "XLSX header row or sheet list not detected");
  state = await service.studioPlan(signal(), noop);
  let report = state.report!;
  assert(report.loaded === "130" && report.rejected === "0" && report.files.length === 13, `Combined batch report wrong: ${report.loaded}/${report.rejected}`);
  assert(report.files.find(f => f.name.endsWith(".xlsx"))!.rowsSkipped === "2", "XLSX total and footer rows were not skipped");
  assert(!report.warnings.some(w => /overlap/.test(w)), "Monthly files should not overlap");
  let out = await service.studioCommit(false, noop);
  assert(out.status.lines === "130" && out.status.products === "7" && out.status.customers === "3", "Combined import counts wrong");
  const bySource = await rowsOf(service, "SELECT s.name, count(*)::VARCHAR AS n, min(l.source_row)::VARCHAR AS first, max(l.source_row)::VARCHAR AS last FROM sales_lines l JOIN source_files s ON s.id=l.source_id GROUP BY s.name ORDER BY s.name");
  assert(bySource.length === 13 && bySource.every(r => r.n === "10"), "Each source should keep exactly its ten rows");
  const x = bySource.find(r => String(r.name).endsWith(".xlsx"))!, c = bySource.find(r => r.name === "sales-2025-01.csv")!;
  assert(x.first === "4" && x.last === "13" && c.first === "2" && c.last === "11", "Source rows do not point at the original sheet/file rows");
  await audited("combined import");
  result.combined = { files: 13, rows: 130, sourceRowsExact: true };
  // 2. Re-importing a file: every row already exists, the file looks identical, and dates overlap.
  state = await service.studioAdd([fx.toFile(monthly[0])]); report = (await service.studioPlan(signal(), noop)).report!;
  assert(report.loaded === "0" && report.rejected === "10" && report.files[0].issues[0].message.startsWith("Already loaded"), "Duplicate file was not rejected row by row");
  assert(report.warnings.some(w => /looks identical/.test(w)) && report.warnings.some(w => /overlaps the dates/.test(w)), "Duplicate-file or overlap warning missing");
  let failed = false; try { await service.studioCommit(true, noop); } catch { failed = true; }
  assert(failed, "A batch with no valid rows must not commit"); await service.studioClear();
  // 3. Row-level validation, in-batch duplicates and the explicit rejection acknowledgement.
  const messy = fx.csv([fx.SALES_HEADER, ["900001", "P-1", "C-1", "2026-01-02", "1", "10.00", "0.00", "0.00", "0.00", "5.00"], ["900001", "P-1", "C-1", "2026-01-02", "1", "10.00", "0.00", "0.00", "0.00", "5.00"],
    ["900002", "P-1", "C-1", "2026-01-02", "1", "10.00", "0.00", "0.00", "0.00", "5.00"], ["900002", "P-2", "C-1", "2026-01-02", "1", "10.00", "0.00", "0.00", "0.00", "5.00"],
    ["900003", "P-1", "C-1", "2026-02-30", "1", "12.345", "0.00", "0.00", "0.00", "5.00"], ["900004", "", "C-1", "2026-01-02", "1", "1,000.00", "0.00", "0.00", "0.00", "5.00"], ["Total", "", "", "", "", "40.00"]]);
  state = await service.studioAdd([new File([messy], "messy-checks.csv")]); report = (await service.studioPlan(signal(), noop)).report!;
  const issues = report.files[0].issues, has = (row: number, column: string, start: string) => issues.some(i => i.row === row && i.column === column && i.message.startsWith(start));
  assert(report.loaded === "2" && report.rejected === "4" && report.files[0].rowsSkipped === "1", `Validation counts wrong: ${report.loaded}/${report.rejected}`);
  assert(has(3, "", "Exact copy") && has(5, "", "Repeats the key") && has(6, "D", "Use a real date in YYYY-MM-DD") && has(7, "B", "product_id is required"), `Issue locations wrong: ${issues.map(i => `${i.row}:${i.column}`).join(" | ")}`);
  failed = false; try { await service.studioCommit(false, noop); } catch (e) { failed = /Confirm that rejected rows/.test((e as Error).message); }
  assert(failed, "Rejected rows must need an explicit acknowledgement");
  out = await service.studioCommit(true, noop);
  assert(out.status.lines === "132", "Acknowledged partial import did not load exactly the valid rows");
  const stored = await rowsOf(service, "SELECT count(*)::VARCHAR AS n FROM import_issues i JOIN source_files s ON s.id=i.source_id WHERE s.name='messy-checks.csv'");
  assert(stored[0].n === "4", "Every rejected row must be stored as an open issue");
  await audited("partial import");
  result.validation = { loaded: 2, rejected: 4, skipped: 1, issuesStored: 4 };
  // 4. Removing a source removes exactly its rows; others are untouched.
  let sources = await service.sources();
  const march = sources.find(s => s.name === "sales-2025-03.csv")!, before = await rowsOf(service, "SELECT source_id, count(*)::VARCHAR AS n FROM sales_lines GROUP BY source_id ORDER BY source_id");
  const removed = await service.sourceRemove(march.id);
  const after = await rowsOf(service, "SELECT source_id, count(*)::VARCHAR AS n FROM sales_lines GROUP BY source_id ORDER BY source_id");
  assert(removed.status.lines === "122" && removed.cleanup, "Remove did not delete exactly ten rows");
  assert(JSON.stringify(after) === JSON.stringify(before.filter(r => r.source_id !== march.id)), "Removing one source changed other sources");
  assert((await rowsOf(service, `SELECT count(*)::VARCHAR AS n FROM source_files WHERE id='${march.id}'`))[0].n === "0", "Removed source record remains");
  await audited("remove");
  // 5. Replace: the April file's rows are swapped for a corrected five-row version in one step.
  const april = sources.find(s => s.name === "sales-2025-04.csv")!;
  state = await service.studioAdd([new File([fx.csv([fx.SALES_HEADER, ...fx.salesRows(4000, 5, "2025-04")])], "sales-2025-04-corrected.csv")], april.id);
  report = (await service.studioPlan(signal(), noop)).report!;
  assert(report.replaces === april.id && report.loaded === "5" && !report.warnings.some(w => /overlaps the dates of sales-2025-04.csv/.test(w)), "Replacement plan wrong (its own old rows must not count as duplicates)");
  out = await service.studioCommit(false, noop);
  sources = await service.sources();
  assert(out.status.lines === "117" && !sources.some(s => s.id === april.id) && sources.some(s => s.name === "sales-2025-04-corrected.csv" && s.rowsLoaded === "5"), "Replace did not swap exactly the old rows");
  await audited("replace");
  result.removeReplace = { removedRows: 10, replacedRows: "10 -> 5" };
  // 6. XLS item master, ODS customers, XLSB vendor costs, JSON prices and XML rebates in one batch.
  state = await service.studioAdd([fx.itemMasterXls(), fx.customersOds(), fx.vendorXlsb(), fx.priceJson(), fx.rebateXml()].map(fx.toFile));
  // The JSON's nested "terms.qty_break" is a partial match for qty_break, so it must be confirmed.
  const priceFile = state.files.find(f => f.kind === "json")!;
  assert(priceFile.needsConfirmation && priceFile.fields.find(m => m.field === "qty_break")!.header === "terms.qty_break", "Partial header match should be suggested and need confirmation");
  state = await service.studioUpdate(priceFile.id, {}, undefined, { confirmed: true });
  const roles = Object.fromEntries(state.files.map(f => [f.kind, f.role]));
  assert(roles.xls === "item_master" && roles.ods === "customer_list" && roles.xlsb === "vendor_cost" && roles.json === "price_list" && roles.xml === "rebate_agreement", `Role detection wrong: ${JSON.stringify(roles)}`);
  report = (await service.studioPlan(signal(), noop)).report!;
  assert(report.loaded === "9" && report.rejected === "2" && report.warnings.some(w => /Check the calculation mode/.test(w)), `Mixed batch report wrong: ${report.loaded}/${report.rejected}`);
  out = await service.studioCommit(true, noop);
  assert((await service.rebateState()).programs.length===0&&(await service.fixGroups()).some(g=>g.role==='rebate_agreement'&&g.code==='calculation_mode:invalid'),'Old six-column terms must stay in Fix Later, not activate with guessed treatment');
  const p1 = (await rowsOf(service, "SELECT description, uom, current_cost::VARCHAR AS cost, list_price::VARCHAR AS price, source_id IS NOT NULL AS owned FROM products WHERE product_id='P-1'"))[0];
  assert(p1.description === "Brass gate valve 1in" && p1.cost === "6120" && p1.price === "12550" && p1.owned === true, "Item master did not update the derived product exactly");
  assert(out.status.products === "8" && out.status.customers === "3", "Item master or customer counts wrong");
  const loadedRows = (await rowsOf(service, "SELECT (SELECT count(*) FROM vendor_costs)::VARCHAR AS v, (SELECT count(*) FROM price_matrix)::VARCHAR AS p, (SELECT name FROM customers WHERE customer_id='C-1') AS c1, (SELECT string_agg(price::VARCHAR, ',' ORDER BY price) FROM price_matrix) AS prices"))[0];
  assert(loadedRows.v === "2" && loadedRows.p === "2" && loadedRows.c1 === "Harbor Mechanical" && loadedRows.prices === "11990,12200", "Vendor, price or customer rows wrong");
  // Removing the item master resets P-1 (still sold) and deletes P-99 (never sold).
  const items = (await service.sources()).find(s => s.name === "item-master.xls")!;
  out = { ...out, status: (await service.sourceRemove(items.id)).status };
  const reset1 = (await rowsOf(service, "SELECT description, current_cost IS NULL AS blank, source_id IS NULL AS derived FROM products WHERE product_id='P-1'"))[0];
  assert(reset1.description === "" && reset1.blank === true && reset1.derived === true && out.status.products === "7", "Item master removal did not restore the derived products exactly");
  await audited("mixed formats and item removal");
  result.formats = { xls: true, ods: true, xlsb: true, json: true, xml: "missing mode/treatment in Fix Later" };
  // 7. Windows-1252 and UTF-16 text.
  state = await service.studioAdd([fx.customers1252(), fx.salesUtf16()].map(fx.toFile));
  const enc = Object.fromEntries(state.files.map(f => [f.name, `${f.settings.encoding}/${f.settings.delimiter}/${f.role}`]));
  assert(enc["customers-1252.txt"] === "windows-1252/;/customer_list" && enc["sales-utf16.csv"] === "utf-16le/,/sales_history", `Encoding detection wrong: ${JSON.stringify(enc)}`);
  const encodedPlan = (await service.studioPlan(signal(), noop)).report!; out = await service.studioCommit(false, noop);
  const c3 = (await rowsOf(service, "SELECT name FROM customers WHERE customer_id='C-3'"))[0]?.name;
  assert(c3 === "Café Supply" && out.status.lines === "120", `Encoded files did not load exactly: lines=${out.status.lines} report=${JSON.stringify(encodedPlan.files.map(f => [f.name, f.rowsLoaded, f.rowsRejected]))}`);
  await audited("encoded files");
  // 8. Conversion trio: XLSX, TSV and a BOM/semicolon/comma-decimal file give identical clean CSV.
  const trio = fx.conversionTrio();
  state = await service.studioAdd([trio.semicolon, trio.tsv, trio.xlsx].map(fx.toFile));
  const semi = state.files.find(f => f.name === trio.semicolon.name)!;
  assert(semi.settings.delimiter === ";" && semi.settings.decimal === "comma" && semi.settings.dateFormat === "DD.MM.YYYY", "Semicolon file settings not detected");
  const texts = await Promise.all(state.files.map(async f => (await service.studioDownload(f.id, signal())).blob.text()));
  assert(texts[0] === texts[1] && texts[1] === texts[2] && texts[0].startsWith('"line_id","product_id"') && texts[0].includes('"125.50"') && texts[0].includes('"2026-03-01"'), "Converted CSVs differ");
  const zip = await JSZip.loadAsync(await (await service.studioZip(signal())).blob.arrayBuffer());
  assert(Object.keys(zip.files).sort().join() === "messy (2).csv,messy-semicolon.csv,messy.csv", `ZIP names wrong: ${Object.keys(zip.files).join()}`);
  // 9. Converter recipe: saved once, applied automatically to a file with the same headers.
  await service.recipeSave(semi.id, "Synthetic ERP semicolon export"); await audited("recipe save"); await service.studioClear();
  const tweaked = new File([trio.semicolon.bytes as Uint8Array<ArrayBuffer>], "next-month.csv");
  state = await service.studioAdd([tweaked]);
  assert(state.files[0].appliedRecipe === "Synthetic ERP semicolon export" && state.recipes.length === 1, "Recipe was not applied to a matching file");
  await service.studioClear();
  assert((await service.verify()).valid, "Audit chain invalid after studio operations");
  const audit = await rowsOf(service, "SELECT action, count(*)::VARCHAR AS n FROM audit_log GROUP BY action ORDER BY action");
  result.audit = Object.fromEntries(audit.map(a => [a.action, a.n]));
  await service.lock(); await service.unlock(secret);
  // 13 + messy-checks - March + (April replaced) + 5 mixed (including rejected agreement) - item master + 2 encoded = 19 sources.
  assert((await service.status()).lines === "120" && (await service.sources()).length === 19, "Studio results did not survive encrypted reopen");
  await service.lock(); await reset(scope);
  return result;
}
async function mapper() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "professional");
  const q = (sql: string) => rowsOf(service, sql), result: Record<string, unknown> = {};
  let state = await service.studioAdd([fx.toFile(fx.retailLike())]);
  let file = state.files[0];
  assert(file.role === "sales_history" && file.erp === "generic" && file.settings.dateFormat === "MM/DD/YYYY", `Retail-like export detected wrongly: ${file.role}/${file.erp}/${file.settings.dateFormat}`);
  assert(file.needsConfirmation && !file.confirmed && !file.loadable, "An inferred mapping must be confirmed before import");
  let blocked = false; try { await service.studioPlan(signal(), noop); } catch (e) { blocked = /confirm it/.test((e as Error).message); }
  assert(blocked, "Planning must refuse an unconfirmed mapping");
  state = await service.studioUpdate(file.id, {}, undefined, { confirmed: true }); file = state.files[0];
  assert(file.loadable, "Confirmed mapping should be loadable");
  const report = (await service.studioPlan(signal(), noop)).report!, rep = report.files[0];
  // 20 good + 2 blank customers + 1 cancellation + 2 duplicates = 25 rows.
  assert(rep.rowsRead === "25" && report.loaded === "20" && report.rejected === "5", `Retail-like counts wrong: ${rep.rowsRead}/${report.loaded}/${report.rejected}`);
  const notes = rep.cleaned.map(c => `${c.field}:${plainText(c.note)}`); // notes are message references (7U)
  assert(notes.includes("sale_date:dropped the time of day") && notes.includes("sale_date:expanded two-digit years") && notes.some(n => n.startsWith("list_amount:removed currency")), `Cleanup notes missing: ${notes.join(" | ")}`);
  await service.studioCommit(true, noop);
  const line = (await q("SELECT invoice_id, product_id, sale_date::VARCHAR AS d, quantity::VARCHAR AS qty, list_cents::VARCHAR AS list, discount_cents::VARCHAR AS disc, cost_cents IS NULL AS no_cost FROM sales_lines WHERE source_row=2"))[0];
  assert(line.invoice_id === "536365" && line.d === "2010-12-01" && line.qty === "1.0000" && line.list === "255" && line.disc === "0" && line.no_cost === true, `First line loaded wrongly: ${JSON.stringify(line)}`);
  const big = (await q("SELECT list_cents::VARCHAR AS list FROM sales_lines WHERE source_row=4"))[0];
  assert(big.list === "382500", "$1,275.00 x 3 should be exactly 3,825.00");
  const tiny = (await q("SELECT list_cents::VARCHAR AS list FROM sales_lines WHERE source_row=5"))[0];
  assert(tiny.list === "170", "0.425 x 4 should round to 1.70");
  // Fix Later: three groups; bulk-fix blank customers, re-check only that group.
  let groups = await service.fixGroups();
  const byCode = Object.fromEntries(groups.map(g => [g.code, g]));
  assert(byCode["customer_id:required"]?.count === "2" && byCode["quantity:negative"]?.count === "1" && byCode["duplicate_row"]?.count === "2", `Fix Later groups wrong: ${groups.map(g => g.code + "=" + g.count).join()}`);
  const rows = await service.fixRows(byCode["customer_id:required"].sourceId, "customer_id:required");
  assert(rows.length === 2 && rows[0].values.find(v => v.field === "customer_id")!.value === "", "Rejected rows should keep their cleaned values");
  await service.fixSet(byCode["customer_id:required"].sourceId, "customer_id:required", "customer_id", "CASH-SALE");
  const re = await service.fixRecheck(byCode["customer_id:required"].sourceId, "customer_id:required");
  assert(re.loaded === "2" && re.status.lines === "22" && re.groups.some(g => g.code === "duplicate_row" && g.count === "2"), "Re-check must load only the fixed group and leave duplicates alone");
  assert((await q("SELECT count(*)::VARCHAR AS n FROM sales_lines WHERE customer_id='CASH-SALE'"))[0].n === "2", "Fixed rows not loaded under CASH-SALE");
  assert((await q("SELECT count(*)::VARCHAR AS n FROM import_issues WHERE status='open'"))[0].n === "3", "Issues of loaded rows should be gone");
  const dismissed = await service.fixDismiss(byCode["quantity:negative"].sourceId, "quantity:negative");
  assert(!dismissed.groups.some(g => g.code === "quantity:negative") && dismissed.status.lines === "22", "Dismiss should remove the group without loading it");
  groups = await service.fixGroups();
  const health = await service.health();
  assert(health.components.find(c => c.key === "cost")!.score === 0 && health.components.find(c => c.key === "complete")!.score === 92 && health.score !== null, `Health wrong: ${JSON.stringify(health.components.map(c => [c.key, c.score]))}`);
  result.health = { score: health.score, components: health.components.map(c => `${c.key}=${c.score}`) };
  // Recipe keeps the confirmed mapping and applies it, confirmed, to the next export.
  state = await service.studioAdd([new File([fx.retailLike("", 8).bytes as Uint8Array<ArrayBuffer>], "next-month.csv")]);
  state = await service.studioUpdate(state.files[0].id, {}, undefined, { confirmed: true });
  await service.recipeSave(state.files[0].id, "UK web shop export"); await service.studioClear();
  state = await service.studioAdd([new File([fx.retailLike("", 8).bytes as Uint8Array<ArrayBuffer>], "month-3.csv")]);
  assert(state.files[0].appliedRecipe === "UK web shop export" && state.files[0].confirmed && state.files[0].loadable, "Recipe mapping should apply as confirmed");
  await service.studioClear();
  // Removing the source clears its Fix Later rows too.
  const src = (await service.sources())[0];
  await service.sourceRemove(src.id);
  assert((await q("SELECT count(*)::VARCHAR AS n FROM rejected_rows"))[0].n === "0" && (await service.status()).lines === "0", "Removing a source must remove its Fix Later rows");
  assert((await service.verify()).valid, "Audit chain invalid after mapper/Fix Later operations");
  await service.lock(); await reset(scope);
  return result;
}
async function playground() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "starter");
  const t0 = performance.now(), out = await service.playgroundLoad(noop), loadMs = Math.round(performance.now() - t0);
  assert(out.status.lines === "120000" && out.status.products === "5000" && out.status.customers === "400", `Playground counts wrong: ${out.status.lines}/${out.status.products}/${out.status.customers}`);
  assert(out.manifest.leaks.length === 5 && (await service.sources()).length === 5, "Playground manifest or sources wrong");
  const sums = (await rowsOf(service, "SELECT (SELECT count(*) FROM vendor_costs)::VARCHAR AS v, (SELECT count(*) FROM price_matrix)::VARCHAR AS p, (SELECT count(*) FROM rejected_rows)::VARCHAR AS r, (SELECT count(DISTINCT tier) FROM customers)::VARCHAR AS tiers"))[0];
  assert(sums.v === "5020" && sums.p === "200" && sums.r === "36" && sums.tiers === "50", `Playground tables wrong: ${JSON.stringify(sums)}`);
  // Planted leak L3 is recomputed from the vault: flat $15.00 freight on lines under $100 list.
  const l3 = (await rowsOf(service, "SELECT count(*)::VARCHAR AS n, sum(freight_cents)::VARCHAR AS c FROM sales_lines WHERE list_cents < 10000"))[0];
  const m3 = out.manifest.leaks.find(l => l.type === "unrecovered_freight")!;
  assert(l3.n === String(m3.lines) && l3.c === m3.cents, `L3 does not reconcile with the manifest: ${l3.n}/${l3.c} vs ${m3.lines}/${m3.cents}`);
  const health = await service.health();
  assert(health.components.find(c => c.key === "cost")!.score === 100 && health.components.find(c => c.key === "customers")!.score === 100, "Playground should be fully costed and tiered");
  let refused = false; try { await service.playgroundLoad(noop); } catch { refused = true; }
  assert(refused, "Loading the Playground twice must be refused");
  const removed = await service.playgroundRemove();
  assert(removed.removed === "5" && removed.status.lines === "0" && removed.status.products === "0" && removed.status.customers === "0", "Playground removal incomplete");
  await service.studioAdd([fx.toFile(fx.monthlyCsvs()[0])]); await service.studioPlan(signal(), noop); await service.studioCommit(false, noop);
  refused = false; try { await service.playgroundLoad(noop); } catch (e) { refused = /without your own files/.test((e as Error).message); }
  assert(refused, "The Playground must never mix with real files");
  assert((await service.verify()).valid, "Audit chain invalid after Playground");
  await service.lock(); await reset(scope);
  // Pre-pilot plan 3.1: on Professional the Playground also carries the walkthrough's supplier, Harborline: a $1,300
  // Q3 claim with the $950 credit memo recorded and $350 owed, and a $1,100 Q2 claim with nothing received.
  const pro = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const proService = new VaultService(() => undefined); await proService.init(pro); await proService.create(secret, "professional");
  await proService.playgroundLoad(noop);
  assert((await proService.sources()).length === 7, "The Professional Playground lacks its purchases or customer rebate file");
  // QA 11 Dec 2026: three customer rebate programs come with the sample on Professional and Scale.
  const programs = await rowsOf(proService, "SELECT reference FROM rebate_programs ORDER BY reference");
  assert(JSON.stringify(programs.map(p => p.reference)) === JSON.stringify(["CR-1013-GROWTH", "CR-1045-VOLUME", "CR-1064-LOYALTY"]), `Playground rebate programs wrong: ${JSON.stringify(programs)}`);
  const claims = await rowsOf(proService, "SELECT c.reference, c.status, c.amount_claimed::VARCHAR claimed, coalesce((SELECT sum(amount_cents) FROM claim_payments p WHERE p.claim_id=c.id AND p.voided_at IS NULL),0)::VARCHAR paid FROM supplier_claims c ORDER BY c.reference");
  assert(JSON.stringify(claims) === JSON.stringify([{ reference: "HAR-2026-Q2", status: "submitted", claimed: "110000", paid: "0" }, { reference: "HAR-2026-Q3", status: "submitted", claimed: "130000", paid: "95000" }]), `Playground supplier case wrong: ${JSON.stringify(claims)}`);
  const q3 = await proService.supplierClaimBalance("playground-harborline-2026-q3");
  assert(q3.outstanding === "35000", `The Playground Q3 claim does not leave $350 owed: ${q3.outstanding}`);
  const proRemoved = await proService.playgroundRemove();
  const left = (await rowsOf(proService, "SELECT (SELECT count(*) FROM supplier_claims)::VARCHAR c, (SELECT count(*) FROM claim_payments)::VARCHAR p, (SELECT count(*) FROM purchases)::VARCHAR u, (SELECT count(*) FROM rebate_programs)::VARCHAR r"))[0];
  assert(proRemoved.removed === "7" && left.c === "0" && left.p === "0" && left.u === "0" && left.r === "0", `Remove sample data left supplier rows: ${JSON.stringify(left)}`);
  assert((await proService.verify()).valid, "Audit chain invalid after the Playground supplier case");
  await proService.lock(); await reset(pro);
  return { loadMs, under10s: loadMs < 10000, leaks: out.manifest.leaks.map(l => `${l.id}:${l.lines}:${l.dollars}`), health: health.score, supplierCase: { q3Owed: q3.outstanding, claims: claims.length } };
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.floor(s.length / 2)] * 10) / 10; };
async function timed<T>(n: number, work: () => Promise<T>) { const ms: number[] = []; let last: T | undefined; for (let i = 0; i < n; i++) { const t = performance.now(); last = await work(); ms.push(performance.now() - t); } return { medianMs: median(ms), maxMs: Math.round(Math.max(...ms) * 10) / 10, last: last! }; }
/** Chunk 4D: margin engine v2 in real DuckDB-Wasm, reconciliation, the Playground leak manifest, credits, whale gating and the PDF. */
async function margin() {
  const Z = BigInt(0), n = (v: unknown) => BigInt(String(v ?? "0"));
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "professional");
  const result: Record<string, unknown> = {};
  const out = await service.playgroundLoad(noop), manifest = out.manifest;
  assert((await service.status()).schemaVersion === String(SCHEMA_VERSION), "New vaults must be at the current schema");
  // 1. The waterfall equals the imported lines recomputed one by one with the JS engine. The sample has customer rebate
  // programs booked as "additional", so the lines are read through rebate_sales (invoice rebate plus accrual), as the app does.
  const raw = await rowsOf(service, "SELECT invoice_id, customer_id, strftime(sale_date, '%Y-%m') AS m, list_cents::VARCHAR AS l, discount_cents::VARCHAR AS d, rebate_cents::VARCHAR AS r, freight_cents::VARCHAR AS f, cost_cents::VARCHAR AS c, line_kind AS k FROM rebate_sales");
  let list = Z, discount = Z, rebate = Z, freight = Z, pocket = Z, costedPocket = Z, cost = Z, marginJs = Z;
  const byInvoice = new Map<string, bigint>(), byCm = new Map<string, bigint>();
  for (const x of raw) {
    const w = lineFromCents({ list: n(x.l), discount: n(x.d), rebate: n(x.r), freight: n(x.f), cost: x.c === null ? null : n(x.c) });
    list += n(x.l); discount += n(x.d); rebate += n(x.r); freight += n(x.f); pocket += w.pocket;
    if (w.margin !== null) { costedPocket += w.pocket; cost += n(x.c); marginJs += w.margin; }
    byInvoice.set(String(x.invoice_id), (byInvoice.get(String(x.invoice_id)) ?? Z) + w.pocket);
    byCm.set(`${x.customer_id}|${x.m}`, (byCm.get(`${x.customer_id}|${x.m}`) ?? Z) + w.pocket);
  }
  const w = await service.marginWaterfall();
  assert(w.sales.list === String(list) && w.sales.discount === String(discount) && w.sales.rebate === String(rebate) && w.sales.freight === String(freight), "Waterfall components differ from the imported lines");
  assert(w.netPocket === String(pocket) && w.costedPocket === String(costedPocket) && w.cost === String(cost) && w.margin === String(marginJs) && w.uncostedLines === "0" && w.credits.lines === "0", "Waterfall pocket/margin differ from the JS engine");
  // Per invoice and per customer x month: SQL sums from the pre-aggregate / lines equal the JS engine to the cent.
  const sqlInvoice = await rowsOf(service, `SELECT invoice_id, sum(list_cents - discount_cents - rebate_cents - freight_cents)::VARCHAR AS p FROM rebate_sales GROUP BY invoice_id`);
  assert(sqlInvoice.length === byInvoice.size && sqlInvoice.every(r => byInvoice.get(String(r.invoice_id)) === n(r.p)), "Per-invoice pocket differs between SQL and JS");
  const aggCm = await rowsOf(service, `SELECT customer_id || '|' || strftime(month, '%Y-%m') AS k, (sum(list_cents) - sum(discount_cents) - sum(rebate_cents) - sum(freight_cents))::VARCHAR AS p FROM agg_cpm GROUP BY 1`);
  assert(aggCm.length === byCm.size && aggCm.every(r => byCm.get(String(r.k)) === n(r.p)), "Pre-aggregate customer x month pocket differs from the JS engine");
  const recon = await service.reconcile();
  assert(recon.reconciled && recon.open.length === 0 && recon.invoices === String(byInvoice.size), `Playground should reconcile: ${JSON.stringify(recon.open.slice(0, 3))}`);
  result.reconciled = { invoices: recon.invoices, customerMonths: recon.customerMonths, lines: recon.lines };
  // 2. Drill-downs and show-me-the-math.
  const branch = await service.marginDrill("branch");
  assert(branch.rows.length === 3 && branch.rows.reduce((s, r) => s + n(r.pocket), Z) === pocket && branch.rows.reduce((s, r) => s + n(r.margin), Z) === marginJs, "Branch drill does not add up to the waterfall");
  const products = await service.marginDrill("product", undefined, "margin");
  assert(products.total === "5000" && products.rows.length === 100, "Product drill size wrong");
  const worst = products.rows[0], one = await service.marginWaterfall({ by: [{ dim: "product", value: worst.key }] });
  assert(one.margin === worst.margin && one.netPocket === worst.pocket, "Drilled product row differs from its own waterfall");
  const cat = await service.marginDrill("category", { by: [{ dim: "branch", value: "North" }] });
  const north = await service.marginWaterfall({ by: [{ dim: "branch", value: "North" }] });
  assert(cat.rows.reduce((s, r) => s + n(r.pocket), Z) === n(north.netPocket), "Category drill within a branch does not add up");
  const metrics = ["list", "discount", "rebate", "freight", "salesPocket", "credits", "netPocket", "uncostedPocket", "costedPocket", "cost", "margin", "rate", "lines"] as const;
  for (const m of metrics) {
    const p = await service.marginMath(m, { by: [{ dim: "branch", value: "North" }, { dim: "category", value: "Valves" }] });
    assert(p.check.agrees && p.rowsAgree, `Show-the-math for ${m} does not reconcile: ${p.value} vs engine ${p.check.engine} vs rows ${p.rowsSum}`);
    assert(p.rows.every(r => r.sourceFile.startsWith("Playground - ") && Number(r.sourceRow) >= 2), `Math rows for ${m} lack source file/row`);
  }
  result.math = metrics.length;
  // 3. Leak finder reproduces every planted leak exactly, by type, scope, lines and cents.
  const t0 = performance.now(), view = await service.leaks(), leakMs = Math.round(performance.now() - t0);
  const found = view.result.findings, reproduced: string[] = [];
  for (const leak of manifest.leaks) {
    const match = found.filter(f => f.type === leak.type && f.lines === String(leak.lines) && f.cents === leak.cents);
    assert(match.length === 1, `Planted leak ${leak.id} (${leak.type}, ${leak.lines} lines, ${leak.cents} cents) not found exactly. Findings: ${found.map(f => `${f.id}:${f.lines}:${f.cents}`).join("; ")}`);
    const f = match[0], scopeOk = leak.type === "below_floor" ? f.scope.customer === "C-0007" && f.scope.category === "Valves" : leak.type === "discount_outlier" ? f.scope.customer === "C-0042"
      : leak.type === "below_lower_tier" ? f.scope.customer === "C-0123" && f.scope.billedAs === "T05" && f.scope.tier === "T40" : leak.type === "negative_margin" ? f.id === "negative_margin|cost_rise" : f.id === "unrecovered_freight|small_lines";
    assert(scopeOk, `Planted leak ${leak.id} matched the wrong scope: ${f.id}`);
    // Every evidence row recomputed by the JS engine.
    const hits = await hitRows(service.engine!, f.id); let sum = Z;
    for (const h of hits) {
      const lw = lineFromCents({ list: n(h.list), discount: n(h.discount), rebate: n(h.rebate), freight: n(h.freight), cost: h.cost === null ? null : n(h.cost) });
      const js = h.type === "unrecovered_freight" ? n(h.freight) : h.type === "negative_margin" ? -(lw.margin ?? Z) : n(h.discount) - rha(n(h.list) * n(h.basis), BigInt(10000));
      assert(String(js) === String(h.leak), `JS engine disagrees on ${f.id} line ${h.line_id}`); sum += js;
    }
    assert(String(sum) === leak.cents && hits.length === leak.lines, `${leak.id} evidence does not sum to the manifest`);
    const ev = await service.leakRows(f.id);
    assert(ev.engineAgrees && ev.count === String(leak.lines) && ev.rows.every(r => r.sourceFile.startsWith("Playground - ")), `${leak.id} evidence rows incomplete`);
    reproduced.push(`${leak.id}:${f.id}:${f.lines}:${f.cents}`);
  }
  assert(!found.some(f => (f.type as string) === "" || n(f.cents) <= Z), "Every finding needs a positive dollar amount");
  result.leaks = { reproduced, findings: found.map(f => `${f.id}:${f.lines}:${f.cents}`), totalCents: view.result.totalCents, dedupedCents: view.result.dedupedCents, overlapLines: view.result.overlapLines, leakMs };
  // 4. ROI v1: Playground findings are recorded as sample and never count toward the real total.
  assert(view.sample && view.roi.identifiedCents === "0" && view.roi.sampleCents === view.result.totalCents && view.recorded === found.length, `ROI ledger wrong: ${JSON.stringify(view.roi)}`);
  assert((await service.leaks()).recorded === 0, "A repeated leak run must not add ledger rows");
  // 5. Leak Report PDF, built in the worker.
  const t1 = performance.now(), rep = await service.leakReport(), pdfMs = Math.round(performance.now() - t1), text = await rep.blob.text();
  assert(text.startsWith("%PDF-1.4") && text.trimEnd().endsWith("%%EOF") && text.includes("Margin Leak Report") && text.includes("SAMPLE DATA"), "Leak Report PDF malformed");
  for (const leak of manifest.leaks) assert(text.includes("$" + moneyText(leak.cents)), `Leak Report lacks ${leak.id} dollars`);
  result.pdf = { bytes: rep.bytes, ms: pdfMs, name: rep.name };
  // A selection limits the report and its totals to the chosen findings; unknown ids are refused.
  const chosen = found[0], oneRep = await service.leakReport("en", [chosen.id]), oneText = await oneRep.blob.text();
  assert(oneText.includes(`Scope: 1 of ${found.length} findings`) && oneText.includes("$" + moneyText(chosen.cents)), "Selected-finding Leak Report does not cover only the selection");
  let refused = false; try { await service.leakReport("en", ["not-a-finding"]); } catch { refused = true; }
  assert(refused, "A Leak Report for an unknown finding id must be refused");
  // 6. Whale curve on Professional.
  const whaleView = await service.marginWhale();
  const buyers = (await rowsOf(service, "SELECT count(DISTINCT customer_id)::VARCHAR AS n FROM sales_lines"))[0].n;
  assert(whaleView.available && whaleView.customers === buyers && n(whaleView.totalMargin) === marginJs && whaleView.points[whaleView.points.length - 1].x === 100, `Whale curve wrong: ${whaleView.customers} vs ${buyers} customers, ${whaleView.totalMargin} vs ${marginJs}`);
  result.whale = { customers: whaleView.customers, losers: whaleView.losers, peakPct: whaleView.peakPct };
  // 7. Reconciliation differences become issues; nothing is adjusted silently.
  const e = service.engine!, before = (await rowsOf(service, "SELECT sum(list_cents)::VARCHAR AS l FROM sales_lines"))[0].l;
  await e.conn.query("UPDATE agg_cpm SET list_cents = list_cents + 1 WHERE customer_id = 'C-0007' AND month = (SELECT min(month) FROM agg_cpm WHERE customer_id = 'C-0007') AND product_id = (SELECT min(product_id) FROM agg_cpm WHERE customer_id = 'C-0007' AND month = (SELECT min(month) FROM agg_cpm WHERE customer_id = 'C-0007'))");
  const stale = await service.reconcile();
  assert(!stale.reconciled && stale.open.some(i => i.level === "customer_month" && i.component === "list" && i.scopeKey.startsWith("C-0007|")) && stale.open.some(i => i.level === "total" && i.component === "list"), "Stale pre-aggregate not reported");
  assert((await rowsOf(service, "SELECT sum(list_cents)::VARCHAR AS l FROM sales_lines"))[0].l === before, "Imported lines must never be adjusted");
  const rebuilt = await service.reconRebuild();
  assert(rebuilt.recon.reconciled, "Rebuild should reconcile again");
  const inv = (await rowsOf(service, "SELECT invoice_id, min(line_id)::VARCHAR AS line, any_value(source_id) AS sid FROM sales_lines GROUP BY invoice_id HAVING count(*) > 1 AND min(customer_id) <> 'C-0001' ORDER BY invoice_id LIMIT 1"))[0];
  const original = (await rowsOf(service, `SELECT customer_id FROM sales_lines WHERE source_id = '${inv.sid}' AND line_id = ${inv.line}`))[0].customer_id;
  await e.conn.query(`UPDATE sales_lines SET customer_id = 'C-0001' WHERE source_id = '${inv.sid}' AND line_id = ${inv.line}`);
  const split = await service.reconRebuild(), issue = split.recon.open.find(i => i.level === "invoice" && i.scopeKey === inv.invoice_id);
  assert(issue && issue.component === "customer" && /2 customers/.test(issue.message) && issue.sourceId === inv.sid, "Invoice split across customers not reported");
  const accepted = await service.reconAccept(issue!.id);
  assert(accepted.recon.reconciled && accepted.recon.accepted === "1" && (await service.reconcile()).open.length === 0, "Accepted issue should stay accepted");
  await e.conn.query(`UPDATE sales_lines SET customer_id = '${original}' WHERE source_id = '${inv.sid}' AND line_id = ${inv.line}`);
  assert((await service.reconRebuild()).recon.reconciled, "Restored invoice should reconcile");
  result.reconciliation = { staleAggregateFlagged: true, invoiceSplitFlagged: true, linesUnchanged: true };
  // 8. Timings on the 120k-line Playground (local measurement).
  result.timings = { waterfall: (await timed(7, () => service.marginWaterfall())).medianMs, drillProduct: (await timed(7, () => service.marginDrill("product"))).medianMs,
    drillCustomer: (await timed(7, () => service.marginDrill("customer"))).medianMs, drillBranch: (await timed(7, () => service.marginDrill("branch"))).medianMs };
  // 9. Removing the Playground removes its sample ledger rows and every aggregate.
  await service.playgroundRemove();
  const left = (await rowsOf(service, "SELECT (SELECT count(*) FROM agg_cpm)::VARCHAR AS a, (SELECT count(*) FROM roi_ledger)::VARCHAR AS r"))[0];
  assert(left.a === "0" && left.r === "0", "Playground removal left aggregates or sample ROI rows");
  assert((await service.verify()).valid, "Audit chain invalid after margin operations");
  await service.lock(); await reset(scope);
  result.credits = await credits();
  return result;
}
/** Returns and credits load from Fix Later as signed credit lines; unknown cost stays unknown. Starter tier: no whale curve. */
async function credits() {
  const scope = { userId: "test-" + crypto.randomUUID(), tenantId: "test-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "starter");
  const csv = "line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount\n"
    + "1,INV-1,P-1,C-1,2025-01-05,10,100.00,10.00,2.00,0.00,60.00\n2,INV-1,P-2,C-1,2025-01-05,5,50.00,0.00,1.00,0.00,\n3,INV-2,P-1,C-2,2025-02-03,2,20.00,2.00,0.50,0.00,12.00\n"
    + "4,CR-1,P-1,C-1,2025-01-20,-3,-30.00,-3.00,0.00,0.00,-18.00\n5,CR-2,P-2,C-2,2025-02-10,-1,-10.00,1.00,0.00,0.00,\n";
  await service.studioAdd([new File([csv], "synthetic-credits.csv")]); await service.studioPlan(signal(), noop);
  const committed = await service.studioCommit(true, noop);
  assert(committed.status.lines === "3", "Sales lines should load; returns wait in Fix Later");
  const group = (await service.fixGroups()).find(g => g.code === "quantity:negative");
  assert(group && group.count === "2" && group.credits, "Negative quantities should wait as a credit-loadable group");
  const loaded = await service.creditsLoad(group!.sourceId);
  assert(loaded.loaded === "1" && loaded.stillRejected === "1" && loaded.status.lines === "4" && loaded.groups.some(g => g.code === "credit:sign" && g.count === "1"), `Credit load wrong: ${JSON.stringify({ ...loaded, status: undefined })}`);
  const row = (await rowsOf(service, "SELECT quantity::VARCHAR AS q, list_cents::VARCHAR AS l, discount_cents::VARCHAR AS d, cost_cents::VARCHAR AS c, line_kind AS k, source_row::VARCHAR AS r FROM sales_lines WHERE line_kind = 'credit'"))[0];
  assert(row.q === "-3.0000" && row.l === "-3000" && row.d === "-300" && row.c === "-1800" && row.r === "5", `Credit line stored wrong: ${JSON.stringify(row)}`);
  const w = await service.marginWaterfall();
  const expect = { list: "17000", discount: "1200", freight: "350", salesPocket: "15450", creditPocket: "-2700", net: "12750", costed: "7850", cost: "5400", margin: "2450", uncostedLines: "1", uncostedPocket: "4900" };
  assert(w.sales.list === expect.list && w.sales.discount === expect.discount && w.sales.freight === expect.freight && w.sales.pocket === expect.salesPocket && w.credits.pocket === expect.creditPocket
    && w.netPocket === expect.net && w.costedPocket === expect.costed && w.cost === expect.cost && w.margin === expect.margin && w.uncostedLines === expect.uncostedLines && w.uncostedPocket === expect.uncostedPocket, `Credit waterfall wrong: ${JSON.stringify(w.steps)}`);
  const m = await service.marginMath("credits");
  assert(m.rows.length === 1 && m.rows[0].kind === "credit" && m.rows[0].sourceRow === "5" && m.check.agrees && m.rowsAgree, "Credits math wrong");
  const leaks = await service.leaks();
  assert(!(await hitKinds(service.engine!)).some(r => r.line_kind === "credit"), "Credits must never be leaks");
  assert(leaks.result.checked.creditLines === "1" && leaks.result.checked.uncostedLines === "1", "Leak finder should count credit and unknown-cost lines it skipped");
  assert((await service.reconcile()).reconciled, "Credits vault should reconcile");
  assert(!(await service.marginWhale()).available, "Whale curve must be gated on Starter");
  await service.sourceRemove(group!.sourceId);
  assert((await rowsOf(service, "SELECT count(*)::VARCHAR AS n FROM agg_cpm"))[0].n === "0" && (await service.status()).lines === "0", "Removing the file must remove its credits and aggregates");
  assert((await service.verify()).valid, "Audit chain invalid after credits");
  await service.lock(); await reset(scope);
  return { waterfall: expect, signErrorKept: true };
}
/** 2M-line timing for the waterfall, drill-downs, whale curve, leak finder and reconciliation (blueprint section 5 target: under 300 ms). */
/** Roadmap Phase 14 (21 Nov 2026), local only: the costs Phase 14 removes, at 1 million lines, in real DuckDB-Wasm.
 * The same action runs on the code before and after, so each figure can be compared. Not part of the gate. */
async function phase14Benchmark(rows: number) {
  assert(rows === 1_000_000 || rows === 100_000, "benchmark scope");
  const scope = { userId: "bench-" + crypto.randomUUID(), tenantId: "bench-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "scale");
  const engine = service.engine!, source = crypto.randomUUID(), out: Record<string, number | string> = { rows: String(rows) };
  const time = async (label: string, work: () => Promise<unknown>) => { const t = performance.now(); await work(); out[label] = Math.round(performance.now() - t); };
  const svc = service as unknown as { derived(e: typeof engine, accruals?: boolean): Promise<void>; homeMonitor(): Promise<unknown>; leaks(): Promise<unknown>; reconcile(): Promise<unknown> };
  try {
    // Two years of lines ending today, so Home's 90-day window holds about an eighth of them.
    await engine.conn.query(`BEGIN;
INSERT INTO products(product_id, category) SELECT 'P' || (i+1), 'Cat ' || (i % 40) FROM range(100000)t(i);
INSERT INTO customers(customer_id, tier, branch) SELECT 'C' || (i+1), 'T' || lpad(((i % 50) + 1)::VARCHAR, 2, '0'), 'North' FROM range(2000)t(i);
INSERT INTO source_files VALUES('${source}','synthetic-benchmark.csv','sales_history',0,'2026-11-21');
INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('${crypto.randomUUID()}','${source}',${rows},0,'2026-11-21')`);
    for (let at = 0; at < rows; at += 100_000) await engine.conn.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind)
SELECT '${source}', i+1, 'P' || ((i % 100000)+1), 'C' || ((i*13 % 2000)+1), (DATE '${new Date().toISOString().slice(0, 10)}' - CAST((i*730)//${rows} AS INTEGER))::DATE, (i%5)+1, 10000+(i%997)*29, ((10000+(i%997)*29) * (3000 - ((i*13 % 2000) % 50) * 50)) // 10000, 100+i%599, CASE WHEN i%7=0 THEN 200 ELSE 0 END, 6000+(i%991)*23, i+2, 'INV-' || (i+1), 'sale'
FROM range(${at},${Math.min(rows, at + 100_000)})t(i)`);
    await engine.conn.query("COMMIT");
    await time("seedDerivedMs", () => svc.derived(engine)); await time("saveMs", () => service.save());
    // 14.2: five rebate programmes on the largest customers; an import's follow-up step with and without the second rebuild.
    for (let k = 1; k <= 5; k++) await service.rebateSave({ reference: "Bench " + k, customer: "C" + k, mode: "retroactive", treatment: "replace", from: "2024-01-01", to: "2027-12-31", eligible: "", excluded: "", enabled: true, tiers: [{ from: "0", to: "", rate: "2" }] } as never);
    await time("accrualRebuildMs", async () => { await engine.conn.query("BEGIN"); try { await rebuildAccruals(engine); await engine.conn.query("COMMIT"); } catch (e) { await engine.conn.query("ROLLBACK"); throw e; } });
    await time("followUpAfterImportMs", () => svc.derived(engine, false)); await service.save();
    // 14.1: Home, then Margin, then Home again, on unchanged data.
    await time("homeFirstMs", () => svc.homeMonitor());
    await time("homeSecondMs", () => svc.homeMonitor());
    await time("marginLeaksAfterHomeMs", () => svc.leaks());
    await time("homeAfterMarginMs", () => svc.homeMonitor());
    await time("marginLeaksAgainMs", () => svc.leaks());
    // 14.5: one open difference (the pre-aggregate is changed by one cent), then three Reconciliation visits.
    await engine.conn.query("UPDATE agg_cpm SET list_cents=list_cents+1 WHERE rowid=(SELECT min(rowid) FROM agg_cpm)");
    await time("reconcileFirstMs", () => svc.reconcile());
    await time("reconcileSecondMs", () => svc.reconcile());
    await time("reconcileThirdMs", () => svc.reconcile());
    // 14.6 study: the worker queue makes every click wait for the whole job. Here a cheap read is sent to the engine
    // directly while a full leak finder run is in flight, as a separate read lane would; it then waits only for the
    // statement running at that moment. The finder's longest single statement bounds that wait.
    (service as unknown as { leakCache: null }).leakCache = null;
    const conn = service.engine!.conn as { query: (sql: string) => Promise<unknown> }, original = conn.query.bind(conn), spans: number[] = [];
    conn.query = async (sql: string) => { const t = performance.now(); try { return await original(sql); } finally { spans.push(performance.now() - t); } };
    try {
      const t = performance.now(), finder = (service as unknown as { leakResult(): Promise<unknown> }).leakResult();
      await new Promise(resolve => setTimeout(resolve, 200));
      const r = performance.now(); await original("SELECT count(*) FROM agg_cpm"); out.readDuringFinderMs = Math.round(performance.now() - r);
      await finder; out.leakFinderMs = Math.round(performance.now() - t);
      out.finderStatements = String(spans.length); out.finderLongestStatementMs = Math.round(Math.max(0, ...spans));
    } finally { conn.query = original; }
    return out;
  } finally { await service.lock().catch(() => undefined); await reset(scope); }
}
async function marginBenchmark(rows: number) {
  assert(rows === 2_000_000 || rows === 1_000_000 || rows === 200_000, "benchmark scope");
  const stages: Record<string, number> = {}; let stage = "seed"; const mark = (k: string, t: number) => { stages[k] = Math.round(performance.now() - t); stage = "after " + k; };
  const scope = { userId: "bench-" + crypto.randomUUID(), tenantId: "bench-" + crypto.randomUUID() };
  const service = new VaultService(() => undefined); await service.init(scope); await service.create(secret, "scale");
  const engine = service.engine!, source = crypto.randomUUID(), tS = performance.now();
  try {
    await engine.conn.query(`BEGIN;
INSERT INTO products(product_id, category) SELECT 'P' || (i+1), 'Cat ' || (i % 40) FROM range(100000)t(i);
INSERT INTO customers(customer_id, tier, branch) SELECT 'C' || (i+1), 'T' || lpad(((i % 50) + 1)::VARCHAR, 2, '0'), CASE i % 3 WHEN 0 THEN 'North' WHEN 1 THEN 'South' ELSE 'West' END FROM range(2000)t(i);
INSERT INTO source_files VALUES('${source}','synthetic-benchmark.csv','sales_history',0,'2026-11-04');
INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('${crypto.randomUUID()}','${source}',${rows},0,'2026-11-04')`);
    for (let at = 0; at < rows; at += 100_000) await engine.conn.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind)
SELECT '${source}', i+1, 'P' || ((i % 100000)+1), 'C' || ((i*13 % 2000)+1), (DATE '2024-01-01' + INTERVAL (least(23,(i*24)//${rows})) MONTH)::DATE, (i%5)+1, 10000+(i%997)*29, ((10000+(i%997)*29) * (3000 - ((i*13 % 2000) % 50) * 50)) // 10000, 100+i%599, CASE WHEN i%7=0 THEN 200 ELSE 0 END, 6000+(i%991)*23, i+2, 'INV-' || (i+1), 'sale'
FROM range(${at},${Math.min(rows, at + 100_000)})t(i) ORDER BY 4,5,2`);
    await engine.conn.query("COMMIT"); mark("seed", tS);
    stage = "rebuild"; const t0 = performance.now(); await (service as unknown as { derived(e: typeof engine): Promise<void> }).derived(engine); const rebuildAndReconcileMs = Math.round(performance.now() - t0); stage = "save";
    let tx = performance.now(); await service.save(); mark("save", tx); tx = performance.now(); await service.lock();
    // The warm-up copy's slowest statements (its own connection), to see what a read during warm-up waits behind.
    const connect = duckdb.AsyncDuckDB.prototype.connect, copyTrace: Array<[number, string]> = [];
    let opened = 0; // the first connection is the engine's own; the second is the copy's
    duckdb.AsyncDuckDB.prototype.connect = async function (this: duckdb.AsyncDuckDB) { const c = await connect.call(this); if (opened++ === 0) return c; const q = c.query.bind(c);
      c.query = (async (sql: string) => { const t = performance.now(); try { return await q(sql); } finally { copyTrace.push([performance.now() - t, sql.replace(/\s+/g, " ").slice(0, 70)]); } }) as typeof c.query; return c; };
    try { await service.unlock(secret); } finally { duckdb.AsyncDuckDB.prototype.connect = connect; } mark("unlock", tx);
    (stages as Record<string, unknown>).unlockSteps = { ...service.unlockTimings };
    // QA 30 Nov 2026: waterfalls back to back from unlock until the background copy finishes, so a read that queues
    // behind a long copy statement is always seen (first, slowest and how many ran), not only when the race goes that way.
    // The first report right after unlock (the QA retest's "first waterfall after unlock"), then waterfalls back to back
    // while the copy for the first change runs, so a read that queues behind a copy statement is always seen.
    tx = performance.now(); await service.marginWaterfall(); const cold = { medianMs: Math.round((performance.now() - tx) * 10) / 10 };
    (stages as Record<string, unknown>).copyStartedAtUnlock = service.engine!.warm === "copying";
    duckdb.AsyncDuckDB.prototype.connect = async function (this: duckdb.AsyncDuckDB) { const c = await connect.call(this); const q = c.query.bind(c), send = c.send.bind(c);
      c.query = (async (sql: string) => { const t = performance.now(); try { return await q(sql); } finally { copyTrace.push([performance.now() - t, sql.replace(/\s+/g, " ").slice(0, 70)]); } }) as typeof c.query;
      c.send = (async (sql: string) => { const t = performance.now(); try { return await send(sql); } finally { copyTrace.push([performance.now() - t, "send " + sql.replace(/\s+/g, " ").slice(0, 60)]); } }) as typeof c.send; return c; };
    tx = performance.now(); let copied = false; const copy = service.warmNow(); duckdb.AsyncDuckDB.prototype.connect = connect; void copy?.then(() => { copied = true; });
    const during: number[] = []; do { const t = performance.now(); await service.marginWaterfall(); during.push(performance.now() - t); } while (!copied && performance.now() - tx < 120_000);
    await copy; mark("warmupAfterUnlock", tx);
    (stages as Record<string, unknown>).waterfallsDuringWarmup = { first: Math.round(during[0]), max: Math.round(Math.max(...during)), count: during.length };
    (stages as Record<string, unknown>).copySlowest = [...copyTrace].sort((a, b) => b[0] - a[0]).slice(0, 6).map(([ms, sql]) => `${Math.round(ms)}ms ${sql}`); stages.copyStatements = copyTrace.length;
    { const t = performance.now(); const boot = await openMemory(); stages.engineBootOnly = Math.round(performance.now() - t); await closeMemory(boot); }
    const aggRows = String((await service.engine!.conn.query("SELECT count(*)::VARCHAR AS n FROM agg_cpm")).toArray()[0].n);
    const probe = async (label: string, sql: string) => { stages[label] = (await timed(3, () => service.engine!.conn.query(sql))).medianMs; };
    await probe("select1", "SELECT 1"); await probe("countAgg", "SELECT count(*) FROM agg_cpm"); await probe("sumAggList", "SELECT sum(list_cents)::VARCHAR FROM agg_cpm");
    await probe("sumLinesList", "SELECT sum(list_cents)::VARCHAR FROM sales_lines"); await probe("sumAgg8", `SELECT line_kind, ${["lines", "list_cents", "discount_cents", "rebate_cents", "freight_cents", "costed_lines", "costed_pocket_cents", "cost_cents"].map(c => `sum(${c})::VARCHAR`).join(",")} FROM agg_cpm GROUP BY line_kind`);
    await probe("sumLines8", `SELECT line_kind, count(*), ${["list_cents", "discount_cents", "rebate_cents", "freight_cents", "cost_cents"].map(c => `sum(${c})::VARCHAR`).join(",")} FROM sales_lines GROUP BY line_kind`);
    await probe("settings", "SELECT current_setting('threads') AS t, current_setting('memory_limit') AS m");
    const mem = async () => Object.fromEntries((await service.engine!.conn.query("SELECT tag, (memory_usage_bytes // 1048576)::VARCHAR AS mb FROM duckdb_memory() WHERE memory_usage_bytes > 1048576")).toArray().map(r => [String(r.tag), Number(r.mb)]));
    (stages as Record<string, unknown>).memoryBeforeLeaks = await mem();
    await service.engine!.conn.query("CHECKPOINT").catch(() => undefined);
    (stages as Record<string, unknown>).memoryAfterCheckpoint = await mem();
    stage = "views"; const wf = await timed(7, () => service.marginWaterfall()), wfBranch = await timed(7, () => service.marginWaterfall({ by: [{ dim: "branch", value: "North" }] }));
    const product = await timed(7, () => service.marginDrill("product")), customer = await timed(7, () => service.marginDrill("customer")), branch = await timed(7, () => service.marginDrill("branch"));
    const category = await timed(7, () => service.marginDrill("category", { by: [{ dim: "branch", value: "South" }] })), whaleT = await timed(3, () => service.marginWhale());
    const mathT = await timed(3, () => service.marginMath("margin", { by: [{ dim: "branch", value: "West" }] }));
    // QA 29 Nov 2026: this ran out of memory at 1M and 2M lines. The source rows must also add up to the exact total.
    const westMargin = (await service.marginWaterfall({ by: [{ dim: "branch", value: "West" }] })).margin;
    assert(mathT.last.rowsAgree && mathT.last.check.agrees && mathT.last.rows.length === 25 && mathT.last.value === westMargin, `Benchmark branch Show the math disagrees with its totals: ${mathT.last.value} vs ${westMargin}`);
    stage = "leak finder"; const real = service.engine!, trace: string[] = [];
    const traced = { ...real, conn: { query: async (sql: string) => { const t = performance.now(); try { return await real.conn.query(sql); } finally { const m = (await real.conn.query("SELECT tag, (memory_usage_bytes // 1048576)::VARCHAR AS mb FROM duckdb_memory() WHERE memory_usage_bytes > 8388608")).toArray().map(r => `${r.tag}=${r.mb}`).join(","); trace.push(`${Math.round(performance.now() - t)}ms ${sql.replace(/\s+/g, " ").slice(0, 60)} [${m}]`); } } } } as unknown as typeof real;
    const t1 = performance.now(); const leaks = await findLeaks(traced).catch(e => { throw new Error(`${(e as Error).message.split("\n")[0]} TRACE ${trace.slice(-6).join(" | ")}`); });
    (stages as Record<string, unknown>).leakTrace = trace.filter(t => !t.startsWith("0ms") && !t.startsWith("1ms")); const leakMs = Math.round(performance.now() - t1);
    // QA 30 Nov 2026: a fresh scan (above) and a repeat scan of the same data, apart; the findings must not change.
    const t3 = performance.now(); const again = await findLeaks(service.engine!); const leakRepeatMs = Math.round(performance.now() - t3);
    assert(JSON.stringify(again.findings) === JSON.stringify(leaks.findings) && again.dedupedCents === leaks.dedupedCents, "A repeat leak scan of the same data differs");
    const t4 = performance.now(); await service.leaks(); const leakServiceMs = Math.round(performance.now() - t4), t5 = performance.now(); await service.leaks(); const leakServiceCachedMs = Math.round(performance.now() - t5);
    stage = "reconcile"; const t2 = performance.now(); const diff = await findDifferences(service.engine!); const reconcileMs = Math.round(performance.now() - t2);
    assert(wf.last.lines === String(rows) && diff.found.length === 0, `Benchmark waterfall/reconciliation wrong: ${wf.last.lines} lines, ${diff.found.length} differences ${JSON.stringify(diff.found.slice(0, 2))}`);
    const under = (x: { medianMs: number }) => x.medianMs < 300;
    return { rows: String(rows), aggRows, rebuildAndReconcileMs, waterfallMs: wf.medianMs, waterfallMaxMs: wf.maxMs, waterfallBranchMs: wfBranch.medianMs, drillProductMs: product.medianMs, drillCustomerMs: customer.medianMs, drillBranchMs: branch.medianMs,
      drillCategoryInBranchMs: category.medianMs, whaleMs: whaleT.medianMs, mathMs: mathT.medianMs, leakFinderMs: leakMs, leakRepeatMs, leakServiceMs, leakServiceCachedMs, findings: String(leaks.findings.length), reconcileMs,
      waterfallAndDrillUnder300ms: [wf, wfBranch, product, customer, branch, category].every(under), waterfallDuringWarmupMs: cold.medianMs, stages };
  } catch (error) { throw new Error(`${stage}: ${(error as Error).message.split("\n")[0]} ${JSON.stringify(stages)}`); }
  finally { await service.lock().catch(() => undefined); await reset(scope); }
}
async function cipherOnly() {
  let files = 0;
  async function walk(dir: FileSystemDirectoryHandle) {
    for await (const [name, entry] of dir.entries()) {
      if (entry.kind === "directory") { await walk(entry as FileSystemDirectoryHandle); continue; }
      const file = await (entry as FileSystemFileHandle).getFile(); files++;
      if (name.endsWith(".enc")) assert(new TextDecoder().decode(await file.slice(0, 8).arrayBuffer()) === "MDVAULT1", "Plaintext or invalid snapshot in OPFS");
      else {
        assert(["head.json", "head.previous.json"].includes(name), "Unexpected plaintext OPFS file");
        const head = JSON.parse(await file.text()); assert(Object.keys(head).sort().join(",") === "current,format,previous,savedAt,sequence", "Business fields in pointer");
      }
    }
  }
  await walk(await navigator.storage.getDirectory()); return { cipherOnly: true, files };
}


async function pricingToolsFlow(){
 const scope={userId:'tools-'+crypto.randomUUID(),tenantId:'tools-'+crypto.randomUUID()},service=new VaultService(()=>undefined);
 const hooks={signal:()=>new AbortController().signal,progress:()=>undefined};
 const call=(action:string,data:unknown={})=>dispatch(service,{id:'tools',action,data} as never,hooks) as Promise<any>;
 await service.init(scope);await service.create(secret,'professional','Synthetic Owner');
 try{
  const e=service.engine!;await e.conn.query(`INSERT INTO products(product_id,category,current_cost,list_price) VALUES('TOOL-P','Synthetic',800,1000);INSERT INTO customers(customer_id,tier) VALUES('TOOL-C','T');INSERT INTO source_files VALUES('TOOL-S','synthetic.csv','sales_history',0,'2026-11-07');INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id) VALUES('TOOL-S',1,'TOOL-P','TOOL-C','2026-01-01',1,1000,0,300,0,800,2,'TOOL-I');`);
  await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();
  const comp=await call('competitorAdd',{input:{product:'TOOL-P',competitor:'Synthetic competitor',price:'11.01',date:'2026-11-07',source:'Synthetic note'}});assert(comp.rows[0].price==='1101','Competitor cents differ');
  const state=await call('priceGrid'),edits=await call('priceGridPaste',{text:'12.01',keys:state.rows.map((r:any)=>r.key),start:0});
  const draft=await call('priceGridDraft',{edits,revision:state.revision});assert(draft.rows[0].after==='1201','Grid cents differ');await call('ruleApprove',{id:draft.id});
  const exported=await call('priceExport',{id:draft.id,profile:'generic',format:'xlsx'}),receipts=await call('priceLandedState');
  const checked=await call('priceLandedCheck',{receipt:receipts.receipts[0].id,file:new File([exported.blob],'synthetic-erp.xlsx')});assert(checked.applied==='1','Landed round trip differs');
  const orders=(await call('serviceOrders')).rows;assert(orders.length===1,'Service invoice missing');await call('serviceFlag',{key:orders[0].invoice_key,free:true});const leaks=await call('leaks');assert(leaks.result.findings.some((f:any)=>f.type==='free_delivery_loss'&&f.cents==='100'),'Free delivery loss missing');
  await call('rolePreview',{role:'sales_rep'});for(const action of ['homeMonitor','competitorList','priceGrid','ruleWhatIf','priceLandedState','serviceOrders']){let denied=false;try{await call(action);}catch(e){denied=(e as {code:string}).code==='FORBIDDEN';}assert(denied,'Rep received pricing tools');}await call('rolePreview',{role:null});
  assert((await service.verify()).valid,'Tools audit invalid');await service.lock();await service.unlock(secret);
  assert((await call('competitorList',{product:'TOOL-P'})).rows.length===1,'Competitor lost on reload');assert((await call('priceLandedState',{id:checked.checks[0].id})).applied==='1','Landed receipt lost');assert((await call('serviceOrders')).rows[0].free_delivery,'Confirmation lost');assert((await service.verify()).valid,'Reloaded tools audit invalid');
  return {competitor:true,paste:true,draft:true,approval:true,scopedXlsx:true,landed:true,serviceLoss:true,repDenied:true,audit:true,encryptedReload:true};
 }finally{await service.lock();await reset(scope);}
}

async function pricingOpsFlow(){
 const scope={userId:'ops-'+crypto.randomUUID(),tenantId:'ops-'+crypto.randomUUID()},service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'professional','Synthetic Owner');
 try{
  const e=service.engine!;
  await e.conn.query(`INSERT INTO products(product_id,category,current_cost,list_price) VALUES('OPS-P','Synthetic category',6000,10000);
   INSERT INTO customers(customer_id,tier,branch) VALUES('OPS-C','OPS-T','Synthetic branch');
   INSERT INTO source_files VALUES('OPS-S','synthetic-ops.csv','sales_history',0,'2026-11-07');
   INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) VALUES('OPS-S',1,'OPS-P','OPS-C','2026-01-01',2,20000,0,0,0,12000,2);`);
  await (service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();
  const plan=await service.pricePlan({segment:'category',value:'Synthetic category',increase:'5'});
  assert(plan.count==='1'&&plan.impact==='1000','Ops preview impact differs');
  await service.ruleApprove(plan.id);const version=(await service.priceOpsState()).versions[0];
  const reversed=await service.priceRollback(version.id);await service.ruleApprove(reversed.id);
  assert((await service.priceExport(reversed.id,'generic','csv')).blob.size>0,'Ops reversal export missing');
  const customerPlan=await service.pricePlan({segment:'customer',value:'OPS-C',increase:'5'});await service.ruleApprove(customerPlan.id);const customerFile=await service.priceExport(customerPlan.id,'generic','csv');const csv=await customerFile.blob.text();assert(csv.includes('\"OPS-P\",\"\",\"105.00\"')&&csv.includes('\"customer_id\",\"valid_to\"'),'Customer export changed matrix scope');
  assert((await service.verify()).valid,'Ops audit chain invalid');await service.lock();await service.unlock(secret);
  assert((await service.priceOpsState()).versions.length===3,'Ops versions lost on encrypted reload');
  assert((await service.verify()).valid,'Ops chain changed after encrypted reload');
  return {draft:true,impact:true,ownerApproval:true,reversal:true,export:true,customerExportScope:true,audit:true,encryptedReload:true};
 }finally{await service.lock();await reset(scope);}
}

async function pricingFlow() {
 const scope={userId:'price-'+crypto.randomUUID(),tenantId:'price-'+crypto.randomUUID()};
 let service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'professional');
 try {
  const playground=await service.playgroundLoad(()=>undefined),found=await service.leaks();
  for(const leak of playground.manifest.leaks)assert(found.result.findings.filter(f=>f.type===leak.type&&f.lines===String(leak.lines)&&f.cents===leak.cents).length===1,'Playground leak changed before guardrails');
  await service.pricingOwner('Synthetic Pricing Owner',scope.userId,7);
  const rule={name:'Valves cost pass-through',category:'Valves',vendor:'Keystone Valve Works',threshold:'5',increase:'4.5'};
  const saved=await service.ruleSave(rule),beforePrices=String((await service.engine!.conn.query('SELECT sum(price)::VARCHAR AS n FROM price_matrix')).toArray()[0].n);
  let sim=await service.ruleSimulate(saved.id);assert(BigInt(sim.count)>BigInt(0),'No affected SKU/tier pairs');
  assert(String((await service.engine!.conn.query('SELECT sum(price)::VARCHAR AS n FROM price_matrix')).toArray()[0].n)===beforePrices,'Simulation changed live prices');
  await service.guardSet({tier:'T01',category:'Valves',start:'3',target:'2',floor:'1'});
  let conflict=false;try{await service.ruleApprove(sim.id);}catch(e){conflict=(e as Error).message.includes('Conflict');}assert(conflict,'Stale preview was approved');
  // An explicit floor must override the peer-rate fallback even for one line.
  await service.guardSet({tier:'T08',category:'Valves',start:'99999999',target:'99999999',floor:'99999999'});
  const guarded=await service.leaks(),specific=guarded.result.findings.find(f=>f.type==='below_floor'&&f.scope.category==='Valves');assert(specific,'Configured guardrail made no below-floor finding');
  const evidence=await service.leakRows(specific!.id);assert(evidence.engineAgrees,'Configured floor evidence does not agree with decimal engine');
  await service.guardSet({tier:'T08',category:'Valves',start:'3',target:'2',floor:'1'});
  sim=await service.ruleSimulate(saved.id);
  const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('test-price-backup-'+crypto.randomUUID(),{create:true});
  await service.backupConfigure(dir,1);await service.ruleApprove(sim.id);
  assert((await service.backupStatus()).last!==null,'Approval did not write auto-backup');
  // 7V-3b: a row note stays out of ERP exports and survives the encrypted backup and restore.
  const noteProduct=String((await service.engine!.conn.query('SELECT product_id FROM products ORDER BY product_id LIMIT 1')).toArray()[0].product_id),noteText='Backup round-trip note '+crypto.randomUUID();
  await service.noteSet('product',noteProduct,noteText);
  for(const format of ['csv','xlsx'] as const){const file=await service.priceExport(sim.id,'netsuite',format);assert(file.blob.size>100&&(await file.log.text()).includes('Before'),'Export missing price rows or change log');if(format==='csv')assert(!(await file.blob.text()).includes(noteText)&&!(await file.log.text()).includes(noteText),'ERP export or change log contains a row note');}
  // Roadmap 15.6: a custom layout reshapes the same approved prices; the receipt stays the generic one.
  const custom=(await service.exportLayoutSave({name:'Acme ERP',columns:[{header:'ItemNo',field:'product_id'},{header:'Amount',field:'price'},{header:'ValidFrom',field:'effective_from'},{header:'Co',field:'constant',value:'01'}],delimiter:';',decimal:'comma',date:'DD.MM.YYYY',header:true}))[0];
  const generic=await (await service.priceExport(sim.id,'generic','csv')).blob.text(),customFile=await service.priceExport(sim.id,'generic','csv',custom.id),customText=await customFile.blob.text();
  const lines=customText.trim().split(/\r?\n/);assert(lines[0]==='ItemNo;Amount;ValidFrom;Co'&&lines.length===generic.trim().split(/\r?\n/).length&&/^[^;]+;\d+,\d{2};\d{2}\.\d{2}\.\d{4};01$/.test(lines[1])&&!customText.includes(noteText),'Custom layout export differs: '+lines.slice(0,2).join(' | '));
  assert((await service.exportLayoutDelete(custom.id)).length===0,'Layout was not deleted');
  // Save the audit of exports in the final backup too.
  const cfg=await backupConfig(service.storage.scope);await storeBackupConfig(service.storage.scope,{...cfg,last:'2020-01-01T00:00:00Z'});
  // Simulate a persisted folder that needs a new user gesture after restart.
  const prototype=Object.getPrototypeOf(dir);
  const original=Object.getOwnPropertyDescriptor(prototype,'queryPermission');
  try {
    Object.defineProperty(prototype,'queryPermission',{configurable:true,value:async()=>'prompt'});
    const blocked=await service.backupStatus();
    assert(blocked.accessPaused&&blocked.permission==='prompt','Missing permission warning');
    await service.backupDue();
    const after=await service.backupStatus();
    assert(after.last===blocked.last&&!after.error,'Paused backup attempted a write');
  } finally {
    if(original)Object.defineProperty(prototype,'queryPermission',original);
    else delete prototype.queryPermission;
  }
  await service.backupDue();assert((await service.backupStatus()).last!=='2020-01-01T00:00:00Z','Due scheduled backup did not run');
  await service.backupNow();const backup=await (await dir.getFileHandle('rebatehq-backup.enc')).getFile();
  const wf=await service.marginWaterfall(),leaks=await service.leaks();await service.backupNow();const finalBackup=new Blob([await (await (await dir.getFileHandle('rebatehq-backup.enc')).getFile()).arrayBuffer()]);
  const prices=await service.engine!.conn.query('SELECT product_id,tier,price::VARCHAR AS price FROM price_matrix ORDER BY product_id,tier,id');
  const expected=JSON.stringify(prices.toArray().map(r=>({...r}))),tip=(await service.engine!.conn.query('SELECT audit_tip,audit_count::VARCHAR AS n FROM vault_meta')).toArray()[0];
  await service.lock();
  // Keep the external-backup seam's File snapshot, then wipe ALL origin OPFS and backup-handle metadata.
  for await(const [name] of root.entries())await root.removeEntry(name,{recursive:true});
  await new Promise<void>((resolve,reject)=>{const request=indexedDB.deleteDatabase('rebatehq-backup-handles');request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error);});
  service=new VaultService(()=>undefined);await service.init(scope);
  let wrong=false;try{await service.backupRestore(finalBackup,'deliberately-wrong-passphrase');}catch{wrong=true;}assert(wrong&&!(await service.status()).exists,'Wrong restore passphrase wrote a vault');
  const tampered=new Uint8Array(await finalBackup.arrayBuffer());tampered[tampered.length-1]^=1;let damaged=false;try{await service.backupRestore(new Blob([tampered]),secret);}catch{damaged=true;}assert(damaged&&!(await service.status()).exists,'Damaged backup was accepted');
  const otherScope={userId:'other-'+crypto.randomUUID(),tenantId:scope.tenantId},other=new VaultService(()=>undefined);await other.init(otherScope);let wrongScope=false;try{await other.backupRestore(finalBackup,secret);}catch{wrongScope=true;}assert(wrongScope,'Cross-workspace backup was accepted');await other.lock();await reset(otherScope);
  await service.backupRestore(finalBackup,secret);
  const restored=await service.marginWaterfall(),restoredLeaks=await service.leaks();
  assert(restored.netPocket===wf.netPocket&&restored.margin===wf.margin&&restored.cost===wf.cost,'Restored waterfall differs');
  assert(restoredLeaks.result.totalCents===leaks.result.totalCents&&restoredLeaks.result.dedupedCents===leaks.result.dedupedCents,'Restored leak totals differ');
  assert(JSON.stringify((await service.engine!.conn.query('SELECT product_id,tier,price::VARCHAR AS price FROM price_matrix ORDER BY product_id,tier,id')).toArray().map(r=>({...r})))===expected,'Restored prices differ to the cent');
  assert((await service.verify()).valid,'Restored audit chain invalid');
  assert((await service.productList(0,{filters:[{col:'product_id',values:[noteProduct]}]})).rows[0]?.notes===noteText,'Restored vault lost a row note');
  const audit=(await service.engine!.conn.query(`SELECT hash FROM audit_log WHERE sequence=${tip.n}`)).toArray()[0];assert(audit.hash===tip.audit_tip,'Backup audit prefix changed');
  let refused=false;try{await service.backupRestore(backup,secret);}catch{refused=true;}assert(refused,'Restore overwrote an existing vault');
  return {rowNoteRestoredNotExported:true,manifestLeaks:5,simulationNoWrites:true,staleConflict:true,configuredFloor:true,automaticBackup:true,csvAndXlsx:true,originOpfsAndHandleStorageWiped:true,exactRestore:true,wrongPassphrase:true,auditPrefixIntact:true};
 }finally{await service.lock();await reset(scope);}
}
async function legacyStorage() {
 const scope={userId:'legacy-'+crypto.randomUUID(),tenantId:'legacy-'+crypto.randomUUID()},root=await navigator.storage.getDirectory();
 const idb=(name:string,work:(db:IDBDatabase)=>Promise<void>)=>new Promise<void>((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore('handles');r.onerror=()=>reject(r.error);r.onsuccess=()=>{work(r.result).then(()=>{r.result.close();resolve();},e=>{r.result.close();reject(e);});};});
 const drop=(name:string)=>new Promise<void>((resolve,reject)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);});
 let service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'professional');await service.lock();
 // Simulate a vault saved by a pre-rename build: copy its files into the legacy folder and remove the new copy (Chromium cannot rename OPFS directories).
 const scopeName=service.storage.scope,parent=await root.getDirectoryHandle('rebatehq-vaults'),vaultDir=await parent.getDirectoryHandle(scopeName);
 const legacyDir=await (await root.getDirectoryHandle('margindesk-vaults',{create:true})).getDirectoryHandle(scopeName,{create:true});
 for await(const [name,entry] of vaultDir.entries())if(entry.kind==='file'){const out=await (await legacyDir.getFileHandle(name,{create:true})).createWritable();await (await (entry as FileSystemFileHandle).getFile()).stream().pipeTo(out);}
 await parent.removeEntry(scopeName,{recursive:true});
 service=new VaultService(()=>undefined);await service.init(scope);
 assert((await service.status()).exists,'Vault in the legacy folder was not found');
 await service.unlock(secret);await service.lock();
 let duplicated=true;try{await parent.getDirectoryHandle(scopeName);}catch{duplicated=false;}
 assert(!duplicated,'Opening a legacy vault created a second copy under rebatehq-vaults');
 // Backup-folder settings saved by a pre-rename build are carried forward once.
 await drop('rebatehq-backup-handles');await drop('margindesk-backup-handles');
 await idb('margindesk-backup-handles',db=>new Promise<void>((resolve,reject)=>{const tx=db.transaction('handles','readwrite');tx.objectStore('handles').put({directory:null,hours:12,last:'2026-01-01T00:00:00.000Z',error:false},scope.userId);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);}));
 const carried=await backupConfig(scope.userId);assert(carried.hours===12&&carried.last==='2026-01-01T00:00:00.000Z','Legacy backup settings were not carried forward');
 await drop('margindesk-backup-handles');
 const kept=await backupConfig(scope.userId);assert(kept.hours===12,'Carried-forward backup settings were not stored in the new database');
 await drop('rebatehq-backup-handles');
 const none=await backupConfig('never-configured-'+crypto.randomUUID());assert(none.directory===null&&none.hours===24,'Missing settings did not fall back to defaults');
 let legacyCreated=false;await new Promise<void>(resolve=>{const r=indexedDB.databases?indexedDB.databases():Promise.resolve([]);r.then(list=>{legacyCreated=list.some(d=>d.name==='margindesk-backup-handles');resolve();});});
 assert(!legacyCreated,'Probing for legacy settings created an empty legacy database');
 await (await root.getDirectoryHandle('margindesk-vaults')).removeEntry(scopeName,{recursive:true});
 return {legacyVaultOpenedInPlaceAndUnlocked:true,legacyBackupSettingsCarriedForward:true,missingLegacyDatabaseNotCreated:true};
}
async function pricingBenchmark(){
 const scope={userId:'bench-'+crypto.randomUUID(),tenantId:'bench-'+crypto.randomUUID()},service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'scale');
 try{const e=service.engine!,src=crypto.randomUUID();await e.conn.query(`BEGIN;INSERT INTO products(product_id,category,current_cost,list_price) SELECT 'P'||i,'Benchmark',6000,10000 FROM range(100000)t(i);INSERT INTO customers(customer_id,tier) SELECT 'C'||i,'T'||(i%50) FROM range(2000)t(i);INSERT INTO source_files VALUES('${src}','synthetic benchmark.csv','sales_history',0,'2026-11-04');INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) SELECT 'old'||i,'Benchmark Mills','P'||i,6000,'2024-01-01','synthetic' FROM range(100000)t(i);INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) SELECT 'new'||i,'Benchmark Mills','P'||i,6600,'2025-01-01','synthetic' FROM range(100000)t(i)`);
 for(let at=0;at<1000000;at+=50000)await e.conn.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) SELECT '${src}',i+1,'P'||(i%100000),'C'||(i%2000),DATE '2025-01-01'+INTERVAL (i%12) MONTH,1,10000,100,50,0,6000,i+2 FROM range(${at},${at+50000})t(i)`);
 await e.conn.query('COMMIT');await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();await service.lock();await service.unlock(secret);await service.warmup();
 const r=await service.ruleSave({name:'Benchmark',category:'Benchmark',vendor:'Benchmark Mills',threshold:'5',increase:'4.5'});let start=performance.now();const p=await service.ruleSimulate(r.id);const simulationAndEncryptedSaveMs=Math.round(performance.now()-start);start=performance.now();const preview=await service.rulePreview(p.id);const previewPageMs=Math.round(performance.now()-start);
 assert(p.count==='100000'&&p.rows[0].after==='10450'&&preview.rows.length===50,'Benchmark price copy invalid');assert(String((await service.engine!.conn.query('SELECT count(*) AS n FROM price_matrix')).toArray()[0].n)==='0','Benchmark modified live prices');return{lines:'1000000',skus:'100000',pairs:p.count,sqlSimulationMs:p.ms,simulationAndEncryptedSaveMs,previewPageMs,memoryLimit:'512MB',temporaryInvoiceCopies:false};
 }finally{await service.lock();await reset(scope);}
}

// 5A: roles, item cleanup with undo, cost basis, checklist and ROI, driven through the same command door the UI uses.
async function phase5a() {
 const scope={userId:'p5a-'+crypto.randomUUID(),tenantId:'p5a-'+crypto.randomUUID()};
 const hooks={signal:()=>new AbortController().signal,progress:()=>undefined};
 const call=(s:VaultService,action:string,data:unknown={})=>dispatch(s,{id:'1',action,data} as never,hooks) as Promise<any>;
 const refuses=async(s:VaultService,action:string,data:unknown={})=>{try{await call(s,action,data);return false;}catch(e){return (e as Error).message.includes('cannot do this');}};
 let service=new VaultService(()=>undefined);await service.init(scope);
 try {
  // Review flaw 15: no role-checked command runs while the vault is locked, except the restore card's backup reminder.
  let lockedRefused=false;try{await call(service,'folderPickupSet',{every:15,auto:false});}catch(e){lockedRefused=(e as {code?:string}).code==='LOCKED';}
  assert(lockedRefused,'A role-checked command ran while the vault was locked');
  assert(typeof (await call(service,'backupStatus')).configured==='boolean','The restore card lost its backup reminder');
  let refusedNoOwner=false;try{await call(service,'create',{passphrase:secret,tier:'professional',ownerName:'  ',recovery:RECOVERY});}catch(e){refusedNoOwner=(e as Error).message.includes('Pricing Owner');}
  assert(refusedNoOwner&&!(await service.status()).exists,'A vault was created without a named Pricing Owner');
  let refusedNoCode=false;try{await call(service,'create',{passphrase:secret,tier:'professional',ownerName:'Synthetic Pricing Owner',recovery:''});}catch(e){refusedNoCode=(e as {code?:string}).code==='RECOVERY';}
  assert(refusedNoCode&&!(await service.status()).exists,'A vault was created without a recovery code');
  const created=await call(service,'create',{passphrase:secret,tier:'professional',ownerName:'Synthetic Pricing Owner',recovery:RECOVERY});
  assert(created.schemaVersion===String(SCHEMA_VERSION)&&created.access.role==='owner'&&created.access.ownerNamed&&created.recoveryEnabled===true&&created.access.caps.includes('approve'),'The creator is not the Owner and named Pricing Owner');
  assert((await call(service,'pricingState')).owner.name==='Synthetic Pricing Owner','Pricing Owner was not stored at setup');
  // Sample data never completes setup steps; it still feeds every view.
  await service.playgroundLoad(()=>undefined);
  let list=await call(service,'checklist');assert(list.total===7&&list.steps.every((s:{step:string;done:boolean})=>!s.done||s.step==='fix'),'Playground data completed a setup step');
  const e=service.engine!,src=String((await e.conn.query("SELECT id FROM source_files WHERE role='sales_history' LIMIT 1")).toArray()[0].id),customer=String((await e.conn.query('SELECT customer_id FROM customers LIMIT 1')).toArray()[0].customer_id);
  await e.conn.query(`BEGIN;INSERT INTO products(product_id,category,uom,current_cost) VALUES('ZED-1','Zeds','Each',8123457),('zed-1','','EA',NULL);
INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) VALUES('${src}',9000001,'ZED-1','${customer}',DATE '2025-02-01',1,9000000,0,0,0,8123457,99999),('${src}',9000002,'zed-1','${customer}',DATE '2025-02-02',1,5000,0,0,0,3000,99998);COMMIT`);
  await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();
  // Item master cleanup: merge, unit spelling and category; each changes the vault and each undo restores it exactly.
  const before=await call(service,'marginWaterfall'),scan=await call(service,'cleanupScan');
  const group=scan.duplicates.find((g:{key:string})=>g.key==='ZED1');assert(group&&group.members.length===2&&group.canonical==='ZED-1'&&group.confidence==='certain','Duplicate SKUs were not found');
  const merged=await call(service,'cleanupApply',{kind:'merge_duplicates',key:'ZED1'});assert(merged.finished,'Duplicate rows were not removed');
  assert((await e.conn.query("SELECT count(*)::VARCHAR AS n FROM products WHERE upper(product_id)='ZED-1'")).toArray()[0].n==='1','Merge left a look-alike product');
  const after=await call(service,'marginWaterfall');assert(after.netPocket===before.netPocket&&after.cost===before.cost&&after.margin===before.margin&&after.lines===before.lines,'Merging changed invoice totals');
  assert((await e.conn.query("SELECT count(*)::VARCHAR AS n FROM sales_lines WHERE line_id IN (9000001,9000002) AND product_id='ZED-1'")).toArray()[0].n==='2'&&(await call(service,'marginMath',{metric:'cost',filters:{by:[{dim:'product',value:'ZED-1'}]}})).rowCount==='2','Merged lines do not point at the kept product');
  const mergeFix=merged.history[0];await call(service,'cleanupUndo',{id:mergeFix.id});
  assert((await e.conn.query("SELECT count(*)::VARCHAR AS n FROM products WHERE upper(product_id)='ZED-1'")).toArray()[0].n==='2','Undo did not restore the duplicate product');
  assert((await call(service,'marginWaterfall')).margin===before.margin,'Undo changed the waterfall');
  // Batch: two certain groups and one punctuation-only group; one rebuild, totals unchanged, one undo for the batch.
  await e.conn.query(`BEGIN;INSERT INTO products(product_id,category) VALUES('YAK-1','Yaks'),('yak-1','Yaks'),('YAK2','Yaks'),('YAK-2','Yaks');INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) VALUES('${src}',9000003,'yak-1','${customer}',DATE '2025-02-03',1,100,0,0,0,50,99997),('${src}',9000004,'YAK-2','${customer}',DATE '2025-02-04',1,100,0,0,0,50,99996);COMMIT`);
  await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();
  const wfBatch=await call(service,'marginWaterfall'),mergedAll=await call(service,'cleanupMergeAll');
  assert(mergedAll.merged==='2'&&mergedAll.ids.length===2&&mergedAll.skipped==='0'&&mergedAll.unfinished==='0','Batch merge did not merge exactly the two certain groups (ZED1 and YAK1)');
  assert(mergedAll.scan.duplicates.some((g:{key:string;confidence:string})=>g.key==='YAK2'&&g.confidence==='possible')&&!mergedAll.scan.duplicates.some((g:{key:string})=>g.key==='YAK1'),'A punctuation-only group must stay for manual review');
  const afterBatch=await call(service,'marginWaterfall');assert(afterBatch.netPocket===wfBatch.netPocket&&afterBatch.lines===wfBatch.lines&&afterBatch.margin===wfBatch.margin,'Batch merge changed invoice totals');
  const undoneBatch=await call(service,'cleanupUndoMany',{ids:mergedAll.ids});
  assert(undoneBatch.skipped==='0'&&(await e.conn.query("SELECT count(*)::VARCHAR AS n FROM products WHERE upper(product_id)='YAK-1'")).toArray()[0].n==='2'&&(await call(service,'marginWaterfall')).netPocket===wfBatch.netPocket,'Batch undo did not restore the duplicates');
  assert((await call(service,'cleanupScan')).duplicates.some((g:{key:string})=>g.key==='YAK1'),'Duplicates did not return after the batch undo');
  const unit=await call(service,'cleanupApply',{kind:'normalize_uom',key:'Each'});assert((await e.conn.query("SELECT uom FROM products WHERE product_id='ZED-1'")).toArray()[0].uom==='EA','Unit was not respelled');
  await call(service,'cleanupUndo',{id:unit.history[0].id});assert((await e.conn.query("SELECT uom FROM products WHERE product_id='ZED-1'")).toArray()[0].uom==='Each','Unit undo failed');
  let twice=false;try{await call(service,'cleanupUndo',{id:unit.history[0].id});}catch(err){twice=(err as Error).message.includes('already undone');}assert(twice,'A fix was undone twice');
  assert((await service.verify()).valid,'Audit chain broke after cleanup');
  const actions=(await e.conn.query("SELECT action FROM audit_log WHERE action LIKE 'cleanup.%'")).toArray().map(r=>String(r.action));assert(actions.filter(a=>a==='cleanup.applied').length===4&&actions.filter(a=>a==='cleanup.undone').length===4,'Cleanup fixes were not audited');
  // Cost basis: the invoice column reconciles to the waterfall; a choice is stored and survives a lock.
  const basis=await call(service,'costBasis'),wf=await call(service,'marginWaterfall');
  assert(basis.groups.length>0&&BigInt(basis.total.invoice.margin)===BigInt(wf.margin),'Invoice-cost margin by group does not add up to the waterfall');
  const zeds=basis.groups.find((g:{group:string})=>g.group==='Zeds');assert(zeds&&BigInt(zeds.replacement.cost)===BigInt(8123457),'Replacement cost for the Zeds group is wrong');
  await call(service,'costBasisSet',{group:'Zeds',basis:'replacement'});
  // Rules, checklist progress and ROI.
  const roiAtStart=await call(service,'home');assert(roiAtStart.roi&&roiAtStart.roi.findings==='0','Sample findings were counted in the ROI total');
  await call(service,'leaks');const home=await call(service,'home');assert(home.roi.sampleFindings!=='0'&&home.roi.findings==='0'&&home.margin,'Home lacks the ROI tracker or counts sample findings');
  await call(service,'ruleSave',{input:{name:'Valves cost pass-through',category:'Valves',vendor:'Keystone Valve Works',threshold:'5',increase:'4.5'}});
  list=await call(service,'checklist');assert(list.steps.find((s:{step:string})=>s.step==='rule').done&&!list.steps.find((s:{step:string})=>s.step==='import').done,'Checklist did not follow the vault');
  // People: a second person gets a role; self-edits are refused; Owner stays.
  await call(service,'roleSet',{userId:'colleague-1',name:'Sam Sales',role:'sales_rep'});
  let selfEdit=false;try{await call(service,'roleSet',{userId:scope.userId,name:'Me',role:'sales_rep'});}catch(err){selfEdit=(err as Error).message.includes('own role');}assert(selfEdit,'A role was self-assigned');
  assert((await call(service,'roleList')).people.length===2,'Role assignment was not stored');
  list=await call(service,'checklist');assert(list.steps.find((s:{step:string})=>s.step==='team').done,'Adding a person did not complete the team step');
  // Rep view (a preview of the same vault): no cost reaches the caller, enforced by the worker.
  const ownerStatus=await call(service,'status'),ownerMath=JSON.stringify(await call(service,'marginMath',{metric:'cost',filters:{by:[{dim:'product',value:'ZED-1'}]}}));
  assert(ownerStatus.totals.cost!==null&&ownerMath.includes('8123457'),'The Owner cannot see cost');
  await call(service,'rolePreview',{role:'sales_rep'});
  for(const [action,data] of [['marginWaterfall',{}],['marginDrill',{dim:'product'}],['marginWhale',{}],['marginMath',{metric:'cost'}],['leaks',{}],['leakReport',{}],['roi',{}],['costBasis',{}],['ruleSimulate',{id:'x'}],['rulePreview',{id:'x'}],['priceExport',{id:'x',profile:'generic',format:'csv'}],['ruleApprove',{id:'x'}],['cleanupApply',{kind:'merge_duplicates',key:'ZED1'}],['studioAdd',{files:[]}],['health',{}],['roleSet',{userId:'u',name:'n',role:'owner'}],['backupNow',{}]] as Array<[string,unknown]>)assert(await refuses(service,action,data),`The Sales Rep view was allowed to run ${action}`);
  const repStatus=await call(service,'status'),repHome=await call(service,'home'),repPricing=await call(service,'pricingState');
  assert(repStatus.access.role==='sales_rep'&&repStatus.totals.cost===null&&repStatus.totals.margin===null&&repStatus.totals.list!=='0','The Sales Rep status carries cost');
  assert(!('margin' in repHome)&&!('roi' in repHome)&&repPricing.rules.length===0&&repPricing.runs.length===0,'The Sales Rep home or pricing view carries cost-derived data');
  const seen=JSON.stringify([repStatus,repHome,repPricing,await call(service,'checklist'),await call(service,'roleList')]);
  assert(!seen.includes('8123457')&&!seen.includes('"cost":"'),'A cost value reached the Sales Rep view');
  assert(repStatus.access.sections.join()==='Home,Pricing,Quotes,Rebates & Contracts,Reports,Settings','The Sales Rep section allowlist differs (progress-only Rebates & Contracts is allowed)');
  await call(service,'rolePreview',{role:null});assert((await call(service,'status')).access.role==='owner','Leaving the preview did not restore the Owner view');
  // 7B: the 5A "reps may see cost" switch is gone. A vault that still stores it "on" gives a rep nothing (decision 16).
  await rowsOf(service,"DELETE FROM access_settings; INSERT INTO access_settings VALUES(1,true)");await call(service,'rolePreview',{role:'sales_rep'});
  assert(await refuses(service,'marginWaterfall')&&await refuses(service,'costBasis')&&await refuses(service,'ruleSimulate',{id:'x'}),'A stored rep-cost switch still gave a Sales Rep cost');
  let gone=false;try{await call(service,'accessSet',{repSeesCost:true});}catch{gone=true;}assert(gone,'The removed accessSet command still runs');
  await call(service,'rolePreview',{role:null});
  // 7B Quote Desk in the real worker. As a Sales Rep (preview): price zones and an exception request, never cost.
  const zed=(await rowsOf(service,"SELECT category FROM products WHERE product_id='ZED-1'"))[0],cust=(await rowsOf(service,"SELECT customer_id,tier FROM customers WHERE tier<>'' ORDER BY customer_id LIMIT 1"))[0];
  assert(zed&&cust,'The 5A fixture has no ZED-1 product or tiered customer');
  await call(service,'guardSet',{input:{tier:String(cust.tier),category:String(zed.category),start:'30000',target:'20000',floor:'10000'}});
  await call(service,'rolePreview',{role:'sales_rep'});
  const check=await call(service,'priceCheck',{productId:'ZED-1',customerId:String(cust.customer_id),quantity:'2'});
  assert(check.floorCents==='10000'&&check.credit.level==='unknown','Price Check lacks the guardrail or invents a credit signal');
  let quote=await call(service,'quoteCreate',{customerId:String(cust.customer_id)});
  quote=await call(service,'quoteLines',{id:quote.id,lines:[{productId:'ZED-1',quantity:'2',unitCents:'5000'}]});
  assert(quote.needsApproval&&quote.worst==='red'&&quote.totalCents==='10000','A below-floor line was not flagged');
  let noReason=false;try{await call(service,'quoteSubmit',{id:quote.id,reason:null});}catch(e){noReason=(e as Error).message.includes('reason');}assert(noReason,'A below-floor quote was submitted without a reason');
  quote=await call(service,'quoteSubmit',{id:quote.id,reason:'Competitor match'});assert(quote.status==='pending','The exception request is not pending');
  assert(await refuses(service,'quoteDecide',{id:quote.id,decision:'approve',note:null}),'A Sales Rep approved an exception');
  const repQuotes=JSON.stringify([check,quote,await call(service,'quoteGet',{id:quote.id}),await call(service,'quoteList',{})]);
  assert(!repQuotes.includes('8123457')&&!repQuotes.includes('16246914')&&!/"\w*(cost|margin)\w*":/i.test(repQuotes),'Quote Desk sent cost or margin to a Sales Rep');
  await call(service,'rolePreview',{role:null});
  const ownerQuote=await call(service,'quoteGet',{id:quote.id});assert(ownerQuote.costCents==='16246914'&&ownerQuote.marginCents!==undefined,'The Owner does not see the quote margin');
  let selfApproved=true;try{await call(service,'quoteDecide',{id:quote.id,decision:'approve',note:null});}catch(e){selfApproved=!(e as Error).message.includes('own quote');}assert(!selfApproved,'The quote author approved their own exception');
  // Everything above is stored in the encrypted vault: lock, unlock and check.
  await call(service,'lock');service=new VaultService(()=>undefined);await service.init(scope);await call(service,'unlock',{passphrase:secret});
  assert((await call(service,'status')).access.viewAs===null,'A role preview survived a lock');
  assert((await call(service,'quoteList',{pendingOnly:true})).length===1,'The pending quote was not stored in the encrypted vault');
  list=await call(service,'checklist');assert(list.steps.find((s:{step:string})=>s.step==='rule').done&&list.steps.find((s:{step:string})=>s.step==='team').done,'Checklist progress was not stored in the vault');
  assert((await call(service,'costBasis')).groups.find((g:{group:string})=>g.group==='Zeds').selected==='replacement','The cost basis choice was not stored');
  assert((await call(service,'roleList')).people.some((p:{userId:string})=>p.userId==='colleague-1'),'Roles were not stored');
  assert((await call(service,'cleanupHistory')).length===4&&(await service.verify()).valid,'Cleanup history or audit chain lost');
  return {ownerRequiredAtSetup:true,schemaCurrent:true,sampleDataNeverCompletesSteps:true,mergeAndUndo:true,unitFixAndUndo:true,invoiceTotalsUnchangedByCleanup:true,costBasisReconcilesToWaterfall:true,roiAndHomeSampleSeparated:true,checklistStored:true,repCostNeverCrossesWorker:true,ownerSwitchGivesRepsCostOnly:true};
 }finally{await service.lock().catch(()=>undefined);await reset(scope);}
}
// 5A timings on a synthetic 1M-line vault (100,000 products, 1,000 look-alike duplicates, 500 odd unit spellings, 2,000 uncategorised).
async function phase5aBenchmark(){
 const scope={userId:'p5b-'+crypto.randomUUID(),tenantId:'p5b-'+crypto.randomUUID()},call=(s:VaultService,action:string,data:unknown={})=>dispatch(s,{id:'1',action,data} as never,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 const service=new VaultService(()=>undefined);await service.init(scope);await call(service,'create',{passphrase:secret,tier:'scale',ownerName:'Benchmark Owner',recovery:RECOVERY});
 try{const e=service.engine!,src=crypto.randomUUID();
  await e.conn.query(`BEGIN;INSERT INTO products(product_id,category,uom,current_cost,list_price) SELECT 'P'||i,CASE WHEN i%50=0 THEN '' ELSE 'Cat'||(i%40) END,CASE WHEN i%200=0 THEN 'Each' ELSE 'EA' END,6000,10000 FROM range(100000)t(i);
INSERT INTO products(product_id,category,uom,current_cost,list_price) SELECT 'p'||i,'Cat'||(i%40),'EA',6000,10000 FROM range(1000)t(i) WHERE i%1<>2;
INSERT INTO customers(customer_id,tier) SELECT 'C'||i,'T'||(i%50) FROM range(2000)t(i);INSERT INTO source_files VALUES('${src}','synthetic benchmark.csv','sales_history',0,'2026-11-04');
INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) SELECT 'old'||i,'Mills','P'||i,6000,'2024-01-01','synthetic' FROM range(100000)t(i);INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) SELECT 'new'||i,'Mills','P'||i,6600,'2025-01-01','synthetic' FROM range(100000)t(i)`);
  for(let at=0;at<1000000;at+=50000)await e.conn.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) SELECT '${src}',i+1,CASE WHEN i%1000=7 THEN 'p'||(i%1000) ELSE 'P'||(i%100000) END,'C'||(i%2000),DATE '2025-01-01'+INTERVAL (i%12) MONTH,1,10000,100,50,0,6000,i+2 FROM range(${at},${at+50000})t(i)`);
  await e.conn.query('COMMIT');await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();await service.lock();await call(service,'unlock',{passphrase:secret});await service.warmup();
  const time=async(f:()=>Promise<any>)=>{const t=performance.now(),r=await f();return [Math.round(performance.now()-t),r] as const;};
  const [scanMs,scan]=await time(()=>call(service,'cleanupScan')),[basisMs,basis]=await time(()=>call(service,'costBasis')),[homeMs]=await time(()=>call(service,'home')),[statusMs]=await time(()=>call(service,'status'));
  const group=scan.duplicates.find((g:{key:string})=>g.key==='P7');assert(group&&group.confidence==='certain','Benchmark duplicates not found');
  const [mergeMs,merged]=await time(()=>call(service,'cleanupApply',{kind:'merge_duplicates',key:'P7'})),[undoMs]=await time(()=>call(service,'cleanupUndo',{id:merged.history[0].id}));
  const [unitMs]=await time(()=>call(service,'cleanupApply',{kind:'normalize_uom',key:'Each'}));
  assert(scan.duplicates.length>=100&&basis.groups.length>=40,'Benchmark data not what was expected');
  return {lines:'1000000',products:'101000',duplicateGroups:scan.totals.duplicateProducts,cleanupScanMs:scanMs,costBasisMs:basisMs,homeMs,statusMs,mergeOneGroupInclRebuildAndSaveMs:mergeMs,undoMergeInclRebuildAndSaveMs:undoMs,unitFixAllSpellingsInclSaveMs:unitMs,memoryLimit:'512MB'};
 }finally{await service.lock().catch(()=>undefined);await reset(scope);}
}
async function monitorFlow(){
 const scope={userId:'monitor-'+crypto.randomUUID(),tenantId:'monitor-'+crypto.randomUUID()},service=new VaultService(()=>undefined);
 await service.init(scope);await service.create(secret,'professional','Synthetic Owner');
 const call=async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:'monitor',action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 try{
  await call('currencySet',{currency:'CAD'});const e=service.engine!,today=new Date().toISOString().slice(0,10);
  await e.conn.query(`INSERT INTO products(product_id,category,list_price) VALUES('MON-P','Synthetic',10000),('MON-A','Synthetic',12000),('MON-B','Synthetic',11000),('MON-C','Synthetic',11000);
  INSERT INTO customers(customer_id,name,tier) VALUES('MON-U','Synthetic customer','MON-T');INSERT INTO source_files VALUES('MON-S','synthetic-monitor.csv','sales_history',0,'${today}');
  INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id)
  SELECT 'MON-S',n,'MON-P','MON-U',DATE '${today}'-INTERVAL '100 days',1,10000,0,0,0,5000,n+1,'BEFORE-'||n::VARCHAR FROM range(1,4)t(n);
  INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id)
  VALUES('MON-S',4,'MON-P','MON-U',DATE '${today}',1,10000,1000,2000,0,9000,5,'AFTER'),('MON-S',5,'MON-A','MON-U',DATE '${today}',1,12000,0,0,0,6000,6,'AFTER'),('MON-S',6,'MON-B','MON-U',DATE '${today}',1,11000,0,0,0,6000,7,'AFTER'),('MON-S',7,'MON-C','MON-U',DATE '${today}',1,11000,0,0,0,6000,8,'AFTER');`);
  await(service as unknown as {derived(value:typeof e):Promise<void>}).derived(e);await service.save();const audit=(await service.status()).auditEntries;
  const v=await call('homeMonitor');assert(v.currency==='CAD'&&v.leaks.dedupedCents==='2000','CAD hero differs from the scoped finder');
  assert(v.health.alerts.length===1&&v.health.alerts[0].frequencyDrop,'Frequency alert missing');
  const a=await call('competitorList',{product:'MON-P',customer:'MON-U'});assert(a.alternatives.map((r:any)=>r.product).join(',')==='MON-A,MON-B,MON-C','Alternative ranking differs');
  assert((await service.status()).auditEntries===audit,'Monitoring wrote business/audit data');
  await call('rolePreview',{role:'sales_rep'});for(const action of ['homeMonitor','competitorList']){let blocked=false;try{await call(action,{product:'MON-P',customer:'MON-U'});}catch(e){blocked=(e as {code:string}).code==='FORBIDDEN';}assert(blocked,'Rep received monitoring costs');}await call('rolePreview',{role:null});
  await service.lock();await call('unlock',{passphrase:secret});assert((await call('homeMonitor')).currency==='CAD','Monitoring currency lost after encrypted reload');
  return {cadHero:true,health:true,ranking:true,readOnly:true,repDenied:true,encryptedReload:true};
 }finally{await service.lock();await reset(scope);}
}
async function currencyFlow() {
 const scope={userId:'fx-'+crypto.randomUUID(),tenantId:'fx-'+crypto.randomUUID()},service=new VaultService(()=>undefined);
 await service.init(scope);await service.create(secret,'professional','FX Owner');
 try {
  assert((await service.status()).currency==='USD','Old/default currency must be USD');
  await dispatch(service,{id:'fx',action:'currencySet',data:{currency:'EUR'}},{signal:()=>new AbortController().signal,progress:()=>undefined});
  await service.studioAdd([
   new File(['product_id,current_cost,list_price\nP,6.00,10.00\n'],'items.csv'),
   new File(['line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount\n1,P,C,2026-01-01,1,20.00,2.00,1.00,0.50,8.00\n'],'sales.csv')
  ]);
  for(const file of (await service.studioState()).files)await service.studioUpdate(file.id,{sourceCurrency:file.role==='item_master'?'USD':'CAD',fxRate:file.role==='item_master'?'0.8':'0.5'},undefined,{confirmed:true});
  await service.studioPlan(new AbortController().signal,()=>undefined);await service.studioCommit(true,()=>undefined);
  const w=await service.marginWaterfall();assert(w.sales.list==='1000'&&w.cost==='400','FX import was not reconciled');
  const source=await service.sources();assert(source.some(s=>s.sourceCurrency==='CAD'&&s.fxRate==='0.5'&&s.workspaceCurrency==='EUR'),'Source FX provenance missing');
  const math=await service.marginMath('list');assert(math.rows[0].sourceCurrency==='CAD'&&math.rows[0].fxRate==='0.5','Show math lost FX');
  let blocked=false;try{await service.currencySet('GBP');}catch{blocked=true;}assert(blocked&&(await service.status()).currency==='EUR','Currency was silently relabelled');
  await service.lock();await service.unlock(secret);assert((await service.status()).currency==='EUR','Currency not in encrypted snapshot');
  assert((await service.sources()).some(s=>s.sourceCurrency==='CAD'&&s.fxRate==='0.5'),'Reload lost rate');
  const pdf=await(await service.leakReport('en')).blob.text();assert(pdf.includes('EUR')&&pdf.includes('\\20010.00')&&!pdf.includes(String.fromCharCode(36)),'Report PDF lost workspace denomination');
  const point=await service.priceCheck('P','C','1');assert(point.bookCents==='800','Quote price did not use converted item amount');
  return {sourceFx:true,showMath:true,encryptedReload:true,changeBlocked:true,quotePrice:true,pdf:true};
 }finally{await service.lock().catch(()=>undefined);await reset(scope);}
}

async function rebatesFlow(){
 const scope={userId:'rebates-'+crypto.randomUUID(),tenantId:'rebates-'+crypto.randomUUID()},service=new VaultService(()=>undefined);
 await service.init(scope);await service.create(secret,'professional','Synthetic rebate owner');
 const call=async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:'rebates',action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 try{
  await call('currencySet',{currency:'CAD'});
  const terms=(rate='2')=>'program_id,party,rate_percent,threshold_amount,period_start,period_end,calculation_mode,to_amount,eligible_skus,excluded_skus,party_type,rebate_treatment\nNORTH,C,'+rate+',0,2026-01-01,2026-03-31,retroactive,,,,customer,replace\n';
  const sales='line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount,invoice_id\n1,P,C,2026-03-31,1,29500.00,0,0,350.00,10000.00,I\n';
  await call('studioAdd',{files:[new File([terms()],'customer-rebate-agreement.csv'),new File([sales],'rebate-sales.csv')]});
  let st=await call('studioState');assert(st.files.some((f:any)=>f.role==='rebate_agreement'&&f.loadable),'Agreement is not recognized/loadable');
  st=await call('studioPlan');assert(st.report.rejected==='0'&&st.report.rebateTerms,'Complete customer terms rejected or confirmation missing');let unconfirmed=false;try{await call('studioCommit',{acknowledge:false});}catch{unconfirmed=true;}assert(unconfirmed,'Program activates without explicit term acknowledgement');await call('studioCommit',{acknowledge:true});
  let value=await call('rebateState'),p=value.programs[0];assert(value.progress.currency==='CAD'&&value.progress.rows[0].earned==='59000','CAD NorthStar accrual differs');assert(value.reconciliation.booked==='35000'&&value.reconciliation.adjustment==='24000'&&value.reconciliation.recognized==='59000'&&value.reconciliation.valid,'Waterfall rebate does not reconcile');
  assert((await call('marginWaterfall')).sales.rebate==='59000','Waterfall bypassed the shared accruals');const math=await call('marginMath',{metric:'rebate'});assert(math.rows[0].recordedRebate==='35000'&&math.rows[0].rebate==='59000'&&math.rowsAgree&&math.check.agrees,'Show the math lost imported/recognized amounts');
  const proof=await call('rebateRows',{id:p.id});assert(proof.rows[0].row==='2'&&proof.rows[0].booked==='35000'&&proof.rows[0].accrued==='59000','Source-linked rebate evidence differs');
  let blocked=false;try{await call('rebateDelete',{id:p.id});}catch(e){blocked=(e as {code:string}).code==='REBATE';}assert(blocked,'File terms can be deleted outside source tracking');
  await call('rolePreview',{role:'sales_rep'});const rep=await call('rebateProgress');assert(rep.rows[0].earned==='59000'&&!/cost|margin/i.test(JSON.stringify(rep)),'Rep progress leaks costs');for(const action of ['rebateState','rebateRows','rebateSave','rebateDelete','rebateRecalculate']){blocked=false;try{await call(action,{id:p.id});}catch(e){blocked=(e as {code:string}).code==='FORBIDDEN';}assert(blocked,'Rep reached privileged rebate command');}await call('rolePreview',{role:null});
  await service.lock();await call('unlock',{passphrase:secret});assert((await call('rebateState')).reconciliation.recognized==='59000','Encrypted reload lost accrued rebate view');
  const manual={reference:'MANUAL',customer:'OTHER',from:'2026-01-01',to:'2026-12-31',mode:'incremental',treatment:'additional',eligible:'P',excluded:'',enabled:true,tiers:[{from:'1000',to:'2000',rate:'2'},{from:'2000',to:'',rate:'3'}]};
  const saved=await call('rebateSave',{input:manual}),m=saved.programs.find((r:any)=>r.reference==='MANUAL');await call('rebateSave',{input:{...manual,id:m.id,enabled:false}});await call('rebateDelete',{id:m.id});assert((await call('verify')).valid,'Manual changes damaged audit chain');
  await call('studioClear');await call('studioAdd',{files:[new File([terms('3')],'customer-rebate-agreement.csv')],replaces:p.source});await call('studioPlan');await call('studioCommit',{acknowledge:true});value=await call('rebateState');assert(value.programs.length===1&&value.progress.rows[0].earned==='88500','Agreement replace did not recalculate');
  await call('sourceRemove',{id:value.programs[0].source});assert((await call('marginWaterfall')).sales.rebate==='35000'&&(await call('rebateState')).programs.length===0,'Source removal did not restore original invoice rebates');assert((await call('verify')).valid,'Source tracking damaged audit chain');
  return {currency:'CAD',northStar590:true,adjustment240:true,sourceEvidence:true,importReplaceRemove:true,repSafe:true,encryptedReload:true,manualCrud:true,audit:true};
 }finally{await service.lock();await reset(scope);}
}


async function suppliersFlow(){
 const scope={userId:'suppliers-'+crypto.randomUUID(),tenantId:'suppliers-'+crypto.randomUUID()},service=new VaultService(()=>undefined);
 await service.init(scope);await service.create(secret,'professional','Synthetic supplier owner');
 const call=async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:'suppliers',action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 try{
 await call('currencySet',{currency:'CAD'});
 const csv='line_id,receipt_ref,supplier,product_id,receipt_date,quantity,purchase_amount,entry_kind,uom\n1,PO1,N,P,2026-03-31,1,30000.00,receipt,EA\n2,PO2,N,P,2026-03-31,1,400.00,return,EA\n3,PO3,N,P,2026-03-31,0,100.00,credit_memo,EA\n';
 await call('studioAdd',{files:[new File([csv],'po-receipts.csv')]});let st=await call('studioState');assert(st.files[0].role==='purchases'&&st.files[0].loadable,'PO receipts not recognized');st=await call('studioPlan');assert(st.report.rejected==='0','Valid receipts rejected');await call('studioCommit',{acknowledge:true});
 const input={reference:'SUPPLIER-NORTH',supplier:'N',program:'Quarterly',type:'rebate',from:'2026-01-01',to:'2026-03-31',due:'2026-04-30',mode:'retroactive',eligible:'',excluded:'',requested:'',authorization:'',tiers:[{from:'0',to:'',rate:'2'}],confirmed:true};
 let p=await call('supplierClaimSave',{input});const id=p.claim.id;assert(p.currency==='CAD'&&p.live.spend==='2950000'&&p.live.earned==='59000','Supplier CAD net spend/earned differ');
 const g=await call('supplierPurchases',{grid:{totals:['amount_cents'],filters:[{col:'entry_kind',values:['receipt']}]}});assert(g.grid.matched==='1'&&g.grid.totals.amount_cents.sum==='3000000','Supplier worker grid does not filter/total');
 await call('noteSet',{kind:'product',id:'P',text:'PRIVATE-SUPPLIER-NOTE'});
 const csvFile=await call('supplierClaimExport',{id,format:'csv',fingerprint:p.fingerprint});const text=await csvFile.blob.text();assert(text.includes('CAD')&&text.includes('590.00')&&text.includes('29500.00')&&!text.includes('PRIVATE-SUPPLIER-NOTE'),'Supplier CSV lost currency/exact amount or exposed notes');
 p=await call('supplierClaimPreview',{id});assert(p.claim.status==='prepared'&&p.claim.claimed==='59000','Export did not freeze amount');const xlsx=await call('supplierClaimExport',{id,format:'xlsx',fingerprint:p.fingerprint});assert(xlsx.blob.size>1000,'XLSX export is empty');
 for(const status of ['submitted','approved'])p=await call('supplierClaimStatus',{id,status});
 // Roadmap 15.3: a part payment leaves a balance; the rest marks the claim paid; the finance export lists it.
 let bal=await call('supplierPaymentRecord',{input:{claim:id,received:'2026-05-02',amount:'200.00',reference:'REM-1',method:'transfer'}});assert(bal.paid==='20000'&&bal.outstanding==='39000','Part payment balance differs');
 // Pre-pilot audit B1/B2: the same remittance twice is refused, a retried request records nothing, and Mark paid is gone.
 {let refused=false;try{await call('supplierPaymentRecord',{input:{claim:id,received:'2026-05-02',amount:'200.00',reference:' rem-1 ',method:'transfer'}});}catch{refused=true;}assert(refused,'A repeated remittance was recorded');const rid=crypto.randomUUID();bal=await call('supplierPaymentRecord',{input:{claim:id,received:'2026-05-03',amount:'10.00',reference:'REM-RETRY',method:'transfer',id:rid}});bal=await call('supplierPaymentRecord',{input:{claim:id,received:'2026-05-03',amount:'10.00',reference:'REM-RETRY',method:'transfer',id:rid}});assert(bal.paid==='21000'&&bal.payments.length===2,'A retried request recorded twice');bal=await call('supplierPaymentVoid',{id:rid,input:{reason:'wrong_amount'}});assert(bal.paid==='20000'&&bal.outstanding==='39000'&&bal.payments.find((x:any)=>x.id===rid)?.voidReason==='wrong_amount','Void with a reason differs');let markPaid=false;try{await call('supplierClaimStatus',{id,status:'paid'});}catch{markPaid=true;}assert(markPaid,'Mark paid closed a claim without payment');}
 bal=await call('supplierPaymentRecord',{input:{claim:id,received:'2026-05-09',amount:'390.00',reference:'CM-2',method:'credit_memo'}});p=await call('supplierClaimPreview',{id});assert(bal.outstanding==='0'&&p.claim.status==='paid','Full payment did not mark the claim paid');
 assert((await call('supplierClaims')).rows.some((r:any)=>r.id===id&&r.paid==='59000'&&r.outstanding==='0'),'Claims grid lacks paid/outstanding');
 // Pilot plan item 3: the controller workbook in the real worker, with the same paid claim.
 {const book=await call('rebateControllerExport');assert(book.claims==='1'&&book.totals.expected==='59000'&&book.totals.received==='59000'&&book.totals.owed==='0'&&book.blob.size>1000,'Controller workbook differs: '+JSON.stringify(book.totals));}
 const bundle=await call('rebateFinancePackage',{locale:'en'});
 const archive=await JSZip.loadAsync(await bundle.blob.arrayBuffer());
 const manifest=JSON.parse(await archive.file('manifest.json')!.async('string'));
 assert(manifest.files.length===3 && manifest.claims===1 && manifest.totalsCents.received==='59000','Package totals differ');
 for(const file of manifest.files){
   const bytes=await archive.file(file.name)!.async('arraybuffer');
   const digest=await crypto.subtle.digest('SHA-256',bytes);
   assert(file.bytes===bytes.byteLength && file.sha256===Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join(''),'Package file changed');
 }
 const fin=await call('rebateFinanceExport',{format:'csv'}),finText=await fin.blob.text();assert(fin.rows==='1'&&finText.includes('supplier_claim')&&finText.includes('590.00')&&!finText.includes('PRIVATE-SUPPLIER-NOTE'),'Finance export differs');
 await call('rolePreview',{role:'sales_rep'});for(const action of ['supplierClaims','supplierPurchases','supplierProgress','supplierClaimPreview','supplierClaimSave','supplierClaimStatus','supplierClaimExport','supplierClaimBalance','supplierPaymentRecord','supplierPaymentVoid','supplierPaymentCheck','supplierClaimAdjust','supplierClaimReopen','supplierSettlementExceptions','supplierStatementReview','supplierStatementConfirm','rebateFinanceExport','rebateControllerExport','rebateFinancePackage']){let blocked=false;try{await call(action,{id});}catch(e){blocked=(e as {code:string}).code==='FORBIDDEN';}assert(blocked,'Rep reached a supplier command');}await call('rolePreview',{role:null});
 await service.lock();await call('unlock',{passphrase:secret});p=await call('supplierClaimPreview',{id});assert(p.claim.status==='paid'&&p.claim.claimed==='59000'&&(await call('status')).schemaVersion===String(SCHEMA_VERSION)&&(await call('supplierClaimBalance',{id})).payments.length===3,'Encrypted snapshot lost claim or payments');
 const source=(await call('sources')).find((s:any)=>s.role==='purchases');assert(source,'Purchase source kind missing');await call('studioClear');await call('studioAdd',{files:[new File([csv.replace('30000.00','31000.00')],'po-receipts.csv')],replaces:source.id});await call('studioPlan');await call('studioCommit',{acknowledge:true});p=await call('supplierClaimPreview',{id});assert(p.claim.claimed==='59000'&&p.live.earned==='61000','Replacement rewrote frozen claim or failed to update live attainment');let blocked=false;try{await call('supplierClaimExport',{id,format:'csv',fingerprint:p.fingerprint});}catch{blocked=true;}assert(blocked,'Changed evidence silently re-exported');
 await call('sourceRemove',{id:(await call('sources')).find((s:any)=>s.role==='purchases').id});assert((await call('supplierPurchases')).grid.total==='0','Purchase removal left rows');assert((await call('verify')).valid,'Supplier changes damaged audit');
 const audit=JSON.stringify((await service.engine!.conn.query('SELECT details FROM audit_log')).toArray());assert(!audit.includes('SUPPLIER-NORTH')&&!audit.includes('PRIVATE-SUPPLIER-NOTE'),'Supplier audit carries business terms');
 return {currency:'CAD',spend29500:true,earned590:true,returnsCredits:true,workerGrid:true,exactExports:true,noNotes:true,statusFlow:true,repDenied:true,encryptedV16:true,replacementFrozen:true,sourceRemoval:true,audit:true};
 }finally{await service.lock();await reset(scope);}
}


// Pilot plan item 1 (12 Dec 2026): a backup counts only once the person confirms the file is saved, and an encrypted
// backup restored into a fresh browser profile gives the same supplier claim totals. The same scope is used on both
// sides because the backup is bound to its workspace; the fresh profile has its own empty storage.
const backupScope={userId:'synthetic-backup-user',tenantId:'synthetic-backup-workspace'};
const backupCall=(service:VaultService,tag:string)=>async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:tag,action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
async function claimTotals(call:(action:string,data?:Record<string,unknown>)=>Promise<any>){
 const rows=(await call('supplierClaims')).rows.map((r:any)=>({reference:String(r.reference),status:String(r.status),claimed:String(r.amount_claimed),paid:String(r.paid),outstanding:String(r.outstanding)})).sort((a:any,b:any)=>a.reference.localeCompare(b.reference));
 const g=await call('supplierPurchases',{grid:{totals:['amount_cents']}});
 return {rows,purchases:String(g.grid.total),purchaseCents:String(g.grid.totals.amount_cents.sum),auditValid:(await call('verify')).valid===true};
}
async function backupSource(){
 const service=new VaultService(()=>undefined);await reset(backupScope).catch(()=>undefined);await service.init(backupScope);await service.create(secret,'professional','Synthetic backup owner');
 const call=backupCall(service,'backup-source');
 try{
  const csv='line_id,receipt_ref,supplier,product_id,receipt_date,quantity,purchase_amount,entry_kind,uom\n1,PO1,N,P,2026-03-31,1,325868.00,receipt,EA\n2,PO2,N,P,2026-03-31,1,400.00,return,EA\n3,PO3,S,Q,2026-03-31,2,5000.00,receipt,EA\n';
  assert((await call('status')).ownData===false,'An empty vault counts as holding data');
  await call('studioAdd',{files:[new File([csv],'po-receipts.csv')]});const st=await call('studioPlan');assert(st.report.rejected==='0','Synthetic receipts rejected');await call('studioCommit',{acknowledge:true});
  // A purchase-only workspace has no invoice lines but still gets the backup reminder.
  {const s=await call('status');assert(s.ownData===true&&String(s.lines)==='0','Purchase-only data is not counted for the backup reminder');assert((await call('backupStatus')).reminder===true,'No reminder before the first backup');}
  const claim=async(reference:string,supplier:string)=>{const input={reference,supplier,program:'Quarterly',type:'rebate',from:'2026-01-01',to:'2026-03-31',due:'2026-04-30',mode:'retroactive',eligible:'',excluded:'',requested:'',authorization:'',tiers:[{from:'0',to:'',rate:'2'}],confirmed:true};
   const p=await call('supplierClaimSave',{input});await call('supplierClaimExport',{id:p.claim.id,format:'csv',fingerprint:p.fingerprint});for(const status of ['submitted','approved'])await call('supplierClaimStatus',{id:p.claim.id,status});return p.claim.id as string;};
  const north=await claim('BACKUP-NORTH','N');await claim('BACKUP-SOUTH','S');
  await call('supplierPaymentRecord',{input:{claim:north,received:'2026-05-02',amount:'6000.00',reference:'REM-1',method:'transfer'}});
  await call('supplierPaymentRecord',{input:{claim:north,received:'2026-05-03',amount:'300.00',reference:'CM-2',method:'credit_memo'}});
  const totals=await claimTotals(call);
  assert(totals.rows.length===2&&totals.rows.some((r:any)=>r.paid==='630000'&&r.outstanding==='20936')&&totals.auditValid,'Backup source claims differ: '+JSON.stringify(totals));
  // Preparing the file alone records nothing; confirming it records the backup once.
  assert((await call('backupStatus')).last===null,'A new vault already shows a backup');
  let refused=false;try{await call('backupSaved');}catch{refused=true;}assert(refused,'A backup was recorded with nothing prepared');
  const file=await call('backupExport');assert((await call('backupStatus')).last===null,'Preparing a download recorded a backup');
  const saved=await call('backupSaved');assert(typeof saved.last==='string'&&saved.reminder===false,'Confirming the saved file did not record the backup');
  refused=false;try{await call('backupSaved');}catch{refused=true;}assert(refused,'One prepared file was recorded twice');
  const bytes=new Uint8Array(await file.blob.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {totals,backup:btoa(binary),size:bytes.length,purchaseOnlyReminder:true,preparedNotRecorded:true,confirmedRecorded:true};
 }finally{await service.lock();await reset(backupScope);}
}
async function backupRestoreFresh(backup:string){
 const service=new VaultService(()=>undefined);await service.init(backupScope);
 assert(!(await service.status()).exists,'The fresh profile already has a vault');
 const call=backupCall(service,'backup-restore');
 try{
  const bytes=Uint8Array.from(atob(backup),c=>c.charCodeAt(0));
  let refused=false;try{await service.backupRestore(new Blob([bytes]),'not-the-passphrase');}catch{refused=true;}assert(refused,'A wrong passphrase restored the backup');
  await service.backupRestore(new Blob([bytes]),secret);
  const totals=await claimTotals(call);
  await service.lock();await call('unlock',{passphrase:secret});const again=await claimTotals(call);
  assert(again.rows.some((r:any)=>r.paid==='630000'&&r.outstanding==='20936'),'Reopened balance must equal 209.36');
  assert(JSON.stringify(again)===JSON.stringify(totals),'Restored totals changed after unlock');
  // Exercise an existing populated vault and a fresh-device restore using
  // exactly the same passphrase and recovery operations as the app.
  const code = "ABCDEF1234".repeat(4), changed = secret + "-after-recovery";
  await call("passphraseChange", {current:secret, next:secret, enroll:code});
  // A downloaded backup survives removal of the original OPFS generation.
  const enrolled = new Blob([await (await call("backupExport")).blob.arrayBuffer()]);
  await service.lock();
  let badCode = false;
  try { await call("passphraseChange", {recover:true, code:"0".repeat(40), next:changed}); } catch { badCode = true; }
  assert(badCode && (await service.status()).state === "locked", "Wrong recovery code opened the vault");
  await call("passphraseChange", {recover:true, code, next:changed});
  assert(JSON.stringify(await claimTotals(call)) === JSON.stringify(totals), "Recovery changed claim balances");
  await service.lock();
  await call("unlock", {passphrase:changed});
  assert(JSON.stringify(await claimTotals(call)) === JSON.stringify(totals), "Rekey lost saved payments");
  await service.lock();
  const other = new VaultService(()=>undefined);
  await reset(backupScope); await other.init(backupScope);
  try {
    const fresh = backupCall(other,"recovery-fresh");
    await fresh("passphraseChange", {recover:true, file:enrolled, code, next:changed});
    assert(JSON.stringify(await claimTotals(fresh)) === JSON.stringify(totals), "Restoring with a code lost data");
  } finally { await other.lock(); }
  return {totals,wrongPassphraseRefused:true,survivesUnlock:true};
 }finally{await service.lock();await reset(backupScope);}
}

// 7F-2: Phase 2 converters and folder re-import in the real worker: DuckDB writes a Parquet fixture after loading the
// pinned, same-origin Parquet extension; pdf.js reads a PDF; a print report goes through the fixed-width reader.
async function convertersFlow(){
 const scope={userId:'converters-'+crypto.randomUUID(),tenantId:'converters-'+crypto.randomUUID()},service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'starter','Synthetic converter owner');
 const call=async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:'converters',action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 const fails=async(action:string,data:Record<string,unknown>,pattern:RegExp)=>{try{await call(action,data);}catch(e){assert(pattern.test(String((e as Error).message)),'Unexpected refusal: '+String((e as Error).message).slice(0,120));return;}throw new Error('Expected a refusal for '+action);};
 try{
  const e=service.engine!;await ensureParquet(e);
  await e.conn.query("COPY (SELECT * FROM (VALUES ('PQ-C1','North Supply','T1'),('PQ-C2',NULL,'T2')) t(customer_id,name,tier)) TO 'conv-customers.parquet' (FORMAT parquet)");
  const parquet=await e.db.copyFileToBuffer('conv-customers.parquet');await e.db.dropFile('conv-customers.parquet');
  const pdf=priceListPdf([['P-100','Brass valve 1/2 in','12.50','20.00'],['P-200','Steel pipe','8.00','13.25'],['P-300','Gasket kit','3.10','5.00']]);
  const sales=printReport([['1','P-100','PQ-C1','2026-01-05','2','200.00','120.00'],['2','P-200','PQ-C2','2026-01-06','10','1250.50','900.00'],['3','P-100','PQ-C1','2026-01-07','1','100.00','60.00']]);
  let st=await call('studioAdd',{files:[new File([sales],'sales.prn'),new File([pdf as BlobPart],'items.pdf'),new File([parquet as BlobPart],'customers.parquet')]});
  const by=(k:string)=>st.files.find((x:any)=>x.kind===k);
  assert(by('prn').layout.mode==='fixed'&&by('prn').layout.boundaries.join()==='8,20,33,45,55,68'&&by('prn').role==='sales_history','Fixed-width report not detected');
  assert(by('pdf').layout.mode==='pdf'&&by('pdf').role==='item_master'&&by('pdf').headers.join()==='product_id,description,current_cost,list_price','PDF table columns differ');
  assert(by('parquet').role==='customer_list'&&by('parquet').headers.join()==='customer_id,name,tier','Parquet columns differ');
  st=await call('studioUpdate',{id:by('prn').id,confirmed:true});await call('recipeSave',{id:by('prn').id,name:'Print sales'});
  await call('studioPlan');await call('studioCommit',{acknowledge:true});
  const one=async(sql:string)=>Object.fromEntries(Object.entries((await e.conn.query(sql)).toArray()[0]).map(([k,v])=>[k,v===null?null:String(v)]));
  let n=await one("SELECT (SELECT count(*) FROM sales_lines) AS \"s\",(SELECT count(*) FROM products) AS \"p\",(SELECT count(*) FROM customers) AS \"c\",(SELECT current_cost FROM products WHERE product_id='P-100') AS \"cost\",(SELECT name FROM customers WHERE customer_id='PQ-C2') AS \"blank\",(SELECT list_cents FROM sales_lines WHERE line_id=2) AS \"list\"");
  assert(n.s==='3'&&n.p==='3'&&n.c==='2'&&n.cost==='1250'&&n.blank===''&&n.list==='125050','Converted rows did not load exactly: '+JSON.stringify(n));
  // Folder re-import: the remembered handle round-trips through IndexedDB; only the recipe match that is not yet imported is added.
  const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('conv-import-'+crypto.randomUUID().slice(0,8),{create:true});
  assert((await call('folderSet',{directory:dir})).name===dir.name&&(await call('folderGet')).name===dir.name,'Import folder was not remembered');
  const feb=printReport([['4','P-300','PQ-C2','2026-02-05','3','15.00','9.30'],['5','P-100','PQ-C1','2026-02-06','1','20.00','12.50']]);
  st=await call('studioFolder',{files:[new File([sales],'sales.prn'),new File([feb],'february.prn'),new File(['x'],'notes.docx'),new File(['a,b\n1,2\n'],'other.csv')]});
  assert(st.folder.added.join()==='february.prn'&&st.folder.skipped.length===3&&st.files[0].appliedRecipe==='Print sales','Folder re-import did not keep only the recipe match: '+JSON.stringify(st.folder.added));
  await call('studioPlan');await call('studioCommit',{acknowledge:true});
  n=await one("SELECT count(*) AS \"s\" FROM sales_lines");assert(n.s==='5','Folder re-import rows did not load');
  // Roadmap 15.1: scheduled pickup reads the remembered folder itself (an OPFS folder is already granted).
  const put=async(name:string,text:string)=>{const w=await (await dir.getFileHandle(name,{create:true})).createWritable();await w.write(text);await w.close();};
  const svc=service as unknown as {folderPickupDue():Promise<{added:number;imported:boolean;review:boolean;error:boolean}|null>};
  await put('sales.prn',sales);await put('february.prn',feb);
  assert((await call('folderPickup')).every===0&&await svc.folderPickupDue()===null,'Pickup ran while switched off');
  let pk=await call('folderPickupSet',{every:15,auto:false});assert(pk.every===15,'Pickup settings were not saved');
  // Firefox has no folder permission API, so pickup never runs there (folder features are Chrome and Edge only).
  if(pk.permission!=='granted'){assert(await svc.folderPickupDue()===null,'Pickup ran without a granted folder');}else{
  let r=await svc.folderPickupDue();assert(r&&r.added===0&&!r.review&&!r.error,'Pickup re-added files already imported: '+JSON.stringify(r));
  assert(await svc.folderPickupDue()===null,'Pickup ran again before its interval');
  const pickupScope=(service as unknown as {storage:{scope:string}}).storage.scope,due=async(auto:boolean)=>{await storePickupConfig(pickupScope,{...await pickupConfig(pickupScope),auto,last:null});return svc.folderPickupDue();};
  const mar=printReport([['6','P-300','PQ-C1','2026-03-02','2','15.00','9.30']]);await put('march.prn',mar);
  r=await due(false);assert(r&&r.added===1&&r.review&&!r.imported,'Pickup did not leave the new file for review: '+JSON.stringify(r));
  st=await call('studioState');assert(st.files.length===1&&st.files[0].appliedRecipe==='Print sales','Pickup batch differs');
  assert(await due(true)===null,'Pickup touched a batch waiting in Import Studio');
  await call('studioClear');
  r=await due(true);assert(r&&r.added===1&&r.imported&&!r.review,'Pickup did not import a clean batch: '+JSON.stringify(r));
  n=await one("SELECT count(*) AS \"s\" FROM sales_lines");assert(n.s==='6','Picked-up rows did not load');
  assert((await call('studioState')).files.length===0,'The imported batch was left in Import Studio');
  }
  await call('folderPickupSet',{every:0,auto:false});
  assert((await call('folderSet',{directory:null})).directory===null,'Import folder was not forgotten');
  // Malformed and scanned files are refused with a reason; nothing is added.
  await fails('studioAdd',{files:[new File([new Uint8Array([80,65,82,49,1,2,3,80,65,82,49])],'broken.parquet')]},/Parquet file could not be read/);
  await fails('studioAdd',{files:[new File([makePdf([[]]) as BlobPart],'scan.pdf')]},/no text to read.*OCR/);
  await fails('studioAdd',{files:[new File(['%PDF-1.4 nope'],'broken.pdf')]},/could not be read/);
  assert((await call('studioState')).files.length===0,'A refused file stayed in the batch');
  return {parquetViaPinnedExtension:true,pdfTables:true,fixedWidth:true,exactLoad:true,recipe:true,folderHandle:true,folderReimport:true,folderPickup:true,malformedRefused:true,parquetBytes:btoa(String.fromCharCode(...parquet))};
 }finally{await service.lock();await reset(scope);}
}

async function reportsFlow(){
 const scope={userId:'reports-'+crypto.randomUUID(),tenantId:'reports-'+crypto.randomUUID()},service=new VaultService(()=>undefined);await service.init(scope);await service.create(secret,'professional','Synthetic reporting owner');
 const call=async(action:string,data:Record<string,unknown>={})=>dispatch(service,{id:'reports',action,data} as any,{signal:()=>new AbortController().signal,progress:()=>undefined}) as Promise<any>;
 try{await call('currencySet',{currency:'CAD'});const csv='line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount,invoice_id\n1,P,C,2026-11-01,1,100.00,10.00,20.00,0,80.00,NOV\n2,P,C,2026-10-01,1,100.00,0,0,0,70.00,OCT\n3,P,C,2026-07-01,1,100.00,0,0,0,10.00,JUL\n';const items='product_id,description,category,uom,current_cost,list_price\nP,Valve,Valves,EA,80.00,120.00\n',customers='customer_id,name,tier\nC,Synthetic,T\n';
 await call('studioAdd',{files:[new File([csv],'reports-sales.csv'),new File([items],'reports-items.csv'),new File([customers],'reports-customers.csv')]});await call('studioPlan');await call('studioCommit',{acknowledge:true});await call('guardSet',{input:{tier:'T',category:'Valves',start:'12000',target:'10000',floor:'8000'}});await call('noteSet',{kind:'product',id:'P',text:'NEVER-EXPORT-REPORT-NOTE'});
 const run=await call('pricePlan',{input:{segment:'category',value:'Valves',increase:'10'}});await call('ruleApprove',{id:run.id});await call('priceExport',{id:run.id,profile:'generic',format:'csv'});await call('leaks');const finding=(await call('roiRows',{kind:'findings'})).rows[0];assert(finding,'Real ROI findings absent');assert((await call('roiV2')).recoveredCents==='0','An export became recovery');
 await call('roiRecord',{input:{ledger:finding.id,run:run.id,amount:'1.25',reference:'PRIVATE-RECOVERY-REF',from:'2026-11-01',to:'2026-11-09',confirmed:true}});assert((await call('roiV2')).recoveredCents==='125','Recovery is not exact cents');
 let p=await call('reportCheck',{kind:'monthly',month:'2026-11'});assert(p.currency==='CAD'&&p.bridge.delta==='-4000'&&p.roi.recoveredCents==='125','Monthly pack lost currency or shared-engine numbers');
 for(const locale of ['en','es','fr']){const file=await call('reportExport',{id:p.id,locale}),text=await file.blob.text();assert(text.startsWith('%PDF-1.4')&&text.includes('CAD')&&!text.includes('NEVER-EXPORT-REPORT-NOTE'),'Localized PDF invalid or contains notes');}
 p=await call('reportCheck',{kind:'weekly'});assert(p.health&&p.health.thresholdBp==='500','Weekly digest omitted existing health checks');await call('reportExport',{id:p.id,locale:'fr'});
 let quote=await call('quoteCreate',{customerId:'C'});quote=await call('quoteLines',{id:quote.id,lines:[{productId:'P',quantity:'1',unitCents:'11000'}]});await call('quoteSubmit',{id:quote.id,reason:null});
 await call('rolePreview',{role:'sales_rep'});let sc=await call('scorecard',{from:'2026-11-01',to:'2026-12-31'});assert(sc.view==='team'&&sc.total.protectedPoints==='2'&&!/cost|margin|8000/.test(JSON.stringify(sc)),'Scorecard leaks or points differ');await call('scorecardOptIn',{optIn:true});sc=await call('scorecard',{view:'mine',from:'2026-11-01',to:'2026-12-31'});assert(sc.optIn&&sc.total.protectedPoints==='2','Self opt-in failed');for(const action of ['reportState','reportCheck','reportExport','roiV2','roiRows','roiRecord','roiVoid']){let denied=false;try{await call(action,{});}catch(e){denied=(e as any).code==='FORBIDDEN';}assert(denied,'Rep received reporting money');}await call('rolePreview',{role:null});
 const r=(await call('roiRows',{kind:'recoveries'})).rows[0];await call('roiVoid',{id:r.id});assert((await call('roiV2')).recoveredCents==='0','Void lost exact reconciliation');await service.lock();await call('unlock',{passphrase:secret});const state=await call('reportState');assert(state.checks.length===2&&state.ready===null,'Last-check persistence or cache clearing failed');assert((await call('scorecard')).optIn,'Consent did not survive encrypted reload');assert((await call('verify')).valid,'Report/recovery/consent writes damaged audit');const audit=JSON.stringify((await service.engine!.conn.query('SELECT details FROM audit_log')).toArray());assert(!audit.includes('PRIVATE-RECOVERY-REF')&&!audit.includes('NEVER-EXPORT-REPORT-NOTE'),'Reporting audit contains private text');
 return {schema:'17',currency:'CAD',monthlySharedMath:true,weeklyHealth:true,localizedPdfs:true,noNotes:true,exactRecoveryVoid:true,noExportAsRecovery:true,teamDefault:true,selfOptIn:true,repSafe:true,encryptedReload:true,audit:true};
 }finally{await service.lock();await reset(scope);}
}

// PR 4.3: the person's cloud copy, with the real vault, its real files and real encryption; only the server is a stand-in, one that can stall.
async function cloudFlow() {
  const scope = { userId: "cloud-" + crypto.randomUUID(), tenantId: "cloud-" + crypto.randomUUID() }, share = crypto.getRandomValues(new Uint8Array(32)), pieces = new Map<string, Uint8Array<ArrayBuffer>>();
  const copies: Array<{ version: string; sequence: number; chunks: number; bytes: number; manifestHash: string; deviceId: string; savedAt: string }> = [], open = new Map<string, number>(), size = new Map<string, number>(), calls: string[] = [];
  let offline = false, allowed = true, slowHead: Promise<void> | null = null, gone = 0, old = new Set<string>(), dropped: Array<{ version: string; chunks: number }> = [], cutAt: number | null = null, stall: Promise<void> | null = null, release = () => {}, reached = () => {}; let atLast = false; const hold = (last = false) => { atLast = last; stall = new Promise(r => { release = () => { stall = null; r(); }; }); return new Promise<void>(r => { reached = r; }); };
  const transport = (signal: AbortSignal): SyncTransport => { const cut = new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new SyncError("NETWORK")))); cut.catch(() => undefined); const say = (n: string) => { calls.push(n); if (offline || signal.aborted) throw new SyncError("NETWORK"); };
    return { async head() { say("head"); if (slowHead) await slowHead; return { ready: allowed, sequence: copies[0]?.sequence ?? gone, copies: copies.filter(c => !old.has(c.version)).slice(0, 3), replaced: dropped }; }, async share(v) { say("share"); if (old.has(v)) throw new SyncError("ACCESS"); return share; }, async begin(_, chunks, bytes) { say("begin"); const v = crypto.randomUUID(); open.set(v, chunks); size.set(v, bytes); return v; },
      async advance(version, expected, manifestHash) { calls.push("advance"); if ((copies[0]?.sequence ?? gone) !== expected) throw new SyncError("CONFLICT"); copies.unshift({ version, sequence: expected + 1, chunks: open.get(version)!, bytes: size.get(version)!, manifestHash, deviceId: "test-only", savedAt: "" }); return expected + 1; }, async tidy() { say("tidy"); dropped = []; return 0; }, async drop(all) { say("drop"); if (!all) { const go = copies.slice(1).filter(c => !old.has(c.version)); for (const c of go) old.add(c.version); dropped = go.map(c => ({ version: c.version, chunks: c.chunks })); return go.length; } gone = copies[0]?.sequence ?? gone; dropped = [...open].map(([version, chunks]) => ({ version, chunks })); /* unfinished uploads too, as the real one does */ copies.length = 0; return dropped.length; },
      async put(path, b) { say("put"); if (stall && (!atLast || path.endsWith("/" + ([...open.values()].at(-1)! - 1)))) { reached(); await Promise.race([stall, cut]); } if (pieces.has(path)) throw new SyncError("EXISTS"); pieces.set(path, b); }, async get(path) { say("get"); if (cutAt !== null && Number(path.slice(path.lastIndexOf("/") + 1)) >= cutAt) throw new SyncError("NETWORK"); return pieces.get(path)!; }, async remove(paths) { say("remove"); for (const p of paths) pieces.delete(p); } }; };
  class CloudService extends VaultService { made = 0; protected override cloudTransport(signal: AbortSignal) { this.made++; return transport(signal); } }
  const make = async () => { const s = new CloudService(() => undefined); await s.init(scope); return s; }; let service = await make();
  const call = (action: string, data: Record<string, unknown> = {}) => dispatch(service, { id: "cloud", action, data } as never, { signal: () => new AbortController().signal, progress: () => undefined }) as Promise<any>;
  let step = "start"; const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error(what + " did not happen"); }, idle = () => until(() => !service.cloud()!.busy(), "The end of an upload");
  /** The newest copy, put together again as another computer will, and opened with this passphrase. */
  const opens = async (passphrase: string) => { const c = copies[0], key = await copyKey(share, c.version, service.storage.scope), parts: Uint8Array<ArrayBuffer>[] = []; for (let n = 0; n < c.chunks; n++) { const p = await openPiece(key, { version: c.version, count: c.chunks }, n, pieces.get(`${scope.tenantId}/${scope.userId}/${c.version}/${n}`)!); assert(p, "A piece did not open"); parts.push(p!); } return decrypt(new Blob(parts), passphrase, service.storage.scope).then(v => v.sequence, () => null); };
  try {
    await service.create(secret, "professional", "Synthetic cloud owner"); await call("idleSet", { minutes: 30 }); await call("lock"); await call("unlock", { passphrase: secret }); await new Promise(r => setTimeout(r, 300));
    assert(service.made === 0 && !service.cloud()!.waiting(), "Something was asked although no cloud copy is kept");
    await service.cloud()!.turn(true, (await service.status()).generation); await until(() => copies.length === 1, "The first upload"); await idle();
    assert(copies[0].chunks > 1 && await opens(secret) === (await service.status()).generation && await opens("another-synthetic-passphrase") === null, "The first copy is not this vault");
    step = "working during an upload";
    // A piece hangs. The person goes on working: several changes, each saved, while the vault that is being sent stays on disk.
    let stuck = hold(); await call("idleSet", { minutes: 10 }); const first = (await service.status()).generation; service.cloud()!.soon(true); await stuck; const held = service.storage.sending!, began = performance.now();
    for (const minutes of [5, 30, 10]) await call("idleSet", { minutes }); const during = performance.now() - began; assert(service.cloud()!.busy() && !(await service.status()).dirty && (await service.storage.file(held)).size > 0, "Saving waited for the upload, or took its file away");
    release(); await until(() => copies.length === 2, "The stalled upload"); await idle(); assert(await opens(secret) === first, "Another vault than the one that was picked went up"); assert(service.storage.sending === null && service.cloud()!.waiting() !== null, "The later changes are not waiting for their turn");
    step = "locking";
    // Locking comes back at once, and the upload goes on without the vault being open.
    stuck = hold(); const last = (await service.status()).generation, from = performance.now(); await call("lock"); const locked = performance.now() - from; await stuck; assert(!service.engine, "The vault is still open"); assert(locked < 5000, "Locking waited for the upload"); release(); await until(() => copies.length === 3, "The upload after the lock"); await idle(); assert(await opens(secret) === last, "The last change is not in the copy");
    step = "restart";
    // A restart: the same computer knows what it sent, and asks for nothing.
    const asked = calls.length; service = await make(); await call("unlock", { passphrase: secret }); await new Promise(r => setTimeout(r, 300)); assert(calls.length === asked && service.cloud()!.waiting() === null, "A restart sent again");
    step = "new passphrase";
    // A new passphrase in the middle of an upload: what was sealed with the old one never becomes the newest copy.
    const fresh = "a-new-synthetic-passphrase"; stuck = hold(); await call("idleSet", { minutes: 60 }); service.cloud()!.soon(true); await stuck; await call("passphraseChange", { current: secret, next: fresh }); assert(!service.cloud()!.busy() && copies.length === 3, "The old vault went up"); release(); service.cloud()!.soon(true); await until(() => copies.length === 4, "The upload under the new passphrase"); await idle();
    assert(await opens(fresh) !== null && await opens(secret) === null, "The newest copy opens with the old passphrase");
    step = "another tab";
    // Another tab: this one is locked and still sends, the other one opens the vault and changes the passphrase.
    const third = "a-third-synthetic-passphrase"; stuck = hold(true); await call("idleSet", { minutes: 30 }); await call("lock"); await stuck; const otherTab = service; service = await make(); await call("unlock", { passphrase: fresh }); const changing = call("passphraseChange", { current: fresh, next: third }); await changing;
    release(); await until(() => !otherTab.cloud()!.busy(), "The other tab's upload ending"); assert(copies.length === 4, "The other tab sent the vault under the old passphrase"); service.cloud()!.soon(true); await until(() => copies.length === 5, "The upload after the other tab"); await idle(); assert(await opens(third) !== null && await opens(fresh) === null, "The newest copy opens with the old passphrase");
    step = "full disk, only vault";
    // The disk is full and stays full while the newest saved vault is being sent. That file is all the person has: it stays, and still opens.
    stuck = hold(); await call("idleSet", { minutes: 5 }); service.cloud()!.soon(true); await stuck; const real = service.storage.publish.bind(service.storage), only = (await service.storage.readHead())!.current; assert(service.storage.sending === only, "The upload holds another file");
    service.storage.publish = async () => { throw new DOMException("full", "QuotaExceededError"); }; await call("idleSet", { minutes: 10 }).then(() => { throw new Error("A save without room succeeded"); }, e => { if (e.code !== "SAVE") throw e; });
    assert(await decrypt(await service.storage.file(only), third, service.storage.scope).then(() => true, () => false), "The only saved vault was deleted"); service.storage.publish = real; await call("save"); release(); await until(() => copies.length === 6, "The upload after the failed save"); await idle();
    step = "full disk, older snapshot";
    // No room for a save while an older snapshot is kept for the upload: the save wins.
    stuck = hold(); await call("idleSet", { minutes: 5 }); service.cloud()!.soon(true); await stuck; for (const minutes of [10, 60, 10]) await call("idleSet", { minutes }); const publish = service.storage.publish.bind(service.storage); let refused = 0; service.storage.publish = async (...x) => { if (!refused++) throw new DOMException("full", "QuotaExceededError"); return publish(...x); };
    await call("idleSet", { minutes: 30 }); assert(refused === 2 && !(await service.status()).dirty && !service.cloud()!.busy() && copies.length === 6, "The save lost to the upload"); release(); service.cloud()!.soon(true); await until(() => copies.length === 7, "The upload after a full disk"); await idle(); assert(await opens(third) === (await service.status()).generation, "Not the newest vault");
    step = "retry save"; const full = service.storage.publish; const fail = async () => { service.storage.publish = async () => { throw new DOMException("no", "NotAllowedError"); }; await call("idleSet", { minutes: 5 }).then(() => { throw new Error("A refused save succeeded"); }, e => { if (e.code !== "SAVE") throw e; }); service.storage.publish = full; };
    // A change whose save failed is the person's change too, whether they press Retry Save or lock.
    assert(service.cloud()!.waiting() === null, "Something was still waiting"); await fail(); await call("save"); assert(service.cloud()!.waiting() !== null, "A change saved with Retry Save is not waiting to be sent"); service.cloud()!.soon(true); await until(() => copies.length === 8, "The upload after Retry Save"); await idle();
    await call("idleSet", { minutes: 30 }); service.cloud()!.soon(true); await until(() => copies.length === 9, "The upload before the lock"); await idle(); await fail(); await call("lock"); await until(() => copies.length === 10, "The upload of a change saved by the lock"); await idle(); assert(await opens(third) !== null, "That copy does not open");
    step = "damaged vault"; await call("unlock", { passphrase: third });
    // The newest saved vault is damaged and has a change that was not sent: the vault opens from the one before it. The damaged one never goes up, and the next change does.
    await call("idleSet", { minutes: 10 }); await service.cloud()!.end(); const bad = (await service.storage.readHead())!.current; await service.lock(); await service.cloud()!.end(); const w = await (await service.storage.directory.getFileHandle(bad)).createWritable({ keepExistingData: true }); await w.write({ type: "write", position: 200000, data: new Uint8Array(64) }); await w.close();
    await call("unlock", { passphrase: third }); assert((await service.status()).recovered, "The damaged vault opened"); await new Promise(r => setTimeout(r, 300)); const unasked = service.cloud()!.waiting() === null; service.cloud()!.soon(true); await new Promise(r => setTimeout(r, 300)); await idle(); assert(unasked && copies.length === 10, "The damaged vault was sent");
    await call("idleSet", { minutes: 60 }); assert(service.cloud()!.waiting() !== null, "The change after a recovery is not waiting"); service.cloud()!.soon(true); await until(() => copies.length === 11, "The upload after a recovery"); await idle(); assert(await opens(third) === (await service.status()).generation, "Not the recovered vault");
    step = "starting again";
    // Starting again on this computer forgets what it knew, so it can never send over the copy that is there.
    await call("lock"); await call("vaultReset"); assert((await service.status()).exists === false, "The vault is still here"); await service.create(fresh, "professional", "Synthetic cloud owner"); await service.cloud()!.turn(true, (await service.status()).generation); await until(() => service.cloud()!.last?.state === "behind", "Seeing the newer copy"); await idle(); assert(copies.length === 11, "An empty vault replaced the cloud copy");
    // PR 4.4: a computer without a vault. "vaultReset" makes one of this profile: nothing of the vault is left on it.
    step = "new computer: nothing to open";
    const newest = async () => (await opens(third))!, gets = () => calls.filter(c => c === "get").length, counts = async () => { const s = await service.status(); return [s.lines, s.products, s.customers, s.auditEntries].join(" "); };
    await call("lock"); await idle(); await call("vaultReset"); const refusedOpen = await call("cloudOpen", { passphrase: third }).then(() => "opened", e => e.code); assert(refusedOpen === "BACKUP", "A copy opened that was never fetched");
    step = "new computer: broken download"; const look = await call("cloudLook"); assert(look.state === "copy" && look.bytes === size.get(copies[0].version)! - copies[0].chunks * 28, "The copy was not offered");
    cutAt = copies[0].chunks - 1; const broken = service; await call("cloudFetch").then(r => assert(r.state === "later", "A broken download did not say so")); cutAt = null; const before = gets(); assert(!(await service.status()).exists, "Half a download counts as a vault");
    // The app was closed: another worker, the same disk.
    service = await make(); await call("cloudFetch").then(r => assert(r.state === "ready", "The download did not go on")); assert(gets() - before <= Math.max(4, 1) && gets() - before < copies[0].chunks + 1, "It began again"); void broken;
    step = "new computer: wrong passphrase"; const got = gets(); const wrong = await call("cloudOpen", { passphrase: "not-the-right-passphrase" }).then(() => "opened", e => e.code ?? String(e)); assert(wrong === "UNLOCK_FAILED" && !(await service.status()).exists, "A wrong passphrase opened the copy, or left something: " + wrong + ", vault here: " + (await service.status()).exists);
    step = "new computer: opening"; const sentBefore = copies.length, inCopy = await newest(); await call("cloudOpen", { passphrase: third }); assert(gets() === got, "The copy was fetched twice"); const opened = await service.status(); assert(opened.state === "unlocked" && opened.exists && BigInt(opened.generation) > BigInt(inCopy), "The vault is not open and saved here"); const here = await counts();
    const files: string[] = []; for await (const [n] of service.storage.directory.entries()) files.push(n); assert(!files.includes("cloud-download.part"), "The download was left on disk");
    // Opening is no change of the person's: nothing goes up, so the other computer does not fall behind. The next change does go up, after that copy.
    await new Promise(r => setTimeout(r, 300)); service.cloud()!.soon(true); await idle(); assert(copies.length === sentBefore && service.cloud()!.waiting() === null, "Opening the copy sent another one");
    await call("idleSet", { minutes: 5 }); service.cloud()!.soon(true); await until(() => copies.length === sentBefore + 1, "The first change on the new computer"); await idle(); assert(await opens(third) !== null, "That copy does not open");
    step = "new computer: other vault there"; assert((await call("cloudLook")).state === "none" && (await call("cloudFetch")).state === "none", "A computer with a vault was offered the copy");
    step = "new computer: recovery code"; const words = "A1B2C3D4E5F60718293A4B5C6D7E8F9012345678", fourth = "a-fourth-synthetic-passphrase"; await call("passphraseChange", { current: third, next: third, enroll: words }); service.cloud()!.soon(true); await until(() => copies.length === sentBefore + 2, "The copy with the recovery code"); await idle(); const mine = await counts();
    await call("lock"); await idle(); await call("vaultReset"); service = await make(); await call("cloudFetch").then(r => assert(r.state === "ready", "Not fetched")); const badCode = await call("cloudOpen", { code: "0".repeat(40), next: fourth }).then(() => "opened", e => e.code); assert(badCode === "UNLOCK_FAILED", "A wrong recovery code opened the copy");
    await call("cloudOpen", { code: words, next: fourth }); const lines = (x: string) => x.split(" ").slice(0, 3).join(" "); assert(lines(await counts()) === lines(mine) && lines(here) === lines(mine), "Other counts than on the first computer"); await until(() => copies.length === sentBefore + 3, "The copy under the new passphrase"); await idle(); assert(await opens(fourth) !== null && await opens(third) === null, "The newest copy still opens with the forgotten passphrase");
    // PR 4.5: two computers of one person. This profile has one folder for the vault, so the other computer's files wait on a shelf.
    step = "one writer: the second computer"; const shelf = new Map<string, Map<string, ArrayBuffer>>(); let desk = "first";
    const sit = async (at: string) => {
      await call("lock").catch(() => undefined); await idle(); await service.cloud()!.end(); const d = service.storage.directory, mine = new Map<string, ArrayBuffer>();
      for await (const [n, h] of d.entries()) if (h.kind === "file") mine.set(n, await (await (h as FileSystemFileHandle).getFile()).arrayBuffer()); for (const n of mine.keys()) await d.removeEntry(n); shelf.set(desk, mine);
      for (const [n, b] of shelf.get(at) ?? []) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(b); await w.close(); } desk = at; service = await make();
    };
    const minutes = async () => (await service.status()).idleMinutes, code = (p: Promise<unknown>) => p.then(() => "done", e => e.code ?? String(e)), edit = (m: number) => code(call("idleSet", { minutes: m })), push = async (n: number) => { service.cloud()!.soon(true); await until(() => copies.length === n, "Copy " + n); await idle(); };
    const newer = async (act?: string) => { let r = await call("cloudNewer", { act }); for (let i = 0; act === "check" && r.checking && i < 400; i++) { await new Promise(x => setTimeout(x, 25)); r = await call("cloudNewer"); } return r; }, arrived = async (state: string) => { for (let i = 0; i < 400; i++) { const r = await newer(); if (r.state !== "fetching") { assert(r.state === state, "The newer copy is " + r.state + ", not " + state); return r; } await new Promise(r => setTimeout(r, 25)); } throw new Error("It never arrived"); };
    await edit(30); let n = copies.length + 1; await push(n); await sit("second"); await call("cloudFetch"); await call("cloudOpen", { passphrase: fourth }); assert(await newer("check").then((r: any) => r.state) === "none", "Just opened and behind"); assert(await edit(5) === "done", "The second computer may not change anything"); await push(++n);
    step = "one writer: behind"; await sit("first"); let answer = () => {}; slowHead = new Promise(r => { answer = r; }); const hung = performance.now(); await call("cloudNewer", { act: "check" }); await call("unlock", { passphrase: fourth }); assert(performance.now() - hung < 15000 && (await call("cloudNewer")).checking, "A slow line holds up Unlock"); await call("lock"); slowHead = null; answer(); assert((await newer("check")).state === "newer", "The locked screen does not know"); offline = true; await call("unlock", { passphrase: fourth }); assert((await newer("check")).state === "newer" && await edit(10) === "BEHIND" && await minutes() === 30, "It took a change although it is behind"); offline = false;
    assert(await code(call("cloudTake", { unsent: null })) === "BACKUP" && await code(call("cloudKeep")) === "BACKUP", "Something took its place that was never fetched");
    step = "one writer: a download while working"; cutAt = copies[0].chunks - 1; await newer("start"); await arrived("later"); cutAt = null; const had = gets(), chunks = copies[0].chunks; await call("lock"); await call("unlock", { passphrase: fourth }); assert(await code(call("leaks", { window: 90 })) !== "BEHIND", "Reading is refused"); await newer("start"); const ready = await arrived("ready"); assert(chunks > 1 && gets() - had < chunks, `A lock threw away what had arrived: ${gets() - had} of ${chunks} fetched again`); assert(!ready.passphrase && ready.unsent === null, "It asks for what it does not need");
    const told = n; await newer("start"); await newer("stop"); await newer("start"); await arrived("ready"); assert(await code(call("cloudFile")) === "FORBIDDEN", "A file without the backup right"); await call("cloudTake", { unsent: null }); assert(await minutes() === 5 && (await service.status()).state === "unlocked" && (await newer("check")).state === "none", "Not the other computer's vault"); await new Promise(r => setTimeout(r, 300)); service.cloud()!.soon(true); await idle(); assert(copies.length === told, "Taking the newer copy sent another one");
    const left: string[] = []; for await (const [x] of service.storage.directory.entries()) left.push(x); assert(!left.includes("cloud-download.part"), "The download was left on disk"); assert(await edit(10) === "done", "It is still refused"); await push(++n);
    step = "one writer: both changed"; await sit("second"); offline = true; await call("unlock", { passphrase: fourth }); assert(await edit(60) === "done", "Offline and not known to be behind, work goes on"); offline = false; let both = await newer("check"); assert(both.state === "newer" && both.unsent, "The change that was not sent is not named"); await newer("start"); both = await arrived("ready");
    assert(await code(call("cloudTake", { unsent: null })) === "BACKUP" && await minutes() === 60, "The change was thrown away without a word"); const file = await call("cloudFile"); assert((await decrypt(file.blob, fourth, service.storage.scope)).sequence === file.generation, "The file does not hold this vault"); await call("cloudTake", { unsent: both.unsent }); assert(await minutes() === 10 && copies.length === n, "Not the first computer's vault");
    step = "one writer: a new passphrase"; const fifth = "a-fifth-synthetic-passphrase"; await call("passphraseChange", { current: fourth, next: fifth }); await push(++n); await idle();
    assert(copies.length > 1 && !old.has(copies[0].version), "The new copy was dropped"); const visible = (await transport(new AbortController().signal).head()).copies.length; assert(visible === 1, `${visible - 1} copies that open with the earlier passphrase are left`); assert(old.size > 0 && ![...pieces.keys()].some(k => [...old].some(v => k.includes(v))), "Their pieces are left"); await sit("first"); await call("unlock", { passphrase: fourth }); await newer("check"); await newer("start"); assert((await arrived("ready")).passphrase, "It does not say that the passphrase is another one");
    assert(await code(call("passphraseChange", { current: fourth, next: "never-a-passphrase-here" })) === "BEHIND", "A passphrase that the newer copy would undo");
    assert(await code(call("cloudTake", { unsent: null })) === "PASSPHRASE" && await code(call("cloudTake", { unsent: null, passphrase: fourth })) === "BACKUP" && (await service.status()).state === "unlocked" && await edit(30) === "BEHIND", "A wrong passphrase cost the vault, or was no longer behind"); await call("cloudTake", { unsent: null, passphrase: fifth }); await call("lock"); await call("unlock", { passphrase: fifth }); assert((await newer("check")).state === "none", "Behind after a restart"); assert(await edit(30) === "done", "Refused after a restart"); await push(++n);
    step = "one writer: a damaged copy"; await sit("second"); await call("unlock", { passphrase: fifth }); const spoilt = `${scope.tenantId}/${scope.userId}/${copies[0].version}/0`, good = pieces.get(spoilt)!; pieces.set(spoilt, good.map((b, i) => i === 40 ? b ^ 1 : b)); assert((await newer("check")).state === "newer", "Not behind"); await newer("start"); await arrived("damaged"); assert(await edit(5) === "BEHIND", "A damaged copy lifts the rule by itself"); const own = await minutes();
    // The other computer saves a good copy just then: this one's vault must not go over it.
    const worse = copies[0]; copies.unshift({ ...worse, version: crypto.randomUUID(), sequence: worse.sequence + 1 }); assert(await code(call("cloudKeep")) === "BEHIND" && (await newer()).state === "newer", "It went over a copy nobody tried to open"); copies.shift();
    { const { recordFile } = await import("../../lib/vault-sync/record"); await recordFile(service.storage.directory, service.storage.scope).update(r => ({ ...r, behind: null })); } assert((await newer("check")).state === "newer", "Not behind"); await newer("start"); await arrived("damaged");
    await call("cloudKeep"); await until(() => copies.length === n + 1, "This computer's vault as the newest"); n++; await idle(); assert(await minutes() === own && await opens(fifth) === (await service.status()).generation && await edit(5) === "done", "It cannot go on"); await push(++n);
    step = "one writer: switched off"; await sit("first"); await call("unlock", { passphrase: fifth }); await newer("check"); assert(await edit(10) === "BEHIND", "Not behind"); allowed = false; assert((await newer("check")).state === "none" && await edit(10) === "done", "Switched off, it stays read-only"); allowed = true;
    // PR 4.6: the person's switch. Off keeps the copy; delete takes it away for good, until they ask for a new one here.
    step = "the switch: off"; await sit("first"); await call("unlock", { passphrase: fifth }); const off = (on: boolean) => service.cloudSet(on, new AbortController().signal), del = () => service.cloudDelete(new AbortController().signal); await newer("check"); if ((await newer()).state !== "none") { await newer("start"); await arrived("ready"); const u = await newer(); await call("cloudTake", { unsent: u.unsent }); } n = copies.length;
    await off(false); assert(await edit(60) === "done", "Off, and it refuses changes"); service.cloud()!.soon(true); await new Promise(r => setTimeout(r, 300)); await idle(); assert(copies.length === n, "Off, and it sends"); assert((await newer("check")).state === "none", "Off, and it is behind");
    await off(true); await until(() => copies.length === 0 || copies.length === n + 1, "Turning on sends the vault"); await idle(); n = copies.length; assert(await opens(fifth) !== null, "Not this vault");
    step = "the switch: delete"; const kept = pieces.size; offline = true; assert(await code(del()) === "CLOUD" && copies.length === n, "It says it is deleted although it is not"); offline = false; await off(true); await idle(); n = copies.length;
    await del(); assert(copies.length === 0 && dropped.length === 0 && pieces.size < kept && ![...pieces.keys()].some(k => k.startsWith(scope.tenantId)), "Something of the copy is left"); await edit(5); service.cloud()!.soon(true); await new Promise(r => setTimeout(r, 300)); await idle(); assert(copies.length === 0, "A new copy came by itself");
    await sit("second"); await call("unlock", { passphrase: fifth }); assert((await newer("check")).state === "none" && await edit(30) === "done", "The other computer cannot go on"); service.cloud()!.soon(true); await until(() => service.cloud()!.last?.state === "deleted", "The other computer finding no copy"); await idle(); assert(copies.length === 0, "The other computer brought the copy back");
    step = "the switch: a new one"; await off(true); await until(() => copies.length === 1, "A new copy after a delete"); await idle(); assert(copies[0].sequence === gone + 1 && await opens(fifth) !== null, "Not a new copy"); await sit("first"); await call("unlock", { passphrase: fifth }); await off(true); const own2 = await newer(); assert(own2.state === "newer" && own2.unsent, "It would throw this computer's vault away without a word"); assert(copies.length === 1, "It went over the other computer's copy");
    // PR 4.7: signing out can take the vault along. It may only go by itself when the copy holds exactly this vault and the person can open it.
    step = "leaving: what is free"; allowed = true; const check = async () => (await call("leaveCheck")).state as string, remove = (lose = false) => call("leaveRemove", { lose }), stands = async () => (await service.status()).exists; await sit("second"); await call("unlock", { passphrase: fifth }); if ((await newer("check")).state !== "none") { await newer("start"); await arrived("ready"); const x = await newer(); await call("cloudTake", { unsent: x.unsent }); }
    await off(true); await until(() => service.cloud()!.last?.state === "sent", "A copy to leave"); await idle(); assert(await check() === "safe", "Everything is in the copy: " + await check()); await edit(5); assert(await check() === "unsent", "A change that is in no copy");
    await off(false); assert(await check() === "noCopy", "With the switch off nobody notes what is missing"); await off(true); await until(() => service.cloud()!.last?.state === "sent", "The copy again"); await idle(); allowed = false; assert(await check() === "noCopy", "A copy nobody can open"); allowed = true; offline = true; assert(await check() === "unknown", "Nobody can say"); offline = false;
    step = "leaving: nothing is lost"; await edit(10); offline = true; let left2 = await remove(); assert(!left2.removed && await stands(), "Removed although nothing could be sent"); offline = false; assert((await service.status()).state === "unlocked" && left2.state === "unknown", "It locked the vault, so trying again cannot send: " + JSON.stringify(left2)); await call("lock"); await idle(); assert(await check() !== "none", "It is gone"); left2 = await remove(); assert(!left2.removed && left2.state === "locked" && await stands(), "A locked vault cannot say what waits for the team");
    // Another tab saves between the answer and the removal: the vault stays.
    await call("unlock", { passphrase: fifth }); const realHead = service.storage.readHead.bind(service.storage); let looks = 0; service.storage.readHead = async (name?: string) => { const h = await realHead(name ?? "head.json"); return ++looks > 2 && h && !name ? { ...h, current: "snapshot-of-another-tab" } as typeof h : h; }; left2 = await remove(); service.storage.readHead = realHead; assert(!left2.removed && await stands(), "It removed what another tab had just saved");
    assert(await code(call("leaveRemove", { lose: "yes" as unknown as boolean })).then(() => stands()), "Malformed input removed the vault"); await call("unlock", { passphrase: fifth }); await edit(30); n = copies.length; left2 = await remove(); assert(left2.removed && left2.state === "safe" && !await stands() && copies.length === n + 1, "It did not go, or not with its last change: " + JSON.stringify(left2));
    const rest: string[] = []; for await (const [x] of service.storage.directory.entries()) rest.push(x); assert(rest.length === 0, "Left on the disk: " + rest.join(", ")); await call("cloudFetch"); await call("cloudOpen", { passphrase: fifth }); assert(await minutes() === 30, "The copy misses the last change");
    // The other computer went on with its own vault: the newest copy is not this vault's, whatever its number says.
    step = "leaving: another computer's copy"; const top = copies[0]; copies.unshift({ ...top, version: crypto.randomUUID(), sequence: top.sequence + 1 }); assert(await check() === "behind", "A copy of the other computer counted as this vault"); left2 = await remove(); assert(!left2.removed && left2.state === "behind" && await stands(), "Removed on the strength of another vault's copy");
    // Also once this computer knows that it is behind: refused, and with the name typed it goes.
    assert((await newer("check")).state !== "none", "Not noted"); left2 = await remove(); assert(!left2.removed && left2.state === "behind", "Known to be behind: " + JSON.stringify(left2)); left2 = await remove(true); assert(left2.removed && !await stands(), "Behind, it cannot be removed on purpose"); copies.shift();
    return { pieces: copies[0].chunks, newComputerOpens: true, leavesOnlyWhatIsSaved: true, oneWriter: true, earlierPassphraseGone: true, offKeepsTheCopy: true, deletedStaysDeleted: true, startsAgainWhenAsked: true, unsentKept: true, newPassphraseAsked: true, damagedHasAWayOut: true, offLifts: true, downloadResumes: true, openingSendsNothing: true, recoveryCodeOpens: true, savesDuringUploadMs: Math.round(during), lockMs: Math.round(locked), offIsSilent: true, resumes: true, oldPassphraseNeverNewest: true, saveBeatsUpload: true, onlyVaultKept: true, retrySaveCounts: true, damagedNeverSent: true, otherTabStops: true, neverOverUnknown: true };
  } catch (e) { throw new Error(step + ": " + (e instanceof Error ? e.message : String(e))); } finally { release(); await service.cloud()?.end(); await service.lock().catch(() => undefined); await reset(scope).catch(() => undefined); }
}

self.onmessage = async event => {
  try {
    const { action } = event.data;
    if (action === "assetRejection") {
      let opened = false;
      try { const engine = await openMemory(); opened = true; await closeMemory(engine); }
      catch { /* Both native Fetch SRI and our byte check must fail closed. */ }
      assert(!opened, "Tampered engine asset was executed");
      self.postMessage({ result: { tamperedAssetRejected: true } }); return;
    }
    const result = action === "pilotShape" ? await pilotShape(event.data.shape) : action === "scaleLifecycle" ? await scaleLifecycle(!!event.data.mixed,event.data.single) : action === "backupSource" ? await backupSource() : action === "cloud" ? await cloudFlow() : action === "backupRestoreFresh" ? await backupRestoreFresh(event.data.backup) : action === "converters" ? await convertersFlow() : action === "reports" ? await reportsFlow() : action === "suppliers" ? await suppliersFlow() : action === "rebates" ? await rebatesFlow() : action === "monitor" ? await monitorFlow() : action === "currency" ? await currencyFlow() : action === "pricingTools" ? await pricingToolsFlow() : action === "pricingOps" ? await pricingOpsFlow() : action === "phase5aBenchmark" ? await phase5aBenchmark() : action === "phase5a" ? await phase5a() : action === "pricing" ? await pricingFlow() : action === "legacyStorage" ? await legacyStorage() : action === "pricingBenchmark" ? await pricingBenchmark() : action === "fixture" ? await fixture() : action === "v1" ? await testFixture(event.data.bytes) : action === "seed" ? await seed(event.data.rows) : action === "firstChange" ? await firstChange(event.data.rows) : action === "integrity" ? await integrity() : action === "studio" ? await studio() : action === "mapper" ? await mapper() : action === "playground" ? await playground() : action === "margin" ? await margin() : action === "marginBenchmark" ? await marginBenchmark(event.data.rows) : action === "phase14Benchmark" ? await phase14Benchmark(event.data.rows) : action === "studioBenchmark" ? await studioBenchmark(event.data.rows) : action === "warmup" ? await warmup() : action === "cipherOnly" ? await cipherOnly() : await storageStatus();
    self.postMessage({ result });
  } catch (e) { self.postMessage({ error: e instanceof Error ? e.message : "test worker failed" }); }
};
