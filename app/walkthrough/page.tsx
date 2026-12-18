import { PublicWalkthrough } from "@/components/PublicWalkthrough";
import { serverT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await serverT();
  // Stress test S32 (17 Dec 2026): / shows this same page, so search engines are pointed at / as the one address.
  const base = process.env.APP_BASE_URL;
  return { title: t("walk.meta"), description: t("walk.lede"), ...(base ? { alternates: { canonical: new URL("/", base).toString() } } : {}) };
}

export default PublicWalkthrough;
