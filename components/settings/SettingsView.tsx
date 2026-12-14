"use client";

import { ChevronLeft, GitPullRequest, LogOut, RotateCcw, ShieldCheck, ShieldOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Card, cx, Segmented } from "@/components/ui";
import { BrandBars } from "@/components/ui/BrandBars";
import { useGitlabSimulator } from "@/components/task/CodeBlock";
import { LanguageList } from "@/components/shell/LocaleSwitcher";
import { useWorkspaces } from "@/components/shell/WorkspaceSwitcher";
import { WorkspaceManager } from "@/components/shell/WorkspaceManager";
import { SecurityView } from "@/components/security/SecurityView";
import { useAccountActions } from "@/components/shell/useAccountActions";
import { StatusSettings, WorkingHoursSettings } from "./PresenceSettings";
import { ConnectedApps } from "./ConnectedApps";
import { englishEnabled } from "@/i18n/config";
import { DEMO_MODE } from "@/lib/mode";
import { useMe, useStore } from "@/lib/store";

type Tab = "general" | "presence" | "security" | "admin";

export function SettingsView() {
  const t = useTranslations("settings");
  const router = useRouter();
  const params = useSearchParams()!;
  const { signOut, forgetDevice } = useAccountActions();
  const resetDemo = useStore((s) => s.resetDemo);
  const simulate = useGitlabSimulator();
  const me = useMe()!;

  const workspaces = useWorkspaces();
  const platformAdmin = workspaces?.platformAdmin ?? false;
  const tabs: Tab[] = DEMO_MODE || !workspaces ? ["general", "presence", "security"] : ["general", "presence", "security", "admin"];
  const requested = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(requested && tabs.includes(requested) ? requested : "general");
  const select = (next: Tab) => {
    setTab(next);
    window.history.replaceState(null, "", next === "general" ? "/settings" : `/settings?tab=${next}`);
  };
  useEffect(() => { if (requested && tabs.includes(requested)) setTab(requested); }, [requested]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 pb-10">
      <h1 className="display text-28">{t("title")}</h1>

      <Segmented kind="tabs" variant="settingsTabs" layoutId="settings-tab" label={t("title")} value={tab} onChange={select} options={tabs.map((id) => ({ value: id, label: t(`tab_${id}`) }))} />

      <div role="tabpanel" className="flex flex-col gap-6">
        {tab === "general" && (
          <>
            {englishEnabled() && (
              <Section title={t("language")} description={t("languageHelp")}>
                <LanguageList />
              </Section>
            )}
            {DEMO_MODE && (
              <Section title={t("demo")}>
                <Row icon={GitPullRequest} title={t("simulateGitlab")} onClick={simulate} />
                <Row icon={RotateCcw} title={t("resetDemo")} onClick={() => { resetDemo(); router.replace("/"); }} />
              </Section>
            )}
            <Section title={t("session")}>
              <Row icon={LogOut} title={DEMO_MODE ? t("switchAccount") : t("signOut")} onClick={() => void signOut()} />
              {!DEMO_MODE && <Row icon={ShieldOff} danger title={t("forgetDevice")} description={t("forgetDeviceHelp")} onClick={() => void forgetDevice()} />}
            </Section>
          </>
        )}

        {tab === "presence" && (
          <>
            <Section title={t("status")}><StatusSettings /></Section>
            <Section title={t("workingHours")}><WorkingHoursSettings key={JSON.stringify(me.schedule ?? null)} /></Section>
          </>
        )}

        {tab === "security" && (
          <>
            <SecurityView connectedApps={!DEMO_MODE ? (
              <Section title={t("connectedApps")} description={t("connectedAppsHelp")}>
                <ConnectedApps />
              </Section>
            ) : undefined} />
          </>
        )}

        {tab === "admin" && workspaces && (
          <>
            <WorkspaceManager embedded workspaces={workspaces.workspaces} selected={workspaces.workspace.id} userId={me.id} />
            {platformAdmin && (
              <Section title={t("administration")}>
                <Row icon={ShieldCheck} title={t("platform")} description={t("platformHelp")} href="/admin" pendingDescription={t("openingPlatform")} />
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="eyebrow mb-2 px-1 text-muted">{title}</h2>
      <Card className="flex flex-col gap-1 !p-2">
        {description && <p className="px-3 pt-2 pb-1 text-13 leading-6 text-muted">{description}</p>}
        {children}
      </Card>
    </section>
  );
}

type RowContentProps = { icon: LucideIcon; title: string; description?: string; danger?: boolean };

function Row({ href, onClick, pendingDescription, ...content }: RowContentProps & { href?: string; onClick?: () => void; pendingDescription?: string }) {
  const { danger } = content;
  const cls = cx("flex min-h-12 w-full items-center gap-3 rounded-12 px-3 py-2 text-start transition", danger ? "text-red/90 hover:bg-red/10 hover:text-red" : "hover:bg-surface-2");
  return href ? (
    <Link href={href} className={cx(cls, "active:bg-surface-2")}>
      <RowContent {...content} navigation pendingDescription={pendingDescription} />
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}><RowContent {...content} /></button>
  );
}

function RowContent({ icon: Icon, title, description, danger, navigation, pendingDescription }: RowContentProps & { navigation?: boolean; pendingDescription?: string }) {
  const status = useLinkStatus();
  const pending = navigation && status.pending;

  return (
    <>
      <Icon size={17} strokeWidth={1.75} className={danger ? undefined : "text-muted"} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-legacy-0.9063 font-medium">{title}</span>
        {(description || navigation) && (
          <span role={navigation ? "status" : undefined} className={cx("block text-12 leading-5", pending ? "text-text" : danger ? "text-red/70" : "text-muted")}>
            {pending ? pendingDescription ?? description : description}
          </span>
        )}
      </span>
      {navigation && (pending
        ? <BrandBars loading height={16} width={2.5} gap={2} className="shrink-0" />
        : <ChevronLeft size={16} className="shrink-0 text-faint ltr:rotate-180" aria-hidden />)}
    </>
  );
}
