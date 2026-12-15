import { databaseContext, getAppContext } from "@/lib/context";
import { NextResponse } from "next/server";
import { assertPermission, errorResponse, HttpError } from "@/lib/authz";
import { withDatabase } from "@/lib/db";
import { cancelInvite } from "@/lib/team-admin";
import { z } from "zod";
import { msg } from "../../../../lib/i18n/core";
export const runtime="nodejs";
/** Stress test plan F2: an Owner cancels a pending invitation; its link stops working and it no longer holds a seat. */
export async function DELETE(request:Request,{params}:{params:Promise<{inviteId:string}>}){try{const context=await getAppContext(request.headers);assertPermission(context,"users.invite");const {inviteId}=await params;if(!z.string().uuid().safeParse(inviteId).success)throw new HttpError(404,msg("api.invite.notPending"));const data=await withDatabase(databaseContext(context,request.headers),db=>cancelInvite(db,context,inviteId));return NextResponse.json({data})}catch(e){return errorResponse(e)}}
