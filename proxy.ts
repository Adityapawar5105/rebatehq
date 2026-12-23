import { createServerClient } from "@supabase/ssr";
import { authCookie, authCookieOptions } from "./lib/supabase/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { DEVICE_COOKIE, deviceCookie, newSecret, presented } from "./lib/vault-sync/device";

/**
 * CSRF guard for state-changing requests that carry an Origin header. The origin must
 * name the host the browser addressed (X-Forwarded-Host behind a proxy, else Host), the
 * same check Next.js applies to Server Actions. nextUrl reflects the address the server
 * is bound to (for example 0.0.0.0 in a container or CI), so comparing against it
 * rejected every legitimate browser POST there (found by the 7A relay gate, CI #80).
 */
export function originVerdict(origin:string,headers:Headers,fallbackHost:string,fallbackProtocol?:string):"same"|"cross"|"invalid"{
 let url:URL;try{url=new URL(origin);}catch{return "invalid";}
 if(!["http:","https:"].includes(url.protocol))return "invalid";
 const forwarded=headers.get("x-forwarded-host")?.split(",")[0]?.trim();
 const host=(forwarded||headers.get("host")||fallbackHost).toLowerCase();
 if(url.host.toLowerCase()!==host)return "cross";
 // Stress test S22 (17 Dec 2026): the scheme must match too, so an http:// page on the same host cannot post to the
 // https:// app. The scheme is the one the platform saw (X-Forwarded-Proto behind a proxy), else the server's own.
 const proto=headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
 const expected=proto?proto.replace(/:?$/,":"):fallbackProtocol?.toLowerCase();
 return expected&&url.protocol!==expected?"cross":"same";
}
/** Pages that need a signed-in person (stress test S25). The account pages, /home and /setup. */
export function signedInPage(pathname:string){return pathname==="/home"||pathname==="/setup"||pathname==="/invite/other-workspace"||pathname==="/account"||pathname.startsWith("/account/");}
export async function proxy(request:NextRequest){
 const origin=request.headers.get("origin");
 if(origin&&["POST","PUT","PATCH","DELETE"].includes(request.method)){
  const verdict=originVerdict(origin,request.headers,request.nextUrl.host,request.nextUrl.protocol);
  if(verdict!=="same")return new NextResponse(verdict==="invalid"?"Invalid request origin":"Cross-origin request denied",{status:403,headers:{"cache-control":"no-store"}});
 }
 const requestHeaders=new Headers(request.headers);const nonce=randomBytes(18).toString("base64");
 const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL||"";let connectOrigin="";try{connectOrigin=new URL(supabaseUrl).origin}catch{}
 // Team sharing S4: the worker's Realtime doorbell socket, ws: or wss: by the same scheme as the Supabase URL.
 const socketOrigin=connectOrigin.replace(/^http/,"ws");
 const dev=process.env.NODE_ENV!=="production";
 // Header configuration only: local Wasm/workers on the lab and local shell.
 const lab=["/lab/vault","/home"].includes(request.nextUrl.pathname)||request.nextUrl.pathname.startsWith("/spike/");
 // Only engine workers fetch verified in-memory WASM blobs. Page fetch policy
 // stays self-only; no external host or JS unsafe-eval is added.
 const workerAsset=request.nextUrl.pathname.startsWith("/spike/");
 const policy=["default-src 'self'",`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev?" 'unsafe-eval'":""}${lab?" 'wasm-unsafe-eval'":""}`,...(lab?["worker-src 'self' blob:"]:[]),"style-src 'self' 'unsafe-inline'","img-src 'self' data: blob:","font-src 'self' data:",`connect-src 'self' ${workerAsset?`blob: ${connectOrigin} ${socketOrigin}`.trim():lab?"":connectOrigin}`.trim(),"object-src 'none'","base-uri 'self'","form-action 'self'","frame-ancestors 'none'",...(dev?[]:["upgrade-insecure-requests"])].join("; ");
 requestHeaders.set("x-nonce",nonce);requestHeaders.set("Content-Security-Policy",policy);
 let response=NextResponse.next({request:{headers:requestHeaders}});
 if(supabaseUrl&&process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY){
  const supabase=createServerClient(supabaseUrl,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{cookieOptions:authCookieOptions(),cookies:{getAll:()=>request.cookies.getAll(),setAll(values){values.forEach(({name,value})=>request.cookies.set(name,value));requestHeaders.set("cookie",request.cookies.toString());response=NextResponse.next({request:{headers:requestHeaders}});values.forEach(({name,value,options})=>response.cookies.set(name,value,authCookie(options)));}}});
  const {data,error}=await supabase.auth.getClaims();
  // Stress test S25 (17 Dec 2026): a signed-out request for an app page gets a real redirect to /login here. In the page the
  // redirect came after the loading screen had already started a 200 response, so the browser saw 200 and then a refresh.
  // Only a clear "no session" (no claims and no error) is sent away; an error leaves the page to decide.
  if(!data?.claims&&!error&&signedInPage(request.nextUrl.pathname)){
   // Next.js reads a middleware Location as a URL, so a bare "/login" answers 500. Built on the request's own address, the
   // adapter turns a same-host redirect back into a relative "/login" (the reason lib/see-other.ts uses relative paths).
   const target=request.nextUrl.clone();target.pathname="/login";target.search="";
   const login=new NextResponse(null,{status:307,headers:{location:target.toString(),"cache-control":"no-store"}});
   for(const cookie of response.cookies.getAll())login.cookies.set(cookie);
   return login;
  }
  // PR 4.2: the page that opens the vault gives this browser the secret with which it proves which computer it is (lib/vault-sync/device.ts).
  if(data?.claims&&process.env.VAULT_SYNC_ENABLED==="true"&&request.method==="GET"&&signedInPage(request.nextUrl.pathname)&&!presented(request.cookies.get(DEVICE_COOKIE)?.value))response.headers.append("set-cookie",deviceCookie(newSecret()));
 }
 response.headers.set("Content-Security-Policy",policy);response.headers.set("X-Content-Type-Options","nosniff");response.headers.set("Referrer-Policy","strict-origin-when-cross-origin");response.headers.set("X-Frame-Options","DENY");response.headers.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");response.headers.set("Cross-Origin-Opener-Policy","same-origin");if(!dev)response.headers.set("Strict-Transport-Security","max-age=63072000; includeSubDomains; preload");
 return response;
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"]};
