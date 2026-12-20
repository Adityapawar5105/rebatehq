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
    rows:rows.length, claims:data.claims.length, totalsCents:controllerTotals(data),
    excludedDrafts:data.drafts, excludedPrepared:data.prepared, evidenceCapped:data.evidenceCapped, files
  };
  zip.file("manifest.json",JSON.stringify(manifest,null,2));
  const blob = await zip.generateAsync({type:"blob"});
  return {name:`rebatehq-finance-${today}.zip`,blob,manifest};
}
