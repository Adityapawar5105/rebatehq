import test from "node:test";
import assert from "node:assert/strict";
import { supportStatus, supportFile } from "../lib/ops-status";

test("Support download keeps only status codes, revision and timing, even offline", async () => {
  const raw = {build:"example@example.test", backup:{error:"sensitive detail", reminder:true, rows:[123]},online:false,
    syncWarning:true,sharing:true,writable:false,elapsed:2.7,session:"private"};
  assert.deepEqual(JSON.parse(await supportFile(raw).text()),{schema:2,build:"unknown",backup:"failed",network:"offline",
    sync:"review",licence:"read_only",updates:{mode:"unknown",editToSent:{count:0,medianMs:null,p95Ms:null},sentToApplied:{count:0,medianMs:null,p95Ms:null}},probeMs:3});
  assert.equal(supportStatus({...raw,backup:null}).backup,"unknown");
  assert.equal(supportStatus({...raw,backup:{reminder:true}}).backup,"due");
  assert.equal(supportStatus({...raw,sharing:false}).sync,"inactive");
});

import { reconciliationCsv } from "../lib/margin/recon-csv";
import Papa from "papaparse";

test("Reconciliation CSV retains signs, nulls, count units and neutralizes formula text", () => {
  const issue = {id:"rc-1",level:"invoice" as const,scopeKey:"=unsafe",component:"cost",imported:"-151",
    waterfall:null,sourceId:"file",sourceRow:"2",message:"",status:"open" as const};
  const csv = reconciliationCsv({checkedAt:"2026-12-20",lines:"3",invoices:"1",customerMonths:"1",
    accepted:"2",openCount:201,reconciled:false,open:[issue,{...issue,id:"rc-2",component:"lines"}]},"USD");
  const result = Papa.parse<Record<string,string>>(csv,{header:true});
  assert.deepEqual(result.errors,[]);
  const [summary,a,b] = result.data;
  assert.deepEqual([summary.accepted_count,summary.displayed_open,summary.currency],["2","2","USD"]);
  assert.deepEqual([summary.open_total,summary.omitted_open],["201","199"]);
  assert.deepEqual([a.scope_key,a.imported,a.waterfall,a.unit,b.unit],["'=unsafe","-151","","cents","count"]);
});
