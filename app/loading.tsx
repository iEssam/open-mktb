import { getTranslations } from "next-intl/server";
import { LoadingScreen } from "@/components/ui/LoadingFeedback";

export default async function Loading() {
  const t = await getTranslations("routeStates");
  return <LoadingScreen label={t("loading")} />;
}
