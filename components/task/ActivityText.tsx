"use client";

import { useTranslations } from "next-intl";
import { firstName } from "@/lib/format";
import type { Activity, Member } from "@/lib/types";
import type catalog from "@/messages/ar.json";
import { NUDGE_REPLIES, readNudgeContent, renderNudgeContent } from "@/lib/domain/nudgeContent";

type MessageKey = keyof typeof catalog.activity;
const triggers: Record<string, MessageKey> = {
  branch_created: "triggerBranch", draft_opened: "triggerDraft", opened: "triggerOpened", ready: "triggerReady",
  pushed: "triggerPushed", merged: "triggerMerged", closed: "triggerClosed", subtasks_done: "triggerSubtasksDone",
};

export function ActivityText({ activity: a, title, meId, members }: { activity: Activity; title: string | null; meId: string; members: Member[] }) {
  const t = useTranslations("activity");
  const replyText = useTranslations("nudgeReplies");
  const person = firstName(members.find((m) => m.id === a.meta.toId)?.name ?? "");
  let key: string;
  switch (a.kind) {
    case "status": key = ({ done: "statusDone", review: "statusReview", blocked: "statusBlocked", doing: "statusDoing" } as Record<string, string>)[a.meta.status ?? ""] ?? "statusTodo"; break;
    case "assign": key = !a.meta.toId ? "assignNone" : a.meta.toId === meId ? "assignMe" : "assignOther"; break;
    case "take": key = "take"; break;
    case "points": key = a.meta.points ? "pointsSet" : "pointsCleared"; break;
    case "sprint": key = a.meta.sprintNumber ? "sprintAdded" : "sprintRemoved"; break;
    case "created": key = "created"; break;
    case "nudge": key = "nudge"; break;
    case "mr_opened": key = a.meta.auto ? "mrOpenedAuto" : "mrOpened"; break;
    case "review_requested": key = a.meta.toId === meId ? "reviewMe" : "reviewOther"; break;
    case "mr_comment": key = a.meta.toId === meId ? "commentMe" : "commentOther"; break;
    case "mr_approved": key = "approved"; break;
    case "pipeline_failed": key = a.meta.job ? "pipelineFailedJob" : "pipelineFailed"; break;
    case "pipeline_fixed": key = "pipelineFixed"; break;
    case "mr_merged": key = a.meta.auto ? "mergedAuto" : "merged"; break;
    case "deployed": key = a.meta.env === "production" ? "production" : "staging"; break;
    case "jira": key = a.meta.key ? "jiraKey" : "jira"; break;
    case "nudge-reply": case "nudge-preset-reply": key = "reply"; break;
    default: key = "update";
  }
  const trigger = a.kind === "status" && a.meta.trigger ? triggers[a.meta.trigger] : undefined;
  const message = t.rich((title ? `${key}Title` : key) as MessageKey, {
    title: title ?? "", person, points: a.meta.points ?? 0, iid: a.meta.iid ?? "",
    sprint: t("sprintLabel", { number: String(a.meta.sprintNumber ?? 0).padStart(2, "0") }),
    job: a.meta.job ?? "", key: a.meta.key ?? "", reply: a.kind === "nudge-preset-reply" ? renderNudgeContent(readNudgeContent(a.meta.reply ?? "", "preset", NUDGE_REPLIES), replyText) : a.meta.reply ?? "",
    task: (chunks) => <b className="font-medium text-text"><bdi>«{chunks}»</bdi></b>,
  });
  return <>{message}{trigger && <> — {t(trigger)}{a.meta.iid ? ` #${a.meta.iid}` : ""}</>}</>;
}
