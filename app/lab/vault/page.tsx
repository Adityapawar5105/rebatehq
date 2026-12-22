import { notFound } from "next/navigation";
import { VaultApp } from "@/components/local/VaultApp";
import type { AccountLink } from "@/lib/account-nav";
export const dynamic = "force-dynamic";
// PR 1.1 (22 Dec 2026): the lab has no account pages (they need a sign-in), so its second page stands in for one. It is listed
// where the app lists them, in the Settings sidebar and the workspace menu, so scripts/test-settings-navigation.mjs uses the real links.
const ELSEWHERE: AccountLink[] = [{ href: "/lab/elsewhere", label: "shell.licenceLink" }];
export default function VaultLab() {
  if (process.env.VAULT_LAB_ENABLED !== "true") notFound();
  return <VaultApp scope={{ userId: "synthetic-lab-user", tenantId: "synthetic-lab-workspace" }} email="Synthetic local harness" workspace="Synthetic vault" lab account={ELSEWHERE}/>;
}
