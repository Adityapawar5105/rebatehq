import assert from 'node:assert/strict';
import {createPrivateKey,sign,randomUUID} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import pg from 'pg';
import {signInLocal,localUrl,localDatabaseUrl} from './vault-test-auth.mjs';
import {assertNoRelayPlaintext,scanRelayDatabase,RELAY_7A_TABLES} from './relay-privacy-scan.mjs';
import { seeUploads, unseen } from './readable-scan.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';
import { COST_PACKS, COST_SQL } from './cost-packs.mjs';
const auth=process.argv.includes('--auth'),channel=process.argv.find(v=>v.startsWith('--browser='))?.split('=')[1]??'chrome';
const base=process.env.VAULT_TEST_URL??'http://localhost:3100',route=auth?'/home':'/lab/vault';
localUrl(base,'Relay browser app');
const marker='RELAY-PRIVATE-'+randomUUID(),amount='9876543210.98',secret='relay-device-passphrase-'+randomUUID();
// Simple sharing (15 Dec 2026): approvals go through real quotes. The exception reason stays on the rep's device, and the
// quote total (203 x 49.87) is shared only encrypted; neither may reach the server or a log in plain text.
const markers=[marker,marker+'-reason',amount,'987654321098','9,876,543,210.98','10123.61','1012361','10,123.61','5000.00','500000',secret];
const checks={},failures=[],inspections=[],contexts=[],pages=[],actors=[],storageRequests=[],relayCalls=[];
/** The most reads one person made in any 60 seconds (the server allows 240), and the requests that were refused. */
function relayTraffic(){
 for(const person of new Set(relayCalls.map(c=>c.person))){const all=relayCalls.filter(c=>c.person===person),calls=all.filter(c=>c.kind!=='write'),reads=calls.map(c=>c.at);let most=0,from=0;for(let a=0,b=0;b<reads.length;b++){while(reads[b]-reads[a]>60000)a++;if(b-a+1>most){most=b-a+1;from=a;}}const kinds={};for(const c of calls.slice(from,from+most))kinds[c.kind]=(kinds[c.kind]??0)+1;
  console.log('Relay traffic, person '+person+': '+reads.length+' reads, at most '+most+' in a minute '+JSON.stringify(kinds)+'; refused: '+JSON.stringify(all.filter(c=>c.status>=400).slice(-12).map(c=>[c.kind,c.status,c.code??'none',new Date(c.at).toISOString().slice(11,19)])));}
}const storageUrl=process.env.NEXT_PUBLIC_SUPABASE_URL||'http://127.0.0.1:54321';let active=false,local=null,db=null;
const browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true});
const result={date:new Date().toISOString(),auth,channel,browser:browser.version(),checks,webSocketFrames:0};
// Next.js keeps a hidden route announcer (role alert) that reads out the page title after an in-app navigation, such as the
// #inbox-team redirect below (14 Dec 2026); it is not an app error, so it is left out of the alert check.
async function settled(page){await page.locator('[data-testid="relay-panel"][aria-busy="false"]').waitFor({state:'attached',timeout:60000});await page.getByRole('status').filter({hasText:'Working in the encrypted vault…'}).waitFor({state:'hidden',timeout:60000});const alerts=await page.getByRole('alert').and(page.locator(':not(#__next-route-announcer__)')).filter({hasText:/\S/}).allInnerTexts();assert.equal(alerts.length,0,'Relay UI reported an error (content suppressed)');}
// PR 1.2: an Owner's role change is one confirm, so Team and roles may send exactly this: one member's workspace access and role name.
const roleChange=(u,r)=>r.method()==='PATCH'&&/^\/api\/users\/[0-9a-f-]{36}$/.test(u.pathname)&&!u.search&&/^\{"role":"(owner|manager|analyst|rep)"(,"rebatehqRole":"[a-z_]{5,15}")?\}$/.test(r.postData()??'');
// PR 4.4: a browser without a vault asks once whether its person has a cloud copy: this computer's id, no body. Never again once the vault is there.
const cloudLooks=[0,0,0],hasVault=[false,false,false];
const cloudLook=(u,r,i)=>u.pathname==='/api/vault-sync/head'&&r.method()==='GET'&&!r.postData()&&/^\?device=[0-9a-f-]{36}$/.test(u.search)&&!hasVault[i]&&++cloudLooks[i]===1;
// The saved choice goes out by itself: the page says it is on its way, then the notice goes.
async function sentGrid(page){const table=page.getByTestId('share-grid');await page.getByTestId('share-grid-save').click();await table.getByTestId('sharing-waiting').waitFor();await table.getByTestId('sharing-waiting').waitFor({state:'detached',timeout:120000});await noAlert(page,'Who receives what');}
async function click(page,name){await page.getByRole('button',{name,exact:true}).click();await settled(page);}
// Simple sharing (15 Dec 2026): sharing is the Settings › Sharing page itself (no dialog). Opening it always reloads it.
async function open(page){await page.evaluate(()=>{location.hash='home';});await page.evaluate(()=>{location.hash='settings-sharing';});await page.getByTestId('relay-panel').waitFor();await settled(page);
 // PR 5.1b: codes and technical details are closed at first; for whoever has the team page the address opens it at its sharing part.
 const support=page.getByTestId('relay-support');if(await support.count()&&!await support.evaluate(d=>d.open))await support.locator('summary').first().click();}
// The parts of the team page that are closed at first.
async function part(page,hash,id){await page.evaluate(()=>{location.hash='home';});await page.evaluate(h=>{location.hash=h;},hash);await page.getByTestId(id).waitFor();}
async function close(){/* the page has no dialog to close */}
async function noAlert(page,what){const alerts=await page.getByRole('alert').and(page.locator(':not(#__next-route-announcer__)')).filter({hasText:/\S/}).allInnerTexts();assert.equal(alerts.length,0,what+' reported an error (content suppressed)');}
// A below-floor quote on the Playground's C-0001 (tier T08) and P-00001 (Valves), against the T08/Valves floor of 80.00.
async function exceptionQuote(page,quantity,price,reason){await page.evaluate(()=>{location.hash='quotes-new';});await page.getByTestId('quote-customer').fill('C-0001');await page.getByTestId('quote-customer').press('Enter');
 await page.getByRole('textbox',{name:'Quantity',exact:true}).fill(quantity);await page.getByTestId('add-sku').fill('P-00001');await page.getByTestId('add-sku').press('Enter');
 await page.getByTestId('price-1').waitFor();await page.getByTestId('price-1').fill(price);await page.getByRole('button',{name:'Update prices',exact:true}).click();
 await page.locator('[data-testid="quote"] tr[data-zone="red"]').waitFor();await page.getByTestId('exception-reason').fill(reason);await page.getByRole('button',{name:'Request exception',exact:true}).click();
 await page.locator('[data-testid="quote"][data-status="pending"]').waitFor();await page.getByTestId('quote-send-approval').waitFor({timeout:60000});await noAlert(page,'The quote');}
