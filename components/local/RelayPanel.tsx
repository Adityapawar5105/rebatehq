"use client";
// Workspace sharing (chunk 7A) on the shared components (roadmap 8.3). Simple sharing (15 Dec 2026) moved it to Settings ›
// Sharing as a card on the page, without the inbox, shared references or comments. 8.4: the status shows in the card header without
// opening the inbox, a conflict uses the "bad" tone with its retry and discard actions beside it, and epoch, sequence and
// hash sit in a collapsed "Technical details". 8.5: the set-up card is its own component, placed under the Home work tabs.
import {useCallback,useEffect,useState} from 'react';
import type {VaultClient} from '@/lib/vault/client';
import type {Action,Commands,Results} from '@/lib/vault/protocol';
import type {RelayView} from '@/lib/relay/session';
import { fmt, msg, say, t, type MessageKey } from "@/lib/i18n";
import styles from './vault.module.css';
import {scrollToHeading} from './scroll';
import {Badge,Button,Card,Field,Notice,type Tone} from '@/components/ui/ui';
import {Icon} from '@/components/ui/Icon';
// Review R2 (R25): a key publication holds at most RELAY_LIMITS.devices (60) devices; warn from 50.
const DEVICE_LIMIT = 60, DEVICE_WARN = 50;
const RELAY_ROLE: Record<string, MessageKey> = { owner: "relay.role.owner", manager: "relay.role.manager", rep: "relay.role.rep", analyst: "relay.role.analyst" };
const relayRole = (r: string) => r in RELAY_ROLE ? t(RELAY_ROLE[r]) : r;
/** Team sharing S2b: the data packs this device holds a key for, by name. */
const PACK_NAME: Record<string, MessageKey> = { items: "share.pack.items", customers: "share.pack.customers", book: "share.pack.book", contracts: "share.pack.contracts", guards: "share.pack.guards", cost: "share.pack.cost", cost_floors: "share.pack.cost_floors", supplier: "share.pack.supplier", rules: "share.pack.rules", competitors: "share.pack.competitors", documents: "share.pack.documents", results: "share.pack.results" };
type Sync=RelayView['sync'];
const SYNC_TONE:Record<Sync['status'],Tone>={synced:'ok',pending:'warn',conflict:'bad'};
const SYNC_TEXT:Record<Sync['status'],MessageKey>={synced:'monitor.synced',pending:'monitor.pending',conflict:'monitor.conflict'};
/** How often the page asks the worker for the state it shows. */
const HEALTH_MS=5_000;
type RelayAction=Extract<Action,`relay${string}`>;
/** v2.6 gap 2: this browser remembers that the user dismissed the sharing set-up card (a preference, never business data). */
const onboardKey=(tenant:string,user:string)=>`rebatehq.relayOnboarding.dismissed:${tenant}:${user}`;
const dismissed=(tenant:string,user:string)=>{try{return localStorage.getItem(onboardKey(tenant,user))==="yes";}catch{return false;}};
type Local={identity:boolean;pending:boolean;lastSyncedAt:string|null;live?:{joined:string[];rings:number;statuses?:Record<string,string>}|null};

/** 8.5: "Turn on sharing" card, shown under the Home work tabs on Professional or Scale when the server has sharing on,
 *  this device has no key and the card was not dismissed. Both checks are local: the server flag comes from the page. */
