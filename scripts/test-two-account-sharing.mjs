// Local authenticated browser measurement. Only static labels, counts and timestamps leave the runner.
import { inviteGate } from './test-invite-browser.mjs';
import { observe } from './sharing-privacy.mjs';
import { seeUploads } from './readable-scan.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { COST_SQL } from './cost-packs.mjs';

const root = 'tests/fixtures/sharing-sample/';
const raw = await readFile(root+'price-book.csv','utf8');
const markers = [raw, ...await Promise.all(['item-master','customer-list','vendor-cost'].map(n=>readFile(root+n+'.csv','utf8')))]
  .join(' ').match(/SHAREMARK-[A-Z0-9-]+/g);
assert.ok(markers.length >= 3);
// PR 6.1: a sales file of the last weeks, with lines below cost and a marked invoice number that must never leave the Owner's browser.
const INVOICE='SHAREMARK-INVOICE-3Q8J',day=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);markers.push(INVOICE);
// A finding of the shared results names customers, so this is a value that really is inside them.
markers.push('SHR-CUST-001','SHR-CUST-002');
// PR 6.2: the supplier and the claim are inside the shared copy; the receipt number and the note must not even be in it.
const SUPPLIER='SHAREMARK-SUPPLIER-5M2T',CLAIM='SHAREMARK-CLAIM-8P4N',RECEIPT='SHAREMARK-RECEIPT-6V1B',REMITTANCE='SHAREMARK-REMIT-2D9K';markers.push(SUPPLIER,CLAIM,RECEIPT,REMITTANCE);
const LAST_MONTH=(()=>{const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1)).toISOString().slice(0,7);})();
const salesFile='line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount\n'
  +Array.from({length:24},(_,i)=>`${i+1},${INVOICE}-${i+1},SHR-ITEM-00${i%2+1},SHR-CUST-00${i%2+1},${day(5+i)},1,${i%2?'45.00':'120.00'},${i<4?'60.17':'2.00'},1.25,0.00,${i%2?'28.28':'73.37'}`).join('\n')+'\n'
  // PR 6.4: one line below cost in the middle of last month, whatever day it is today, so that there is a month to close.
  +`25,${INVOICE}-25,SHR-ITEM-001,SHR-CUST-001,${LAST_MONTH}-15,1,120.00,60.17,1.25,0.00,73.37\n`;
