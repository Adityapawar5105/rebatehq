import { databaseContext, requireAppPageContext } from '@/lib/context';
import { withDatabase } from '@/lib/db';
import { AppFrame } from '@/components/AppFrame';
import { LicencePanel, type SeatMember } from '@/components/LicencePanel';
import { serverT } from "@/lib/i18n/server";
export const dynamic="force-dynamic";
export default async function LicencePage(){
  const t=await serverT();const context=await requireAppPageContext();const owner=context.role==='owner';
  // Pre-pilot audit (5 Dec 2026): the Owner picks a member for a seat by email, with their role and whether they hold a
  // seat already, instead of typing a user ID. Control-plane identity data only, read here so the page adds no request.
  const members:SeatMember[]=owner?await withDatabase(databaseContext(context),async db=>(await db.query(
    "SELECT m.user_id,m.email,m.role,m.status,EXISTS(SELECT 1 FROM licence_seat s WHERE s.tenant_id=m.tenant_id AND s.user_id=m.user_id) AS seat FROM membership m WHERE m.tenant_id=$1 ORDER BY lower(m.email) LIMIT 500",
    [context.tenantId])).rows.map(r=>({userId:String(r.user_id),email:String(r.email??''),role:String(r.role),status:String(r.status??''),seat:r.seat===true}))):[];
  const licence = owner ? await withDatabase(databaseContext(context), async db =>
    (await db.query("SELECT valid_until,tier FROM workspace_licence WHERE tenant_id=$1", [context.tenantId])).rows[0]) : null;
  const expiry = licence?.valid_until;
  // PR 1.5: with team sharing, a colleague's computer is approved on Home, where their role is chosen and their data is sent.
  const onHome = owner && process.env.RELAY_ENABLED === 'true' && ['professional','scale'].includes(String(licence?.tier)) ? context.userId : null;
  const remaining = expiry ? Math.ceil((new Date(String(expiry)).getTime()-Date.now())/86400000) : null;
  return <AppFrame context={context}><h1>{t("page.licence.workspaceLicence")}</h1>
    {remaining !== null && Number.isFinite(remaining) && remaining <= 30 &&
      <p role="status">{remaining <= 0 ? t("licence.reason.renew") : t("ops.licenceExpiry",{days:remaining})}</p>}
    <LicencePanel owner={owner} members={members} approveOnHome={onHome}/></AppFrame>;
}
