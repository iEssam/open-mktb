import { getTranslations } from "next-intl/server";
import { Card, Skeleton } from "@/components/ui";
import { LoadingRows } from "@/components/ui/LoadingFeedback";

export default async function Loading() {
  const t = await getTranslations("workspaces");
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-5 py-8">
      <Skeleton className="h-8 w-28" />
      <h1 className="display text-36">{t("title")}</h1>
      <Card className="!p-1.5"><LoadingRows label={t("loadingWorkspaces")} /></Card>
    </main>
  );
}
