import { accountAuditQuery } from "@/lib/account-audit";
import { can } from "@/lib/permissions";
import { getAppContext, databaseContext } from "@/lib/context";
import { assertPermission, errorResponse } from "@/lib/authz";
import { withDatabase } from "@/lib/db";
import { csvDocument } from "@/lib/csv";
export const runtime = "nodejs";
// Fixed metadata projection: never return historical business snapshots, IP or user agent.
export async function GET(request: Request) {
 try { const context=await getAppContext(request.headers);assertPermission(context,"audit.read");
 const params = new URL(request.url).searchParams;
 const csv = params.get("format") === "csv";
 const directory = can(context.role, "users.read");
 const from = params.get("from") || null, to = params.get("to") || null;
 for (const date of [from,to]) {
   if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)) {
     return Response.json({error:"Invalid date"}, {status:400});
   }
 }
 const data = await withDatabase(databaseContext(context,request.headers), async db => (await db.query(accountAuditQuery(directory),
   [context.tenantId,params.get("actor")?.trim()||null,params.get("action")?.trim()||null,from,to,csv?5000:200])).rows);
 if (csv) {
   const columns = ['id','actor_id',...(directory?['actor_email']:[]),'action','entity_type','entity_id','created_at'];
   return new Response(csvDocument(columns,data.map(r=>columns.map(c=>r[c]))),{headers:{'Content-Type':'text/csv;charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename=rebatehq-control-audit.csv'}});
 }
 return Response.json({data},{headers:{'Cache-Control':'no-store'}});
 } catch(e){return errorResponse(e);}
}
