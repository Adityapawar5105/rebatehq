import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/context";
import { forwardAuthParams } from "@/lib/auth-forward";
import { PublicWalkthrough } from "@/components/PublicWalkthrough";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const forward = forwardAuthParams(await searchParams);
  if (forward) redirect(forward);
  const authConfigured = !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if (!authConfigured && process.env.VAULT_LAB_ENABLED === "true") redirect("/lab/vault");
  const state = authConfigured ? await getAuthState() : null;
  if (state) redirect(state.memberships.length ? "/home" : "/setup");
  return <PublicWalkthrough />;
}
