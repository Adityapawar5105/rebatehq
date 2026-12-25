import type {Engine} from '../vault/engine';
import type {Progress} from '../studio/studio';
import {rows} from '../pricing/rules';
import {sqlText as Q} from '../spike/exact';
import {findLeaks} from '../margin/leaks';
import {bridge} from '../margin/bridge';
import {customerHealth} from '../margin/monitor';
import {exceptions,expiry} from '../pricing/ops';
import {reconciliation,progressRows as rebateRows} from '../rebate/store';
import {progressRows as supplierRows} from '../rebate/supplier';
import {hasRebates,hasSupplier} from '../rebate/input';
// Claims owed and paid by evidence (pre-pilot audit B1/B2): the same formula as the claims grid and the finance export.
import {OPEN_SQL,SETTLED_SQL} from '../rebate/settlement';
import {NEAR,type Outlook} from '../rebate/nearmiss';
import {workspaceCurrency} from '../vault/currency';
import {summary as roi} from './roi';
import {VaultError} from '../vault/protocol';
import {msg} from '../i18n/core';
import {businessToday} from '../vault/today';
export type PackKind='monthly'|'weekly';
export type NearRow={kind:'customer'|'supplier';reference:string;party:string;remaining:string;extra:string;daysLeft:string;outlook:Outlook};
/** Item 39: programmes on pace for, or within reach of, their next tier, largest extra rebate first. */
/** Supplier claims for the pack: unpaid = prepared claims plus what submitted, approved and paid claims still owe;
 * paid = cash received. Same balance formula as the claims grid and the finance export. */
