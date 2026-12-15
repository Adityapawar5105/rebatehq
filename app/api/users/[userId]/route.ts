import { readJsonLimited } from "@/lib/request";
import { databaseContext } from "@/lib/context";
import { NextResponse } from "next/server";
import { getAppContext } from "@/lib/context";
import { assertPermission,errorResponse,HttpError } from "@/lib/authz";
import { withDatabase } from "@/lib/db";
import { appendAudit } from "@/lib/audit";
import { z } from "zod";
import { msg } from "../../../../lib/i18n/core";
import { removeMember, restoreMember } from "@/lib/team-admin";
export const runtime="nodejs";
const RoleChange=z.object({role:z.enum(["owner","manager","analyst","rep"])});
/** Stress test plan F2: {status:"active"} gives a removed member their access back. */
const Restore=z.object({status:z.literal("active")}).strict();
export async function PATCH(request:Request,{params}:{params:Promise<{userId:string}>}){try{const context=await getAppContext(request.headers);assertPermission(context,"users.role.change");const {userId}=await params;if(!z.string().uuid().safeParse(userId).success)throw new HttpError(404,msg("api.users.workspaceMemberNotFound"));const body=await readJsonLimited(request);const restore=Restore.safeParse(body);if(restore.success){const data=await withDatabase(databaseContext(context,request.headers),db=>restoreMember(db,context,userId));return NextResponse.json({data})}const parsed=RoleChange.safeParse(body);if(!parsed.success)return NextResponse.json({error:msg("api.users.chooseAValidWorkspace")},{status:400});if(userId===context.userId)throw new HttpError(409,msg("api.users.askAnotherOwnerTo"));const result=await withDatabase(databaseContext(context,request.headers),async db=>{const target=await db.query<{user_id:string;role:string;email:string}>("SELECT user_id,role,email FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",[context.tenantId,userId]);if(!target.rows[0])throw new HttpError(404,msg("api.users.workspaceMemberNotFound"));if(target.rows[0].role==="owner"&&parsed.data.role!=="owner"){const owners=await db.query("SELECT count(*)::int AS n FROM membership WHERE tenant_id=$1 AND role='owner' AND status='active'",[context.tenantId]);if(Number(owners.rows[0].n)<=1)throw new HttpError(409,msg("api.users.aWorkspaceMustKeep"));}await db.query("UPDATE membership SET role=$3 WHERE tenant_id=$1 AND user_id=$2",[context.tenantId,userId,parsed.data.role]);await appendAudit(db,{tenantId:context.tenantId,actorId:context.actorId,action:"membership.role_changed",entityType:"membership",entityId:userId,before:{role:target.rows[0].role},after:{role:parsed.data.role,email:target.rows[0].email}});return{userId,email:target.rows[0].email,role:parsed.data.role}});return NextResponse.json({data:result})}catch(e){return errorResponse(e)}}
/** Stress test plan F2: an Owner removes a member (the membership is suspended, devices revoked, seat released when it can be). */
export async function DELETE(request:Request,{params}:{params:Promise<{userId:string}>}){try{const context=await getAppContext(request.headers);assertPermission(context,"users.role.change");const {userId}=await params;if(!z.string().uuid().safeParse(userId).success)throw new HttpError(404,msg("api.users.workspaceMemberNotFound"));const data=await withDatabase(databaseContext(context,request.headers),db=>removeMember(db,context,userId));return NextResponse.json({data})}catch(e){return errorResponse(e)}}
