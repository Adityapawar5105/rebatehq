import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

function fail(code) {
  console.error("::error::" + code);
  process.exitCode = 1;
}

function scan() {
  // Report only filenames, never matching lines or values.
  const outcome = spawnSync("git", ["grep","--cached","-IlE",
    "(-----BEGIN (RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{75,}|gh[pousr]_[A-Za-z0-9]{36}|AKIA[A-Z0-9]{16}|sk_live_[A-Za-z0-9]{24,}|sb_secret_[A-Za-z0-9_-]{25,})",
    "--","."], {encoding:"utf8"});
  if (outcome.status === 0) fail("Credential pattern in " + outcome.stdout.trim().split("\n").length + " tracked files. Inspect locally before pushing.");
  else if (outcome.status !== 1) fail("Credential scan unavailable");
}

async function probe(url, check, hosts = [new URL(url).hostname]) {
  try {
    const response = await fetch(url,{redirect:"follow",signal:AbortSignal.timeout(15000)});
    const body = await response.text();
    return response.status === 200 && hosts.includes(new URL(response.url).hostname) && check(body);
  } catch { return false; }
}

async function publicChecks() {
  const hasBrand = html => /rebatehq/i.test(html);
  const contact = body => /^Contact: mailto:/mi.test(body) &&
    Date.parse(body.match(/^Expires:\s*(\S+)/mi)?.[1]) > Date.now()+30*86400000;
  if (!contact(readFileSync("public/.well-known/security.txt","utf8"))) fail("Renew security contact within 30 days");
  if (!await probe("https://app.rebatehq.app/.well-known/security.txt",contact)) fail("Live security contact unavailable or due for renewal");
  if (!await probe("https://try.rebatehq.app/",hasBrand)) fail("Playground unavailable");
  if (!await probe("https://rebatehq.app/pricing",html=>hasBrand(html)&&html.includes('data-tier="scale"'),
    ["rebatehq.app","app.rebatehq.app"])) fail("Pricing route or Scale card unavailable");
  for (const path of ["/","/legal/privacy","/legal/terms","/legal/pilot-terms"]) {
    const ok=await probe("https://rebatehq.app"+path,html=>hasBrand(html)&&!/not published yet|placeholder text/i.test(html));
    if (!ok) {
      if (process.env.SITE_LAUNCHED === "true") fail("Site route failed "+path);
      else console.warn("::warning::Deferred site route failed "+path);
    }
  }
}

async function drift() {
  if (!process.env.PILOT_DRIFT_URL) {
    console.warn("::warning::Remote migration comparison not configured");
    return;
  }
  const db = new pg.Client({connectionString:process.env.PILOT_DRIFT_URL,connectionTimeoutMillis:10000,statement_timeout:15000});
  try {
    await db.connect();
    await db.query("BEGIN READ ONLY");
    const {rows}=await db.query("SELECT version FROM supabase_migrations.schema_migrations ORDER BY version");
    await db.query("ROLLBACK");
    const expected=readdirSync("supabase/migrations").filter(x=>x.endsWith(".sql")).map(x=>x.split("_")[0]).sort();
    if (JSON.stringify(rows.map(r=>r.version))!==JSON.stringify(expected)) fail("Migration version list differs from main");
  } catch { fail("Unable to compare migration history"); }
  finally { await db.end(); }
}

switch(process.argv[2]) {
  case "scan": scan(); break;
  case "public": await publicChecks(); break;
  case "drift": await drift(); break;
  default: fail("Expected scan, public or drift");
}