export async function claimTotals(e:Engine):Promise<{cases:string;unpaid:string;paid:string}>{const r=(await rows(e,`SELECT count(*) FILTER(WHERE c.status<>'cancelled')::VARCHAR cases,(coalesce(sum(CAST(c.amount_claimed AS HUGEINT)) FILTER(WHERE c.status='prepared'),0)+coalesce(sum(CAST(${OPEN_SQL} AS HUGEINT)),0))::VARCHAR unpaid,coalesce(sum(CAST(s.received AS HUGEINT)),0)::VARCHAR paid FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id`))[0];return {cases:String(r.cases),unpaid:String(r.unpaid),paid:String(r.paid)};}
export async function nearTiers(e:Engine,today=businessToday()){
 const out:NearRow[]=[];
 if(await hasRebates(e))for(const r of await rebateRows(e,today))if(NEAR.includes(r.outlook)&&r.extra!==null&&r.remaining!==null&&r.daysLeft!==null)out.push({kind:'customer',reference:r.reference,party:r.customer,remaining:r.remaining,extra:r.extra,daysLeft:r.daysLeft,outlook:r.outlook});
 if(await hasSupplier(e))for(const r of await supplierRows(e,today))if(NEAR.includes(r.outlook)&&r.extra!==null&&r.remaining!==null&&r.daysLeft!==null)out.push({kind:'supplier',reference:r.reference,party:r.supplier,remaining:r.remaining,extra:r.extra,daysLeft:r.daysLeft,outlook:r.outlook});
 out.sort((a,b)=>{const x=BigInt(a.extra),y=BigInt(b.extra);return x!==y?(y>x?1:-1):a.reference<b.reference?-1:a.reference>b.reference?1:0;});
 return {count:String(out.length),rows:out.slice(0,10)};
}
/** 6.4: what each rule found in the whole period, largest first; together they are the total. */
export function leakTypes(findings:{type:string;lines:string;cents:string}[]){
 const by=new Map<string,{findings:bigint;lines:bigint;cents:bigint}>();for(const f of findings){const x=by.get(f.type)??{findings:BigInt(0),lines:BigInt(0),cents:BigInt(0)};by.set(f.type,{findings:x.findings+BigInt(1),lines:x.lines+BigInt(f.lines),cents:x.cents+BigInt(f.cents)});}
 return [...by].sort(([a,x],[b,y])=>x.cents!==y.cents?(y.cents>x.cents?1:-1):a<b?-1:1).map(([type,x])=>({type,findings:String(x.findings),lines:String(x.lines),cents:String(x.cents)}));
}
export const cancelled=()=>new VaultError('CANCELLED',msg('cadence.cancelled'));
export function windowFor(kind:PackKind,month?:string,today=businessToday()){
 if(!['monthly','weekly'].includes(kind)||!/^\d{4}-\d\d-\d\d$/.test(today))throw new VaultError('REPORT',msg('cadence.invalid'));
 if(kind==='weekly'){const d=Date.parse(today+'T00:00:00Z');return {from:new Date(d-6*86400000).toISOString().slice(0,10),to:new Date(d+86400000).toISOString().slice(0,10),month:today.slice(0,7)};}
 month??=today.slice(0,7);if(!/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(month))throw new VaultError('REPORT',msg('cadence.invalid'));
 return {from:month+'-01',to:new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10),month};
}
export async function state(e:Engine){return {currency:await workspaceCurrency(e),checks:await rows(e,'SELECT kind,checked_at,period_start::VARCHAR period_start,period_end::VARCHAR period_end FROM report_checks ORDER BY kind'),months:(await rows(e,"SELECT DISTINCT strftime(sale_date,'%Y-%m') AS month FROM sales_lines ORDER BY month DESC LIMIT 60")).map(r=>r.month)};}
/** No persistent writes here: completion/cancel is decided by the service before stamping a check. */
export async function check(e:Engine,kind:PackKind,month:string|undefined,signal:AbortSignal,progress:Progress,today=businessToday()){
 const window=windowFor(kind,month,today),id=crypto.randomUUID();let done=0;
 const step=(part:Parameters<typeof msg>[0])=>{if(signal.aborted)throw cancelled();progress(msg('cadence.progress',{part:msg(part)}),String(done++),'7','check');};
 step('cadence.leaks');const size=(await rows(e,'SELECT count(*)::VARCHAR n FROM sales_lines'))[0].n;if(BigInt(size)>BigInt(2000000))throw new VaultError('REPORT',msg('cadence.tooLarge'));
 const leaks=await findLeaks(e,true,window);
 step('cadence.bridge');const change=kind==='monthly'?await bridge(e,{month:window.month}):null;
 step('cadence.exceptions');const exception=await exceptions(e,{from:window.from,to:window.to});
 step('cadence.contracts');const contracts=await expiry(e,90,today);
 step('cadence.rebates');const rebates=await reconciliation(e),claims=await claimTotals(e),near=await nearTiers(e,today);
 step('cadence.health');const health=kind==='weekly'?await customerHealth(e,'500',today):null;
 step('cadence.roi');const recovery=await roi(e),currency=await workspaceCurrency(e),meta=(await rows(e,`SELECT count(*)::VARCHAR lines FROM sales_lines WHERE sale_date>=DATE ${Q(window.from)} AND sale_date<DATE ${Q(window.to)}`))[0];
 if(signal.aborted)throw cancelled();const checkedAt=new Date().toISOString(),revision=(await rows(e,'SELECT pricing_revision::VARCHAR n FROM vault_meta WHERE id=1'))[0].n;
 const openIssues=Number((await rows(e,"SELECT count(*) AS n FROM recon_issues WHERE status='open'"))[0].n);
 return {openIssues,needsReview:openIssues>0||!rebates.valid,id,kind,window,currency,checkedAt,asOf:today,lines:meta.lines,leaks:{...leaks,findings:leaks.findings.slice(0,10),findingCount:String(leaks.findings.length),types:leakTypes(leaks.findings)},bridge:change?.totals??null,exceptions:{count:String(exception.total.count),gap:String(exception.total.gap),rows:exception.rows.slice(0,10)},contracts:{count:contracts.count,rows:contracts.rows.slice(0,10)},rebates,claims,near,health:health?{...health,alerts:health.alerts.slice(0,10)}:null,roi:recovery,stamp:`INSERT INTO report_checks(kind,checked_at,period_start,period_end,revision) VALUES(${Q(kind)},${Q(checkedAt)},DATE ${Q(window.from)},DATE ${Q(window.to)},${revision}) ON CONFLICT(kind) DO UPDATE SET checked_at=excluded.checked_at,period_start=excluded.period_start,period_end=excluded.period_end,revision=excluded.revision;`};
}
export type Pack=Omit<Awaited<ReturnType<typeof check>>,'stamp'>;
