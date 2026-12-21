import {generateKeys} from './control-plane-keys.mjs'
import {spawn,spawnSync} from 'node:child_process'
import {mkdirSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs'
const scale=process.argv.includes('--scale')
mkdirSync('test-results',{recursive:true})
const base='http://127.0.0.1:3152'
const env={...process.env,...generateKeys(),VAULT_LAB_ENABLED:'true',NEXT_TELEMETRY_DISABLED:'1',VAULT_TEST_URL:base}
const run=(...args)=>{const r=spawnSync(process.execPath,args,{env,stdio:'inherit'});if(r.status!==0)throw Error('Lab stage failed '+args[0])}
run('scripts/build-spike.mjs')
run('node_modules/next/dist/bin/next','build')
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3152'],{env,stdio:'inherit'})
try{
for(let i=0;i<50;i++){try{if((await fetch(base+'/lab/vault')).ok)break}catch{}await new Promise(r=>setTimeout(r,1000))}
if (process.argv.includes("--erp-shapes")) {
  for(const shape of ["headers","rejects","wide"])run("scripts/test-vault-browser.mjs","--pilot-shape="+shape);
} else if (process.argv.includes("--restore-sizes")) {
  for(const lines of [100000,500000,1000000]){
    run("scripts/test-vault-browser.mjs","--scale-lifecycle","--restore-lines="+lines);
    const {lifecycle:r}=JSON.parse(readFileSync("test-results/restore-"+lines+".json","utf8"));
    if(r.stored!==lines||r.samples?.length!==3||!r.samples.every(ms=>Number.isFinite(ms)&&ms>0))throw Error("Invalid restore benchmark");
  }
} else if (scale) {
  const summary = ["## Scale recovery", "", "Synthetic restore through verified totals. File selection is excluded.",
    "", "| Case | Backup bytes | Restore ms | 10 s target |","|---|---:|---:|---|"];
  for (const fixture of ["lifecycle","mixed"]) {
    run("scripts/test-vault-browser.mjs","--scale-lifecycle",...(fixture==="mixed"?["--mixed"]:[]));
    const {lifecycle:test}=JSON.parse(readFileSync("test-results/scale-"+fixture+".json","utf8"));
    const ms=test.timings.restore;
    if (!Number.isFinite(ms) || ms<=0 || !test.bytes || !test.overCapRejected) throw Error("Incomplete Scale evidence");
    summary.push(["",fixture,test.bytes,ms,ms<=10000?"Met":"Missed",""].join(" | ").trim());
    if(ms>10000) console.warn("::warning::Scale "+fixture+" restore exceeded 10 seconds ("+ms+" ms)");
    writeFileSync("test-results/scale-summary.md",summary.join("\n")+"\n");
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join("\n")+"\n");
} else {
  run('scripts/test-public-walkthrough.mjs');
  run('scripts/test-vault-browser.mjs','--role-evidence');
}
}finally{server.kill()}
