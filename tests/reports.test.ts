import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {duckdbConnection,rows as q} from './helpers/duckdb-node';
import {schemaSql,upgradeSql,TABLES,SCHEMA_VERSION,tablesFor} from '../lib/vault/schema';
import type {Engine} from '../lib/vault/engine';
import * as roi from '../lib/reports/roi';
import * as score from '../lib/reports/scorecard';
import * as pack from '../lib/reports/pack';
import {reportPdf} from '../lib/reports/pdf';
import {Pdf} from '../lib/margin/pdf';
import {currency,translate,type Locale} from '../lib/i18n/core';
import {effectiveRebuildSql} from '../lib/margin/aggregate';
import {VaultService} from '../lib/vault/service';
import {dispatch} from '../lib/vault/dispatch';
import {VaultError,type Request} from '../lib/vault/protocol';
import {sqlText as Q} from '../lib/spike/exact';
type Conn=Awaited<ReturnType<typeof duckdbConnection>>;
async function fixture(version=SCHEMA_VERSION){
 const c=await duckdbConnection();c.query('DROP VIEW IF EXISTS rebate_sales');for(const t of [...TABLES].reverse())c.query('DROP TABLE IF EXISTS '+t);c.query(schemaSql(version));
 const ids={owner:crypto.randomUUID(),rep:crypto.randomUUID(),other:crypto.randomUUID(),acct:crypto.randomUUID(),source:crypto.randomUUID(),real:crypto.randomUUID(),sample:crypto.randomUUID(),run:crypto.randomUUID(),draft:crypto.randomUUID()};
 c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,currency) VALUES(1,${version},'professional','synthetic','tip',0,'CAD');INSERT INTO pricing_settings VALUES(1,${Q(ids.owner)},'Synthetic owner',7);INSERT INTO role_assignments(user_id,display_name,role,assigned_by,assigned_at) VALUES ${[['owner','owner'],['rep','sales_rep'],['other','sales_rep'],['acct','accountant']].map(([id,role])=>`(${Q(ids[id as keyof typeof ids])},'Synthetic',${Q(role)},${Q(ids.owner)},'2026-01-01')`).join(',')};
 INSERT INTO products(product_id,description,category,uom,current_cost,list_price,notes) VALUES('P','Valve','Valves','EA',8000,12000,'NEVER-EXPORT-NOTE');INSERT INTO customers(customer_id,name,tier,notes) VALUES('C','Client français','T','NEVER-EXPORT-NOTE');INSERT INTO source_files VALUES(${Q(ids.source)},'synthetic.csv','sales_history',1,'2026-11-01');
 INSERT INTO rules(id,name,definition,scope,created_at) VALUES(${Q(ids.run)},'Rule','{}','Rule','2026-01-01'),(${Q(ids.draft)},'Draft','{}','Draft','2026-01-01');INSERT INTO rule_runs(id,rule_id,run_date,affected_rows,status) VALUES(${Q(ids.run)},${Q(ids.run)},'2026-11-01',1,'exported'),(${Q(ids.draft)},${Q(ids.draft)},'2026-11-01',1,'preview');
 INSERT INTO roi_ledger(id,leak_id,action_taken,identified_cents,recovered_cents,recorded_at,finding,sample,updated_at) VALUES(${Q(ids.real)},'L1','identified',1000000,50,'2026-11-01','Finding',false,'2026-11-01'),(${Q(ids.sample)},'DEMO','identified',40000,0,'2026-11-01','Demo',true,'2026-11-01');`);
 const e={conn:{query:async(s:string)=>c.query(s)}} as unknown as Engine;return{c,e,ids};
}
const code=(value:string)=>(e:unknown)=>e instanceof VaultError&&e.code===value;
const input=(ids:Awaited<ReturnType<typeof fixture>>['ids'],extra:Partial<roi.RecoveryInput>={}):roi.RecoveryInput=>({ledger:ids.real,run:ids.run,amount:'125.25',reference:'EVIDENCE-'+crypto.randomUUID(),from:'2026-11-01',to:'2026-11-09',confirmed:true,...extra});
function service(c:Conn,e:Engine,user:string,tier='professional'){
 const s=new VaultService(()=>undefined) as any;s.engine=e;s.identity={userId:user,tenantId:'synthetic'};s.licence={tier,assert(){},guard(){},view:()=>null,claims:{tier}};s.writable=async()=>e;s.save=async()=>undefined;s.touch=()=>undefined;return s as VaultService;
}
const call=(s:VaultService,action:Request['action'],data:unknown={},signal=new AbortController().signal,progress=()=>undefined)=>dispatch(s,{id:'test',action,data} as Request,{signal:()=>signal,progress});
test('7F-1 v16 upgrades forward with notes, claims and all existing money intact; exactly three local tables',async()=>{const {c,ids}=await fixture(16);try{const before=q(c,'SELECT * FROM roi_ledger ORDER BY id');c.query(upgradeSql(16));assert.equal(SCHEMA_VERSION,32);assert.equal(TABLES.length,74);assert.deepEqual(tablesFor(17).filter(t=>!tablesFor(16).includes(t)),['roi_recoveries','scorecard_consent','report_checks']);assert.deepEqual(q(c,'SELECT * FROM roi_ledger ORDER BY id'),before);assert.equal(q(c,"SELECT notes FROM products WHERE product_id='P'")[0].notes,'NEVER-EXPORT-NOTE');assert.equal(q(c,`SELECT recovered_cents n FROM roi_ledger WHERE id=${Q(ids.real)}`)[0].n,'50');}finally{c.close();}});
test('7F-1 ROI separates sample/real estimates, preserves legacy recovery and never calls exports recovery; links and voids reconcile exactly',async()=>{const {c,e,ids}=await fixture();try{
 let v=await roi.summary(e);assert.deepEqual([v.identifiedCents,v.sampleCents,v.recoveredCents,v.linkedCents,v.unlinkedCents,v.runs.exported],['1000000','40000','50','0','50','1']);
 const one=await roi.recordSql(e,input(ids),ids.acct);c.query(one.sql);const two=await roi.recordSql(e,input(ids,{amount:'100.00'}),ids.owner);c.query(two.sql);v=await roi.summary(e);assert.equal(v.recoveredCents,'22575');assert.equal(v.linkedCents,'22525');assert.equal(v.unlinkedCents,'50');assert.equal(v.consistent,true);assert.equal(v.runs.exported,'1');c.query(await roi.voidSql(e,one.id,ids.acct));assert.equal((await roi.summary(e)).recoveredCents,'10050');await assert.rejects(roi.voidSql(e,one.id,ids.acct),code('ROI'));
 c.query(`UPDATE roi_ledger SET identified_cents=1 WHERE id=${Q(ids.real)}`);assert.equal((await roi.summary(e)).recoveredCents,'10050','A falling estimate must not erase attested recovery');
 c.query(`UPDATE roi_ledger SET recovered_cents=9007199254740993 WHERE id=${Q(ids.real)}`);assert.equal((await roi.summary(e)).recoveredCents,'9007199254740993');
}finally{c.close();}});
test('7F-1 recovery rejects projections, sample findings, duplicate evidence, invalid input and missing relationships without writes',async()=>{const {c,e,ids}=await fixture();try{const saved=await roi.recordSql(e,input(ids,{reference:'UNIQUE'}),ids.owner);c.query(saved.sql);for(const extra of [{confirmed:false},{amount:'0'},{amount:'-1'},{amount:'1e2'},{from:'2026-02-30'},{to:'2025-01-01'},{reference:'UNIQUE'},{reference:'x\ny'},{ledger:ids.sample},{ledger:'missing'},{run:ids.draft},{run:'missing'}])await assert.rejects(roi.recordSql(e,input(ids,extra),ids.owner),code('ROI'));assert.equal(q(c,'SELECT count(*) n FROM roi_recoveries')[0].n,'1');}finally{c.close();}});
test('7F-1 all ROI grids sort/filter/distinct/total over the full result, and reject unknown keys',async()=>{const {c,e,ids}=await fixture();try{for(let i=0;i<60;i++)c.query((await roi.recordSql(e,input(ids,{amount:String(i+1),reference:'REF'+String(i).padStart(2,'0')}),ids.owner)).sql);const p=await roi.page(e,'recoveries',0,{sort:{col:'amount_cents',dir:'desc'},totals:['amount_cents']});assert.equal(p.rows.length,50);assert.equal(p.grid.total,'60');assert.equal(p.grid.totals!.amount_cents.sum,'183000');assert.equal(p.rows[0].amount_cents,'6000');assert.equal((await roi.page(e,'recoveries',50)).rows.length,10);assert.equal((await roi.page(e,'runs',0,{filters:[{col:'status',values:['exported']}]})).grid.matched,'1');assert.equal((await roi.page(e,'findings',0,{totals:['recovered_cents']})).grid.total,'1');await assert.rejects(roi.page(e,'recoveries',0,{sort:{col:'notes',dir:'asc'}}));await assert.rejects(roi.page(e,'__proto__' as any));}finally{c.close();}});
async function quotes(c:Conn,ids:Awaited<ReturnType<typeof fixture>>['ids']){
 const a=crypto.randomUUID(),b=crypto.randomUUID(),draft=crypto.randomUUID(),undated=crypto.randomUUID();
 c.query(`INSERT INTO quotes(id,number,customer_id,status,created_by,created_at,updated_at) VALUES(${Q(a)},'Q1','C','pending',${Q(ids.rep)},'2026-11-01','2026-11-02'),(${Q(b)},'Q2','C','approved',${Q(ids.other)},'2026-11-02','2026-11-03'),(${Q(draft)},'DRAFT','C','draft',${Q(ids.rep)},'2026-11-02','2026-11-03'),(${Q(undated)},'BAD-DATE','C','approved',${Q(ids.rep)},'broken','2026-11-03');
 INSERT INTO quote_lines(quote_id,line_no,product_id,quantity,unit_price_cents,price_source,start_cents,floor_cents,target_cents,guard_status,cost_cents) VALUES(${Q(a)},1,'P',1,11000,'list',12000,8000,10000,'green',4321),(${Q(a)},2,'P',1,9000,'list',12000,8000,10000,'yellow',4321),(${Q(a)},3,'P',1,7000,'list',12000,8000,10000,'red',4321),(${Q(a)},4,'P',1,0,'none',NULL,NULL,NULL,'unset',NULL),(${Q(b)},1,'P',1,10000,'list',12000,8000,10000,'green',4321),(${Q(draft)},1,'P',1,11000,'list',12000,8000,10000,'green',4321),(${Q(undated)},1,'P',1,11000,'list',12000,8000,10000,'green',4321);`);return a;
}
const period={from:'2026-11-01',to:'2026-11-30'};
test('7F-1 scorecard is team-first, exact line compliance with missing guidance, self opt-in only, no ranking or cost fields',async()=>{const {c,e,ids}=await fixture();try{const a=await quotes(c,ids);let v=await score.scorecard(e,ids.rep,period);assert.equal(v.view,'team');assert.equal(v.optIn,false);assert.deepEqual([v.total.lines,v.total.floorRate,v.total.targetRate,v.total.protectedPoints,v.total.possiblePoints,v.undatedLines],['5','75.00','50.00','5','8','1']);assert.ok(!/cost|margin|4321|Q1|Client français/.test(JSON.stringify(v)));await assert.rejects(score.scorecard(e,ids.rep,{...period,view:'mine'}),code('SCORECARD'));
 c.query(score.consentSql(ids.rep,true));v=await score.scorecard(e,ids.rep,{...period,view:'mine',userId:ids.other} as any);assert.deepEqual([v.total.lines,v.total.floorRate,v.total.targetRate,v.total.protectedPoints],['4','66.67','33.33','3']);assert.equal(await score.optedIn(e,ids.other),false);c.query(`UPDATE quotes SET status='rejected' WHERE id=${Q(a)}`);assert.equal((await score.scorecard(e,ids.rep,{...period,view:'mine'})).total.lines,'4');c.query(score.consentSql(ids.rep,false));await assert.rejects(score.scorecard(e,ids.rep,{...period,view:'mine'}));
 const g=await score.scorecard(e,ids.rep,{...period,grid:{filters:[{col:'floorRate',values:['75.00']}],totals:['protectedPoints'],distinct:{col:'month'}}});assert.equal(g.grid.matched,'1');assert.equal(g.grid.totals!.protectedPoints.sum,'5');assert.equal(g.grid.distinct!.values.length,1);await assert.rejects(score.scorecard(e,ids.rep,{...period,grid:{totals:['cost_cents']}}));assert.throws(()=>score.consentSql(ids.rep,'yes'));
}finally{c.close();}});
async function sales(c:Conn,e:Engine,ids:Awaited<ReturnType<typeof fixture>>['ids']){
 c.query(`INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category) VALUES('g','unit_price',12000,11000,10000,'T','Valves');INSERT INTO price_matrix(id,product_id,customer_id,price,valid_from,valid_to) VALUES('matrix','P','C',12000,'2026-01-01','2026-12-01');
 INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id) VALUES(${Q(ids.source)},1,'P','C','2026-11-01',1,10000,1000,2000,0,8000,2,'NOV'),(${Q(ids.source)},2,'P','C','2026-10-01',1,10000,0,0,0,7000,3,'OCT'),(${Q(ids.source)},3,'P','C','2026-07-01',1,10000,0,0,0,1000,4,'JUL1'),(${Q(ids.source)},4,'P','C','2026-07-02',1,10000,0,0,0,1000,5,'JUL2');`);c.query(await effectiveRebuildSql(e));
}
test('7F-1 monthly and weekly scopes reuse golden engines, include rolling customer alerts and current records honestly; all report SQL executes',async()=>{const {c,e,ids}=await fixture();try{await sales(c,e,ids);const before=q(c,'SELECT * FROM roi_ledger ORDER BY id');const p=await pack.check(e,'monthly','2026-11',new AbortController().signal,()=>undefined,'2026-11-09');assert.equal(p.currency,'CAD');assert.equal(p.lines,'1');assert.equal(p.bridge!.delta,'-4000');assert.equal(p.exceptions.count,'1');assert.equal(p.exceptions.gap,'3000');assert.equal(p.contracts.count,'1');assert.equal(p.leaks.dedupedCents,'2000','Freight leakage 2000 dominates the overlapping 1000 margin loss; exception gap 3000 is a separate measure');assert.deepEqual(q(c,'SELECT * FROM roi_ledger ORDER BY id'),before,'A windowed report changed lifetime ROI');assert.equal(q(c,'SELECT count(*) n FROM report_checks')[0].n,'0');c.query(p.stamp);c.query(p.stamp);assert.equal((await pack.state(e)).checks.length,1);
 const w=await pack.check(e,'weekly',undefined,new AbortController().signal,()=>undefined,'2026-11-09');assert.equal(w.lines,'0');assert.equal(w.health!.count,'1');assert.equal(w.leaks.dedupedCents,'0');c.query(w.stamp);assert.equal((await pack.state(e)).checks.length,2);const ac=new AbortController();await assert.rejects(pack.check(e,'monthly','2026-11',ac.signal,()=>ac.abort(),'2026-11-09'),code('CANCELLED'));assert.equal((await pack.state(e)).checks.length,2);
 assert.throws(()=>pack.windowFor('monthly','2026-13'));assert.deepEqual(pack.windowFor('monthly','2026-12'),{from:'2026-12-01',to:'2027-01-01',month:'2026-12'});
}finally{c.close();}});
test('7F-1 reports are complete localized PDFs in en/es/fr, with CAD exact money and no row notes; fixtures written for visual review',async()=>{const {c,e,ids}=await fixture();try{await sales(c,e,ids);mkdirSync('test-results/7f1',{recursive:true});for(const kind of ['monthly','weekly'] as const){const {stamp,...data}=await pack.check(e,kind,'2026-11',new AbortController().signal,()=>undefined,'2026-11-09');for(const locale of ['en','es','fr'] as Locale[]){const bytes=reportPdf(data,locale),text=new TextDecoder().decode(bytes);assert.ok(text.startsWith('%PDF-1.4'));assert.ok(text.includes(Pdf.esc(translate(locale,kind==='monthly'?'cadence.monthly':'cadence.weekly'))));assert.ok(text.includes(Pdf.esc(translate(locale,'cadence.openOnly')))||text.includes(Pdf.esc(translate(locale,'cadence.openOnly').split('. ')[0])));assert.ok(text.includes(Pdf.esc(currency(locale,'1000000','CAD'))));assert.ok(!text.includes('NEVER-EXPORT-NOTE'));assert.ok(text.includes(Pdf.esc(translate(locale,'cadence.nearTitle'))),'item 39 near-miss section missing');assert.ok(/\/Count [2-9]/.test(text));writeFileSync('test-results/7f1/'+kind+'-'+locale+'.pdf',bytes);}}}finally{c.close();}});
/** Text runs of a PDF, joined, with octal (WinAnsi) escapes decoded. */
const pdfText=(b:Uint8Array)=>[...Buffer.from(b).toString('latin1').matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m=>m[1].replace(/\\([0-7]{3}|.)/g,(_,x:string)=>x.length===3?String.fromCharCode(parseInt(x,8)):x)).join(' ');
const pageStreams=(b:Uint8Array)=>[...Buffer.from(b).toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m=>m[1]);
test('document format: the review pack opens with a summary and specific actions ranked by money at stake, with contents and page numbers',async()=>{const {c,e,ids}=await fixture();try{await sales(c,e,ids);
 const {stamp,...m}=await pack.check(e,'monthly','2026-11',new AbortController().signal,()=>undefined,'2026-11-09');void stamp;
 const bytes=reportPdf(m,'en',{company:'Harbor Industrial Supply',logo:null}),text=pdfText(bytes),pages=pageStreams(bytes);
 for(const want of ['Summary','Recommended actions','In this report','Deduplicated estimated leakage','CA$20.00 of margin leaked in this period','Margin changed by -CA$40.00 against the previous month',
  'Review the price of P for C: CA$30.00 below its floor or contract price in this period.','Where in RebateHQ: Pricing \x9b Price exceptions','Renew or replace the price of P for C before it expires on Dec 1, 2026.',
  'Harbor Industrial Supply','Prepared with RebateHQ on this device; nothing was uploaded. Confidential.'])assert.ok(text.includes(want),`monthly pack is missing "${want}"`);
 // The exception (CA$30.00) outranks the CA$20.00 leak and every undated action.
 assert.ok(text.indexOf('1. Review the price of P for C')>=0&&text.indexOf('1. Review the price of P for C')<text.indexOf('Review "'),'actions are ranked by money at stake');
 const last=pages[pages.length-1];
 assert.ok(last.includes("Recovery and rule activity") && last.includes("(Notes)"),"keep recovery and notes together on the final page");
 pages.forEach((s,i)=>assert.ok(s.includes(`(Page ${i+1} of ${pages.length}) Tj`),`page ${i+1} is numbered`));
 assert.match(Buffer.from(bytes).toString('latin1'),/\/Outlines \d+ 0 R \/PageMode \/UseOutlines/);
 assert.ok(!text.includes('Review agenda'),'the generic agenda is replaced by specific actions');
 const {stamp:s2,...w}=await pack.check(e,'weekly',undefined,new AbortController().signal,()=>undefined,'2026-11-09');void s2;
 const weekly=pdfText(reportPdf(w,'en'));
 assert.ok(/Call .+: their margin dropped past the alert threshold\./.test(weekly)&&weekly.includes('Customer health alerts')&&weekly.includes('Margin before'),'the weekly digest names the customer to call');
}finally{c.close();}});
test('6.3: the review pack and the digest for the team leave out supplier claims and rebate agreements, and do not say that nothing was uploaded',async()=>{const {c,e,ids}=await fixture();try{await sales(c,e,ids);
 for(const kind of ['monthly','weekly'] as const){const {stamp,...m}=await pack.check(e,kind,kind==='monthly'?'2026-11':undefined,new AbortController().signal,()=>undefined,'2026-11-09');void stamp;
  const p={...m,near:{...m.near,count:'2',rows:[{kind:'supplier',reference:'SECRET-SUP',party:'Harborline',remaining:'100',extra:'777700',daysLeft:'5'},{kind:'customer',reference:'SECRET-CUS',party:'C1',remaining:'100',extra:'777700',daysLeft:'5'}]},claims:{cases:'1',unpaid:'135791',paid:'246802'}} as unknown as typeof m;
  const own=pdfText(reportPdf(p,'en')),team=pdfText(reportPdf(p,'en',null,true)),secrets=['SECRET-SUP','SECRET-CUS','Harborline','1,357.91','2,468.02','7,777.00','Review the price of P for C'];if(kind==='weekly')secrets.pop();
  for(const x of [...secrets,'nothing was uploaded'])assert.ok(own.includes(x)&&!team.includes(x),kind+' '+x);assert.ok(team.includes('version for the team')&&team.includes('shared with the team, encrypted')&&team.includes('Deduplicated estimated leakage'));}
}finally{c.close();}});
test('7F-1 dispatcher enforces private reports/ROI, Professional packs and scorecard; every write is audited with IDs/codes only',async()=>{const {c,e,ids}=await fixture();try{await sales(c,e,ids);await quotes(c,ids);const owner=service(c,e,ids.owner),rep=service(c,e,ids.rep),starter=service(c,e,ids.owner,'starter');for(const action of ['reportState','reportCheck','reportExport','roiV2','roiRows','roiRecord','roiVoid'] as const)await assert.rejects(call(rep,action),code('FORBIDDEN'));for(const action of ['reportState','reportCheck','reportExport','scorecard','scorecardOptIn'] as const)await assert.rejects(call(starter,action),code('LICENCE'));assert.equal((await call(starter,'roiV2') as any).recoveredCents,'50');
 const p=await call(owner,'reportCheck',{kind:'monthly',month:'2026-11'}) as any;const f=await call(owner,'reportExport',{id:p.id,locale:'fr'}) as any;assert.ok(f.blob.size>1000);await assert.rejects(call(owner,'reportExport',{id:p.id,locale:'unknown'}),code('REPORT'));assert.equal((await call(owner,'reportState') as any).ready.id,p.id);
 await call(owner,'roiRecord',{input:input(ids,{reference:'PRIVATE-EVIDENCE-123'})});await assert.rejects(call(owner,'reportExport',{id:p.id,locale:'en'}),code('REPORT'));const recovery=q(c,'SELECT id FROM roi_recoveries')[0].id!;await call(owner,'roiVoid',{id:recovery});await call(rep,'scorecardOptIn',{optIn:true});const mine=await call(rep,'scorecard',{...period,view:'mine',userId:ids.other});assert.equal((mine as any).total.protectedPoints,'3');const audit=q(c,'SELECT action,details FROM audit_log');assert.equal(audit.length,5);assert.ok(audit.every(r=>!/(PRIVATE-EVIDENCE|125\.25|12525|8000|NEVER-EXPORT)/.test(r.details!)));assert.equal(q(c,'SELECT user_id FROM scorecard_consent')[0].user_id,ids.rep);
}finally{c.close();}});

import {reconSummary} from '../lib/margin/aggregate';
import {claimsAgree} from '../lib/rebate/finance-package';
test('unseen differences block bulk acceptance and unattended PDF export',async()=>{
 const {c,e,ids}=await fixture();
 try{
  await sales(c,e,ids);
  const owner=service(c,e,ids.owner);
  c.query("INSERT INTO recon_issues SELECT 'test-'||i,'total','scope','cost',1,2,NULL,NULL,'difference','open','2026-11-01' FROM range(201) t(i)");
  await assert.rejects(call(owner,'reconAccept',{id:null}),code('REPORT'));
  const s=await reconSummary(e,{invoices:'1',customerMonths:'1',lines:'1'},'2026-11-01');
  assert.equal(s.openCount,201);
  assert.equal(s.open.length,200);
  const p=await call(owner,'reportCheck',{kind:'monthly',month:'2026-11'}) as any;
  assert.equal(p.openIssues,201);
  await assert.rejects(call(owner,'reportExport',{id:p.id,locale:'en'}),code('REPORT'));
  const f=await call(owner,'reportExport',{id:p.id,locale:'en',acknowledge:true}) as any;
  assert.ok(f.blob.size>0);
 }finally{c.close();}
});
test('finance bundle balances must agree to the cent and retain repeated references',()=>{
 const row={record_type:'supplier_claim',claim_status:'partial_write_off',received_transfer:'2.00',received_cheque:'0.00',received_credit_memo:'5.00',received_deduction:'0.00',received_other:'0.00',currency:'USD',reference:'R',counterparty:'S',claimed:'10.00',paid:'7.00',written_off:'1.00',outstanding:'2.00'};
 const data={currency:'USD',entries:[
  {claimId:'a',kind:'received',amount:'200',method:'transfer'},
  {claimId:'a',kind:'received',amount:'500',method:'credit_memo'},
  {claimId:'a',kind:'received',amount:'100',method:'transfer',voided:true}
 ],claims:[{id:'a',status:row.claim_status,reference:'R',supplier:'S',expected:'1000',received:'700',writtenOff:'100',owed:'200'}]} as any;
 assert.ok(claimsAgree([row],data));
 assert.ok(!claimsAgree([{...row,received_transfer:'7.00',received_credit_memo:'0.00'}],data));
 assert.ok(!claimsAgree([{...row,claim_status:'paid'}],data));
 assert.ok(!claimsAgree([row,row],data));
 assert.ok(!claimsAgree([{...row,paid:'7.01'}],data));
 data.claims[0].owed='201';
 assert.ok(!claimsAgree([{...row,outstanding:'2.01'}],data));
});
