import { VaultError } from './protocol';
import { msg } from "../i18n/core";
export type BackupConfig = { directory: FileSystemDirectoryHandle | null; hours: number; last: string | null; error: boolean; pendingWrite?: boolean };
const defaults = (): BackupConfig => ({directory:null,hours:24,last:null,error:false});
async function db() { return new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('rebatehq-backup-handles',1);r.onupgradeneeded=()=>r.result.createObjectStore('handles');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(new Error(msg("vault.backup.backupSettingsUnavailable")));}); }
/** Settings saved before the RebateHQ rename sit in the legacy database. Opening a missing database would create it, so abort the upgrade to detect that. */
async function legacyBackupConfig(scope: string): Promise<BackupConfig | null> {
  return new Promise(resolve=>{let missing=false;const r=indexedDB.open('margindesk-backup-handles',1);
    r.onupgradeneeded=()=>{missing=true;r.transaction!.abort();};
    r.onerror=()=>resolve(null);r.onblocked=()=>resolve(null);
    r.onsuccess=()=>{if(missing){r.result.close();resolve(null);return;}const d=r.result;try{const g=d.transaction('handles').objectStore('handles').get(scope);g.onsuccess=()=>{d.close();resolve(g.result??null);};g.onerror=()=>{d.close();resolve(null);};}catch{d.close();resolve(null);}};});
}
export async function backupConfig(scope: string): Promise<BackupConfig> {
  const d=await db();let found:BackupConfig|undefined;
  try{found=await new Promise<BackupConfig|undefined>((resolve,reject)=>{const r=d.transaction('handles').objectStore('handles').get(scope);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{d.close();}
  if(found)return found;
  const legacy=await legacyBackupConfig(scope);
  if(legacy){await storeBackupConfig(scope,legacy);return legacy;}
  return defaults();
}
export async function storeBackupConfig(scope: string, value: BackupConfig) {const d=await db();try{await new Promise<void>((resolve,reject)=>{const tx=d.transaction('handles','readwrite');tx.objectStore('handles').put(value,scope);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{d.close();}}
/** PR 4.7: forgets the backup folder of this vault, also where the app kept it before it was renamed: from there it would come back. */
export async function forgetBackupConfig(scope: string) {
  await storeBackupConfig(scope,defaults());if(!await legacyBackupConfig(scope))return;
  await new Promise<void>(resolve=>{const r=indexedDB.open('margindesk-backup-handles',1);r.onerror=r.onblocked=()=>resolve();r.onsuccess=()=>{const d=r.result,done=()=>{d.close();resolve();};try{const tx=d.transaction('handles','readwrite');tx.objectStore('handles').delete(scope);tx.oncomplete=done;tx.onerror=tx.onabort=done;}catch{done();}};});
}

type Queryable = FileSystemDirectoryHandle & {queryPermission?:(options:{mode:'readwrite'})=>Promise<PermissionState>};
export async function folderPermission(directory:Queryable|null) {
  if (!directory) return null;
  // Some private browser file systems have no permission API.
  if (!directory.queryPermission) return 'unknown' as const;
  try { return await directory.queryPermission({mode:'readwrite'}); }
  catch { return 'denied' as const; }
}
export function paused(permission:Awaited<ReturnType<typeof folderPermission>>) {
  return permission==='prompt'||permission==='denied';
}
async function copyVerified(source:Blob,target:FileSystemFileHandle) {
  await source.stream().pipeTo(await target.createWritable());
  const saved=await target.getFile();
  if(!saved.size||saved.size!==source.size) throw new Error('size');
  const chunk=1024*1024;
  for(let i=0;i<saved.size;i+=chunk){
    const [a,b]=await Promise.all([source,saved].map(async file=>new Uint8Array(await file.slice(i,i+chunk).arrayBuffer())));
    if(a.length!==b.length||a.some((byte,j)=>byte!==b[j])) throw new Error('content');
  }
}
export async function writeBackup(source:Blob,directory:FileSystemDirectoryHandle,preservePrevious=false,beforePublish?:()=>Promise<void>) {
  if(paused(await folderPermission(directory))) throw new VaultError('BACKUP',msg("backup.reconnect"));
  const name='rebatehq-backup.enc';
  try {
    if(!source.size) throw new Error('empty');
    // Never rotate an interrupted or unverified write over the previous copy.
    if(!preservePrevious){
      let old:File|undefined;
      try { old=await (await directory.getFileHandle(name)).getFile(); }
      catch(e){if(!(e instanceof DOMException&&e.name==='NotFoundError')) throw e;}
      if(old?.size) await copyVerified(old,await directory.getFileHandle('rebatehq-backup.previous.enc',{create:true}));
    }
    await beforePublish?.();
    await copyVerified(source,await directory.getFileHandle(name,{create:true}));
  } catch { throw new VaultError('BACKUP',msg("vault.backup.backupCouldNotBe")); }
}