export function RelayOnboarding({client,userId,tenantId,relayEnabled}:{client:VaultClient;userId:string;tenantId:string;relayEnabled:boolean}){
 // Stress test plan F19 (15 Dec 2026): the decision is exposed on a hidden marker (pending, shown, hidden), so a test waits
 // for the decision itself instead of sleeping and hoping the local check has answered.
 const [state,setState]=useState<'pending'|'shown'|'hidden'>('pending'),show=state==='shown',setShow=(v:boolean)=>setState(v?'shown':'hidden');
 useEffect(()=>{if(!relayEnabled||dismissed(tenantId,userId)){setShow(false);return;}let active=true;setState('pending');
  void client.call("relayLocal",{}).then(v=>{if(active)setShow(!v.identity);}).catch(()=>{if(active)setShow(false);});return()=>{active=false;};},[client,tenantId,userId,relayEnabled]);
 const marker=<span hidden data-testid="relay-onboarding-state" data-state={state}/>;
 if(!show)return marker;
 const later=()=>{try{localStorage.setItem(onboardKey(tenantId,userId),"yes");}catch{}setShow(false);};
 return <>{marker}<Card data-testid="relay-onboarding" headingId="relay-onboarding-heading" title={<span className={styles.row}><Icon name="users"/>{t("relay.onboard.title")}</span>}>
  <p>{t("relay.onboard.body")}</p>
  <p className={styles.muted}>{t("relay.onboard.notShared")}</p>
  <p className={styles.small}>{t("relay.onboard.steps")}</p>
  <div className={styles.row}>
   <Button variant="primary" data-testid="relay-onboarding-start" onClick={()=>{setShow(false);location.hash='settings-sharing';}}>{t("relay.onboard.start")}</Button>
   <Button variant="ghost" data-testid="relay-onboarding-dismiss" onClick={later}>{t("relay.onboard.later")}</Button>
  </div>
 </Card></>;
}

/** 8.5: after "Not now", Settings › Team and roles keeps one muted line with a link to Settings › Sharing. */
export function RelaySetupLine({client,userId,tenantId,relayEnabled}:{client:VaultClient;userId:string;tenantId:string;relayEnabled:boolean}){
 const [show,setShow]=useState(false);
 useEffect(()=>{if(!relayEnabled||!dismissed(tenantId,userId)){setShow(false);return;}let active=true;
  void client.call("relayLocal",{}).then(v=>{if(active)setShow(!v.identity);}).catch(()=>{if(active)setShow(false);});return()=>{active=false;};},[client,tenantId,userId,relayEnabled]);
 if(!show)return null;
 return <p className={styles.muted} data-testid="relay-setup-line">{t("relay.setupLine")}{" "}
  <Button size="sm" variant="ghost" onClick={()=>{location.hash="settings-sharing";}}>{t("relay.setupLink")}</Button></p>;
}

/**
 * Settings › Sharing (simple sharing, 15 Dec 2026): this device's sharing set-up, status and keys, on the page itself. The
 * shared inbox dialog, shared references and their comments were removed; quote approvals are in Quotes › Approval inbox.
 */
