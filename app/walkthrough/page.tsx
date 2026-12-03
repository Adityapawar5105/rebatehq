import { PublicWalkthrough } from "@/components/PublicWalkthrough";
import { serverT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await serverT();
  return { title: t("walk.meta"), description: t("walk.lede") };
}

export default PublicWalkthrough;
