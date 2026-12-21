import { RECEIPT_FIELDS } from "./settlement";
import { centsText } from "../margin/decimal";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";
import JSZip from "jszip";
import { financeFile, financeRows } from "./finance";
import { controllerFile, controllerRows, controllerTotals } from "./controller";
import { freezeHeaders } from "./workbook";
import type { Engine } from "../vault/engine";
import type { Locale } from "../i18n/core";

/** Called as one serialized worker command. No separate export requests can interleave. */
export async function financePackage(engine: Engine, today: string, at: string, locale: Locale) {
  const rows = await financeRows(engine, today, at);
  const data = await controllerRows(engine, today, at);
  if(!claimsAgree(rows,data)) throw new VaultError("SUPPLIER",msg("checks.mismatch"));
  const zip = new JSZip();
  const files: { name: string; sha256: string; bytes: number }[] = [];
  async function add(file: { name: string; blob: Blob }) {
    const bytes = await file.blob.arrayBuffer();
    const hash = await crypto.subtle.digest("SHA-256",bytes);
    const sha256 = Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
    files.push({name:file.name,sha256,bytes:bytes.byteLength});
    zip.file(file.name,bytes);
  }
  await add(financeFile(rows,"csv",today));
  await add(await freezeHeaders(financeFile(rows,"xlsx",today)));
  await add(await freezeHeaders(controllerFile(data,today,locale)));
  const manifest = {
    format:"rebatehq-finance/1", businessDate:today, generatedAt:at, currency:data.currency,
    supplierBalancesChecked:true, rows:rows.length, claims:data.claims.length, totalsCents:controllerTotals(data),
    excludedDrafts:data.drafts, excludedPrepared:data.prepared, evidenceCapped:data.evidenceCapped, files
  };
  zip.file("manifest.json",JSON.stringify(manifest,null,2));
  const blob = await zip.generateAsync({type:"blob"});
  return {name:`rebatehq-finance-${today}.zip`,blob,manifest};
}

// Compare multisets so even repeated supplier references retain their multiplicity.
export function claimsAgree(rows:Awaited<ReturnType<typeof financeRows>>, data:Awaited<ReturnType<typeof controllerRows>>) {
  const counts=new Map<string,number>();
  const receipts=new Map<string,Map<string,bigint>>();
  for(const item of data.entries){
    if(item.voided || item.kind!=="received") continue;
    const totals=receipts.get(item.claimId)??new Map<string,bigint>();
    const field="received_"+item.method;
    totals.set(field,(totals.get(field)??BigInt(0))+BigInt(item.amount));
    receipts.set(item.claimId,totals);
  }
  for(const r of rows) if(r.record_type==="supplier_claim"){
    const key=JSON.stringify([r.currency,r.reference,r.counterparty,r.claimed,r.paid,r.written_off,r.outstanding,r.claim_status,...RECEIPT_FIELDS.map(k=>r[k])]);
    counts.set(key,(counts.get(key)??0)+1);
  }
  for(const c of data.claims){
    const amounts=[c.expected,c.received,c.writtenOff,c.owed].map(x=>BigInt(x));
    const [expected,paid,adjusted,open]=amounts;
    if(expected!==paid+adjusted+open) return false;
    const split=RECEIPT_FIELDS.map(k=>receipts.get(c.id)?.get(k)??BigInt(0));
    if(split.reduce((a,b)=>a+b,BigInt(0))!==paid) return false;
    const key=JSON.stringify([data.currency,c.reference,c.supplier,...amounts.map(x=>centsText(x)),c.status,...split.map(x=>centsText(x))]);
    const n=counts.get(key);
    if(!n) return false;
    if(n===1) counts.delete(key);
    else counts.set(key,n-1);
  }
  return counts.size===0;
}