async function inbox(page){await page.evaluate(()=>{location.hash='home';});await page.evaluate(()=>{location.hash='quotes-inbox';});const card=page.getByTestId('quote-relay-inbox');await card.waitFor();await card.getByRole('button',{name:'Check for new requests',exact:true}).click();await page.locator('main [aria-busy="true"]').waitFor({state:'detached'}).catch(()=>{});await page.waitForTimeout(500);await noAlert(page,'The approval inbox');return card;}
try{
 await mkdir('test-results',{recursive:true});
 if(auth){assert.equal(process.env.RELAY_ENABLED,'true','Authenticated CI relay gate must be explicitly enabled');localDatabaseUrl(process.env.SEED_DATABASE_URL,'Relay test database');db=new pg.Client({connectionString:process.env.SEED_DATABASE_URL});await db.connect();}
 else{const compiled=await build({entryPoints:['scripts/relay-browser-db.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false});await writeFile('test-results/relay-browser-db.mjs',compiled.outputFiles[0].contents);local=await (await import('../test-results/relay-browser-db.mjs')).localRelayDatabase(storageUrl);db=local;}
 for(let i=0;i<3;i++){
  // Service workers are blocked: Playwright routes (identity, licence, relay seams) do not see requests a service worker answers.
  const context=await browser.newContext({viewport:{width:1365,height:900},serviceWorkers:"block"});contexts.push(context);
  // Main CI, 23 Dec 2026: "Sharing is unavailable" once, with nothing to say why. Which sharing requests were refused and how many there were, for
  // each person: the mode, the status and our own code only.
  const person=contexts.length-1;context.on('response',r=>{const u=new URL(r.url());if(u.pathname!=='/api/relay')return;const q=r.request(),kind=q.method()==='GET'?u.searchParams.get('mode'):'write',entry={person,at:Date.now(),kind,status:r.status()};relayCalls.push(entry);if(r.status()>=400)void r.json().then(b=>{entry.code=/^[A-Z_]{1,20}$/.test(b?.code??'')?b.code:'none';},()=>undefined);});
  if(auth)await seeUploads(context);
  context.on('request',r=>{if(unseen(r))failures.push('An upload of shared data could not be looked into');const mayLook=active&&cloudLook(new URL(r.url()),r,i);inspections.push(r.allHeaders().then(headers=>{assertNoRelayPlaintext([r.url(),headers,r.postDataBuffer()??''],markers,'request');const u=new URL(r.url());const chunk=/^\/storage\/v1\/object\/(authenticated\/)?relay-packs\/[0-9a-f-]{36}\/([a-z_]+)\/([0-9a-f-]{36})\/\d{1,3}$/.exec(u.pathname);if(chunk){storageRequests.push({page:i,pack:chunk[2],read:!!chunk[1],id:chunk[3]});}if(active&&!chunk){assert.equal(u.origin,new URL(base).origin,'Unexpected external request');if(u.pathname.startsWith('/api/'))assert.ok(u.pathname==='/api/licence'&&r.method()==='GET'||u.pathname==='/api/licence/devices'&&r.method()==='GET'&&!u.search&&!r.postData()||['/api/users','/api/invites'].includes(u.pathname)&&r.method()==='GET'&&!u.search&&!r.postData()||u.pathname==='/api/relay'&&['GET','POST'].includes(r.method())||roleChange(u,r)||mayLook,'Unexpected API in relay flow');}}).catch(e=>failures.push(/Private fixture content/.test(String(e?.message))?'Private fixture content reached the network':'Unapproved request reached the network: '+r.method()+' '+new URL(r.url()).pathname)));});
  context.on('console',m=>{inspections.push(Promise.all(m.args().map(a=>a.jsonValue())).then(args=>assertNoRelayPlaintext([m.text(),args],markers,'console')).catch(()=>failures.push('Private fixture content appeared in console output')));});
  const page=await context.newPage();pages.push(page);page.setDefaultTimeout(45000);page.on('pageerror',()=>failures.push('Unhandled relay page error'));
  // Review R2: every WebSocket frame the page reports is scanned for the private markers too. Playwright may not report a
  // socket a dedicated worker opens (the doorbell runs in the vault worker), so the count is recorded, not assumed.
  page.on('websocket',ws=>{const scan=f=>{result.webSocketFrames++;try{assertNoRelayPlaintext([String(f.payload)],markers,'websocket');}catch{failures.push('Private fixture content appeared in a WebSocket frame');}};ws.on('framesent',scan);ws.on('framereceived',scan);});
  if(auth)actors.push(await signInLocal(context,page,base,{...(i?{tenantId:actors[0].tenantId,role:i===1?'manager':'rep'}:{}),deviceId:randomUUID()}));
  else{
   const actor=local.actors[i];actors.push(actor);
   await context.addInitScript(a=>localStorage.setItem('rebatehq-device-v1:'+a.tenantId+':'+a.userId,a.deviceId),actor);
   // Simple sharing, part 2b: the lab's RELAY_ENABLED is off, so this lab-only flag turns on the automatic set-up and joining.
   await context.addInitScript(()=>{localStorage.setItem('rebatehq.lab.relayAuto','1');localStorage.setItem('rebatehq.lab.cloudCopies','1');/* PR 4.4: CI's server has cloud copies on, so this gate has too */});
   // Only the lab response is replaced in this test; no production auth bypass.
   await context.route('**/lab/vault',async r=>{const response=await r.fetch();const text=(await response.text()).replaceAll('synthetic-lab-user',actor.userId).replaceAll('synthetic-lab-workspace',actor.tenantId);await r.fulfill({response,body:text});});
   await context.route('**/api/licence?device=*',async r=>{const issued=Math.floor(Date.now()/1000),payload=JSON.stringify({v:1,sub:actor.userId,workspace:actor.tenantId,device:actor.deviceId,tier:'professional',state:'active',issued,expires:issued+3600,offlineUntil:issued+86400,reason:''});const key=createPrivateKey({key:Buffer.from(process.env.LICENCE_SIGNING_KEY,'base64'),format:'der',type:'pkcs8'});await r.fulfill({json:{payload,signature:sign(null,Buffer.from(payload),key).toString('base64')}});});
   await context.route('**/storage/v1/object/**',async r=>{const u=new URL(r.request().url()),path=u.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?relay-packs\//,'');const res=await local.storage(actor,r.request().method(),path,r.request().method()==='POST'?r.request().postDataBuffer():null);await r.fulfill({status:res.status,body:res.body?Buffer.from(res.body):'',headers:{'access-control-allow-origin':'*','content-type':'application/octet-stream'}});});
   await context.route('**/api/relay**',async r=>{try{const value=await local.handle(actor,r.request().method(),r.request().url(),r.request().method()==='POST'?r.request().postDataJSON():null);await r.fulfill({status:200,json:value});}catch(e){await r.fulfill({status:400,json:{code:e.code??'NETWORK',error:'Local relay harness rejected the operation'}});}});
  }
 }
 // CI #668 (24 Dec 2026): the page a person signed in on asks for a cloud copy too, and once it asked so late that it was counted with the page that
 // makes the vault. It gives way to a page of the app that runs nothing before anything is counted. The local run loads a page first as well, so that it goes the same way.
 if(!auth)for(const page of pages)await page.goto(base+route,{waitUntil:'commit'});
 for(const page of pages)await page.goto(base+'/api/health');
 active=true;
 // Simple sharing, part 2b (15 Dec 2026): a device sets up its own sharing key when its vault opens; nobody presses Set up.
 const createVault=async page=>{await page.goto(base+route);await page.getByLabel('Vault passphrase').fill(secret);await page.getByLabel('Type the passphrase again').fill(secret);await page.getByLabel(/^(Pricing Owner \(name\)|Your name)$/).fill('Synthetic local owner');await keepRecoveryCode(page); await page.getByRole('button',{name:'Create encrypted vault',exact:true}).click();await page.getByRole('button',{name:'Lock vault',exact:true}).waitFor();
  // PR 1.5: a member's empty vault waits for the team's data. This gate follows the sharing page itself, so it goes in without it; the
  // waiting screen has a gate of its own (scripts/test-invite-flow.mjs). It may already have let the person in.
  if(auth&&page!==pages[0]){const skip=page.getByTestId('waiting-skip');await skip.waitFor({timeout:20000}).then(()=>skip.click({timeout:5000})).catch(()=>{});await page.getByTestId('waiting').waitFor({state:'detached'});}};
 const until=async(what,ok,ms=300000)=>{const t=Date.now();while(!(await ok())){if(Date.now()-t>ms)throw new Error(what);await pages[0].waitForTimeout(3000);}};
 const [owner,manager,rep]=pages;
 // CI #662: a request that is not allowed fails the gate here, in the first minutes, not only at its end.
 const allowedSoFar=async()=>{for(let i=0;i<inspections.length;i++)await inspections[i];assert.deepEqual(failures,[]);};
 for(const page of [owner,manager]){await createVault(page);hasVault[pages.indexOf(page)]=true;}await allowedSoFar();
 // Simple sharing (15 Dec 2026): before sharing starts, the Owner loads the Playground (items, customers and prices for a
 // real quote), sets a T08/Valves floor of 80.00 and makes the manager a Sales Manager, who may approve quotes.
 await owner.evaluate(()=>{location.hash='home';});await owner.getByTestId('home-start').getByRole('button',{name:'Try the Playground',exact:true}).click();await owner.getByTestId('home-start').waitFor({state:'detached',timeout:240000});
 await owner.evaluate(()=>{location.hash='pricing';});for(const [label,value] of Object.entries({'Customer tier':'T08','Product category':'Valves','Start price':'120.00','Target price':'100.00','Floor price':'80.00'}))await owner.getByLabel(label,{exact:true}).fill(value);
 await owner.getByRole('button',{name:'Save guardrails',exact:true}).click();await owner.getByRole('status').filter({hasText:'Guardrails saved.'}).waitFor();
 await owner.evaluate(()=>{location.hash='settings-team';});
 if(auth){const who=String(actors[1].email??actors[1].userId).split('@')[0];await owner.getByRole('button',{name:'Assign a role to '+who,exact:true}).click();await owner.getByTestId('people-dialog-role').selectOption('sales_manager');await owner.getByTestId('people-dialog-save').click();}
 else{await owner.getByText('Add someone by sign-in ID',{exact:true}).click();const f=owner.locator('form').filter({has:owner.getByRole('button',{name:'Assign role',exact:true})});await f.getByLabel('Name',{exact:true}).fill('Synthetic manager');await f.getByLabel('Sign-in ID (from Team and invitations)',{exact:true}).fill(actors[1].userId);await f.getByLabel('Role',{exact:true}).selectOption('sales_manager');await f.getByRole('button',{name:'Assign role',exact:true}).click();}
 await owner.getByTestId('people-toast').waitFor();await noAlert(owner,'Team and roles');
 // With no device code check (the default), the Owner starts sharing without typing any code; the manager's device, which
 // set itself up when its vault opened, joins by itself on its next check.
 await until('The manager device did not set up its sharing key',async()=>{await open(owner);return (await owner.getByTestId('relay-device-list').locator('li').count())===2;});
 const pin=await owner.getByTestId('relay-own-fingerprint').innerText();
 assert.equal(await owner.getByTestId('relay-device-code').count(),0,'A device code is asked for with the check off');
 // The typed-code path the owner kept: with the check ticked before starting, the manager's device needs its code (read on
 // that device, never shown to the Owner) and Start waits for it. Unticked again, sharing starts with no code.
 await owner.getByTestId('relay-require-code').check();assert.equal(await owner.getByTestId('relay-device-code').count(),1,'The new device asks for no code with the check on');
 assert.ok(await owner.getByRole('button',{name:'Start workspace sharing',exact:true}).isDisabled(),'Sharing starts without the device code');
 {await open(manager);const code=await manager.getByTestId('relay-own-fingerprint').first().innerText();assert.ok(!(await owner.getByTestId('relay-device-checks').innerText()).includes(code),'A new device code is shown to the Owner');
  await owner.getByTestId('relay-device-code').fill(code);assert.ok(await owner.getByRole('button',{name:'Start workspace sharing',exact:true}).isEnabled(),'The typed code did not confirm the device');}
 await owner.getByTestId('relay-require-code').uncheck();
 await click(owner,'Start workspace sharing');
 await until('The manager did not join by itself',async()=>{await open(manager);return (await manager.getByTestId('relay-packs').count())>0;});
 checks.autoJoinWithoutCodes=true;
 // A device approved later: the rep opens a vault after sharing started. The Owner's device notices it, publishes new keys
 // by itself, and the rep's device joins, with nobody typing a code or pressing a button.
 await createVault(rep);hasVault[pages.indexOf(rep)]=true;await allowedSoFar();if(!auth)assert.deepEqual(cloudLooks,[1,1,1],'Each browser without a vault asks once for a cloud copy');
 await until('The rep did not receive keys by itself',async()=>{await open(rep);return (await rep.getByTestId('relay-packs').count())>0;},480000);
 checks.threeWorkerDeviceKeys=true;
 // Team sharing S2b: "Start workspace sharing" signs a format 2 grid. The Owner device holds every pack key; the rep's
 // device (a Sales Rep under the grid: no role in the Owner's vault) holds none with cost, in the UI and in the database.
 for(const page of pages)await page.getByTestId('relay-packs').waitFor();
 const ownerPacks=await owner.getByTestId('relay-packs').innerText(),repPacks=await rep.getByTestId('relay-packs').innerText(),costNames=/Item cost|Floors based on cost|Supplier terms|Rules, previews|Competitor|Leak and margin results/;assert.ok(repPacks.includes('Shared PDFs'));
 assert.ok(ownerPacks.includes('Item cost and cost basis'),'The Owner device lacks the cost pack');assert.ok(repPacks.includes('Book prices')&&!costNames.test(repPacks),'A rep device holds a cost pack key');
 const repCost=(await db.query(`SELECT count(*)::integer AS n FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ${COST_SQL}`,[actors[2].deviceId])).rows[0].n;
 assert.equal(repCost,0,'The server holds a cost pack wrap for the rep device');await owner.getByTestId('relay-recovery-kit').waitFor();
 checks.packKeysByRole=true;
 // Team sharing S3: starting sharing published every pack; each joiner fetched only the chunks of packs it holds.
 assert.ok(storageRequests.some(x=>!x.read),'The Owner published no pack chunk');
 assert.ok(storageRequests.some(x=>x.read&&x.page===2&&x.pack==='book'),'The rep did not receive the book prices');
 assert.ok(!storageRequests.some(x=>x.page===2&&COST_PACKS.includes(x.pack)),'decision 16: the rep device requested a cost chunk');
 // The second device is a Sales Manager under the grid (it approves quotes below), so it may receive cost; the rep may not.
 checks.packsPublishedAndReceived=true;
 // Team sharing S3: a receiving seat shows the shared sections as read-only with who shared them; the publisher does not.
 for(const [page,receiving] of [[pages[1],true],[pages[2],true],[pages[0],false]]){await close(page);await page.evaluate(()=>{location.hash='#pricing';});await page.locator('#local-content').waitFor();await page.waitForTimeout(800);
  if(receiving){await page.getByTestId('shared-banner').waitFor({timeout:30000});assert.match(await page.getByTestId('shared-banner').innerText(),/Shared by/);}else assert.equal(await page.getByTestId('shared-banner').count(),0,'The publisher sees a shared-data banner on its own data');
  await page.evaluate(()=>{location.hash='#home';});await open(page);}
 checks.sharedSeatsReadOnlyUi=true;
 // Team sharing S4: a new publish reaches a receiving seat with nobody pressing Sync. Against real Supabase the Realtime
 // doorbell must bring it within 45 s; in the lab (no Realtime server) the worker's 60-second poll does.
 {const shut=async()=>{/* no dialog since simple sharing */};
  const reopen=async p=>{await shut(p);await p.evaluate(()=>{location.hash='#home';});await open(p);};
  const versions=async page=>{await page.evaluate(()=>{location.hash='#home';});await page.evaluate(()=>{location.hash='#pricing';});const b=page.getByTestId('shared-banner');await b.waitFor({timeout:30000});const text=await b.innerText();return {book:Number((/Book prices, version (\d+)/.exec(text)||[])[1]||0),guards:Number((/Guardrails, version (\d+)/.exec(text)||[])[1]||0)};};
  if(auth){let joined=false;for(let i=0;i<20&&!joined;i++){await reopen(rep);const b=rep.getByTestId('relay-live');joined=!!(await b.count())&&(await b.getAttribute('data-joined')||'').split(',').includes('book');await shut(rep);if(!joined)await rep.waitForTimeout(3000);}assert.ok(joined,'The rep device never joined the book doorbell channel');}
  await shut(rep);const start=await versions(rep);assert.ok(start.book>0&&start.guards>0,'The rep has no book prices or guardrails before the live update');const before=start.guards;
  // S4b and simple sharing, part 2a (15 Dec 2026): a real change (one guardrail) goes out by itself, since PR 1.4 (22 Dec
  // 2026) five seconds after the last edit and with no button anywhere: only that pack is published, and the rep fetches only its chunk.
  if(await rep.getByTestId('live-dismiss').count())await rep.getByTestId('live-dismiss').click(); // a later copy while joining
  await shut(owner);await owner.evaluate(()=>{location.hash='#pricing';});
  for(const [label,value] of Object.entries({'Customer tier':'TS4B','Product category':'Valves','Start price':'120.00','Target price':'100.00','Floor price':'80.00'}))await owner.getByLabel(label,{exact:true}).fill(value);
  await owner.getByRole('button',{name:'Save guardrails',exact:true}).click();await owner.getByRole('status').filter({hasText:'Guardrails saved.'}).waitFor();
  const seen=storageRequests.length;
  {const w0=Date.now();while(!storageRequests.slice(seen).some(x=>!x.read&&x.page===0)&&Date.now()-w0<60000)await owner.waitForTimeout(500);result.editSentMs=Date.now()-w0;}
  assert.ok(storageRequests.slice(seen).some(x=>!x.read&&x.page===0),'The guardrail change was not sent by itself within a minute');
  const t0=Date.now();let after=before,now=start;while(after<=before&&Date.now()-t0<180000){await rep.waitForTimeout(3000);const text=await rep.getByTestId('shared-banner').innerText().catch(()=>'');now={book:Number((/Book prices, version (\d+)/.exec(text)||[])[1]||0),guards:Number((/Guardrails, version (\d+)/.exec(text)||[])[1]||0)};after=now.guards;}
  assert.ok(after>before,'The rep did not receive the new publish without pressing Sync');const took=Date.now()-t0;
  // PR 3.1: the open Pricing page shows the new floor by itself, and says who changed what. Cost is not named to a rep.
  await rep.locator('#local-content li').filter({hasText:'TS4B'}).filter({hasText:'80.00'}).waitFor({timeout:15000});
  const notice=await rep.getByTestId('live-update').innerText();assert.match(notice,/Guardrails updated by .+ (just now|at )/);assert.ok(!/cost/i.test(notice),'The notice names cost to a rep');
  await rep.getByTestId('live-dismiss').click();assert.equal(await rep.getByTestId('live-update').getAttribute('data-shown'),'no');checks.openScreensFollow=true;
  assert.equal(now.book,start.book,'A guardrail change published the book prices again');
  const fetched=storageRequests.slice(seen);
  assert.deepEqual([...new Set(fetched.filter(x=>!x.read).map(x=>x.pack))],['guards'],'The automatic publish sent packs that did not change');
  assert.deepEqual([...new Set(fetched.filter(x=>x.read&&x.page===2).map(x=>x.pack))],['guards'],'The rep fetched chunks of packs that did not change');
  if(auth){
   await reopen(rep);const badge=rep.getByTestId('relay-live');const live={live:await badge.count()?{joined:(await badge.getAttribute('data-joined')||'').split(',').filter(Boolean),rings:Number(await badge.getAttribute('data-rings')),statuses:await badge.getAttribute('data-statuses')}:null};await shut(rep);
   const q=async sql=>{try{return (await db.query(sql)).rows;}catch(e){return String(e.message).slice(0,160);}};
   const direct=await q("SELECT realtime.send(jsonb_build_object('v','0'),'pack','pack:'||'"+actors[0].tenantId+"'||':book',true) AS sent");await rep.waitForTimeout(8000);
   await reopen(rep);const after2=await badge.count()?Number(await badge.getAttribute('data-rings')):null;await shut(rep);
   console.log('Doorbell diagnostics:',JSON.stringify({directSend:direct,ringsAfterDirectSend:after2,publications:await q("SELECT pubname,puballtables,pubviaroot,pubinsert FROM pg_publication"),publicationTables:await q("SELECT pubname,schemaname,tablename FROM pg_publication_tables WHERE schemaname='realtime'"),slots:await q("SELECT slot_name,plugin,active FROM pg_replication_slots"),live:live&&live.live,policies:await q("SELECT policyname,cmd FROM pg_policies WHERE schemaname='realtime'"),messages:await q("SELECT event,private,count(*)::int AS n,max(inserted_at)::text AS last FROM realtime.messages WHERE topic LIKE 'pack:%' GROUP BY 1,2"),partitions:await q("SELECT count(*)::int AS n FROM pg_inherits WHERE inhparent='realtime.messages'::regclass")}));
   assert.ok(live&&live.live&&live.live.rings>0&&live.live.joined.includes('book'),'The Realtime doorbell did not ring on the rep device (see the diagnostics above)');
   assert.ok(took<45000,'The Realtime doorbell did not deliver within 45 s (took '+Math.round(took/1000)+' s)');
  }
  console.log('Live update reached the rep in '+Math.round((Date.now()-t0)/1000)+' s ('+(auth?'Realtime doorbell':'lab poll')+').');
  // PR 1.4: an edit followed at once by Lock vault still reaches the team, while the Owner's vault stays locked.
  const guard=async(floor,tier='TS4B')=>{await owner.evaluate(()=>{location.hash='#home';});await owner.evaluate(()=>{location.hash='#pricing';});for(const [label,value] of Object.entries({'Customer tier':tier,'Product category':'Valves','Start price':'120.00','Target price':'100.00','Floor price':floor}))await owner.getByLabel(label,{exact:true}).fill(value);
   await owner.getByRole('button',{name:'Save guardrails',exact:true}).click();await owner.getByRole('status').filter({hasText:'Guardrails saved.'}).waitFor();};
  const newer=async(than,ms,what,page=rep)=>{const from=Date.now();for(;;){const v=(await versions(page)).guards;if(v>than)return v;if(Date.now()-from>ms)throw Error(what);await page.waitForTimeout(2000);}};
  await guard('81.00');await owner.getByRole('button',{name:'Lock vault',exact:true}).click();await owner.getByRole('button',{name:'Unlock vault',exact:true}).waitFor();
  const locked=await newer(after,180000,'An edit made just before locking did not reach the rep');assert.ok(await owner.getByRole('button',{name:'Unlock vault',exact:true}).isVisible(),'The Owner vault opened by itself');checks.lockSendsLastEdit=true;
  // PR 3.4: with the Owner's vault locked nobody sends, and the rep's page says who the last update came from and when new ones arrive.
  if(!auth)local.skipAhead(180000);await rep.evaluate(()=>{location.hash='#pricing';});const closed=rep.getByTestId('shared-banner-closed');await closed.waitFor({timeout:360000});
  assert.match(await closed.innerText(),/^Last update from .+: .+\. New changes arrive when .+ opens RebateHQ\.$/);
  await owner.getByLabel('Vault passphrase').fill(secret);await owner.getByRole('button',{name:'Unlock vault',exact:true}).click();await owner.getByRole('button',{name:'Lock vault',exact:true}).waitFor();
  await closed.waitFor({state:'detached',timeout:240000});checks.senderClosed=true;
  // PR 1.4: a copy that arrives damaged is not used; the rep's device asks for a fresh one and gets it, and nobody presses anything.
  {const storageIds=new Set(storageRequests.filter(x=>x.read&&x.page===2).map(x=>x.id));let bad=null,hits=0;await contexts[2].route('**/storage/v1/object/authenticated/relay-packs/*/guards/**',async r=>{if(r.request().method()!=='GET')return r.fallback();const id=r.request().url().split('/').at(-2);
    if(!bad&&!storageIds.has(id))bad=id;if(id!==bad)return r.fallback();hits++;const res=auth?await r.fetch():null,body=auth?await res.body():Buffer.from((await local.storage(actors[2],'GET',new URL(r.request().url()).pathname.replace(/^.*relay-packs\//,''),null)).body);const x=Buffer.from(body);x[x.length-1]^=1;
    await r.fulfill({status:200,body:x,headers:{'access-control-allow-origin':'*','content-type':'application/octet-stream'}});});
   await guard('82.00');const from=Date.now();let told=false,now=locked;
   while(now<=locked){if(Date.now()-from>360000)throw Error('No fresh copy arrived after a damaged one');now=(await versions(rep)).guards;told||=await rep.getByTestId('shared-banner-awaited').count()>0;await rep.waitForTimeout(1500);}
   assert.ok(hits>0,'No copy was damaged');assert.ok(told,'The rep was not told that a fresh copy is on its way');assert.ok(now>=locked+2,'The damaged version was used');assert.equal(await rep.getByTestId('shared-banner-awaited').count(),0);
   result.freshCopyMs=Date.now()-from;await contexts[2].unroute('**/storage/v1/object/authenticated/relay-packs/*/guards/**');checks.freshCopyByItself=true;}
  // PR 3.2: the Owner raises the floor while the rep is typing a price. The typed price stays, nothing can be sent until the rep answers, and
  // the kept price is checked against the new floor.
  await rep.evaluate(()=>{location.hash='quotes-new';});await rep.getByTestId('quote-customer').fill('C-0001');await rep.getByTestId('quote-customer').press('Enter');
  await rep.getByRole('textbox',{name:'Quantity',exact:true}).fill('3');await rep.getByTestId('add-sku').fill('P-00001');await rep.getByTestId('add-sku').press('Enter');await rep.getByTestId('price-1').waitFor();
  assert.equal(await rep.getByTestId('quote-changes').count(),0,'A new quote already says that prices changed');
  // PR 3.2b: the item has a cost on the Owner's side, so the book price needs no approval, though the rep's computer holds no cost.
  await rep.locator('[data-testid="quote"] tr[data-zone="green"]').waitFor();await rep.getByTestId('price-1').fill('95.00');await rep.getByTestId('quote-unsaved').waitFor();
  const managerHad=(await versions(manager)).guards;await guard('97.00','T08');await rep.getByTestId('quote-changes').waitFor({timeout:180000});
  const said=await rep.getByTestId('quote-changes').innerText();assert.match(said,/P-00001: The target or floor price changed\./);assert.ok(!/cost/i.test(said),'The notice names cost to a rep');
  assert.equal(await rep.getByTestId('price-1').inputValue(),'95.00','The typed price was replaced');assert.ok(await rep.getByTestId('quote-submit').isDisabled(),'The quote can be sent before the rep has answered');
  assert.equal(await rep.getByTestId('quote-update-lines').count(),0,'There is no new book price to take');await rep.screenshot({path:'test-results/relay-open-quote.png',fullPage:true});
  await rep.getByTestId('quote-keep-prices').click();await rep.getByTestId('quote-changes').waitFor({state:'detached'});assert.equal(await rep.getByTestId('price-1').inputValue(),'95.00');
  await rep.locator('[data-testid="quote"] tr[data-zone="red"]').getByText('Red: below floor',{exact:true}).waitFor();await rep.getByTestId('exception-reason').waitFor();await noAlert(rep,'The open quote');
  await guard('80.00','T08');checks.openQuoteAsks=true;
  // The approvals below quote against 80.00 on every device. A change that lands while someone submits is refused, as it should be (CI, 23 Dec 2026), so
  // it is waited for first, on both devices; that also times a second receiver.
  const lowered=Date.now();await newer(managerHad+1,auth?45000:180000,'The manager did not receive the lowered floor',manager);await newer(managerHad+1,auth?45000:180000,'The rep did not receive the lowered floor',rep);console.log('The lowered floor reached the manager in '+Math.round((Date.now()-lowered)/1000)+' s.');
  // PR 3.3: Settings › Sharing says how changes arrive, which came last and from whom, and the worker has timed them (numbers only).
  await reopen(rep);await rep.getByTestId('share-health').waitFor();assert.ok((auth?['live','checking']:['checking']).includes(await rep.getByTestId('share-health').getAttribute('data-mode')));
  const last=await rep.getByTestId('share-health-last').innerText();assert.match(last,/^Last update received: Guardrails, .+ from .+/);assert.ok(!/cost/i.test(last),'The status names cost to a rep');checks.shareHealth=true;
  for(const page of [owner,rep])await reopen(page);}
 checks.liveUpdate=true;
 // Team chat and record threads were retired on 14 Dec 2026: the old Inbox pages open Inbox › Sharing, the shared inbox has
 // no Threads tab, and there is no unread badge. Approvals and shared references (below) are unchanged.
 // Simple sharing (15 Dec 2026): the Inbox section is gone; every old Inbox address opens Settings › Sharing.
 {for(const hash of ['inbox','inbox-sharing','inbox-team','inbox-for-you']){
   await owner.evaluate(()=>{location.hash='home';});await owner.evaluate(h=>{location.hash=h;},hash);
   await owner.waitForFunction(()=>location.hash==='#settings-team',null,{timeout:30000});
   await owner.getByTestId('relay-panel').waitFor();
   assert.equal(await owner.getByTestId('team-conversation').count(),0,`#${hash} still shows team chat`);
  }
  assert.equal(await owner.getByTestId('nav-badge').count(),0,'An inbox unread badge is still shown');
  assert.equal(await owner.locator('nav a[href="#inbox"]').count(),0,'The Inbox section is still in the sidebar');
  await open(owner);
  assert.equal(await owner.getByRole('tab',{name:/^Threads and tasks/}).count(),0,'The shared inbox still has a Threads tab');}
 checks.chatRetiredUi=true;
 for(const page of pages){await open(page);await page.getByTestId('relay-sync-status').filter({hasText:'Synced'}).waitFor();assert.ok((await page.getByTestId('relay-sync-status').innerText()).includes('Last synced:'));}checks.syncIndicator=true;
 // Shared references and their comments were removed (simple sharing, 15 Dec 2026).
 assert.equal(await owner.getByRole('tab',{name:'Share a reference',exact:true}).count()+await owner.getByLabel('Comment',{exact:true}).count(),0,'Settings › Sharing still offers shared references or comments');checks.referencesRemoved=true;
 // Quote approvals between devices, in Quotes (simple sharing, 15 Dec 2026). The rep's 10,123.61 exception needs two levels.
 await exceptionQuote(rep,'203','49.87',marker+'-reason');
 const choices=await rep.getByTestId('quote-approver-1').locator('option').evaluateAll(o=>o.map(x=>x.value).filter(Boolean));
 assert.ok(choices.includes(actors[0].userId)&&choices.includes(actors[1].userId)&&!choices.includes(actors[2].userId),'The approver list is wrong or offers the rep themself');
 await rep.getByTestId('quote-approver-1').selectOption(actors[0].userId);await rep.getByTestId('quote-approver-2').selectOption(actors[1].userId);
 await rep.getByTestId('quote-send-approval').getByRole('button',{name:'Send for approval',exact:true}).click();await rep.getByTestId('quote-check-decision').waitFor({timeout:60000});await noAlert(rep,'Send for approval');
 checks.noSelfApproval=true;
 {const m=await inbox(manager);assert.equal(await m.getByTestId('quote-relay-list').count(),0,'The second-level manager could decide before the Pricing Owner');}checks.orderedLevels=true;
 {const o=await inbox(owner);const row=o.getByTestId('quote-relay-list').locator('tbody tr').filter({hasText:'1 of 2'});await row.waitFor({timeout:60000});
  await row.getByRole('button',{name:'Approve exception',exact:true}).click();await owner.getByText('Approved. The quote updates',{exact:false}).waitFor();await noAlert(owner,'Approve level 1');}
 {const m=await inbox(manager);const row=m.getByTestId('quote-relay-list').locator('tbody tr').filter({hasText:'2 of 2'});await row.waitFor({timeout:60000});
  await row.getByRole('button',{name:'Approve exception',exact:true}).click();await manager.getByText('Approved. The quote updates',{exact:false}).waitFor();await noAlert(manager,'Approve level 2');}
 await rep.getByTestId('quote-check-decision').click();await rep.locator('[data-testid="quote"][data-status="approved"]').waitFor({timeout:60000});await noAlert(rep,'Check for a decision');
 checks.twoLevelApproval=true;
 // One-level boundary: 5,000.00 needs one approver, and the asker's own request never shows in their own inbox.
 await exceptionQuote(manager,'100','50.00',marker+'-reason');assert.equal(await manager.getByTestId('quote-approver-2').count(),0,'5,000.00 asked for a second level');
 await manager.getByTestId('quote-approver-1').selectOption(actors[0].userId);await manager.getByTestId('quote-send-approval').getByRole('button',{name:'Send for approval',exact:true}).click();await manager.getByTestId('quote-check-decision').waitFor({timeout:60000});
 {const m=await inbox(manager);assert.equal(await m.getByTestId('quote-relay-list').count(),0,'The asker sees their own request in their Approval inbox');}
 {const o=await inbox(owner);const row=o.getByTestId('quote-relay-list').locator('tbody tr').filter({hasText:'1 of 1'});await row.waitFor({timeout:60000});await row.getByRole('button',{name:'Approve exception',exact:true}).click();await owner.getByText('Approved. The quote updates',{exact:false}).waitFor();}
 await manager.evaluate(()=>{location.hash='quotes-history';});await manager.getByRole('table',{name:'Quote history',exact:true}).locator('tbody tr').filter({hasText:'$5,000.00'}).getByRole('button').first().click();
 await manager.getByTestId('quote-check-decision').click();await manager.locator('[data-testid="quote"][data-status="approved"]').waitFor({timeout:60000});checks.oneLevelBoundary=true;
 // Reload must recover this device's keys and sharing history from encrypted OPFS.
 await owner.reload();await owner.getByLabel('Vault passphrase').fill(secret);await owner.getByRole('button',{name:'Unlock vault',exact:true}).click();await owner.getByRole('button',{name:'Lock vault',exact:true}).waitFor();await open(owner);
 assert.equal(await owner.getByTestId('relay-own-fingerprint').first().innerText(),pin,'The reloaded device has a different sharing key');await owner.getByTestId('relay-sync-status').filter({hasText:'Synced'}).waitFor();checks.reloadEncryptedKeys=true;
 // PR 3.5: everyone can read who changed what, with the old and the new value; the Owner can put the old one back, and the rep gets it like any edit.
 {const line=page=>page.getByTestId('history-grid').locator('tbody tr').filter({hasText:'TS4B'}).filter({hasText:'80.00'}).filter({hasText:'81.00'}).first(); // the edit from 80.00 to 81.00; the floor is 82.00 now
  await open(rep);await line(rep).waitFor();assert.equal(await rep.getByTestId('history-restore').count(),0,'A rep can put a value back');
  assert.ok(!/Item cost and cost basis|Floors based on cost|Vendor cost|Cost basis/i.test(await rep.getByTestId('change-history').innerText()),'The history names cost to a rep');
  await part(owner,'settings-sharing-history','history-grid');const row=line(owner);await row.waitFor();await owner.getByTestId('change-history').screenshot({path:'test-results/relay-change-history.png'});await row.getByTestId('history-restore').click();
  await owner.getByTestId('history-status').filter({hasText:'is back'}).waitFor();await noAlert(owner,'Restore');
  await rep.evaluate(()=>{location.hash='#pricing';});await rep.locator('#local-content li').filter({hasText:'TS4B'}).filter({hasText:'80.00'}).waitFor({timeout:180000});checks.changeHistory=true;
  // PR 5.4: Pricing and Quotes say when somebody last changed a price, and who.
  const label=/^Prices updated (just now|\d+ minutes? ago) by \S/;for(const hash of ['pricing','quotes-check']){await rep.evaluate(h=>{location.hash=h;},hash);await rep.getByTestId('price-label').waitFor();assert.match(await rep.getByTestId('price-label').innerText(),label);}await rep.screenshot({path:'test-results/relay-price-label.png'});
  await owner.evaluate(()=>{location.hash='pricing';});await owner.getByTestId('price-label').filter({hasText:/by you$/}).waitFor();checks.priceLabel=true;}
 // PR 6.1: the Sales Manager, who imported nothing, reads the Owner's results: the same totals to the cent, on Margin and on Home. The rep has no
 // page for them, and no invoice number of the Owner's sales has left the Owner's browser (requests are scanned below).
 {await owner.evaluate(()=>{location.hash='margin';});const shown=(await owner.getByTestId('leak-total').innerText()).trim();assert.match(shown,/^\$[1-9]/);await owner.evaluate(()=>{location.hash='home';});const recent=(await owner.getByTestId('cash-leak-value').innerText()).trim();
  await manager.evaluate(()=>{location.hash='margin';});await manager.getByTestId('team-results').waitFor({timeout:240000});assert.equal((await manager.getByTestId('results-leak').innerText()).trim(),shown,'The Sales Manager sees another leak total than the Owner');assert.equal((await manager.getByTestId('results-leak-recent').innerText()).trim(),recent);
  await manager.getByTestId('results-findings').locator('tbody tr').first().waitFor();await manager.getByTestId('results-tab-recent').click();await manager.getByTestId('results-findings').locator('tbody tr').first().locator('button').last().click();await manager.locator('dialog[open]').getByText('The invoices behind these figures are not shared.').waitFor();await manager.screenshot({path:'test-results/relay-team-results.png',fullPage:true});await manager.keyboard.press('Escape');
  await manager.evaluate(()=>{location.hash='home';});assert.equal((await manager.getByTestId('team-leak-value').innerText()).trim(),recent);await manager.screenshot({path:'test-results/relay-team-leak.png'});
  await owner.evaluate(()=>{location.hash='margin';});await owner.getByTestId('results-mine').waitFor();assert.equal(await rep.getByRole('link',{name:'Margin',exact:true}).count(),0);assert.equal(await rep.getByTestId('team-leak').count(),0);
  await assert.rejects(rep.evaluate(()=>window.__vaultClient?.call?.('resultsState',{})??Promise.reject(new Error('no direct access'))));checks.teamResults=true;}
 // Team sharing S3a: the Owner's grid screen shows the cost lock, previews a change, and what is saved
 // goes out by itself (PR 1.2): no draft and no second step.
 await part(owner,'settings-grid','share-grid');
 assert.equal(await owner.getByTestId('share-grid-lock-sales_rep-cost').count(),1,'The cost lock is missing for Sales Reps');
 await owner.getByTestId('share-grid-sales_rep-contracts').uncheck();await owner.getByTestId('share-grid-changes').filter({hasText:'will stop receiving'}).waitFor();
 await sentGrid(owner);
 {const held=async on=>{await open(rep);return (await rep.getByTestId('relay-packs').innerText()).includes('Customer contract prices')===on;};
  await until('The rep still holds the contract prices the Owner stopped sending',()=>held(false),120000);
  await owner.getByTestId('share-grid-sales_rep-contracts').check();await sentGrid(owner);await until('The rep did not get the contract prices back',()=>held(true),120000);}
 // PR 6.2: the Owner keeps the sample's supplier claims. The Sales Manager sees cost and still not these, until the Owner ticks them; then the
 // claims with what is owed, read only; and when the tick is taken away, the copy goes from their computer. The rep never has them.
 {await owner.evaluate(()=>{location.hash='rebates-claims';});await owner.getByTestId('claims-mine').waitFor({timeout:120000});
  await manager.evaluate(()=>{location.hash='rebates-claims';});await manager.getByTestId('supplier-section').waitFor();assert.equal(await manager.getByTestId('team-claims').count(),0,'A Sales Manager reads supplier claims nobody ticked');
  await part(owner,'settings-grid','share-grid');await owner.getByTestId('share-grid-sales_manager-supplier').check();await sentGrid(owner);await manager.getByTestId('team-claims').waitFor({timeout:240000});
  assert.equal((await manager.getByTestId('team-claims-open').innerText()).trim(),'$1,450.00');const grid=manager.getByTestId('team-claims-grid');await grid.getByRole('row').filter({hasText:'HAR-2026-Q3'}).filter({hasText:'$350.00'}).filter({hasText:'days past due'}).waitFor();
  await grid.getByRole('button',{name:'Open claim HAR-2026-Q3'}).click();await manager.getByTestId('team-claim').getByText('CM-3098').waitFor();assert.equal((await manager.getByTestId('team-claim-tiers').innerText()).trim(),'4% from $0.00');assert.equal(await manager.getByTestId('supplier-section').count(),0,'A reader is invited to keep a list nobody else sees');assert.equal(await manager.getByTestId('team-claim').getByRole('textbox').count(),0,'A claim to read has a field to fill in');await manager.screenshot({path:'test-results/relay-team-claim.png'});await manager.keyboard.press('Escape');await manager.screenshot({path:'test-results/relay-team-claims.png',fullPage:true});
  await noAlert(manager,'The shared claims');assert.ok(await manager.getByTestId('team-claims').getByText('Sample data').first().isVisible(),'Made-up claims without their label');
  await owner.getByTestId('share-grid-sales_manager-supplier').uncheck();await sentGrid(owner);await manager.getByTestId('team-claims').waitFor({state:'detached',timeout:240000});
  await rep.evaluate(()=>{location.hash='rebates-claims';});await rep.waitForTimeout(500);assert.equal(await rep.getByTestId('team-claims').count(),0);checks.teamClaims=true;}
 // PR 6.3: the Owner shares a quote and a leak report. Before each, the button says who gets it. The Sales Manager reads both, without the invoices; the
 // rep the quote only, and not even that there is another. What the Owner takes back goes from their screens by itself.
 {const share=async(kind,to,not)=>{await owner.getByTestId('share-document').click();const ask=owner.locator('dialog[open]');const said=await ask.getByTestId('share-document-to').innerText();assert.match(said,to,kind);if(not)assert.match(await ask.innerText(),not);await owner.screenshot({path:'test-results/relay-share-'+kind+'.png'});await ask.getByTestId('share-document-yes').click();await owner.getByTestId('share-document-done').waitFor({timeout:60000});await noAlert(owner,'Sharing a document');};
  await owner.evaluate(()=>{location.hash='quotes-new';});await owner.getByTestId('quote-customer').fill('C-0001');await owner.getByTestId('quote-customer').press('Enter');await owner.getByRole('textbox',{name:'Quantity',exact:true}).fill('2');await owner.getByTestId('add-sku').fill('P-00001');await owner.getByTestId('add-sku').press('Enter');await owner.getByTestId('price-1').waitFor();
  assert.equal(await owner.getByTestId('share-document').count(),0,'A draft can be shared');await owner.getByTestId('quote-submit').click();await owner.locator('[data-testid="quote"][data-status="submitted"]').waitFor();await share('quote',/^2 people will receive it/);
  await owner.evaluate(()=>{location.hash='reports-leak';});await share('report',/^1 person will receive it/,/Invoice numbers, invoice lines and file names are left out/);
  const rows=page=>page.getByTestId('documents-grid').locator('tbody tr'),read=async(page,name)=>{const [file]=await Promise.all([page.waitForEvent('download'),rows(page).filter({hasText:name}).getByTestId('document-open').click()]);const chunks=[];for await(const c of await file.createReadStream())chunks.push(c);return Buffer.concat(chunks).toString('latin1');};
  await manager.evaluate(()=>{location.hash='reports-documents';});await rows(manager).filter({hasText:'Margin Leak Report'}).waitFor({timeout:240000});assert.equal(await rows(manager).count(),2);const report=await read(manager,'Margin Leak Report');assert.ok(report.startsWith('%PDF-')&&report.includes('version for the team')&&!report.includes('playground-sales'),'The shared report is not the version for the team');await noAlert(manager,'Shared documents');await manager.screenshot({path:'test-results/relay-documents.png',fullPage:true});
  await rep.evaluate(()=>{location.hash='reports-documents';});await rows(rep).filter({hasText:'Quote'}).waitFor({timeout:240000});await rep.waitForTimeout(3000);assert.equal(await rows(rep).count(),1);assert.ok(!/leak|shows cost|report/i.test(await rep.getByTestId('documents-grid').innerText()),'A rep learns of a document with cost');assert.ok((await read(rep,'Quote')).startsWith('%PDF-'));assert.equal(await rep.getByTestId('document-take-back').count(),0);await rep.screenshot({path:'test-results/relay-documents-rep.png',fullPage:true});
  await owner.evaluate(()=>{location.hash='reports-documents';});await rows(owner).filter({hasText:'Quote'}).getByTestId('document-take-back').waitFor();await owner.screenshot({path:'test-results/relay-documents-owner.png',fullPage:true});await rows(owner).filter({hasText:'Quote'}).getByTestId('document-take-back').click();await owner.getByTestId('document-take-back-yes').click();await rows(rep).first().waitFor({state:'detached',timeout:240000});await rows(manager).filter({hasText:'Quote'}).waitFor({state:'detached',timeout:240000});assert.equal(await rows(manager).count(),1);await part(owner,'settings-grid','share-grid');checks.sharedDocuments=true;}
 // PR 6.4: the Owner closes last month. The Sales Manager, who imported nothing, gets the same figures and the same check code without loading the page
 // again; the review pack goes with it, and an Owner who would take it back is told what it is. The rep has no page for it.
 {const row=page=>page.getByTestId('closed-months-grid').locator('tbody tr').first();await owner.evaluate(()=>{location.hash='reports-review';});await owner.getByTestId('closed-months').waitFor();await owner.getByTestId('cadence-check').click();await owner.getByTestId('cadence-prepare').waitFor({timeout:120000});
  const ack=owner.getByRole('checkbox',{name:'I understand this report has unresolved checks.'});if(await ack.count())await ack.check();await owner.getByTestId('month-close').click();const ask=owner.locator('dialog[open]');assert.match(await ask.getByTestId('month-close-to').innerText(),/goes to 1 person/);await owner.screenshot({path:'test-results/relay-month-ask.png'});await ask.getByTestId('month-close-yes').click();
  await row(owner).waitFor({timeout:60000});await row(owner).filter({hasNotText:'On its way'}).waitFor({timeout:120000});await noAlert(owner,'Closing a month');const code=(await row(owner).getByTestId('month-code').innerText()).trim();assert.match(code,/^[0-9a-f]{4} [0-9a-f]{4}$/);await owner.screenshot({path:'test-results/relay-months-owner.png',fullPage:true});
  await manager.evaluate(()=>{window.__noReload=1;location.hash='reports-review';});await row(manager).filter({hasText:code}).waitFor({timeout:240000});await row(owner).getByTestId('month-open').click();await row(manager).getByTestId('month-open').click();
  const read=async page=>{const d=page.locator('dialog[open]');return Promise.all(['month-full-code','month-leaks','month-margin'].map(async id=>(await d.getByTestId(id).innerText()).trim()));},mine=await read(owner);assert.match(mine[0],/^[0-9a-f]{64}$/);assert.match(mine[1],/^\$[1-9]/);assert.deepEqual(await read(manager),mine,'The Sales Manager sees another closing than the Owner');
  await manager.getByTestId('month-pack').waitFor({timeout:120000});for(const page of [owner,manager])assert.deepEqual(await page.locator('dialog[open] table').evaluateAll(x=>x.map(t=>t.parentElement.scrollWidth-t.parentElement.clientWidth)),[0,0],'An amount of the closed month is out of view');await manager.screenshot({path:'test-results/relay-month-open.png'});assert.equal(await manager.evaluate(()=>window.__noReload),1);for(const page of [owner,manager])await page.keyboard.press('Escape');assert.equal(await manager.getByTestId('month-close').count(),0,'Somebody who does not send can close a month');await noAlert(manager,'Closed months');
  await owner.evaluate(()=>{location.hash='reports-documents';});const pack=owner.getByTestId('documents-grid').locator('tbody tr').filter({hasText:'Monthly review pack'});await pack.waitFor();await pack.getByTestId('document-take-back').click();await owner.getByTestId('document-of-month').waitFor();await owner.keyboard.press('Escape');assert.equal(await pack.count(),1);assert.equal(await manager.getByTestId('document-take-back').count(),0);
  await rep.evaluate(()=>{location.hash='reports-review';});await rep.waitForTimeout(500);assert.equal(await rep.getByTestId('closed-months').count(),0);await part(owner,'settings-grid','share-grid');checks.closedMonth=true;}
 // PR 1.4: nothing to press here either; the page says that edits go out by themselves.
 await owner.getByTestId('share-sends-itself').waitFor();assert.equal(await owner.getByRole('button',{name:/publish/i}).count(),0,'A publish button is back');
 // Simple sharing, part 2b: the Owner's device code check, ticked and published with new keys. Devices that already hold
 // keys need no code; from now on a new device would wait for its code.
 // PR 5.1b: it is a choice of its own under Safety, on the same page.
 await owner.getByTestId('code-check-change').click();await owner.getByTestId('code-check-now').and(owner.locator('[data-on="yes"]')).waitFor();await owner.getByTestId('sharing-waiting').first().waitFor();await owner.getByTestId('sharing-waiting').first().waitFor({state:'detached',timeout:120000});await noAlert(owner,'The code check');
 await open(owner);await owner.getByTestId('relay-device-checks').waitFor();assert.equal(await owner.getByTestId('relay-let-in').count(),0,'With no new device there is nothing to let in');assert.equal(await owner.getByRole('button',{name:/publish|keys/i}).count(),0);
 assert.equal(await owner.getByTestId('relay-device-code').count(),0,'A device that already holds keys asks for its code');assert.equal(await owner.getByTestId('relay-device-list').count(),0);
 await owner.getByTestId('code-check-now').and(owner.locator('[data-on="yes"]')).waitFor();
 await owner.evaluate(()=>{location.hash='home';});checks.sharingGridUi=true;
 result.serverRows=await scanRelayDatabase(db,actors[0].tenantId,markers);checks.everyRelayColumnScanned=true;
 // An injected leak must trip the same scanner, including binary and base64.
 for(const value of [{ciphertext:Buffer.from(marker)}, {content:Buffer.from(marker).toString('base64')}])assert.throws(()=>assertNoRelayPlaintext(value,markers),/Private fixture content/);checks.scannerNegativeControls=true;
 for(let i=0;i<inspections.length;i++)await inspections[i];assert.deepEqual(failures,[]);checks.requestsHeadersBodiesConsole=true;
 assert.equal(Object.keys(checks).length,30,'Relay privacy check count changed; update the gate record');
 relayTraffic();
 // 23 Dec 2026: two CI runs failed because the Owner went over the read limit (245 of 240 in a minute). A refusal can also pass unseen, so any one fails the gate.
 assert.deepEqual(relayCalls.filter(c=>c.status===429).map(c=>[c.person,c.kind]),[],'The server refused a request: too many in a minute');
 console.log('Relay browser/privacy gate: '+Object.keys(checks).length+' checks passed ('+channel+', '+(auth?'real authenticated local Supabase':'local PGlite transport; auth unverified')+').');
 await writeFile('test-results/vault-relay-'+channel+(auth?'-auth':'')+'.json',JSON.stringify(result,null,2)+'\n');
}catch(e){
 relayTraffic();
 for(let i=0;i<pages.length;i++)try{await pages[i].screenshot({path:'test-results/vault-relay-'+channel+'-'+i+'-failure.png',fullPage:true});const alerts=await pages[i].getByRole('alert').filter({hasText:/\S/}).allInnerTexts();console.error('Relay page '+i+' alerts: '+markers.reduce((v,m)=>v.replaceAll(m,'[private]'),JSON.stringify(alerts)));const panel=await pages[i].evaluate(()=>{const d=document.querySelector('[data-testid="relay-panel"]');return d?{hash:location.hash,busy:d.getAttribute('aria-busy'),codes:d.querySelectorAll('[data-testid="relay-device-code"]').length,buttons:[...d.querySelectorAll('button')].map(b=>b.textContent?.trim()).slice(0,20)}:{hash:location.hash,panel:false};});console.error('Relay page '+i+' panel: '+markers.reduce((v,m)=>v.replaceAll(m,'[private]'),JSON.stringify(panel)));}catch{}
 throw e;
}finally{for(const c of contexts)await c.close();await browser.close();if(local)await local.close();else await db?.end();}
