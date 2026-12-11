import {build} from "esbuild";
import {createRequire} from "node:module";
import {mkdir,copyFile,writeFile,readFile,rm} from "node:fs/promises";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import path from "node:path";
import {licenceKeyForWorker} from "./lab-env.mjs";
const require=createRequire(import.meta.url);
const root=path.resolve(import.meta.dirname,"..");
const dist=path.dirname(require.resolve("@duckdb/duckdb-wasm"));
// Open Playground (scripts/build-playground.mjs): SPIKE_OUTPUT writes the engine files elsewhere than public/spike, and
// ENGINE_GZIP=1 ships the DuckDB engine gzipped. The static host refuses files over 25 MiB and the engine is about 33 MiB;
// the worker unzips it and checks the unzipped bytes against the same pin.
const output=process.env.SPIKE_OUTPUT?path.resolve(process.env.SPIKE_OUTPUT):path.join(root,"public","spike");
const engineGzip=process.env.ENGINE_GZIP==="1";
// QA 10 Dec 2026 (RHQ-01): the key can live in .env.local, which a package script does not see; see scripts/lab-env.mjs.
const licence=licenceKeyForWorker(root);
// Open Playground (blueprint item 44): origins where the worker may start demo mode. The app's own origin is never one.
// PLAYGROUND_EXTRA_ORIGINS adds local and CI addresses (comma-separated), e.g. http://try.localhost:3200.
const playgroundOrigins=["https://try.rebatehq.app","https://rebatehq-try.pages.dev","https://*.rebatehq-try.pages.dev",...(process.env.PLAYGROUND_EXTRA_ORIGINS||"").split(",").map(s=>s.trim()).filter(Boolean)];
for(const origin of playgroundOrigins)if(/app\.rebatehq\.app|staging\.rebatehq\.app/.test(origin))throw new Error("The app's own origin can never be a Playground origin.");

await mkdir(output,{recursive:true});
const names=["duckdb-mvp.wasm","duckdb-eh.wasm","duckdb-coi.wasm","duckdb-browser-mvp.worker.js","duckdb-browser-eh.worker.js","duckdb-browser-coi.worker.js","duckdb-browser-coi.pthread.worker.js"];
const files={};
const silence="Object.assign(console,{log(){},info(){},warn(){},error(){},debug(){}});\n";
for(const name of names){
 if(name.endsWith(".js"))await writeFile(path.join(output,name),silence+await readFile(path.join(dist,name),"utf8"));
 else await copyFile(path.join(dist,name),path.join(output,name));
 files[name]=createHash("sha256").update(await readFile(path.join(output,name))).digest("hex");
}
await writeFile(path.join(output,"vault-ram-worker.js"),silence+await readFile(path.join(root,"lib/vault/ram-filesystem.js"),"utf8")+"\n"+await readFile(path.join(output,"duckdb-browser-eh.worker.js"),"utf8"));
files["vault-ram-worker.js"]=createHash("sha256").update(await readFile(path.join(output,"vault-ram-worker.js"))).digest("hex");
// 7F-2: DuckDB's signed Parquet extension (vendor/duckdb-extensions/README.md), served from this origin and pinned.
const parquet="extensions/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm",parquetSha="22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55";
const parquetBytes=await readFile(path.join(root,"vendor/duckdb-extensions/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm"));
if(createHash("sha256").update(parquetBytes).digest("hex")!==parquetSha)throw new Error("The vendored DuckDB Parquet extension does not match its pinned SHA-256.");
await mkdir(path.join(output,"extensions/v1.4.3/wasm_eh"),{recursive:true});await writeFile(path.join(output,parquet),parquetBytes);files[parquet]=parquetSha;
const pins={};
for(const name of Object.keys(files))pins[name]={integrity:"sha256-"+Buffer.from(files[name],"hex").toString("base64"),bytes:(await readFile(path.join(output,name))).length};
// The vault worker is a module worker split into chunks, so code used only on demand (pdf.js for PDF tables, 7F-2)
// is fetched from this origin when first needed instead of with every unlock. Old chunks are removed first.
await rm(path.join(output,"chunks"),{recursive:true,force:true});
for(const [entry,out] of [["lib/vault/worker.ts","vault-worker.js"]]){ // the spike lab worker went with the lab (13.4)
 const split=out==="vault-worker.js";
 await build({entryPoints:split?{"vault-worker":path.join(root,entry)}:[path.join(root,entry)],...(split?{outdir:output,splitting:true,entryNames:"[name]",chunkNames:"chunks/[name]-[hash]"}:{outfile:path.join(output,out)}),bundle:true,format:"esm",platform:"browser",target:"es2022",minify:true,legalComments:"eof",banner:{js:silence},define:{__ENGINE_GZIP__:JSON.stringify(engineGzip),__DUCKDB_ASSET_PINS__:JSON.stringify(pins),__PLAYGROUND_ORIGINS__:JSON.stringify(playgroundOrigins),"process.env.NODE_ENV":'"production"',"process.env.NEXT_PUBLIC_LICENCE_VERIFY_KEY":JSON.stringify(licence.key)}});
}
await writeFile(path.join(output,"assets.json"),JSON.stringify({duckdbWasm:"1.32.0",files,pins},null,2)+"\n");
if(engineGzip){
 // Only duckdb-eh.wasm is loaded (lib/vault/engine.ts); it ships as duckdb-eh.wasm.gz and the unused builds are dropped.
 await writeFile(path.join(output,"duckdb-eh.wasm.gz"),gzipSync(await readFile(path.join(output,"duckdb-eh.wasm")),{level:9}));
 for(const name of ["duckdb-eh.wasm","duckdb-mvp.wasm","duckdb-coi.wasm"])await rm(path.join(output,name),{force:true});
}
console.log("Licence verification key for the worker: "+(licence.key?"from "+licence.source:"not set")+".");
console.log("Built local workers with embedded integrity pins for seven DuckDB assets, the RAM wrapper and the Parquet extension (no CDN).");
