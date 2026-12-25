"use client";
import { ShareDocument } from "./Documents";
import { ClosedMonths, CloseMonth } from "./ClosedMonths";
import {useEffect,useRef,useState} from 'react';
import type {VaultClient} from '@/lib/vault/client';
import type {Results,Tier} from '@/lib/vault/protocol';
import type {Cap} from '@/lib/roles/access';
import type {PackKind} from '@/lib/reports/pack';
import type {RecoveryInput,RoiKind} from '@/lib/reports/roi';
import type {ScoreInput} from '@/lib/reports/scorecard';
import type {GridQuery} from '@/lib/grid/core';
import {fmt,getLocale,t,type MessageKey} from '@/lib/i18n';
import {Button,ButtonLink,Card,Checkbox,EmptyState,Field,Grid,Notice,SectionTabs,Skeleton,StatTile} from '@/components/ui/ui';
import {DataGrid} from '@/components/ui/DataGrid';
import {businessToday,yearStart} from '@/lib/vault/today';
type Props={shares?:boolean;client:VaultClient;caps:Cap[];tier?:Tier;busy:boolean;version:string;operation:(f:()=>Promise<void>)=>Promise<void>;refresh:()=>Promise<void>};
/** "#reports-roi-<kind>" (the command palette) opens that ROI tab. */
const roiKindFromHash=():RoiKind=>{const k=typeof location==='undefined'?'':location.hash.replace('#reports-roi-','');return k==='runs'||k==='recoveries'?k:'findings';};
/** UI audit S01 (4 Dec 2026): VaultApp picks the Reports page from the sidebar; this renders the three report pages. */
export function ReportsView({page,...p}:Props&{page:string}){
 const cost=p.caps.includes('cost'),quote=p.caps.includes('quote');
 return <>{page==='reports-review'&&cost?<PackView {...p}/>:page==='reports-roi'&&cost?<RoiView {...p}/>:page==='reports-scorecard'&&quote?<ScoreView {...p}/>:null}</>;
}
function PackView({client,caps,shares,tier,busy,version,operation,refresh}:Props){
 const [reviewed,setReviewed]=useState('');
 const [state,setState]=useState<Results['reportState']>(),[kind,setKind]=useState<PackKind>('monthly'),[month,setMonth]=useState(''),[failed,setFailed]=useState(false),[file,setFile]=useState<{id:string;url:string;name:string;done?:boolean}>();
 // Revoke on a new URL only: marking the file downloaded replaces the object, and revoking then cancels the download.
 const fileUrl=file?.url;useEffect(()=>()=>{if(fileUrl)URL.revokeObjectURL(fileUrl);},[fileUrl]);
 useEffect(()=>{let active=true;if(tier==='starter')return;void client.call('reportState',{}).then(v=>{if(active){setState(v);setMonth(m=>m||v.months[0]||businessToday().slice(0,7));setFailed(false);}}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;};},[client,tier,version]);
 if(tier==='starter')return <Card title={t('cadence.reviewTab')}><Notice>{t('cadence.reviewNeedsPro')}</Notice></Card>;
 const ready=state?.ready?.kind===kind&&(kind==='weekly'||state.ready.window.month===month)?state.ready:null,stamp=state?.checks.find(c=>c.kind===kind && (kind==='weekly' || String(c.period_start).slice(0,7)===month));
 const disabled=busy||!state||(kind==='monthly'&&!month);
 const prepare=async(id:string,save:boolean)=>{
   const f=await client.call('reportExport',{id,acknowledge:reviewed===id,locale:getLocale()});
   const url=URL.createObjectURL(f.blob);
   setFile({id,url,name:f.name,done:save});
   if(save){
     const link=document.createElement('a');
     link.download=f.name;
     link.href=url;
     document.body.append(link);
     try { link.click(); } finally { link.remove(); }
   }
 };
 const check=(save:boolean)=>void operation(async()=>{
   setFile(undefined);
   setState(s=>s?{...s,ready:null}:s);
   const data=await client.call('reportCheck',{kind,month:kind==='monthly'?month:undefined});
   setState(s=>s?{...s,ready:data}:s);
   // reportExport checks this exact pack ID and refuses it if inputs have changed.
   try { if(save && !data.needsReview && data.lines!=='0') await prepare(data.id,true); }
   finally { await refresh(); }
 });
 return <><Card title={t('cadence.reviewTab')} data-testid="cadence-pack"><Notice>{t('cadence.openOnly')}</Notice>{failed&&<Notice tone="warn" role="alert">{t('cadence.loadFailed')}</Notice>}{!state&&!failed?<Skeleton/>:<>
 <Grid><Field label={t('cadence.kind')}><select data-testid="cadence-kind" disabled={busy} value={kind} onChange={e=>{setKind(e.target.value as PackKind);setFile(undefined);}}><option value="monthly">{t('cadence.monthly')}</option><option value="weekly">{t('cadence.weekly')}</option></select></Field>{kind==='monthly'&&<Field label={t('cadence.month')}><input data-testid="cadence-month" disabled={busy} type="month" value={month} onChange={e=>{setMonth(e.target.value);setFile(undefined);}}/></Field>}</Grid>
 {(stamp||!ready)&&<p data-testid="cadence-last-checked">{stamp?t('cadence.checked',{at:fmt.dateTime(String(stamp.checked_at))}):t('cadence.never')}</p>}
 <Button data-testid="cadence-check" variant={ready?'secondary':'primary'} disabled={disabled} onClick={()=>check(false)}>{t('cadence.check')}</Button>
 <Button data-testid="cadence-quick" icon="download" disabled={disabled} onClick={()=>check(true)}>{t('cadence.quick')}</Button>
 {ready?<>{ready.lines==='0'&&<Notice tone="warn">{t('cadence.noInvoices')}</Notice>}<p>{t('cadence.scope',{from:fmt.date(ready.window.from),to:fmt.date(new Date(Date.parse(ready.window.to)-86400000).toISOString().slice(0,10)),lines:fmt.int(ready.lines)})}</p><Grid min={180}><StatTile label={t('cadence.leakValue')} value={fmt.currency(ready.leaks.dedupedCents)}/>{ready.leaks.affectedLines!==undefined&&<StatTile label={t('cadence.leakLines')} value={fmt.int(ready.leaks.affectedLines)} valueProps={{'data-testid':'cadence-leak-lines'}}/>}{ready.bridge&&<StatTile label={t('cadence.marginChange')} value={fmt.currency(ready.bridge.delta)}/>}<StatTile label={t('cadence.exceptionCount')} value={fmt.int(ready.exceptions.count)} valueProps={{'data-testid':'cadence-exception-lines'}}/><StatTile label={t('cadence.recovered')} value={fmt.currency(ready.roi.recoveredCents)}/>{ready.health&&<StatTile label={t('cadence.healthCount')} value={fmt.int(ready.health.count)}/>}</Grid><p data-testid="cadence-leak-note">{t('cadence.leakVsExceptions')}</p><p>{t('cadence.currentAt',{at:fmt.date(ready.asOf)})}</p>{!ready.rebates.valid&&<Notice tone="warn">{t('cadence.notReconciled')}</Notice>}
 {ready.needsReview&&<><Notice tone="warn" role="alert">{t('checks.review',{rows:ready.openIssues})}</Notice>
 <Checkbox label={t('checks.ack')} checked={reviewed===ready.id} onChange={e=>setReviewed(e.target.checked?ready.id:'')}/></>}
 <Button data-testid="cadence-prepare" variant={file?.id===ready.id?'secondary':'primary'} disabled={busy||(ready.needsReview&&reviewed!==ready.id)} onClick={()=>void operation(async()=>{setFile(undefined);await prepare(ready.id,false);await refresh();})}>{t('cadence.prepare')}</Button>{file?.id===ready.id&&<><span role="status" data-testid="cadence-file-state">{t(file.done?'common.fileDownloaded':'common.fileReady',{name:file.name})}</span><ButtonLink data-testid="cadence-download" variant="primary" href={file.url} download={file.name} onClick={()=>setFile(f=>f&&{...f,done:true})}>{t('cadence.download')}</ButtonLink></>}<ShareDocument key={ready.id} client={client} caps={shares?caps:[]} kind={ready.kind==='monthly'?'review_pack':'weekly_digest'} disabled={busy||(ready.needsReview&&reviewed!==ready.id)} what={()=>({kind:'report',id:ready.id,locale:getLocale(),acknowledge:reviewed===ready.id})}/>{shares&&ready.kind==='monthly'&&<CloseMonth client={client} version={version} check={{id:ready.id,month:ready.window.month,over:ready.window.to<=businessToday(),lines:ready.lines}} acknowledged={reviewed===ready.id} disabled={busy||(ready.needsReview&&reviewed!==ready.id)} onClosed={refresh}/>}</>:stamp&&<Notice tone="warn" role="status">{t('cadence.stale')}</Notice>}
 </>}</Card>{shares&&<ClosedMonths client={client} version={version}/>}</>;
}
const freshRecovery=():RecoveryInput=>({ledger:'',run:'',amount:'',reference:'',from:yearStart(),to:businessToday(),confirmed:false});
const ROI_COLUMNS:Record<RoiKind,{id:string;label:MessageKey;type?:'money'|'int'|'date'}[]>={findings:[{id:'id',label:'cadence.selectedFinding'},{id:'leak_id',label:'cadence.findings'},{id:'identified_cents',label:'cadence.found',type:'money'},{id:'recovered_cents',label:'cadence.recovered',type:'money'},{id:'updated_at',label:'cadence.recordedAt',type:'date'}],runs:[{id:'id',label:'cadence.selectedRun'},{id:'status',label:'cadence.status'},{id:'run_date',label:'cadence.recordedAt',type:'date'},{id:'affected_rows',label:'cadence.lines',type:'int'}],recoveries:[{id:'id',label:'cadence.recoveries'},{id:'evidence_ref',label:'cadence.evidence'},{id:'ledger_id',label:'cadence.selectedFinding'},{id:'run_id',label:'cadence.selectedRun'},{id:'amount_cents',label:'cadence.amount',type:'money'},{id:'period_start',label:'cadence.from',type:'date'},{id:'period_end',label:'cadence.to',type:'date'},{id:'recorded_at',label:'cadence.recordedAt',type:'date'},{id:'voided_at',label:'cadence.voidedAt',type:'date'}]};
function RoiView({client,caps,busy,version,operation,refresh}:Props){
 const [summary,setSummary]=useState<Results['roiV2']>(),[kind,setKind]=useState<RoiKind>(()=>roiKindFromHash()),[page,setPage]=useState<Results['roiRows']>(),[query,setQuery]=useState<GridQuery>({}),[form,setForm]=useState<RecoveryInput>(freshRecovery),[failed,setFailed]=useState(false);const request=useRef(0),manage=caps.includes('reconcile');
 async function load(offset=0,q=query){const n=++request.current;setFailed(false);try{const [a,b]=await Promise.all([client.call('roiV2',{}),client.call('roiRows',{kind,offset,grid:q})]);if(n===request.current){setSummary(a);setPage(b);}}catch{if(n===request.current)setFailed(true);}}
 useEffect(()=>{setQuery({});setPage(undefined);void load(0,{});return()=>{request.current++;};},[client,kind,version]);
 useEffect(()=>{const read=()=>{if(location.hash.startsWith('#reports-roi-'))setKind(roiKindFromHash());};window.addEventListener('hashchange',read);return()=>window.removeEventListener('hashchange',read);},[]);
 const update=(k:keyof RecoveryInput,v:unknown)=>setForm(f=>({...f,[k]:v,confirmed:false}));
 return <><Card title={t('cadence.roiTab')} data-testid="roi-v2"><p>{t('cadence.roiHelp')}</p><ButtonLink href="#margin" size="sm" icon="chart">{t('cadence.compareLeak')}</ButtonLink>{failed&&<Notice tone="warn" role="alert">{t('cadence.loadFailed')}</Notice>}{summary?<><Grid min={180}><StatTile label={t('cadence.found')} value={fmt.currency(summary.identifiedCents)}/><StatTile label={t('cadence.recovered')} value={fmt.currency(summary.recoveredCents)} valueProps={{'data-testid':'roi-recovered'}}/><StatTile label={t('cadence.linked')} value={fmt.currency(summary.linkedCents)}/><StatTile label={t('cadence.unlinked')} value={fmt.currency(summary.unlinkedCents)}/><StatTile label={t('cadence.exportedRuns')} value={fmt.int(summary.runs.exported)}/><StatTile label={t('cadence.sample')} value={fmt.currency(summary.sampleCents)}/></Grid>{!summary.consistent&&<Notice tone="warn">{t('cadence.inconsistent')}</Notice>}</>:!failed&&<Skeleton/>}
 <SectionTabs label={t('cadence.roiTab')} current={kind} onSelect={id=>setKind(id as RoiKind)} items={(['findings','runs','recoveries'] as const).map(id=>({id,href:'#reports-roi',label:t(id==='findings'?'cadence.findings':id==='runs'?'cadence.runs':'cadence.recoveries')}))}/>
 {page&&page.kind===kind&&<><DataGrid label={t('cadence.roiTab')} testId="roi-grid" rows={page.rows} rowKey={r=>String(r.id)} remote={{query,onQuery:q=>{setQuery(q);void load(0,q);},meta:page.grid,fetch:q=>client.call('roiRows',{kind,grid:q}).then(v=>v.grid)}} columns={[...ROI_COLUMNS[kind].map(c=>({id:c.id,name:t(c.label),type:c.type,value:(r:Record<string,unknown>)=>r[c.id]===null?null:String(r[c.id])})),...(manage?[{id:'actions',name:t('rebate.actions'),cell:(r:Record<string,unknown>)=>kind==='recoveries'?<Button size="sm" disabled={busy||r.voided_at!==null} onClick={()=>void operation(async()=>{setSummary(await client.call('roiVoid',{id:String(r.id)}));await refresh();})}>{t('cadence.void')}</Button>:<Button size="sm" disabled={busy||(kind==='runs'&&r.status!=='exported')} onClick={()=>update(kind==='runs'?'run':'ledger',String(r.id))}>{t('cadence.choose')}</Button>}]:[])]}/><Button disabled={busy||!page.offset} onClick={()=>void load(page.offset-50)}>{t('ops.previous')}</Button><Button disabled={busy||page.offset+50>=Number(page.grid.matched)} onClick={()=>void load(page.offset+50)}>{t('ops.next')}</Button></>}
 </Card>{manage&&<Card title={t('cadence.record')} data-testid="roi-form"><form onSubmit={e=>{e.preventDefault();void operation(async()=>{setSummary(await client.call('roiRecord',{input:form}));setForm(freshRecovery());await refresh();});}}><Grid><Field label={t('cadence.selectedFinding')}><input data-testid="roi-ledger" readOnly required value={form.ledger}/></Field><Field label={t('cadence.selectedRun')}><input data-testid="roi-run" readOnly required value={form.run}/></Field><Field label={t('cadence.amount')}><input data-testid="roi-amount" required inputMode="decimal" value={form.amount} onChange={e=>update('amount',e.target.value)}/></Field><Field label={t('cadence.evidence')}><input data-testid="roi-reference" maxLength={100} required value={form.reference} onChange={e=>update('reference',e.target.value)}/></Field><Field label={t('cadence.from')}><input type="date" required value={form.from} onChange={e=>update('from',e.target.value)}/></Field><Field label={t('cadence.to')}><input type="date" required value={form.to} onChange={e=>update('to',e.target.value)}/></Field></Grid><Field label={t('cadence.confirm')}><input data-testid="roi-confirm" required type="checkbox" checked={form.confirmed} onChange={e=>setForm(f=>({...f,confirmed:e.target.checked}))}/></Field><Button variant="primary" type="submit" disabled={busy||!form.confirmed||!form.ledger||!form.run}>{t('cadence.record')}</Button></form></Card>}</>;
}
const SCORE_COLUMNS:{id:string;key:MessageKey;type:'int'|'percent'|'date'}[]=[{id:'month',key:'cadence.month',type:'date'},{id:'lines',key:'cadence.lines',type:'int'},{id:'floorKnown',key:'cadence.floorKnown',type:'int'},{id:'floorMet',key:'cadence.floorMet',type:'int'},{id:'targetKnown',key:'cadence.targetKnown',type:'int'},{id:'targetMet',key:'cadence.targetMet',type:'int'},{id:'floorRate',key:'cadence.floorRate',type:'percent'},{id:'targetRate',key:'cadence.targetRate',type:'percent'},{id:'protectedPoints',key:'cadence.points',type:'int'},{id:'possiblePoints',key:'cadence.possible',type:'int'}];
function ScoreView({client,tier,busy,version,operation,refresh}:Props){
 const [value,setValue]=useState<Results['scorecard']>(),[input,setInput]=useState<ScoreInput>({view:'team'}),[query,setQuery]=useState<GridQuery>({}),[failed,setFailed]=useState(false),[consent,setConsent]=useState<boolean|null>(null);const seq=useRef(0);
 async function load(i=input,q=query,offset=0){const n=++seq.current;setFailed(false);try{const r=await client.call('scorecard',{...i,grid:q,offset});if(n===seq.current)setValue(r);}catch{if(n===seq.current)setFailed(true);}}
 useEffect(()=>{if(tier==='starter')return;void load();return()=>{seq.current++;};},[client,tier,version]);
 if(tier==='starter')return <Card title={t('cadence.scoreTab')}><Notice>{t('cadence.scoreNeedsPro')}</Notice></Card>;
 return <Card title={t('cadence.scoreTab')} description={t('cadence.scoreHelp')} data-testid="scorecard"><p>{t('cadence.openOnly')}</p>{failed&&<Notice tone="warn" role="alert">{t('cadence.loadFailed')}</Notice>}{!value&&!failed?<Skeleton/>:value&&<>
 <Grid><Field label={t('cadence.scoreTab')}><select data-testid="scorecard-view" value={input.view??'team'} disabled={busy} onChange={e=>{const i={...input,view:e.target.value as 'team'|'mine'};setInput(i);setQuery({});void load(i,{});}}><option value="team">{t('cadence.team')}</option>{value.optIn&&<option value="mine">{t('cadence.mine')}</option>}</select></Field><Field label={t('cadence.from')}><input data-testid="scorecard-from" type="date" value={input.from??value.from} onChange={e=>setInput(i=>({...i,from:e.target.value}))}/></Field><Field label={t('cadence.to')}><input data-testid="scorecard-to" type="date" value={input.to??value.to} onChange={e=>setInput(i=>({...i,to:e.target.value}))}/></Field></Grid>
 <Button disabled={busy} onClick={()=>{setQuery({});void load(input,{},0);}}>{t('cadence.check')}</Button><Checkbox label={t('cadence.optIn')} hint={t('cadence.optInHelp')} data-testid="scorecard-consent" checked={consent??value.optIn} disabled={busy||consent!==null} onChange={e=>{const optIn=e.target.checked;setConsent(optIn);void operation(async()=>{try{await client.call('scorecardOptIn',{optIn});const i={...input,view:'team' as const};setInput(i);setQuery({});await load(i,{});await refresh();}finally{setConsent(null);}});}}/>
 <Grid min={180}><StatTile label={t('cadence.floorRate')} value={value.total.floorRate===null?t('common.notApplicable'):fmt.percent(value.total.floorRate)}/><StatTile label={t('cadence.targetRate')} value={value.total.targetRate===null?t('common.notApplicable'):fmt.percent(value.total.targetRate)}/><StatTile label={t('cadence.points')} value={fmt.int(value.total.protectedPoints)} valueProps={{'data-testid':'scorecard-points'}}/><StatTile label={t('cadence.possible')} value={fmt.int(value.total.possiblePoints)}/></Grid>
 {value.undatedLines!=='0'&&<Notice tone="warn">{t('cadence.undated',{count:fmt.int(value.undatedLines)})}</Notice>}
 <DataGrid label={t('cadence.scoreTab')} testId="scorecard-grid" rows={value.rows} rowKey={(r:Record<string,unknown>)=>String(r.month)} remote={{query,onQuery:q=>{setQuery(q);void load(input,q);},meta:value.grid,fetch:q=>client.call('scorecard',{...input,grid:q}).then(v=>v.grid)}} columns={SCORE_COLUMNS.map(c=>({id:c.id,name:t(c.key),type:c.type,value:(r:Record<string,unknown>)=>r[c.id]===null?null:String(r[c.id])}))}/><Button disabled={busy||!value.offset} onClick={()=>void load(input,query,value.offset-50)}>{t('ops.previous')}</Button><Button disabled={busy||value.offset+50>=Number(value.grid.matched)} onClick={()=>void load(input,query,value.offset+50)}>{t('ops.next')}</Button>
 </>}</Card>;
}
