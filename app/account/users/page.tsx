import { databaseContext } from "@/lib/context";
import { AppFrame } from "@/components/AppFrame";
import { InviteForm } from "@/components/InviteForm";
import { UsersPanel } from "@/components/UsersPanel";
import { InvitesPanel } from "@/components/InvitesPanel";
import { requireAppPageContext } from "@/lib/context";
import { can } from "@/lib/permissions";
import { withDatabase } from "@/lib/db";
import { serverT } from "@/lib/i18n/server";
export const dynamic="force-dynamic";
export default async function UsersPage(){const t=await serverT();const context=await requireAppPageContext();if(!can(context.role,"users.read"))return <AppFrame context={context}><div className="page-head"><div><h1>{t("page.users.usersAndInvitations2")}</h1><p>{t("page.users.youDonTHave")}</p></div></div></AppFrame>;const data=await withDatabase(databaseContext(context),async db=>({members:(await db.query("SELECT user_id,email,role,status,created_at FROM membership WHERE tenant_id=$1 ORDER BY created_at",[context.tenantId])).rows,invites:(await db.query("SELECT id,email,role,expires_at,created_at FROM invite WHERE tenant_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC",[context.tenantId])).rows}));return <AppFrame context={context}><div className="page-head"><div><h1>{t("page.users.usersAndInvitations")}</h1><p>{t("page.users.onlyInvitedVerifiedAccounts")}</p></div></div><section className="app-card"><h2>{t("page.users.workspaceMembers")}</h2>{data.members.length?<UsersPanel members={data.members as any} self={context.userId} canManage={context.role==="owner"}/>:<p className="muted">{t("page.users.noMembersFound")}</p>}</section>{context.role==="owner"&&<section className="app-card" id="invite"><h2>{t("page.users.inviteAUser")}</h2><InviteForm tenantId={context.tenantId}/></section>}<section className="app-card"><h2>{t("page.users.pendingInvitations")}</h2><InvitesPanel canCancel={context.role==="owner"} invites={data.invites.map((invite:any)=>({id:String(invite.id),email:String(invite.email),role:String(invite.role),expires_at:new Date(invite.expires_at).toISOString(),created_at:new Date(invite.created_at).toISOString()}))}/></section></AppFrame>}
