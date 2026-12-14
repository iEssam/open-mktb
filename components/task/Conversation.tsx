"use client";

import { format, isToday, isYesterday, parseISO } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, cx, Segmented } from "@/components/ui";
import { LoadingRows } from "@/components/ui/LoadingFeedback";
import { ActivityText } from "./ActivityText";
import { TaskMarkdown } from "./TaskMarkdown";
import { GITLAB_ACTOR } from "@/lib/integrations/gitlab";
import { ago } from "@/lib/format";
import { dateLocales } from "@/lib/dateLocale";
import type { Activity, Comment, Member } from "@/lib/types";

const COMMENTS_SHOWN = 6;
const ACTIVITY_SHOWN = 6;

export function Conversation({ comments, activity, full, meId, members }: { comments: Comment[]; activity: Activity[]; full: boolean; meId: string; members: Member[] }) {
  const t = useTranslations("activity");
  const locale = useLocale();
  const [tab, setTab] = useState<"comments" | "activity">(comments.length === 0 && activity.length > 0 ? "activity" : "comments");
  const [allComments, setAllComments] = useState(false);
  const [allActivity, setAllActivity] = useState(false);

  const sortedComments = useMemo(() => [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [comments]);
  const sortedActivity = useMemo(() => [...activity].sort((a, b) => b.at.localeCompare(a.at)), [activity]);

  const hiddenComments = allComments ? 0 : Math.max(0, sortedComments.length - COMMENTS_SHOWN);
  const visibleComments = hiddenComments ? sortedComments.slice(hiddenComments) : sortedComments;

  const hiddenActivity = allActivity ? 0 : Math.max(0, sortedActivity.length - ACTIVITY_SHOWN);
  const visibleActivity = hiddenActivity ? sortedActivity.slice(0, ACTIVITY_SHOWN) : sortedActivity;
  const groups = useMemo(() => {
    const out: { label: string; items: Activity[] }[] = [];
    for (const a of visibleActivity) {
      const d = parseISO(a.at);
      const label = isToday(d) ? t("today") : isYesterday(d) ? t("yesterday") : format(d, "d MMMM", { locale: dateLocales[locale] });
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(a);
      else out.push({ label, items: [a] });
    }
    return out;
  }, [visibleActivity, locale, t]);

  const actor = (a: Activity) => (a.actorId === GITLAB_ACTOR ? "GitLab" : a.actorId ? members.find((m) => m.id === a.actorId)?.name.split(" ")[0] : t("integration"));
  const awaitingTab = !full && (tab === "comments" ? sortedComments.length === 0 : groups.length === 0);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-12 font-medium text-muted">{t("conversationTitle")}</div>
        <Segmented
          label={t("conversationTabs")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "comments", label: t("conversation"), count: full ? comments.length : undefined },
            { value: "activity", label: t("activity"), count: full ? activity.length : undefined },
          ]}
        />
      </div>

      {awaitingTab ? (
        <LoadingRows label={t("loading")} count={2} />
      ) : tab === "comments" ? (
        <div className="space-y-3">
          {hiddenComments > 0 && <MoreButton onClick={() => setAllComments(true)}>{t("olderComments", { n: hiddenComments })}</MoreButton>}
          {visibleComments.map((c) => (
            <CommentRow key={c.id} authorId={c.authorId} body={c.body} at={c.createdAt} meId={meId} members={members} />
          ))}
          {sortedComments.length === 0 && <div className="text-13 text-faint">{t("noComments")}</div>}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="eyebrow mb-1.5 text-faint">{g.label}</div>
              <ol className="relative space-y-2.5 border-s border-line-strong ps-4">
                {g.items.map((a) => (
                  <li key={a.id} className="relative text-legacy-0.7812 leading-6 text-muted">
                    <span className="absolute -start-[1.3125rem] top-2 size-1.5 rounded-full bg-faint ring-4 ring-bg" />
                    <span className="text-text/90"><ActivityText activity={a} title={null} meId={meId} members={members} /></span>
                    <span className="text-faint"> · {actor(a)} · {ago(a.at, locale)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {sortedActivity.length === 0 && <div className="text-13 text-faint">{t("noActivity")}</div>}
          {hiddenActivity > 0 && <MoreButton onClick={() => setAllActivity(true)}>{t("olderActivity", { n: hiddenActivity })}</MoreButton>}
          {allActivity && sortedActivity.length > ACTIVITY_SHOWN && (
            <button type="button" onClick={() => setAllActivity(false)} className="text-12 font-medium text-muted hover:text-text">
              {t("collapse")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MoreButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-center gap-1.5 rounded-legacy-11 bg-surface-2 py-1.5 text-12 font-medium text-muted transition hover:bg-surface-3 hover:text-text">
      <ChevronDown size={14} strokeWidth={2} /> {children}
    </button>
  );
}

function CommentRow({ authorId, body, at, meId, members }: { authorId: string; body: string; at: string; meId: string; members: Member[] }) {
  const locale = useLocale();
  const author = members.find((m) => m.id === authorId);
  if (!author) return null;
  const mine = author.id === meId;
  return (
    <div className="flex gap-3">
      <Avatar member={author} size={32} />
      <div className="min-w-0 flex-1">
        <div className="text-12 text-muted">
          <b className="font-medium text-text">{author.name}</b> · {ago(at, locale)}
        </div>
        <div className={cx("mt-1 w-fit max-w-full min-w-0 rounded-16 rounded-ss-legacy-5 px-3.5 py-2 text-14 leading-7", mine ? "bg-text text-bg" : "hairline bg-surface")}>
          <TaskMarkdown text={body} mentions={members.map((m) => m.name)} mine={mine} copy="long" />
        </div>
      </div>
    </div>
  );
}
