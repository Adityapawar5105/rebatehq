import { readJsonLimited } from "@/lib/request";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { withDatabase } from "@/lib/db";
import { CreateTenantSchema } from "@/lib/validators";
import { rateLimit } from "@/lib/rate-limit";
import { hasLiveWorkspace } from "@/lib/team-admin";
import { HttpError, errorResponse } from "@/lib/authz";
import { inAnotherWorkspace } from "@/lib/auth-forward";
import { msg } from "../../../lib/i18n/core";
export const runtime="nodejs";
export async function POST(request:Request){try{const limit=await rateLimit(request,"tenant-create",3,60*60_000);if(!limit.ok)return NextResponse.json({error:msg("api.tenants.tooManyWorkspaceCreation")},{status:429});const parsed=CreateTenantSchema.safeParse(await readJsonLimited(request));if(!parsed.success)return NextResponse.json({error:msg("api.tenants.enterAWorkspaceName")},{status:400});const supabase=await createSupabaseServerClient();const {data:{user},error}=await supabase.auth.getUser();if(error||!user)return NextResponse.json({error:msg("api.tenants.pleaseSignInFirst")},{status:401});const tenantId=await withDatabase({userId:user.id,headers:request.headers},async db=>{if(await hasLiveWorkspace(db,user.id))return null;const result=await db.query<{tenant_id:string}>("SELECT public.create_tenant_with_owner($1) AS tenant_id",[parsed.data.name]).catch(error=>{throw inAnotherWorkspace(error)?new HttpError(409,msg("api.tenants.youAlreadyBelongTo")):error;});return result.rows[0]?.tenant_id||null});if(!tenantId)return NextResponse.json({error:msg("api.tenants.youAlreadyBelongTo")},{status:409});const cookieStore=await cookies();cookieStore.set("md-tenant",tenantId,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:60*60*24*365});return NextResponse.json({tenantId},{status:201})}catch(error){if(error instanceof HttpError)return errorResponse(error);if(error instanceof Error&&error.message.includes("rate limiter"))return NextResponse.json({error:msg("api.tenants.workspaceSetupIsTemporarily")},{status:503});console.error(JSON.stringify({event:"tenant.create_error",name:error instanceof Error?error.name:"unknown"}));return NextResponse.json({error:msg("api.tenants.workspaceCouldNotBe")},{status:500})}}