const steps=[], times={}, measurements=[], matrix=[], scans=[];
const mark = key => times[key]=Date.now();
const COST=['pricing_owner','pricing_manager','sales_manager','accountant'];
const MENU={Margin:COST,'Data Hub':['pricing_owner','pricing_manager'],'Vendors & inventory':COST};
let stage='setup', last;
const record=(actor,action,label)=>{
  if(last && actor!==last) steps.push({actor,action:'switch device',label:actor,t:Date.now(),stage});
  steps.push({actor,action,label,t:Date.now(),stage});
  last=actor;
};
// Keep Playwright arguments (including both inbox URLs and all form values) out of evidence.
function wrap(target, actor, label='page') {
  return new Proxy(target,{get(obj,k) {
    const fn=obj[k];
    if(typeof fn!=='function') return fn;
    return (...args)=>{
      if(['click','press','fill','selectOption','setInputFiles','reload','goto'].includes(k)){
        const email=k==='goto' && actor==='B';
        record(actor,email?'open email':k,email?(times.t_b_signed_in?'app':'inbox'):label);
      }
      const result=fn.apply(obj,args);
      if(['locator','getByLabel','getByTestId','getByRole','getByText','filter','first'].includes(k)){
        const name=args[1]?.name??args[0];
        return wrap(result,actor,typeof name==='string'?name:label);
      }
      return result;
    };
  }});
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function go(p,actor,section) {
  record(actor,'navigate',section);
  await p.evaluate(hash=>{location.hash=hash},section);
}
async function load(p,price,actor='A',first=price==='120.00') {
  await go(p,actor,'data-hub-import');
  const files=[{name:'price-book.csv',mimeType:'text/csv',buffer:Buffer.from(raw.replace('111.11',price))}];
  if(price==='120.00') files.push(root+'item-master.csv',root+'customer-list.csv',root+'vendor-cost.csv');
  // Playwright requires an all-buffer payload.
  for(let i=1;i<files.length;i++) files[i]={name:files[i].split('/').pop(),mimeType:'text/csv',buffer:await readFile(files[i])};
  const input=first?p.getByTestId('studio-files'):p.getByLabel('Replace price-book.csv',{exact:true});
  await input.setInputFiles(files);
  await button(p,'Review import').click();
  await button(p,'Confirm and import locally').click();
  await p.getByTestId('after-import').waitFor();
}
async function sharing(p,actor) {
  await go(p,actor,'settings-sharing');
  await p.locator('[data-testid="relay-panel"][aria-busy="false"]').waitFor({state:'attached'});
}
async function priceCheck(b,actor='B'){
  await go(b,actor,'quotes-check');
  await b.getByTestId('check-sku').fill('SHR-ITEM-001');
  await button(b,'Check price').click();
}
const names=['Items (no cost)','Customers and tiers','Book prices','Customer contract prices','Guardrails','Item cost and cost basis','Floors based on cost','Leak and margin results','Supplier terms, rebates and claims','Shared PDFs'];
const defaults={sales_rep:'1111100001',sales_manager:'1111111101',accountant:'1111010110',pricing_manager:'1111111111',pricing_owner:'1111111111',admin:'1010000000'};
const packs=['items','customers','book','contracts','guards','cost','cost_floors','results','supplier','documents'];
// Admin / IT cannot open Settings › Sharing (tests/roles.test.ts), so what they hold cannot be read there. For that role: the role
// on their own Home, the Sharing page gone from their screen, and the keys the newest signed list gives their device.
async function adminHolds(b,db,device) {
  await go(b,'B','home');
  await b.waitForTimeout(1500);
  if(!(await b.getByTestId('role-banner').innerText()).includes('Admin / IT')) return 'not yet';
  await go(b,'B','settings-sharing');
  await b.waitForTimeout(800);
  // PR 5.2: an Admin's own computer shows this workspace's settings, not the standard ones.
  await go(b,'B','settings-team');await b.getByTestId('who-sees-table').and(b.locator('[data-own="yes"]')).waitFor({timeout:20000});await go(b,'B','settings-sharing');await b.waitForTimeout(800);
  if(await b.getByTestId('relay-panel').count() || await b.getByTestId('settings-tab-sharing').count()) throw Error('Admin sees sharing');
  const held=(await db.query('SELECT pack FROM public.relay_pack_wrap WHERE recipient_device=$1 AND epoch_id=(SELECT id FROM public.relay_epoch WHERE tenant_id=$2 ORDER BY epoch_number DESC LIMIT 1)',[device.id,device.tenantId])).rows.map(r=>r.pack);
  return names.filter((n,i)=>held.includes(packs[i])).join(', ');
}
// PR 6.1: what the Owner's own Margin and Home pages say, once their sales are in.
async function ownResults(a) {
  stage='results';console.log('Stage',stage);
  await go(a,'A','data-hub-import');await a.getByTestId('studio-files').setInputFiles([{name:'sales-history.csv',mimeType:'text/csv',buffer:Buffer.from(salesFile)}]);
  await button(a,'Review import').click();await button(a,'Confirm and import locally').click();await a.getByTestId('after-import').waitFor();
  await go(a,'A','home');const recent=(await a.getByTestId('cash-leak-value').innerText()).trim();await go(a,'A','margin');const all=(await a.getByTestId('leak-total').innerText()).trim();
  if(!/^\$[1-9]/.test(all)||!/^\$[1-9]/.test(recent)) throw Error('The sales file shows no leak');
  return {all,recent,seen:{}};
}
/** The colleague, who has imported nothing, sees those very totals; a role without cost has neither the page nor the card. */
async function sameResults(b,role,own) {
  await go(b,'B','margin');const began=Date.now(),tile=b.getByTestId('results-leak');
  while(!await tile.isVisible()||(await tile.innerText()).trim()!==own.all){if(Date.now()-began>180000) throw Error('Not the leak total of the importer');await b.waitForTimeout(500);}
  if((await b.getByTestId('results-leak-recent').innerText()).trim()!==own.recent) throw Error('Not the 90-day total of the importer');
  await go(b,'B','home');if((await b.getByTestId('team-leak-value').innerText()).trim()!==own.recent) throw Error('Home shows another total');
  own.seen[role]=Date.now()-began;
}
// PR 6.2: the Owner keeps a supplier claim of $1,300.00 (4% of $32,500.00), past due, with nothing received yet.
async function ownClaim(a) {
  stage='claims';console.log('Stage',stage);await go(a,'A','home');await a.getByTestId('cash-leak-value').waitFor();
  await go(a,'A','data-hub-import');await a.getByTestId('studio-files').setInputFiles([{name:'purchases.csv',mimeType:'text/csv',buffer:Buffer.from('line_id,receipt_ref,supplier,product_id,receipt_date,quantity,purchase_amount,entry_kind,uom\n1,'+RECEIPT+','+SUPPLIER+',SHR-ITEM-001,2026-07-05,10,32500.00,receipt,EA\n')}]);
  await button(a,'Review import').click();await button(a,'Confirm and import locally').click();await button(a,'Confirm and import locally').waitFor({state:'detached'});await a.getByTestId('after-import').waitFor();
  await go(a,'A','rebates-claims');await a.getByTestId('supplier-add').click();
  for(const [k,v] of [['reference',CLAIM],['supplier',SUPPLIER],['program','Quarterly rebate'],['from','2026-07-01'],['to','2026-09-30'],['due','2026-10-31']]) await a.getByTestId('supplier-'+k).fill(v);
  await a.getByTestId('supplier-form').getByLabel('Tier 1 rate (%)',{exact:true}).fill('4');await a.getByTestId('supplier-confirm').check();await button(a.getByTestId('supplier-form'),'Save claim draft').click();
  const claim=a.getByTestId('supplier-review');await a.getByTestId('supplier-earned').filter({hasText:'$1,300.00'}).waitFor();await button(claim,'Prepare claim CSV').click();await claim.getByTestId('claim-file-state').waitFor();
  await button(claim,'Mark submitted').click();await claim.getByTestId('claim-payments').waitFor();
}
/** The Accountant, who has imported nothing, finds the claim, and the new open amount after a part payment, without loading the page again. */
async function chaseClaim(a,b,own) {
  await go(b,'B','rebates-claims');const row=b.getByTestId('team-claims-grid').getByRole('row').filter({hasText:CLAIM});await row.filter({hasText:'$1,300.00'}).filter({hasText:'days past due'}).waitFor({timeout:90000});
  if((await b.getByTestId('team-claims-open').innerText()).trim()!=='$1,300.00') throw Error('Another amount is owed');
  await b.evaluate(()=>{window.__sameLoad=true;});await go(a,'A','rebates-claims');const claim=a.getByTestId('supplier-review');if(!await claim.count()) await a.getByTestId('supplier-claims-grid').getByRole('row').filter({hasText:CLAIM}).getByRole('button',{name:'Review claim',exact:true}).click();
  await claim.getByTestId('payment-received').fill('2026-10-20');await claim.getByTestId('payment-amount').fill('950.00');await claim.getByTestId('payment-reference').fill(REMITTANCE);await claim.getByTestId('payment-record').click();
  await claim.getByTestId('claim-payment-row').filter({hasText:REMITTANCE}).waitFor();const recorded=Date.now();
  await b.getByTestId('team-claims-open').filter({hasText:/^\s*\$350\.00\s*$/}).waitFor({timeout:60000});own.claimMs=Date.now()-recorded;if(own.claimMs>15000) throw Error('The payment took '+own.claimMs+' ms to reach the Accountant');
  await row.getByRole('button',{name:'Open claim '+CLAIM}).click();const one=b.getByTestId('team-claim');await one.getByText(REMITTANCE).waitFor();if(!/\$350\.00/.test(await one.getByTestId('team-claim-open').innerText())) throw Error('The claim shows another open amount');
  const said=await one.innerText();if(said.includes(RECEIPT)) throw Error('A receipt number travelled');const who=(await one.locator('tbody tr').filter({hasText:REMITTANCE}).locator('td').last().innerText()).trim();if(!who||/^Someone|^[0-9a-f-]{36}$/.test(who)) throw Error('Nobody is named for the payment');
  await b.keyboard.press('Escape');if(!await b.evaluate(()=>window.__sameLoad===true)) throw Error('The page was loaded again');
}
// PR 6.3: the Owner shares their leak report. A Sales Manager opens it and finds no invoice in it; a Sales Rep receives shared documents and does not
// learn that this one is there; an Accountant does not receive any until the Owner ticks it.
async function ownDocument(a) {
  stage='documents';console.log('Stage',stage);await go(a,'A','reports-leak');await a.getByTestId('share-document').click();const ask=a.locator('dialog[open]');await ask.getByText('Invoice numbers, invoice lines and file names are left out').waitFor();
  await ask.getByTestId('share-document-yes').click();await a.getByTestId('share-document-done').waitFor({timeout:60000});
}
async function sharedDocument(b,role) {
  await go(b,'B','reports-documents');const rows=b.getByTestId('documents-grid').locator('tbody tr');
  if(role==='accountant'){await b.getByTestId('documents-off').waitFor({timeout:60000});return;}
  if(role==='sales_rep'){await b.waitForTimeout(20000);if(await rows.count()||!await b.getByText('No documents yet',{exact:true}).isVisible()) throw Error('A Sales Rep learns of a document with cost');return;}
  await rows.filter({hasText:'Margin Leak Report'}).waitFor({timeout:60000});const [file]=await Promise.all([b.waitForEvent('download'),rows.filter({hasText:'Margin Leak Report'}).getByTestId('document-open').click()]),parts=[];for await(const c of await file.createReadStream()) parts.push(c);
  const text=Buffer.concat(parts).toString('latin1');if(!text.startsWith('%PDF-')||!text.includes('version for the team')) throw Error('Not the shared report');for(const x of ['SHAREMARK-INV','sales-history']) if(text.includes(x)) throw Error('An invoice or a file name travelled in the report');
}
// PR 6.4: the Owner closes last month. Whoever receives the results finds the same totals and the same check code, worked out by their own computer; the
// Accountant does not receive the review pack until the Owner ticks shared documents (table 5.4). A Sales Rep has no page for it.
async function ownMonth(a,own) {
  stage='month';console.log('Stage',stage);await go(a,'A','reports-review');await a.getByTestId('cadence-month').fill(LAST_MONTH);await a.getByTestId('cadence-check').click();await a.getByTestId('cadence-prepare').waitFor({timeout:120000});
  const ack=a.getByRole('checkbox',{name:'I understand this report has unresolved checks.'});if(await ack.count()) await ack.check();
  // The sales came in seconds ago: their results go to the team after a pause and the next one-minute round. Until then the page says so, and then the button
  // comes by itself, without another check or a reload (sharing run #104 looked for it for 45 seconds only).
  await a.evaluate(()=>{window.__sameCheck=1;});const close=a.getByTestId('month-close');if(!await close.count()&&!/have not reached the team yet/.test(await a.getByTestId('month-cannot').innerText())) throw Error('The page does not say why the month cannot be closed yet');
  const asked=Date.now();try{await close.waitFor({timeout:180000});}catch(e){console.log('Review packs says: '+(await a.getByTestId('cadence-pack').innerText()).replaceAll(INVOICE,'(invoice)').slice(-600));throw e;}own.closeAfterMs=Date.now()-asked;if(!await a.evaluate(()=>window.__sameCheck===1)) throw Error('The page was loaded again');await close.click();await a.getByTestId('month-close-yes').click();
  const row=a.getByTestId('closed-months-grid').locator('tbody tr').first();await row.filter({hasNotText:'On its way'}).waitFor({timeout:120000});await row.getByTestId('month-open').click();own.month=await readMonth(a);await a.keyboard.press('Escape');if(!/^[0-9a-f]{64}$/.test(own.month[0])||!/^\$[1-9]/.test(own.month[1])) throw Error('The closed month has no code or no leak');
}
const readMonth=page=>Promise.all(['month-full-code','month-leaks','month-margin'].map(async id=>(await page.locator('dialog[open]').getByTestId(id).innerText()).trim()));
async function sameMonth(b,role,own) {
  await go(b,'B','reports-review');if(role==='sales_rep'){await b.waitForTimeout(800);if(await b.getByTestId('closed-months').count()) throw Error('A Sales Rep sees closed months');return;}
  await b.getByTestId('closed-months-grid').locator('tbody tr').first().getByTestId('month-open').click({timeout:90000});if(JSON.stringify(await readMonth(b))!==JSON.stringify(own.month)) throw Error('Another code or other figures than the person who closed the month');
  if((await b.getByTestId('month-pack').count()>0)!==(role!=='accountant')) throw Error('The review pack of the month is not where the table says');await b.keyboard.press('Escape');
}
async function roles(a,b,db,device,own) {
  // PR 1.2: one confirm by the Owner changes the role on the other person's screen. Nobody publishes anything.
  for(const [role,bits] of Object.entries(defaults)){
    stage=role;
    await go(a,'A','settings-team');
    await a.locator('tr[data-person]',{hasText:'Invite gate colleague'}).getByTestId('people-edit').click();
    await a.getByTestId('people-dialog-role').selectOption(role);
    if(await a.getByTestId('people-conflict').isVisible()) throw Error('Role blocked');
    await a.getByTestId('people-dialog-save').click();
    await a.getByTestId('people-toast').waitFor();
    const saved=Date.now();
    let held='';
    const right=()=>names.every((n,i)=>held.includes(n)===(bits[i]==='1'));
    do {
      if(Date.now()-saved>60000) break;
      if(role==='admin'){held=await adminHolds(b,db,device);continue;}
      await go(b,'B','home');
      await sharing(b,'B');
      await b.waitForTimeout(1500);
      held=await b.getByTestId('relay-packs').innerText();
    } while(!right());
    const cells={role,saved,observed:Date.now(),appliedMs:Date.now()-saved};
    for(const [i,n] of names.entries()){
      const actual=held.includes(n);
      cells[n]=actual===(bits[i]==='1')?'pass':actual?'unexpected':'missing';
      if(i>=5 && actual && bits[i]==='0') throw Error('Restricted pack');
    }
    // The menu follows the role (tests/role-matrix.test.ts holds the same expectation for the enforced rules).
    for(const [n,roles] of Object.entries(MENU)){
      cells[n]=await b.getByRole('link',{name:n,exact:true}).first().isVisible();
      if(cells[n]!==roles.includes(role)) throw Error('Menu does not match the role');
    }
    for(const section of ['quotes-check','quotes-new','margin','rebates']){
      await go(b,'B',section);
      if(section==='quotes-check' && await b.getByTestId('check-sku').isVisible()) await priceCheck(b);
      if(section==='quotes-new' && await b.getByTestId('quote-customer').isVisible()){
        await b.getByTestId('quote-customer').fill('SHR-CUST-001');
        await b.getByTestId('quote-customer').press('Enter');
        await b.getByTestId('add-sku').fill('SHR-ITEM-001');
        await b.getByTestId('add-sku').press('Enter');
        await b.getByTestId('price-1').waitFor();
      }
      await b.waitForTimeout(800);
      const body=await b.locator('main').first().innerText();
      cells[section]=/\b(?:cost|margin)\b[^\n]{0,30}(?:\$\s*\d|\d[\d.]*%)/i.test(body);
      if(cells[section] && bits[5]==='0') throw Error('Restricted value');
    }
    if(['accountant','sales_manager'].includes(role)) await sameResults(b,role,own);
    if(['sales_rep','sales_manager','accountant'].includes(role)) await sharedDocument(b,role);
    if(['sales_rep','sales_manager','accountant'].includes(role)) await sameMonth(b,role,own);
    if(role==='accountant') await chaseClaim(a,b,own);
    else if(bits[8]==='0'){await go(b,'B','rebates-claims');await b.waitForTimeout(800);if(await b.getByTestId('team-claims').count()) throw Error('Supplier claims for a role that does not receive them');}
    if(bits[7]==='0'){await go(b,'B','home');if(await b.getByTestId('team-leak').count()||await b.getByTestId('team-results').count()) throw Error('Results for a role without cost');}
    matrix.push(cells);
    if(!right()) throw Error('Role not in force within 60 s');
  }
}
// PR 3.5: a second person who sends prices. They join with an empty vault, see the team's prices, change one, and everybody gets it; what the
// Owner does next does not bring the old price back.
async function thirdPerson(a,b,joinAs,head){
  stage='two editors';console.log('Stage',stage);
  const c=await joinAs('pricing_owner','Invite gate pricing owner','C'),price=(p,text)=>p.getByTestId('price-check-result').filter({hasText:text});
  await priceCheck(c,'C');await price(c,'131.00').waitFor({timeout:60000});
  await priceCheck(b);await price(b,'131.00').waitFor({timeout:60000});await priceCheck(a,'A');
  await c.waitForTimeout(16000);
  await load(c,'141.00','C',true);const saved=Date.now();
  await price(b,'141.00').waitFor({timeout:60000});const seen=Date.now()-saved;
  // PR 5.4: the label names the person who changed the price last, on every computer, with nobody pressing anything.
  const label=(p,text,why)=>p.getByTestId('price-label').filter({hasText:text}).waitFor({timeout:20000}).catch(()=>{throw Error(why);});
  await label(b,/^Prices updated (just now|\d+ minutes? ago) by Invite gate pricing owner$/,'The label does not name the second editor');
  await priceCheck(c,'C');await label(c,/ by you$/,'The label does not say by you');await price(a,'141.00').waitFor({timeout:60000});
  const before=await head();
  await go(a,'A','settings-team');await a.locator('tr[data-person]',{hasText:'Invite gate colleague'}).getByTestId('people-edit').click();
  await a.getByTestId('people-dialog-role').selectOption('sales_manager');await a.getByTestId('people-dialog-save').click();await a.getByTestId('people-toast').waitFor();
  const renewed=Date.now();while(await head()<=before){if(Date.now()-renewed>90000)throw Error('The role change sent nothing');await a.waitForTimeout(250);}
  await b.waitForTimeout(5000);
  for(const [p,who] of [[a,'A'],[b,'B'],[c,'C']]){await priceCheck(p,who);await price(p,'141.00').waitFor({timeout:60000});}
  await go(a,'A','home');await go(a,'A','settings-sharing-history');await a.getByTestId('history-grid').getByText('Invite gate pricing owner').first().waitFor();
  return {editToOtherScreenMs:seen};
}
// PR 5.1a: the rest of what an Owner does with people, on the page that has not been loaded again since the vault was made.
async function peoplePage(a,b,{db,owner,device,base,mails}) {
  const tenant=owner.tenantId,line=text=>a.locator('tr[data-person]',{hasText:text}),row=async(sql,args)=>(await db.query(sql,args)).rows[0];
  await go(a,'A','settings-team');
  const member="SELECT m.user_id,m.role,m.status,m.rebatehq_role_hint AS hint FROM public.membership m JOIN public.licence_device d ON d.user_id=m.user_id AND d.tenant_id=m.tenant_id WHERE d.id=$1::uuid";
  const now=await row(member,[device.id]);if(now.role!=='manager'||now.hint!=='admin') throw Error('The workspace access did not follow the role');
  // An invitation that is sent again: a new link by email, and the earlier one no longer works.
  const email='people-page-'+device.id.slice(0,8)+'@example.test',open="SELECT id FROM public.invite WHERE tenant_id=$1::uuid AND email=$2 AND revoked_at IS NULL AND accepted_at IS NULL";
  const wait=async(what,ok)=>{const t=Date.now();while(!await ok()){if(Date.now()-t>60000) throw Error(what);await a.waitForTimeout(250);}};
  await a.getByTestId('people-invite').click();await a.getByTestId('people-invite-email').fill(email);await a.getByTestId('people-invite-role').selectOption('accountant');await a.getByTestId('people-invite-send').click();
  await line(email).filter({hasText:'Invited'}).waitFor();await wait('No invitation email',()=>mails(email).length===1);const first=await row(open,[tenant,email]);
  await line(email).getByTestId('people-send-again').click();await wait('No second invitation email',()=>mails(email).length===2);
  const [one,two]=mails(email);if(!one||!two||one===two) throw Error('The second email has no new link');
  const second=await row(open,[tenant,email]);if(!second||second.id===first.id) throw Error('The first invitation still works');
  await line(email).getByTestId('people-cancel-invite').click();await line(email).waitFor({state:'detached'});if(await row(open,[tenant,email])) throw Error('The invitation was not cancelled');
  // Removing: shut out by the server, and no key made from now on is for that computer.
  const reach=async()=>{const u=new URL('/api/relay',base);u.searchParams.set('mode','directory');u.searchParams.set('device',device.id);const r=await b.request.get(u.href);try{return r.status();}finally{await r.dispose();}};
  if(await reach()!==200) throw Error('The colleague was out before the removal');
  await line('Invite gate colleague').getByTestId('people-remove').click();const began=Date.now();await a.getByTestId('people-remove-yes').click();
  await line('Invite gate colleague').filter({hasText:'Removed'}).waitFor();await a.getByTestId('people-toast').filter({hasText:'Removed '}).waitFor();const ms=Date.now()-began;
  if((await row(member,[device.id])).status!=='suspended') throw Error('The membership is still active');
  const newest=await row('SELECT device_ids::text[] AS ids,grid FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1',[tenant]);
  if(newest.ids.includes(device.id)||newest.grid.people.some(p=>p.userId===now.user_id)) throw Error('The newest keys are still for the removed person');
  if(await reach()!==401) throw Error('The removed colleague still reaches the team');
  if(await a.getByTestId('people-finishing').count()) throw Error('The page says that something is left to do');
  if(!await a.evaluate(()=>window.__samePage===1&&location.pathname==='/home')) throw Error('The Owner had to load a page again');
  return {removedMs:ms,oneLoad:true,sentAgain:true,cancelled:true};
}
async function run({ownerPage:a,inviteePage:b,db,owner,device,passphrase,joinAs,base,mails}){
  stage='join';
  // PR 1.5: Approve on Home was the last step for both people; B's screen lets them in when the data is there.
  await b.getByTestId('waiting').waitFor({state:'detached',timeout:90000});
  mark('t_b_let_in');
  const result=b.getByTestId('price-check-result');
  await priceCheck(b);
  await result.filter({hasText:'120.00'}).waitFor();
  mark('t_b_first_pack');
  assert.equal((await db.query(`SELECT 1 FROM public.relay_pack_wrap WHERE recipient_device=$1 AND pack IN ${COST_SQL}`,[device.id])).rowCount,0);
  const head=async()=>Number((await db.query("SELECT max(version) AS v FROM public.relay_pack_version WHERE tenant_id=$1 AND pack='book'",[owner.tenantId])).rows[0].v);
  for(let i=1;i<=10;i++){
    const before=await head();
    // PR 1.4: nobody presses anything. The first five edits come after the 15 seconds in which a next send waits; the other
    // five follow straight on, so they include that wait and are recorded, not held to the target.
    stage=i<=5?'spaced':'backToBack';
    if(stage==='spaced') await a.waitForTimeout(16000);
    const price=(120+i)+'.00';
    console.log('Trial',i);
    await load(a,price);
    const saved=Date.now();
    const visible=result.filter({hasText:price});
    while(await head()<=before){
      if(Date.now()-saved>60000) throw Error('Book publication timeout');
      await b.waitForTimeout(250);
    }
    const published=Date.now();
    // PR 3.1: B's open screen follows by itself. Nobody presses or reloads anything, and a notice says what changed.
    while(!await visible.isVisible()){
      if(Date.now()-saved>90000) throw Error('The open screen did not follow the new price');
      await b.waitForTimeout(100);
    }
    if(!/Book prices updated by .+ (?:just now|at )/.test(await b.getByTestId('live-update').innerText())) throw Error('No notice of the change');
    // PR 5.4: the label beside the title names the same person. It uses the name they gave, as the change history does, where the notice has
    // their email; nobody else's name, and no sign-in ID.
    const by=/updated by (.+?) (?:just now|at )/.exec(await b.getByTestId('live-update').innerText())[1];await b.getByTestId('price-label').filter({hasText:/^Prices updated (just now|\d+ minutes? ago) by /}).waitFor({timeout:20000});const label=await b.getByTestId('price-label').innerText();if(!['Invite gate owner',by].some(n=>label.endsWith(' by '+n))) throw Error('The label names someone else than the notice');if([by,label].some(x=>/(?:^| )[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x))) throw Error('A sign-in ID stands for a person');
    measurements.push({mode:stage,t_published_observed:published,t_edit_saved:saved,t_b_screen_shows:Date.now()});
    await go(a,'A','home');
    await a.getByTestId('after-import').waitFor({state:'detached'});
  }
  // PR 1.4: an edit, then Lock vault at once. B gets it while A's vault is still locked.
  stage='lock';
  await a.waitForTimeout(16000);
  await load(a,'131.00');
  const locked=Date.now();
  await button(a,'Lock vault').click();
  await button(a,'Unlock vault').waitFor();
  while(!await result.filter({hasText:'131.00'}).isVisible()){
    if(Date.now()-locked>60000) throw Error('Edit before lock did not arrive');
    await b.waitForTimeout(100);
  }
  mark('t_lock_edit_seen');
  const lockMs=Date.now()-locked;
  await a.getByLabel('Vault passphrase').fill(passphrase);
  await button(a,'Unlock vault').click();
  await button(a,'Lock vault').waitFor();
  const editors=await thirdPerson(a,b,joinAs,head);
  const own=await ownResults(a);await ownClaim(a);await ownDocument(a);await ownMonth(a,own);
  console.log('Stage roles');await roles(a,b,db,{id:device.id,tenantId:owner.tenantId},own);
  stage='people';console.log('Stage',stage);const people=await peoplePage(a,b,{db,owner,device,base,mails});
  stage='privacy';console.log('Stage',stage);for(const verify of scans) await verify(db,owner.tenantId);
  const summary={};
  for(const mode of ['spaced','backToBack']){
    const ms=measurements.filter(x=>x.mode===mode).map(x=>x.t_b_screen_shows-x.t_edit_saved).sort((a,b)=>a-b);
    summary[mode]={medianMs:ms[2],maxMs:ms[4]};
  }
  summary.lock={ms:lockMs};summary.secondEditor=editors;summary.people=people;summary.results={sameTotalMs:own.seen};summary.claims={paymentToOtherScreenMs:own.claimMs};summary.month={buttonAfterMs:own.closeAfterMs};
  // PR 1.5: from the click on Approve until the new person reads a shared price on their screen, as the handoff asks.
  summary.join={approveToDataMs:times.t_b_first_pack-times.t_approve_clicked,approveToLetInMs:times.t_b_let_in-times.t_approve_clicked};
  const evidence={steps,times,measurements,summary,matrix};
  console.table(steps);console.table(times);console.table(summary);console.table(matrix);
  await writeFile('test-results/sharing-steps-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(evidence,null,2));
  console.log('sharing-evidence '+JSON.stringify(evidence));
  if(summary.spaced.maxMs>15000) throw Error('An edit took longer than 15 s to reach the open screen');
  if(editors.editToOtherScreenMs>15000) throw Error('A second editor took longer than 15 s');
  if(summary.join.approveToDataMs>10000) throw Error('Data took longer than 10 s after Approve');
  if(summary.spaced.maxMs>15000) throw Error('An edit took longer than 15 s to reach the other person');
}
try {
  await inviteGate({mark,run,async page(ctx,actor){
    scans.push(observe(ctx,markers)); await seeUploads(ctx);
    return wrap(await ctx.newPage(),actor);
  },async seed(a){await a.evaluate(()=>{window.__samePage=1;});await load(a,'120.00');stage='invite'}});
} catch (error) {
  const location=String(error.stack).match(/test-(?:two-account-sharing|invite-browser)\.mjs:\d+:\d+/)?.[0];
  // Our own short messages are safe to print; a browser error may quote the page, so only its kind is.
  const reason=error.constructor===Error&&/^[\w /'-]{1,60}$/.test(error.message)?error.message:error.name;
  console.error('Sharing gate stopped',stage,location,reason,steps.slice(-3));
  process.exitCode=1;
}
