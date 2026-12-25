// Browser-worker PDF only. Explicit fields, no notes, no URLs/actions/formulas in the document.
// 30 Nov 2026 document format (lib/pdf/document.ts), internal report: the company's name in the header and the RebateHQ
// mark in the footer, a contents list and bookmarks, then a summary with headline figures and plain sentences,
// recommended actions worked out from the pack's own figures and ranked by money at stake, one table per section,
// and the notes in two columns.
import {Doc,LOSS,MUTED,type Brand,type Cell,type Column} from '../pdf/document';
import {currency,date,dateTime,integer,percent,say,translate,type Locale,type MessageKey,type Params} from '../i18n/core';
import {basisPointsDecimal} from '../margin/decimal';
import type {Pack} from './pack';
type Place=[MessageKey,MessageKey];
const LEAKS:Place=['shell.section.reports','shell.report.heading'],EXCEPTIONS:Place=['shell.section.pricing','ops.exceptions'],EXPIRY:Place=['shell.section.pricing','ops.expiry'];
const CLAIMS:Place=['rebate.section','supplier.claims'],PROGRESS:Place=['rebate.section','supplier.progress'],CUSTOMER_REBATES:Place=['rebate.section','rebate.heading'],HEALTH:Place=['shell.section.margin','monitor.healthTab'];
const big=(v:unknown)=>{try{return BigInt(String(v??'0'));}catch{return BigInt(0);}};
/** `shared`: the version for the team (sharing programme 6.3). Supplier claims and rebate agreements are a data set of their own, which not everyone who gets the report receives, so they are left out. The rows of price exceptions say how far below a price floor something was sold, and floors are a data set too: only their total stays. */
export function reportPdf(pack:Pack,locale:Locale,brand:Brand|null=null,shared=false){
 const p:Pack=shared?{...pack,near:{...pack.near,rows:[],count:'0'},exceptions:{...pack.exceptions,rows:[]},claims:{...pack.claims,unpaid:'0',paid:'0',cases:'0'}}:pack;
 const title=p.kind==='monthly'?'cadence.monthly':'cadence.weekly',tr=(key:MessageKey,params?:Params)=>translate(locale,key,params),money=(v:string|bigint)=>currency(locale,v,p.currency),n=(v:string|number)=>integer(locale,v);
 const lastDay=new Date(Date.parse(p.window.to)-86400000).toISOString().slice(0,10),where=(w:Place)=>`${tr(w[0])} › ${tr(w[1])}`;
 const doc=new Doc({title:tr(title),kind:'internal',brand,date:date(locale,p.asOf),labels:{page:(pg,of)=>tr('report.page',{page:n(pg),pages:n(of)}),footer:tr(shared?'docs.footer':'cadence.footerNote'),contents:tr('report.contents')}});
 doc.start([tr('cadence.checked',{at:dateTime(locale,p.checkedAt,true)+' UTC'}),tr('cadence.scope',{from:date(locale,p.window.from),to:date(locale,lastDay),lines:n(p.lines)}),tr('fx.moneyNote',{code:p.currency})]);
 if(p.lines==='0')doc.callout(tr('cadence.noInvoices'),{tone:'plain',size:9});
 doc.callout(tr('cadence.openOnly'),{tone:'plain',size:8.5});
 if(shared)doc.callout(tr('cadence.sharedNote'),{tone:'plain',size:8.5});
 const sections=(shared?7:8)+(p.bridge?1:0)+(p.health?1:0);doc.contents(sections);

 // ---------------------------------------------------------------- 1. Summary
 doc.heading(tr('cadence.summary'),100);
 if(p.needsReview)doc.callout(tr('checks.review',{rows:p.openIssues}),{tone:'loss',size:9});
 doc.figures([
  {label:tr('cadence.leakValue'),value:money(p.leaks.dedupedCents),note:tr('cadence.sum.findingsNote',{count:Number(p.leaks.findingCount)}),tone:big(p.leaks.dedupedCents)>BigInt(0)?'loss':'ink'},
  p.bridge?{label:tr('cadence.marginChange'),value:money(p.bridge.delta),note:tr('cadence.sum.bridgeNote'),tone:big(p.bridge.delta)<BigInt(0)?'loss':'brand'}:{label:tr('cadence.healthCount'),value:n(p.health?.count??'0'),note:tr('cadence.sum.healthNote'),tone:big(p.health?.count)>BigInt(0)?'loss':'ink'},
  {label:tr('cadence.exceptionGap'),value:money(p.exceptions.gap),note:tr('cadence.sum.exceptionsNote',{count:Number(p.exceptions.count)}),tone:big(p.exceptions.gap)>BigInt(0)?'loss':'ink'},
  {label:tr('cadence.expiring'),value:n(p.contracts.count),note:tr('cadence.sum.expiryNote')},
 ]);
 doc.para(tr('cadence.sum.leaks',{amount:money(p.leaks.dedupedCents),count:Number(p.leaks.findingCount),lines:n(p.lines)}),{size:10,color:[0.11,0.13,0.16]});
 if(p.bridge)doc.para(tr('cadence.sum.bridge',{delta:money(p.bridge.delta),price:money(p.bridge.price),volume:money(p.bridge.volume),mix:money(p.bridge.mix),cost:money(p.bridge.cost)}),{size:10,color:[0.11,0.13,0.16]});
 doc.para(tr('cadence.sum.exceptions',{count:Number(p.exceptions.count),gap:money(p.exceptions.gap)}),{size:10,color:[0.11,0.13,0.16]});
 // Stress test S17 (17 Dec 2026): leakage and lines below floor or contract are different checks; say so when they differ.
 if(big(p.leaks.dedupedCents)>BigInt(0)&&p.leaks.affectedLines!==undefined&&p.leaks.affectedLines!==p.exceptions.count)doc.para(tr('cadence.leakVsExceptions'),{size:8.5,color:MUTED});
 if(big(p.near.count)>BigInt(0))doc.para(tr('cadence.sum.near',{count:Number(p.near.count)}),{size:10,color:[0.11,0.13,0.16]});
 if(!p.rebates.valid)doc.callout(tr('cadence.notReconciled'),{tone:'loss',size:9});

 // ---------------------------------------------------------------- 2. Recommended actions, from the pack's own figures
 const acts:{value:bigint;text:string;where:Place}[]=[];
 for(const f of p.leaks.findings.slice(0,3))acts.push({value:big(f.cents),text:tr('cadence.act.leak',{title:say(locale,f.title),amount:money(f.cents),count:Number(f.lines)}),where:LEAKS});
 for(const r of p.exceptions.rows.slice(0,2))acts.push({value:big(r.gap),text:tr('cadence.act.exception',{product:String(r.product_id),customer:String(r.customer_id),gap:money(String(r.gap))}),where:EXCEPTIONS});
 for(const r of p.near.rows.filter(r=>r.kind==='supplier').slice(0,2))acts.push({value:big(r.extra),text:tr('cadence.act.nearSupplier',{reference:r.reference,party:r.party,remaining:money(r.remaining),extra:money(r.extra),days:n(r.daysLeft)}),where:PROGRESS});
 for(const r of p.near.rows.filter(r=>r.kind==='customer').slice(0,1))acts.push({value:BigInt(0),text:tr('cadence.act.nearCustomer',{reference:r.reference,party:r.party,remaining:money(r.remaining),extra:money(r.extra),days:n(r.daysLeft)}),where:CUSTOMER_REBATES});
 if(big(p.claims.unpaid)>BigInt(0))acts.push({value:big(p.claims.unpaid),text:tr('cadence.act.claims',{amount:money(p.claims.unpaid)}),where:CLAIMS});
 for(const a of (p.health?.alerts??[]).slice(0,2))acts.push({value:BigInt(0),text:tr(a.marginDrop?'cadence.act.healthMargin':'cadence.act.healthFrequency',{customer:a.name||a.customer}),where:HEALTH});
 for(const r of p.contracts.rows.slice(0,2))acts.push({value:BigInt(0),text:tr('cadence.act.expiry',{item:String(r.product_id??r.category??''),customer:String(r.customer_id??r.tier??''),date:date(locale,String(r.valid_to))}),where:EXPIRY});
 if(!p.rebates.valid)acts.unshift({value:BigInt(0),text:tr('cadence.act.reconcile'),where:CUSTOMER_REBATES});
 const ranked=[...acts.filter(a=>a.value>BigInt(0)).sort((a,b)=>b.value>a.value?1:b.value<a.value?-1:0),...acts.filter(a=>a.value===BigInt(0))].slice(0,6);
 doc.heading(tr('cadence.actionsTitle'),70);
 doc.para(tr('cadence.actionsHelp'),{size:8,color:[0.42,0.45,0.49],after:6});
 if(!ranked.length)doc.para(tr('cadence.act.none'),{size:9.5});
 ranked.forEach((a,i)=>{const body=`${n(i+1)}. ${a.text}`,h=Doc.paraHeight(body,9.5,doc.W)+12;doc.block(h,()=>{doc.para(body,{size:9.5,after:1});doc.para(tr('cadence.where',{where:where(a.where)}),{size:7.5,color:[0.42,0.45,0.49],x:doc.L+12,after:5});});});
 // Leak findings that share invoice lines are counted once in the total; say so beside the actions (30 Nov QA, S09).
 if(ranked.filter(a=>a.where===LEAKS).length>1&&big(p.leaks.overlapLines)>BigInt(0))doc.callout(tr('cadence.actOverlap',{count:Number(p.leaks.overlapLines),deduped:money(p.leaks.dedupedCents),gross:money(p.leaks.totalCents)}),{tone:'plain',size:8.5});

 // ---------------------------------------------------------------- 3. Margin leaks
 doc.space(4).heading(tr('cadence.leaks'),60);
 doc.para(tr('cadence.overlap'),{size:8,color:[0.42,0.45,0.49],after:6});
 if(p.leaks.findings.length){doc.table([{label:tr('report.finding'),width:344},{label:tr('report.lines'),width:60,align:'right'},{label:tr('report.leak2'),width:100,align:'right'}],
  p.leaks.findings.map(f=>[say(locale,f.title),n(f.lines),{text:money(f.cents),bold:true,color:LOSS}] as Cell[]),{totals:[[tr('cadence.leakValue'),'',{text:money(p.leaks.dedupedCents),color:LOSS}]]});
  doc.para(tr('cadence.topRows',{shown:n(p.leaks.findings.length),total:n(p.leaks.findingCount)}),{size:8,color:[0.42,0.45,0.49]});}
 else doc.para(tr('report.summaryNone'),{size:9.5});
 doc.para(`${tr('home.linesWithoutCost')}: ${n(p.leaks.checked.uncostedLines)}`,{size:8,color:[0.42,0.45,0.49]});

 // ---------------------------------------------------------------- 4. Margin bridge (monthly)
 if(p.bridge){doc.space(4).heading(tr('cadence.bridge'),120);
  doc.table([{label:tr('cadence.col.effect'),width:354},{label:tr('cadence.col.amount'),width:150,align:'right'}],
   (['price','volume','mix','cost'] as const).map(k=>[tr(k==='price'?'ops.price':k==='volume'?'ops.volume':k==='mix'?'ops.mix':'ops.cost'),{text:money(p.bridge![k]),color:big(p.bridge![k])<BigInt(0)?LOSS:undefined}] as Cell[]),
   {totals:[[tr('cadence.marginChange'),{text:money(p.bridge.delta),color:big(p.bridge.delta)<BigInt(0)?LOSS:undefined}]]});}

 // ---------------------------------------------------------------- 5. Price exceptions
 doc.space(4).heading(tr('cadence.exceptions'),60);
 if(p.exceptions.rows.length){doc.table([{label:tr('report.product'),width:200},{label:tr('report.customer'),width:200},{label:tr('cadence.col.gap'),width:104,align:'right'}],
  p.exceptions.rows.map(r=>[String(r.product_id),String(r.customer_id),{text:money(String(r.gap)),color:LOSS}] as Cell[]),{totals:[[`${tr('cadence.exceptionCount')}: ${n(p.exceptions.count)}`,'',money(p.exceptions.gap)]]});
  doc.para(tr('cadence.topRows',{shown:n(p.exceptions.rows.length),total:n(p.exceptions.count)}),{size:8,color:[0.42,0.45,0.49]});}
 else doc.para(`${tr('cadence.exceptionCount')}: ${n(p.exceptions.count)}`,{size:9.5});

 // ---------------------------------------------------------------- 6. Expiring prices
 doc.space(4).heading(tr('cadence.contracts'),60);
 doc.para(tr('cadence.currentAt',{at:date(locale,p.asOf)}),{size:8,color:[0.42,0.45,0.49],after:6});
 if(p.contracts.rows.length){doc.table([{label:tr('cadence.col.item'),width:200},{label:tr('report.customer'),width:180},{label:tr('cadence.col.expires'),width:124,align:'right'}],
  p.contracts.rows.map(r=>[String(r.product_id??r.category??''),String(r.customer_id??r.tier??''),date(locale,String(r.valid_to))] as Cell[]),{compact:true});
  doc.para(tr('cadence.topRows',{shown:n(p.contracts.rows.length),total:n(p.contracts.count)}),{size:8,color:[0.42,0.45,0.49]});}
 else doc.para(`${tr('cadence.expiring')}: ${n(p.contracts.count)}`,{size:9.5});

 // ---------------------------------------------------------------- 7. Rebates and claims, with the programs near their next tier
 if(!shared){doc.space(4).heading(tr('cadence.rebates'),120);
 doc.para(tr('cadence.currentAt',{at:date(locale,p.asOf)}),{size:8,color:[0.42,0.45,0.49],after:6});
 doc.table([{label:tr('cadence.col.measure'),width:354},{label:tr('cadence.col.amount'),width:150,align:'right'}],
  [[tr('cadence.rebateLiability'),money(p.rebates.recognized)],[tr('cadence.unpaidClaims'),money(p.claims.unpaid)],[tr('cadence.paidClaims'),money(p.claims.paid)]]);
 doc.para(tr(p.rebates.valid?'cadence.reconciled':'cadence.notReconciled'),{size:8.5,color:p.rebates.valid?[0.42,0.45,0.49]:LOSS,after:8});
 doc.subheading(tr('cadence.nearTitle'),40);
 if(p.near.rows.length){doc.table([{label:tr('cadence.col.program'),width:150},{label:tr('cadence.col.party'),width:120},{label:tr('cadence.col.toGo'),width:86,align:'right'},{label:tr('cadence.col.adds'),width:86,align:'right'},{label:tr('cadence.col.daysLeft'),width:62,align:'right'}],
  p.near.rows.map(r=>[`${r.reference} (${tr(r.kind==='customer'?'cadence.col.customerKind':'cadence.col.supplierKind')})`,r.party,money(r.remaining),money(r.extra),n(r.daysLeft)] as Cell[]),{size:8});
  doc.para(tr('cadence.topRows',{shown:n(p.near.rows.length),total:n(p.near.count)}),{size:8,color:[0.42,0.45,0.49]});}
 else doc.para(tr('cadence.nearNone'),{size:9.5});}

 // ---------------------------------------------------------------- 8. Customer health (weekly)
 if(p.health){doc.space(4).heading(tr('cadence.health'),80);
  doc.para(tr('cadence.healthWindow',{from:date(locale,p.health.window.priorFrom),to:date(locale,p.asOf)}),{size:8,color:[0.42,0.45,0.49],after:6});
  const rate=(v:string|null)=>v===null?'-':percent(locale,basisPointsDecimal(BigInt(v)));
  if(p.health.alerts.length){doc.table([{label:tr('report.customer'),width:190},{label:tr('cadence.col.alert'),width:170},{label:tr('cadence.col.before'),width:72,align:'right'},{label:tr('cadence.col.after'),width:72,align:'right'}],
   p.health.alerts.map(a=>[a.name?`${a.name} (${a.customer})`:a.customer,tr(a.marginDrop?'cadence.marginAlert':'cadence.frequencyAlert'),rate(a.before.rate),{text:rate(a.after.rate),color:a.marginDrop?LOSS:undefined}] as Cell[]),{size:8});
   doc.para(tr('cadence.topRows',{shown:n(p.health.alerts.length),total:n(p.health.count)}),{size:8,color:[0.42,0.45,0.49]});}
  else doc.para(`${tr('cadence.healthCount')}: ${n(p.health.count)}`,{size:9.5});}

 // ---------------------------------------------------------------- 9. Recovery and rule activity
 const notes=[tr('cadence.roiHelp'),...(p.health?[tr('cadence.healthLimit')]:[])];
 // Measure translated labels and notes before deciding where to break the page.
 const columns:Column[] = [{label:tr('cadence.col.measure'),width:354},{label:tr('cadence.col.value'),width:150,align:'right'}];
 const recovery:Cell[][] = [[tr('cadence.found'),money(p.roi.identifiedCents)],[tr('cadence.recovered'),money(p.roi.recoveredCents)],[tr('cadence.linked'),money(p.roi.linkedCents)],[tr('cadence.unlinked'),money(p.roi.unlinkedCents)],[tr('cadence.exportedRuns'),n(p.roi.runs.exported)],[tr('cadence.sample'),money(p.roi.sampleCents)]];
 const tableStyle = {compact:true,size:8};
 const noteSize = 8;
 const noteHeight = notes.length === 1
   ? Doc.lines(notes[0],noteSize,doc.W).length*noteSize*1.42+4
   : Doc.columnsHeight(notes,noteSize,doc.W);
 const keep = Doc.tableHeight(columns,recovery,tableStyle)+4+30+noteHeight+(p.roi.consistent?0:55);
 doc.space(4).heading(tr('cadence.roi'),keep);
 doc.table(columns,recovery,tableStyle);
 if(!p.roi.consistent)doc.callout(tr('cadence.inconsistent'),{tone:'loss',size:9});

 // ---------------------------------------------------------------- Notes
 // "Checks run only while this app is open" is already on page 1, under the title.
 doc.space(4).heading(tr('cadence.notes'),noteHeight);
 if(notes.length===1)doc.para(notes[0],{size:noteSize});
 else doc.columns(notes,{size:noteSize});
 return doc.finish({subject:tr(title)});
}
