import { notFound } from "next/navigation";
import { AppLink } from "@/components/ui/AppLink";
import { serverT } from "@/lib/i18n/server";
export const dynamic = "force-dynamic";
/** Lab only (11 Dec 2026): a second page to leave the vault page for and come back from, so the browser gate can prove that a
 *  link inside the app keeps the vault unlocked. The account pages need a sign-in, which the lab has not. */
export default async function LabElsewhere() {
  if (process.env.VAULT_LAB_ENABLED !== "true") notFound();
  const t = await serverT();
  return <main><h1 data-testid="lab-elsewhere-page">{t("shell.section.settings")}</h1><p><AppLink href="/lab/vault" data-testid="lab-back">{t("shell.section.home")}</AppLink></p></main>;
}
