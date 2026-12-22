import { readJsonLimited } from "@/lib/request";
import { databaseContext } from "@/lib/context";
import { NextResponse } from "next/server";
import { getAppContext } from "@/lib/context";
import { assertPermission,errorResponse,HttpError } from "@/lib/authz";
import { withDatabase } from "@/lib/db";
import { z } from "zod";
import { msg } from "../../../../lib/i18n/core";
import { changeRole, removeMember } from "@/lib/team-admin";
import { INVITE_ROLES } from "@/lib/invite-roles";
export const runtime="nodejs";
/** PR 1.2: rebatehqRole is the RebateHQ role the change is for; it must need exactly the workspace access sent with it. */
const RoleChange=z.object({role:z.enum(["owner","manager","analyst","rep"]),rebatehqRole:z.enum(INVITE_ROLES).optional()}).strict();
export async function PATCH(request:Request,{params}:{params:Promise<{userId:string}>}){try{const context=await getAppContext(request.headers);assertPermission(context,"users.role.change");const {userId}=await params;if(!z.string().uuid().safeParse(userId).success)throw new HttpError(404,msg("api.users.workspaceMemberNotFound"));const parsed=RoleChange.safeParse(await readJsonLimited(request));if(!parsed.success)return NextResponse.json({error:msg("api.users.chooseAValidWorkspace")},{status:400});const result=await withDatabase(databaseContext(context,request.headers),db=>changeRole(db,context,userId,parsed.data.role,parsed.data.rebatehqRole??null));return NextResponse.json({data:result})}catch(e){return errorResponse(e)}}
/** Stress test plan F2: an Owner removes a member (the membership is suspended, devices revoked, seat released when it can be). */
export async function DELETE(request:Request,{params}:{params:Promise<{userId:string}>}){try{const context=await getAppContext(request.headers);assertPermission(context,"users.role.change");const {userId}=await params;if(!z.string().uuid().safeParse(userId).success)throw new HttpError(404,msg("api.users.workspaceMemberNotFound"));const data=await withDatabase(databaseContext(context,request.headers),db=>removeMember(db,context,userId));return NextResponse.json({data})}catch(e){return errorResponse(e)}}
