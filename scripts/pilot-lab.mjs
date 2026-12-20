import {generateKeys} from './control-plane-keys.mjs'
import {spawn,spawnSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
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
if (scale) {
  for (const extra of [[],['--mixed']]) run('scripts/test-vault-browser.mjs','--scale-lifecycle',...extra)
} else run('scripts/test-vault-browser.mjs','--role-evidence')
}finally{server.kill()}
