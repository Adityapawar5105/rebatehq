import assert from 'node:assert/strict';
import {createPrivateKey,sign,randomUUID} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import pg from 'pg';
import {signInLocal,localUrl,localDatabaseUrl} from './vault-test-auth.mjs';
import {assertNoRelayPlaintext,scanRelayDatabase,RELAY_7A_TABLES} from './relay-privacy-scan.mjs';
const auth=process.argv.includes('--auth'),channel=process.argv.find(v=>v.startsWith('--browser='))?.split('=')[1]??'chrome';
const base=process.env.VAULT_TEST_URL??'http://localhost:3100',route=auth?'/home':'/lab/vault';
localUrl(base,'Relay browser app');
const marker='RELAY-PRIVATE-'+randomUUID(),amount='9876543210.98',secret='relay-device-passphrase-'+randomUUID();
const markers=[marker,marker+'-reference',marker+'-comment',amount,'987654321098','9,876,543,210.98','5000.00','500000',secret];
const checks={},failures=[],inspections=[],contexts=[],pages=[],actors=[],storageRequests=[];const storageUrl=process.env.NEXT_PUBLIC_SUPABASE_URL||'http://127.0.0.1:54321';let active=false,local=null,db=null;
const browser=await chromium.launch({...(channel==='chromium'?{}:{channel}),headless:true});
const result={date:new Date().toISOString(),auth,channel,browser:browser.version(),checks,webSocketFrames:0};
async function settled(page){await page.locator('dialog[aria-labelledby="relay-title"][aria-busy="false"]').waitFor({state:'attached',timeout:60000});await page.getByRole('status').filter({hasText:'Working in the encrypted vault…'}).waitFor({state:'hidden',timeout:60000});const alerts=await page.getByRole('alert').filter({hasText:/\S/}).allInnerTexts();assert.equal(alerts.length,0,'Relay UI reported an error (content suppressed)');}
async function click(page,name){await page.getByRole('button',{name,exact:true}).click();await settled(page);}
// Inbox (8 Dec 2026): the sharing card moved from Home to Inbox › Sharing, so opening it goes there first.
async function open(page){await page.evaluate(()=>{if(location.hash!=='#inbox-sharing')location.hash='inbox-sharing';});await page.getByRole('button',{name:'Open shared inbox',exact:true}).click();await page.getByRole('dialog',{name:'Shared inbox',exact:true}).waitFor();await settled(page);}
async function close(page){await page.getByRole('button',{name:'Close shared inbox',exact:true}).click();}
async function syncAndSelect(page,title){await click(page,'Sync inbox');await page.getByRole('button',{name:title,exact:true}).click();}
try{
 await mkdir('test-results',{recursive:true});
 if(auth){assert.equal(process.env.RELAY_ENABLED,'true','Authenticated CI relay gate must be explicitly enabled');localDatabaseUrl(process.env.SEED_DATABASE_URL,'Relay test database');db=new pg.Client({connectionString:process.env.SEED_DATABASE_URL});await db.connect();}
 else{const compiled=await build({entryPoints:['scripts/relay-browser-db.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false});await writeFile('test-results/relay-browser-db.mjs',compiled.outputFiles[0].contents);local=await (await import('../test-results/relay-browser-db.mjs')).localRelayDatabase(storageUrl);db=local;}
 for(let i=0;i<3;i++){
  // Service workers are blocked: Playwright routes (identity, licence, relay seams) do not see requests a service worker answers.
  const context=await browser.newContext({viewport:{width:1365,height:900},serviceWorkers:"block"});contexts.push(context);
  context.on('request',r=>{inspections.push(r.allHeaders().then(headers=>{assertNoRelayPlaintext([r.url(),headers,r.postDataBuffer()??''],markers,'request');const u=new URL(r.url());const chunk=/^\/storage\/v1\/object\/(authenticated\/)?relay-packs\/[0-9a-f-]{36}\/([a-z_]+)\/[0-9a-f-]{36}\/\d{1,3}$/.exec(u.pathname);if(chunk){storageRequests.push({page:i,pack:chunk[2],read:!!chunk[1]});}if(active&&!chunk){assert.equal(u.origin,new URL(base).origin,'Unexpected external request');if(u.pathname.startsWith('/api/'))assert.ok(u.pathname==='/api/licence'&&r.method()==='GET'||u.pathname==='/api/licence/devices'&&r.method()==='GET'&&!u.search&&!r.postData()||u.pathname==='/api/relay'&&['GET','POST'].includes(r.method()),'Unexpected API in relay flow');}}).catch(()=>failures.push('Private content or unapproved request reached the network')));});
  context.on('console',m=>{inspections.push(Promise.all(m.args().map(a=>a.jsonValue())).then(args=>assertNoRelayPlaintext([m.text(),args],markers,'console')).catch(()=>failures.push('Private fixture content appeared in console output')));});
  const page=await context.newPage();pages.push(page);page.setDefaultTimeout(45000);page.on('pageerror',()=>failures.push('Unhandled relay page error'));
  // Review R2: every WebSocket frame the page reports is scanned for the private markers too. Playwright may not report a
  // socket a dedicated worker opens (the doorbell runs in the vault worker), so the count is recorded, not assumed.
  page.on('websocket',ws=>{const scan=f=>{result.webSocketFrames++;try{assertNoRelayPlaintext([String(f.payload)],markers,'websocket');}catch{failures.push('Private fixture content appeared in a WebSocket frame');}};ws.on('framesent',scan);ws.on('framereceived',scan);});
  if(auth)actors.push(await signInLocal(context,page,base,{...(i?{tenantId:actors[0].tenantId,role:i===1?'manager':'rep'}:{}),deviceId:randomUUID()}));
  else{
   const actor=local.actors[i];actors.push(actor);
   await context.addInitScript(a=>localStorage.setItem('rebatehq-device-v1:'+a.tenantId+':'+a.userId,a.deviceId),actor);
   // Only the lab response is replaced in this test; no production auth bypass.
   await context.route('**/lab/vault',async r=>{const response=await r.fetch();const text=(await response.text()).replaceAll('synthetic-lab-user',actor.userId).replaceAll('synthetic-lab-workspace',actor.tenantId);await r.fulfill({response,body:text});});
   await context.route('**/api/licence?device=*',async r=>{const issued=Math.floor(Date.now()/1000),payload=JSON.stringify({v:1,sub:actor.userId,workspace:actor.tenantId,device:actor.deviceId,tier:'professional',state:'active',issued,expires:issued+3600,offlineUntil:issued+86400,reason:''});const key=createPrivateKey({key:Buffer.from(process.env.LICENCE_SIGNING_KEY,'base64'),format:'der',type:'pkcs8'});await r.fulfill({json:{payload,signature:sign(null,Buffer.from(payload),key).toString('base64')}});});
   await context.route('**/storage/v1/object/**',async r=>{const u=new URL(r.request().url()),path=u.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?relay-packs\//,'');const res=await local.storage(actor,r.request().method(),path,r.request().method()==='POST'?r.request().postDataBuffer():null);await r.fulfill({status:res.status,body:res.body?Buffer.from(res.body):'',headers:{'access-control-allow-origin':'*','content-type':'application/octet-stream'}});});
   await context.route('**/api/relay**',async r=>{try{const value=await local.handle(actor,r.request().method(),r.request().url(),r.request().method()==='POST'?r.request().postDataJSON():null);await r.fulfill({status:200,json:value});}catch(e){await r.fulfill({status:400,json:{code:e.code??'NETWORK',error:'Local relay harness rejected the operation'}});}});
  }
 }
 active=true;
 for(const page of pages){await page.goto(base+route);await page.getByLabel('Vault passphrase').fill(secret);await page.getByLabel('Type the passphrase again').fill(secret);await page.getByLabel('Pricing Owner (name)').fill('Synthetic local owner');await page.getByRole('button',{name:'Create encrypted vault',exact:true}).click();await page.getByRole('button',{name:'Lock vault',exact:true}).waitFor();await open(page);await click(page,'Set up this sharing device');}
 checks.threeWorkerDeviceKeys=true;
 const [owner,manager,rep]=pages;
 // Reopen after all registrations so the creator verifies the complete roster.
 await close(owner);await open(owner);const pin=await owner.getByTestId('relay-own-fingerprint').innerText();
 // Review R2: the Owner's own device is confirmed; each new device's code is typed from that device and is not shown here.
 const checks3=owner.getByTestId('relay-device-checks');assert.equal(await checks3.getByTestId('relay-device-known').count(),1);assert.equal(await checks3.getByTestId('relay-device-code').count(),2);
 assert.ok(await owner.getByRole('button',{name:'Start workspace sharing',exact:true}).isDisabled(),'Sharing starts without the new device codes');
 const escape=v=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 for(const i of [1,2]){const page=pages[i],d=page.getByRole('dialog',{name:'Shared inbox',exact:true});if(!(await d.isVisible()))await open(page);const code=await page.getByTestId('relay-own-fingerprint').innerText();
  assert.ok(!(await checks3.innerText()).includes(code),'A new device code is shown to the Owner');
  await checks3.getByLabel(new RegExp(escape(actors[i].email??actors[i].userId))).fill(code);}
 await click(owner,'Start workspace sharing');
 for(const page of [manager,rep]){await close(page);await open(page);await page.getByLabel("Owner's device code").fill(pin);await click(page,'Verify and join sharing');}
 checks.verifiedFingerprintJoin=true;
 // Team sharing S2b: "Start workspace sharing" signs a format 2 grid. The Owner device holds every pack key; the rep's
 // device (a Sales Rep under the grid: no role in the Owner's vault) holds none with cost, in the UI and in the database.
 for(const page of pages)await page.getByTestId('relay-packs').waitFor();
 const ownerPacks=await owner.getByTestId('relay-packs').innerText(),repPacks=await rep.getByTestId('relay-packs').innerText(),costNames=/Item cost|Floors based on cost|Supplier terms|Rules, previews|Competitor|Published results/;
 assert.ok(ownerPacks.includes('Item cost and cost basis'),'The Owner device lacks the cost pack');assert.ok(repPacks.includes('Book prices')&&!costNames.test(repPacks),'A rep device holds a cost pack key');
 const repCost=(await db.query("SELECT count(*)::integer AS n FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ('cost','cost_floors','supplier','rules','competitors','results')",[actors[2].deviceId])).rows[0].n;
 assert.equal(repCost,0,'The server holds a cost pack wrap for the rep device');await owner.getByTestId('relay-recovery-kit').waitFor();
 checks.packKeysByRole=true;
 // Team sharing S3: starting sharing published every pack; each joiner fetched only the chunks of packs it holds.
 assert.ok(storageRequests.some(x=>!x.read),'The Owner published no pack chunk');
 assert.ok(storageRequests.some(x=>x.read&&x.page===2&&x.pack==='book'),'The rep did not receive the book prices');
 assert.ok(!storageRequests.some(x=>x.page===2&&['cost','cost_floors','supplier','rules','competitors','results'].includes(x.pack)),'decision 16: the rep device requested a cost chunk');
 assert.ok(!storageRequests.some(x=>x.page===1&&['cost','cost_floors','supplier','rules','competitors','results'].includes(x.pack)),'decision 16: the second device (a Sales Rep under the grid) requested a cost chunk');
 checks.packsPublishedAndReceived=true;
 // Team sharing S3: a receiving seat shows the shared sections as read-only with who shared them; the publisher does not.
 for(const [page,receiving] of [[pages[1],true],[pages[2],true],[pages[0],false]]){await close(page);await page.evaluate(()=>{location.hash='#pricing';});await page.locator('#local-content').waitFor();await page.waitForTimeout(800);
  if(receiving){await page.getByTestId('shared-banner').waitFor({timeout:30000});assert.match(await page.getByTestId('shared-banner').innerText(),/Shared by/);}else assert.equal(await page.getByTestId('shared-banner').count(),0,'The publisher sees a shared-data banner on its own data');
  await page.evaluate(()=>{location.hash='#home';});await open(page);}
 checks.sharedSeatsReadOnlyUi=true;
 // Team sharing S4: a new publish reaches a receiving seat with nobody pressing Sync. Against real Supabase the Realtime
 // doorbell must bring it within 45 s; in the lab (no Realtime server) the worker's 60-second poll does.
 {const shut=async p=>{const d=p.getByRole('dialog',{name:'Shared inbox',exact:true});if(await d.isVisible()){await close(p);await d.waitFor({state:'hidden'});}};
  const reopen=async p=>{await shut(p);await p.evaluate(()=>{location.hash='#home';});await open(p);};
  const versions=async page=>{await page.evaluate(()=>{location.hash='#home';});await page.evaluate(()=>{location.hash='#pricing';});const b=page.getByTestId('shared-banner');await b.waitFor({timeout:30000});const text=await b.innerText();return {book:Number((/Book prices, version (\d+)/.exec(text)||[])[1]||0),guards:Number((/Guardrails, version (\d+)/.exec(text)||[])[1]||0)};};
  if(auth){let joined=false;for(let i=0;i<20&&!joined;i++){await reopen(rep);const b=rep.getByTestId('relay-live');joined=!!(await b.count())&&(await b.getAttribute('data-joined')||'').split(',').includes('book');await shut(rep);if(!joined)await rep.waitForTimeout(3000);}assert.ok(joined,'The rep device never joined the book doorbell channel');}
  await shut(rep);const start=await versions(rep);assert.ok(start.book>0&&start.guards>0,'The rep has no book prices or guardrails before the live update');const before=start.guards;
  // S4b: a real change (one guardrail) and Publish now: only that pack is published, and the rep fetches only its chunk.
  await shut(owner);await owner.evaluate(()=>{location.hash='#pricing';});
  for(const [label,value] of Object.entries({'Customer tier':'TS4B','Product category':'Valves','Start price':'120.00','Target price':'100.00','Floor price':'80.00'}))await owner.getByLabel(label,{exact:true}).fill(value);
  await owner.getByRole('button',{name:'Save guardrails',exact:true}).click();await owner.getByRole('status').filter({hasText:'Guardrails saved.'}).waitFor();
  const seen=storageRequests.length;
  await owner.evaluate(()=>{location.hash='#settings-team';});await owner.getByTestId('share-publish').click();await owner.getByText('Published 1 kind of data to the team.',{exact:true}).waitFor({timeout:120000});
  const t0=Date.now();let after=before,now=start;while(after<=before&&Date.now()-t0<180000){await rep.waitForTimeout(3000);const text=await rep.getByTestId('shared-banner').innerText().catch(()=>'');now={book:Number((/Book prices, version (\d+)/.exec(text)||[])[1]||0),guards:Number((/Guardrails, version (\d+)/.exec(text)||[])[1]||0)};after=now.guards;}
  assert.ok(after>before,'The rep did not receive the new publish without pressing Sync');const took=Date.now()-t0;
  assert.equal(now.book,start.book,'A guardrail change published the book prices again');
  const fetched=storageRequests.slice(seen);
  assert.deepEqual([...new Set(fetched.filter(x=>!x.read).map(x=>x.pack))],['guards'],'Publish now sent packs that did not change');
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
  for(const page of [owner,rep])await reopen(page);}
 checks.liveUpdate=true;
 // Team sharing S5b: threads and tasks. The Owner loads the Playground, opens Discuss on an item, mentions the rep and assigns
 // a task; the rep finds it under Threads and tasks after a sync, opens it, replies and marks it done; the Owner sees the
 // reply. Every word stays encrypted: the marker is scanned for in every request and server row below.
 {const shut=async p=>{const d=p.getByRole('dialog',{name:'Shared inbox',exact:true});if(await d.isVisible()){await close(p);await d.waitFor({state:'hidden'});}};
  const threadsTab=async p=>{await shut(p);await p.evaluate(()=>{location.hash='home';});await open(p);await click(p,'Sync inbox');await p.getByRole('tab',{name:/^Threads and tasks/}).click();await p.getByTestId('threads-inbox').waitFor();};
  const esc=v=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),repName=new RegExp('@('+esc(actors[2].email??'')+'|'+actors[2].userId+')');
  await shut(owner);await owner.evaluate(()=>{location.hash='home';});
  await owner.getByTestId('home-start').getByRole('button',{name:'Try the Playground',exact:true}).click();
  await owner.getByTestId('sample-banner').waitFor({timeout:180000});
  await owner.evaluate(()=>{location.hash='data-hub-records';});
  const items=owner.getByTestId('item-grid');await items.waitFor({timeout:60000});
  await items.getByTestId('thread-discuss').first().click();
  const dlg=owner.locator('dialog[open][data-testid="thread-dialog"]');await dlg.waitFor();
  await dlg.getByTestId('thread-not-joined').waitFor({state:'detached'});
  await dlg.getByLabel('Message',{exact:true}).fill(marker+'-thread');
  await dlg.getByRole('checkbox',{name:repName}).check();
  await dlg.getByRole('checkbox',{name:'Make this a task',exact:true}).check();await dlg.getByTestId('thread-assignee').selectOption(actors[2].userId);
  await dlg.getByRole('button',{name:'Send',exact:true}).click();
  await dlg.getByText('Sent to your team, encrypted.',{exact:true}).waitFor({timeout:60000});
  assert.ok((await dlg.getByTestId('thread-card').first().innerText()).includes(marker+'-thread'),'The new thread is not shown');
  await dlg.getByRole('button',{name:'Close',exact:true}).first().click();
  assert.equal(await owner.getByRole('alert').filter({hasText:/\S/}).count(),0,'Starting a thread reported an error');
  await owner.evaluate(()=>{location.hash='home';});
  await threadsTab(rep);
  const inbox=rep.getByTestId('threads-inbox');
  await inbox.getByText('Mentioned you').first().waitFor();await inbox.getByText('Assigned you a task').first().waitFor();
  assert.ok((await inbox.innerText()).includes(marker+'-thread'),'The rep inbox does not show the thread');
  await inbox.getByRole('button',{name:'Open',exact:true}).first().click();
  const opened=rep.getByTestId('thread-opened');await opened.waitFor();
  await opened.getByLabel('Reply',{exact:true}).fill(marker+'-reply');await opened.getByRole('button',{name:'Send',exact:true}).click();
  await opened.getByText(marker+'-reply').waitFor({timeout:60000});
  await opened.getByRole('button',{name:'Mark done',exact:true}).click();await opened.getByTestId('thread-task').filter({hasText:'Task done'}).waitFor({timeout:60000});
  await inbox.getByRole('button',{name:'Mark all as read',exact:true}).click();await inbox.getByTestId('threads-unread').filter({hasText:'0 unread'}).waitFor();
  await shut(rep);
  await threadsTab(owner);
  const ownerInbox=owner.getByTestId('threads-inbox');await ownerInbox.getByText('Replied',{exact:true}).first().waitFor();
  assert.ok((await ownerInbox.innerText()).includes(marker+'-reply'),'The Owner does not see the rep reply');
  await shut(owner);
  for(const page of [owner,rep])await open(page);}
 checks.threadsUi=true;
 {const shut=async p=>{const d=p.getByRole('dialog',{name:'Shared inbox',exact:true});if(await d.isVisible()){await close(p);await d.waitFor({state:'hidden'});}};
  for(const p of [owner,rep])await shut(p);
  await owner.evaluate(()=>{location.hash='inbox-team';});const team=owner.getByTestId('team-conversation');await team.waitFor({timeout:60000});
  await team.getByTestId('team-everyone').waitFor();
  const box=team.getByTestId('team-new').getByLabel('Write to your team',{exact:true});
  const repLabel=actors[2].email??actors[2].userId;
  await box.fill(marker+'-team hello ');await box.pressSequentially('@'+repLabel.slice(0,3));
  const list=owner.getByTestId('mention-list');await list.waitFor();await list.getByRole('option',{name:'@'+repLabel,exact:true}).click();
  assert.ok((await box.inputValue()).includes('@'+repLabel+' '),'Picking a teammate did not write the mention');
  await team.getByTestId('team-new').getByRole('button',{name:'Send',exact:true}).click();
  await team.getByTestId('team-post').filter({hasText:marker+'-team'}).waitFor({timeout:60000});
  assert.equal(await owner.getByRole('alert').filter({hasText:/\S/}).count(),0,'Posting in Team reported an error');
  // The rep: Check for new messages, then the badge, the Home card and For you.
  await rep.evaluate(()=>{location.hash='inbox-for-you';});await rep.getByTestId('inbox-sync').click();
  const item=rep.getByTestId('inbox-item').filter({hasText:marker+'-team'});await item.waitFor({timeout:60000});
  assert.ok((await item.innerText()).includes('Mentioned you'),'The team mention is not in the rep For you');
  await rep.getByTestId('nav-badge').waitFor();assert.match(await rep.getByTestId('nav-badge').getAttribute('aria-label'),/unread in your inbox/);
  await rep.evaluate(()=>{location.hash='home';});await rep.getByTestId('home-inbox').filter({hasText:marker+'-team'}).waitFor({timeout:30000});
  await rep.getByTestId('home-inbox').getByRole('link',{name:'Open inbox',exact:true}).click();await rep.getByTestId('threads-inbox').waitFor();
  await rep.evaluate(()=>{location.hash='inbox-team';});const post=rep.getByTestId('team-post').filter({hasText:marker+'-team'});await post.waitFor({timeout:30000});
  await post.getByTestId('team-reply-open').click();await post.getByLabel('Reply',{exact:true}).fill(marker+'-team-reply');await post.getByRole('button',{name:'Send',exact:true}).click();
  await post.getByText(marker+'-team-reply').waitFor({timeout:60000});
  await rep.evaluate(()=>{location.hash='inbox-for-you';});await rep.getByTestId('threads-inbox').getByRole('button',{name:'Mark all as read',exact:true}).click();
  await rep.getByTestId('nav-badge').waitFor({state:'detached'});
  await owner.getByTestId('inbox-sync').click();await owner.getByTestId('team-post').filter({hasText:marker+'-team-reply'}).waitFor({timeout:60000});
  // Optional screenshots of the Inbox pages for review (RELAY_SCREENSHOTS=<folder>; synthetic data only).
  const shots=process.env.RELAY_SCREENSHOTS;if(shots){await owner.screenshot({path:shots+'/inbox-team.png',fullPage:true});await rep.evaluate(()=>{location.hash='inbox-for-you';});await rep.getByTestId('threads-inbox').waitFor();await rep.waitForTimeout(500);await rep.screenshot({path:shots+'/inbox-for-you.png',fullPage:true});}
  for(const p of [owner,rep])await open(p);}
 checks.inboxTeamUi=true;
 for(const page of pages){await page.getByTestId('relay-sync-status').filter({hasText:'Synced'}).waitFor();assert.ok((await page.getByTestId('relay-sync-status').innerText()).includes('Last synced:'));}checks.syncIndicator=true;
 await rep.getByRole('tab',{name:'Share a reference',exact:true}).click();await rep.getByLabel('Reference type').selectOption('quote');await rep.getByLabel('Shared title').fill(marker);await rep.getByLabel('Local reference').fill(marker+'-reference');await rep.getByLabel('Amount',{exact:true}).fill(amount);await click(rep,'Share encrypted reference');
 await rep.getByRole('button',{name:marker,exact:true}).click();await rep.getByLabel('Pricing Owner approver').selectOption(actors[0].userId);await rep.getByLabel('Second-level manager').selectOption(actors[1].userId);await click(rep,'Request approval');
 assert.equal(await rep.getByRole('button',{name:'Approve level 1',exact:true}).count(),0);checks.noSelfApproval=true;
 await syncAndSelect(manager,marker);assert.equal(await manager.getByRole('button',{name:'Approve level 2',exact:true}).count(),0);checks.orderedLevels=true;
 await syncAndSelect(owner,marker);await click(owner,'Approve level 1');await syncAndSelect(manager,marker);await click(manager,'Approve level 2');
 await manager.getByRole('status').filter({hasText:'Approval: approved.'}).waitFor();checks.twoLevelApproval=true;
 await rep.getByLabel('Comment',{exact:true}).fill(marker+'-comment');await rep.getByRole('group',{name:'Mention people'}).getByRole('checkbox',{name:'@'+actors[0].email,exact:true}).check();await click(rep,'Send encrypted comment');
 await syncAndSelect(owner,marker);await owner.getByText('Mentions you',{exact:true}).waitFor();assert.ok((await owner.getByTestId('relay-object').innerText()).includes(marker+'-comment'));checks.commentMentionInbox=true;
 // One-level threshold boundary, using the same encrypted reference interface.
 await manager.getByRole('tab',{name:'Share a reference',exact:true}).click();await manager.getByLabel('Shared title').fill(marker+'-small');await manager.getByLabel('Local reference').fill(marker+'-small-ref');await manager.getByLabel('Amount',{exact:true}).fill('5000.00');await click(manager,'Share encrypted reference');await manager.getByRole('button',{name:marker+'-small',exact:true}).click();assert.equal(await manager.getByLabel('Second-level manager').count(),0);await manager.getByLabel('Pricing Owner approver').selectOption(actors[0].userId);await click(manager,'Request approval');await syncAndSelect(owner,marker+'-small');await click(owner,'Approve level 1');await owner.getByRole('status').filter({hasText:'Approval: approved.'}).waitFor();checks.oneLevelBoundary=true;
 // Reload must recover keys, history and verification heads from encrypted OPFS.
 await close(owner);await owner.reload();await owner.getByLabel('Vault passphrase').fill(secret);await owner.getByRole('button',{name:'Unlock vault',exact:true}).click();await owner.getByRole('button',{name:'Lock vault',exact:true}).waitFor();await open(owner);await syncAndSelect(owner,marker);assert.ok((await owner.getByTestId('relay-object').innerText()).includes(marker+'-comment'));checks.reloadEncryptedKeys=true;
 // Team sharing S3a: the Owner's grid screen shows the cost lock, previews a change, then saves and discards a draft.
 await close(owner);await owner.evaluate(()=>{location.hash='settings-team';});await owner.getByTestId('share-grid').waitFor();
 assert.equal(await owner.getByTestId('share-grid-lock-sales_rep-cost').count(),1,'The cost lock is missing for Sales Reps');
 await owner.getByTestId('share-grid-sales_rep-contracts').uncheck();await owner.getByTestId('share-grid-changes').filter({hasText:'will stop receiving'}).waitFor();
 await owner.getByTestId('share-grid-save').click();await owner.getByTestId('share-grid-draft').waitFor();
 await owner.getByRole('button',{name:'Discard draft',exact:true}).click();await owner.getByTestId('share-grid-draft').waitFor({state:'detached'});
 await owner.evaluate(()=>{location.hash='home';});checks.sharingGridUi=true;
 result.serverRows=await scanRelayDatabase(db,actors[0].tenantId,markers);checks.everyRelayColumnScanned=true;
 // An injected leak must trip the same scanner, including binary and base64.
 for(const value of [{ciphertext:Buffer.from(marker)}, {content:Buffer.from(marker).toString('base64')}])assert.throws(()=>assertNoRelayPlaintext(value,markers),/Private fixture content/);checks.scannerNegativeControls=true;
 for(let i=0;i<inspections.length;i++)await inspections[i];assert.deepEqual(failures,[]);checks.requestsHeadersBodiesConsole=true;
 assert.equal(Object.keys(checks).length,19,'Relay privacy check count changed; update the gate record');
 console.log('Relay browser/privacy gate: '+Object.keys(checks).length+' checks passed ('+channel+', '+(auth?'real authenticated local Supabase':'local PGlite transport; auth unverified')+').');
 await writeFile('test-results/vault-relay-'+channel+(auth?'-auth':'')+'.json',JSON.stringify(result,null,2)+'\n');
}catch(e){
 for(let i=0;i<pages.length;i++)try{await pages[i].screenshot({path:'test-results/vault-relay-'+channel+'-'+i+'-failure.png',fullPage:true});const alerts=await pages[i].getByRole('alert').filter({hasText:/\S/}).allInnerTexts();console.error('Relay page '+i+' alerts: '+markers.reduce((v,m)=>v.replaceAll(m,'[private]'),JSON.stringify(alerts)));const panel=await pages[i].evaluate(()=>{const d=document.querySelector('dialog[aria-labelledby="relay-title"]');return d?{open:d.open,busy:d.getAttribute('aria-busy'),fingerprints:d.querySelectorAll('fieldset input[type=checkbox]').length,objects:d.querySelectorAll('[data-testid="relay-object"]').length,buttons:[...d.querySelectorAll('button')].map(b=>b.textContent?.trim()).slice(0,20)}:{open:false};});console.error('Relay page '+i+' panel: '+markers.reduce((v,m)=>v.replaceAll(m,'[private]'),JSON.stringify(panel)));}catch{}
 throw e;
}finally{for(const c of contexts)await c.close();await browser.close();if(local)await local.close();else await db?.end();}