export function RelayPanel({client,onChange}:{client:VaultClient;userId:string;tenantId:string;relayEnabled:boolean;onChange:()=>Promise<void>}){
 const [view,setView]=useState<RelayView|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pin,setPin]=useState(''),[codes,setCodes]=useState<Record<string,string>>({}),[startCode,setStartCode]=useState(false);
 // Review R2 (flaw 3.2): a device is confirmed when the last signed epoch already carries its keys, when it is this device,
 // or when the code typed for it matches. A new or changed device's code is not shown here, so only the real device has it.
 const normal=(v:string)=>v.replace(/[\s-]/g,'').toLowerCase();
 // Simple sharing, part 2b: unless the Owner requires a device code check (or ticks it before starting), every device the
 // server lists for this workspace, which the Owner has approved, gets keys without typing its code.
 const auto=!!view&&(view.joined?!view.requireCode:!startCode);
 const confirmed=view?view.devices.filter(d=>auto||d.known||(d.deviceId===view.deviceId&&d.fingerprint===view.fingerprint)||normal(codes[d.deviceId]??'')===d.fingerprint).map(d=>d.deviceId):[];
 // PR 1.4: only with the device code check on is there something to do, and only for a computer that is new: its code is typed, and that lets it in.
 const newCode=!!view&&!auto&&view.devices.some(d=>!d.known&&d.deviceId!==view.deviceId);
 const [local,setLocal]=useState<Local|null>(null);
 const [health,setHealth]=useState<Results['shareHealth']|null>(null);
 const readLocal=useCallback(async()=>{try{setLocal(await client.call("relayLocal",{}));}catch{setLocal(null);}},[client]);
 // The page shows this panel only while sharing is on (or in the lab), so it loads at once.
 useEffect(()=>{let active=true;setBusy(true);setError('');
  void readLocal();void client.call('relayView',{}).then(v=>{if(active)setView(v);}).catch(e=>{if(active)setError(e instanceof Error&&e.message?e.message:msg("relay.sharingCouldNotFinish"));}).finally(()=>{if(active)setBusy(false);});
  return()=>{active=false;};
 },[client,readLocal]);
 // PR 3.3: the state on the screen is the state now. A local read, which does not count as the person being there (the idle lock).
 useEffect(()=>{let active=true;const read=()=>void client.call('shareHealth',{}).then(h=>{if(active)setHealth(h);}).catch(()=>undefined);read();const timer=setInterval(()=>{if(!document.hidden)read();},HEALTH_MS);return()=>{active=false;clearInterval(timer);};},[client]);
 async function run<K extends RelayAction>(action:K,data:Commands[K],message:string){
  setBusy(true);setError('');setNotice('');
  try{const value=await client.call(action,data) as RelayView;setView(value);setNotice(message);await onChange();return true;}
  catch(e){setError(e instanceof Error&&e.message?e.message:msg("relay.sharingCouldNotFinish"));try{setView(await client.call('relayView',{}));}catch{/* Keep the last confirmed view when offline. */}return false;}
  finally{setBusy(false);void readLocal();}
 }
 const sync:Sync|null=view?.sync??(local?.identity?{status:local.pending||!local.lastSyncedAt?'pending':'synced',lastSyncedAt:local.lastSyncedAt}:null);
 const rotate=(note:MessageKey)=>void run('relayRotate',{confirmations:view!.devices.filter(d=>confirmed.includes(d.deviceId)).map(d=>({deviceId:d.deviceId,fingerprint:d.fingerprint})),requireCode:startCode},msg(note));
 const checks=<>{auto?<DeviceList view={view!}/>:<DeviceChecks view={view!} codes={codes} setCodes={setCodes} confirmed={confirmed} disabled={busy}/>}</>;
 const joinForm=<form onSubmit={e=>{e.preventDefault();void run('relayJoin',{fingerprint:pin},msg("relay.note4"));}}><p>{t("relay.askATrustedAdministrator")}</p><Field label={t("relay.verifiedAdministratorFingerprint")}><input value={pin} onChange={e=>setPin(e.target.value)} autoComplete="off" required/></Field><Button variant="primary" type="submit" disabled={busy||!pin.trim()}>{t("relay.verifyAndJoinSharing")}</Button></form>;
 return <Card headingId="relay-title" title={t("relay.workspaceSharing2")} description={t("relay.shareAnEncryptedReference")}
  actions={sync&&<Badge tone={SYNC_TONE[sync.status]} data-testid="relay-card-status" title={sync.lastSyncedAt?t('monitor.lastSynced',{date:fmt.dateTime(sync.lastSyncedAt)}):t('monitor.neverSynced')}>{t(SYNC_TEXT[sync.status])}</Badge>}>
  <section className={styles.relayPanel} data-testid="relay-panel" aria-labelledby="relay-title" aria-busy={busy||(!view&&!error)}>
   <div className={styles.row}>
    {view&&<span data-testid="relay-sync-status"><Badge tone={SYNC_TONE[view.sync.status]}>{t(SYNC_TEXT[view.sync.status])}</Badge> {view.sync.lastSyncedAt?t('monitor.lastSynced',{date:fmt.dateTime(view.sync.lastSyncedAt)}):t('monitor.neverSynced')}</span>}
    {local?.live&&<span data-testid="relay-live" data-joined={local.live.joined.join(',')} data-rings={String(local.live.rings)} data-statuses={JSON.stringify(local.live.statuses??{})} />}
    {health&&health.mode!=='off'&&<span data-testid="share-health" data-mode={health.mode} title={t('relay.liveHint')}><Badge tone={health.mode==='live'?'ok':'info'} icon={health.mode==='live'?'checkCircle':undefined}>{t(health.mode==='live'?'relay.live':'relay.checking')}</Badge></span>}
   </div>
   {health?.last&&<p className={styles.muted} data-testid="share-health-last">{t('relay.lastUpdate',{packs:health.last.packs.map(p=>t(`share.pack.${p}` as MessageKey)).join(', '),date:fmt.dateTime(health.last.at)})}{' '}<span translate="no">{health.last.name}</span></p>}
   {error&&<Notice tone="bad" role="alert">{say(error)}</Notice>}
   <p role="status" aria-live="polite">{busy?t("relay.workingInTheEncrypted"):say(notice)}</p>
   {!view&&!busy&&<Button onClick={()=>void run('relayView',{},msg("relay.note1"))}>{t("relay.retrySharingStatus")}</Button>}
   {view&&<>
    {!view.registered?<><p>{t("relay.setUpASharing")}</p><Button variant="primary" disabled={busy} onClick={()=>void run('relayRegister',{},msg("relay.note2"))}>{t("relay.setUpThisSharing")}</Button></>:
    !view.joined?<>
     <p>{t("relay.yourDeviceFingerprint")}{" "}<code data-testid="relay-own-fingerprint">{view.fingerprint}</code></p>
     {view.canStart?<><label className={styles.row}><input type="checkbox" data-testid="relay-require-code" checked={startCode} disabled={busy} onChange={e=>setStartCode(e.target.checked)}/>{t("relay.requireCode")}</label>
      <p className={styles.muted}>{t("relay.requireCodeHint")}</p>
      <p>{t(startCode?"relay.beforeStartingVerifyEach":"relay.auto.startNoCodes")}</p>{checks}<Button variant="primary" disabled={busy||confirmed.length!==view.devices.length} onClick={()=>rotate("relay.note3")}>{t("relay.startWorkspaceSharing")}</Button></>:
     view.administratorFingerprint&&view.requireCode?joinForm:
     view.administratorFingerprint?<><p data-testid="relay-auto-waiting">{t(view.included?"relay.auto.joining":"relay.auto.waiting")}</p><Button variant="primary" disabled={busy} onClick={()=>void run('relayAuto',{},msg("relay.note5"))}>{t("relay.auto.checkNow")}</Button>
      <details className={styles.small}><summary>{t("relay.auto.verifyInstead")}</summary>{joinForm}</details></>:
     <><p>{t("relay.askYourAdministratorTo")}</p><Button variant="primary" disabled={busy} onClick={()=>void run('relayAuto',{},msg("relay.note5"))}>{t("relay.refreshSharingSetup")}</Button></>}
    </>:<>
     {view.rotationRequired&&(auto?<Notice tone="info" data-testid="relay-auto-rotation">{t("relay.auto.newDevices")}</Notice>:<Notice tone="warn" role="alert">{t(view.devices.some(d=>!d.known&&d.deviceId!==view.deviceId)?"relay.theMemberDeviceList":"relay.auto.newDevices")}</Notice>)}
     {view.pending&&<Notice tone={view.sync.status==='conflict'?'bad':'warn'} data-testid="relay-pending" actions={<>
      <Button size="sm" disabled={busy} onClick={()=>void run('relayRetry',{},msg("relay.note7"))}>{t("relay.retryPendingSend")}</Button>
      <Button size="sm" disabled={busy} onClick={()=>void run('relayDiscard',{},msg("relay.note8"))}>{t("relay.discardPendingCopy")}</Button></>}>{t("relay.aSendIsPending")}</Notice>}
     {view.rejected.length>0&&<Notice tone="bad" role="alert">{t("relay.signedOperationsWereRejected", { count: view.rejected.length })}</Notice>}
     {/* Stress test plan F3: an Owner always sees how new devices join, and where to change it. Automatic joining is only
         ever on because an Owner chose it in Who receives what; a grid without that choice keeps the code check. */}
     {view.grid&&view.grid.people.some(p=>p.userId===view.devices.find(d=>d.deviceId===view.deviceId)?.userId&&p.role==='owner')&&<Notice tone="info" data-testid="relay-join-mode" data-mode={view.requireCode?'code':'auto'}
      actions={<Button size="sm" onClick={()=>scrollToHeading('team-safety-heading')}>{t("relay.joinMode.change")}</Button>}>{t(view.requireCode?"relay.joinMode.code":"relay.joinMode.auto")}</Notice>}
     {view.grid&&view.grid.people.some(p=>p.userId===view.devices.find(d=>d.deviceId===view.deviceId)?.userId&&p.role==='owner')&&view.ownerDevices<2&&<Notice tone="warn" data-testid="relay-recovery-kit" title={t("relay.recoveryTitle")}>{t("relay.recoveryBody")}</Notice>}
     {view.grid&&<p className={styles.small} data-testid="relay-packs">{view.packs.length?t("relay.packsHeld",{packs:view.packs.map(p=>p in PACK_NAME?t(PACK_NAME[p]):p).join(', ')}):t("relay.packsNone")}</p>}
     {/* PR 5.1b: a new computer whose code is still to be typed is work to do, so it stands outside the closed part below. */}
     {!auto&&<>{newCode&&checks}{newCode&&['owner','manager'].includes(view.role)&&<Button variant="primary" data-testid="relay-let-in" disabled={busy||confirmed.length!==view.devices.length} onClick={()=>rotate("relay.letInDone")}>{t("relay.letIn")}</Button>}</>}
     <details className={styles.fold} data-testid="relay-support"><summary>{t("team.support")}</summary>
     <section aria-labelledby="relay-keys-heading"><h3 id="relay-keys-heading">{t("relay.deviceVerification")}</h3><p>{t("relay.yourFingerprint")}{" "}<code data-testid="relay-own-fingerprint">{view.fingerprint}</code></p>
      <details className={styles.small}><summary>{t("relay.techDetails")}</summary><p>{t("relay.currentVerificationHeadEpoch", { epoch: Number(view.head.epoch), sequence: Number(view.head.sequence) })}{" "}<code>{view.head.hash}</code>{t("relay.compareThisHeadWith")}</p></details>
      {!newCode&&checks}<p className={styles.muted}>{t("relay.revokeLostDevicesIn")}</p>
      <Button disabled={busy} onClick={()=>void run('relaySync',{},msg("relay.note6"))}>{t("relay.syncInbox")}</Button></section></details>
    </>}
   </>}
  </section>
 </Card>;
}
/** Simple sharing, part 2b: with no code check, the devices that get keys, by name. */
function DeviceList({view}:{view:RelayView}){
 return <ul className={styles.small} data-testid="relay-device-list">{view.devices.map(d=><li key={d.deviceId}>{t("relay.personRole",{name:d.label,role:relayRole(d.role)})}{d.deviceId===view.deviceId?" · "+t("relay.deviceThis"):""}</li>)}</ul>;
}
function DeviceChecks({view,codes,setCodes,confirmed,disabled}:{view:RelayView;codes:Record<string,string>;setCodes:(v:Record<string,string>)=>void;confirmed:string[];disabled:boolean}){
 return <fieldset className={styles.relayChecks} data-testid="relay-device-checks"><legend>{t("relay.verifiedDeviceFingerprints")}</legend><p>{t("relay.deviceCodeHelp")}</p>{view.devices.length>=DEVICE_WARN&&<p role="status" data-testid="relay-device-limit">{t("relay.deviceLimitNear",{count:String(view.devices.length),max:String(DEVICE_LIMIT)})}</p>}{view.devices.map(d=>{
  const name=t("relay.personRole",{name:d.label,role:relayRole(d.role)}),self=d.deviceId===view.deviceId&&d.fingerprint===view.fingerprint,ok=confirmed.includes(d.deviceId);
  return d.known||self?<p key={d.deviceId} data-testid="relay-device-known"><span>{name}</span><br/><span className={styles.muted}>{t(self?"relay.deviceThis":"relay.deviceKnown")}</span></p>
   :<Field key={d.deviceId} label={t("relay.deviceCodeFor",{name})} hint={ok?t("relay.deviceCodeMatches"):t("relay.deviceCodeNew")}><input data-testid="relay-device-code" autoComplete="off" spellCheck={false} disabled={disabled} value={codes[d.deviceId]??""} onChange={e=>setCodes({...codes,[d.deviceId]:e.target.value})}/></Field>;
 })}</fieldset>;
}
