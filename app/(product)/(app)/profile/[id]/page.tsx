"use client";

import { UserX } from "lucide-react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ProfileView } from "@/components/profile/ProfileView";
import { Empty } from "@/components/ui";
import { useStore } from "@/lib/store";

export default function ProfilePage() {
  const t = useTranslations("routeStates");
  const { id } = useParams<{ id: string }>()!;
  const member = useStore((s) => s.members.find((m) => m.id === id));
  if (!member) return <Empty icon={UserX} title={t("memberMissing")} />;
  return <ProfileView member={member} />;
}
