"use client";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";

import { addDays, addWeeks, differenceInCalendarWeeks, format, isSameDay, parseISO, startOfWeek } from "date-fns";
import { useFullyLoaded } from "@/lib/data/loadState";
import { AnimatePresence, motion } from "motion/react";
import { CalendarClock, ChevronLeft, ChevronRight, Clock, Coffee, DoorOpen, Gamepad2, GripVertical, Moon, Pencil, Plus, Tent, Video, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Avatar, AvatarStack, Button, cx, inputCls, Pill, ProjectMark, Skeleton } from "@/components/ui";
import { DatePicker, TimePicker } from "@/components/ui/Pickers";
import { isWeekend, nextWorkday, WORK_END, WORK_START } from "@/lib/workweek";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { Select } from "@/components/ui/Select";
import { fmt, timeOf } from "@/lib/format";
import { BRAND, MEETING_KIND } from "@/lib/labels";
import { useMe, useStore } from "@/lib/store";
import { useUI } from "@/lib/ui";
import { myProjectsByRole } from "@/lib/roles";
import { MeetingPlace } from "@/components/home/shared";
import { PlacePicker } from "./PlacePicker";
import { usePlaces } from "@/lib/places/usePlaces";
import { type Meeting, type MeetingKind, type Task } from "@/lib/types";
import { canDropOn, MeetingSlotError, meetingEditBlock, meetingTextBecomesPlaintext, meetingTimes, moveToDay, slot } from "@/lib/meetings";
import { useShallow } from "zustand/react/shallow";
import { projectName } from "@/lib/projectName";
import { holdPageRef } from "@/lib/holdPageBehind";
import { COLOR } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

export function CalendarView() {
  const t = useTranslations("calendar");
  const common = useTranslations("common");
  const locale = useLocale();
  const me = useMe()!;
  const { meetings, tasks, members, projects, updateMeeting } = useStore(useShallow((s) => ({ meetings: s.meetings, tasks: s.tasks, members: s.members, projects: s.projects, updateMeeting: s.updateMeeting })));
  const openTask = useUI((s) => s.openTask);
  const say = useUI((s) => s.say);
  const full = useFullyLoaded();
  const [weekOffset, setWeekOffset] = useState(0);
  const [onlyMine, setOnlyMine] = useState(true);
  const [creating, setCreating] = useState<Date | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = meetings.find((m) => m.id === viewingId) ?? null;
  const [editing, setEditing] = useState<{ id: string; mode: "edit" | "reschedule" } | null>(null);
  const editingMeeting = meetings.find((m) => m.id === editing?.id) ?? null;
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const editBlock = (m: Meeting) => meetingEditBlock(m, me.id, projects);
  const setViewing = (m: Meeting | null) => setViewingId(m?.id ?? null);

  // `/calendar?meeting=<id>` (from the search palette) shows that meeting's week and opens it, once the meetings are in.
  const [deepLinked, setDeepLinked] = useState(false);
  useEffect(() => {
    if (deepLinked) return;
    const id = new URLSearchParams(window.location.search).get("meeting");
    if (!id) return setDeepLinked(true);
    const meeting = meetings.find((m) => m.id === id);
    if (!meeting) return;
    setDeepLinked(true);
    setWeekOffset(differenceInCalendarWeeks(parseISO(meeting.start), new Date(), { weekStartsOn: 0 }));
    setViewingId(meeting.id);
    window.history.replaceState(null, "", window.location.pathname);
  }, [deepLinked, meetings]);

  const drop = (day: Date) => {
    const m = meetings.find((x) => x.id === dragId);
    setDragId(null); setDropDay(null);
    if (!m || editBlock(m) || !canDropOn(day)) return;
    const moved = moveToDay(m, day);
    if (!moved) return;
    const before = { start: m.start, end: m.end };
    updateMeeting(m.id, { start: moved.start, end: moved.end });
    say(t("moved", { title: m.title, date: fmt(moved.start, "EEEE d MMMM", locale) }), { label: t("undo"), run: () => updateMeeting(m.id, before) });
  };

  const weekStart = addWeeks(startOfWeek(new Date(), { weekStartsOn: 0 }), weekOffset);
  const days = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i));
  const weekendDays = [addDays(weekStart, 5), addDays(weekStart, 6)];
  const visible = meetings.filter((m) => !onlyMine || m.participantIds.includes(me.id));
  const supervised = useMemo(() => new Set(myProjectsByRole(projects, me.id).supervising.map((p) => p.id)), [projects, me.id]);
  const due = tasks.filter((t) => t.dueDate && t.status !== "done" && (onlyMine ? t.assigneeId === me.id || supervised.has(t.projectId) : true));

  return (
    <div className="pt-6">
      {!full && (
        <div role="progressbar" aria-label={t("loadingMeetings")} className="pb-3 text-13 text-muted">
          {t("loadingMeetings")}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
        <div>
          <div className="eyebrow text-muted">{t("title")}</div>
          <h1 className="text-34 display sm:text-44">
            {fmt(days[0].toISOString(), "d MMMM", locale)} – {fmt(days[4].toISOString(), "d MMMM", locale)}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-12 bg-surface-2 p-0.5">
            {[
              { v: true, l: t("mine") },
              { v: false, l: t("team") },
            ].map((o) => (
              <button key={o.l} onClick={() => setOnlyMine(o.v)} className={cx("rounded-10 px-4 py-1.5 text-13 font-medium", onlyMine === o.v ? "bg-surface shadow-card" : "text-muted")}>
                {o.l}
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-12 bg-surface-2 p-0.5">
            <button onClick={() => setWeekOffset((w) => w - 1)} className="rounded-full p-1.5 hover:bg-surface" aria-label={t("previousWeek")}>
              <ChevronRight size={18} className="ltr:rotate-180" />
            </button>
            <button onClick={() => setWeekOffset(0)} className="px-3 text-13 font-medium">
              {t("today")}
            </button>
            <button onClick={() => setWeekOffset((w) => w + 1)} className="rounded-full p-1.5 hover:bg-surface" aria-label={t("nextWeek")}>
              <ChevronLeft size={18} className="ltr:rotate-180" />
            </button>
          </div>
          <Button variant="solid" onClick={() => setCreating(new Date())}>
            <Plus size={16} /> {t("newMeeting")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,0.85fr)]">
        {days.map((d, i) => {
          const today = isSameDay(d, new Date());
          const dayMeetings = visible.filter((m) => isSameDay(parseISO(m.start), d)).sort((a, b) => a.start.localeCompare(b.start));
          const dayTasks = due.filter((t) => isSameDay(parseISO(t.dueDate!), d));
          return (
            <motion.div
              key={d.toISOString()}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cx(
                "group flex min-h-[140px] flex-col rounded-22 border p-2.5 transition md:min-h-[420px]",
                today ? "border-transparent" : "border-line bg-surface",
                dragId && !canDropOn(d) && "opacity-50",
                dropDay === d.toISOString() && "ring-2 ring-[var(--blue)] ring-offset-2 ring-offset-[var(--bg)]",
              )}
              style={today ? { background: "var(--yellow-fill)", color: COLOR.charcoal } : undefined}
              onDragOver={(e) => { if (dragId && canDropOn(d)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDropDay(d.toISOString()); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropDay((x) => (x === d.toISOString() ? null : x)); }}
              onDrop={(e) => { e.preventDefault(); drop(d); }}
            >
              <div className="mb-2 flex items-center justify-between px-1.5 pt-1">
                <div>
                  <div className={cx("text-12 font-medium", today ? "opacity-70" : "text-muted")}>{fmt(d.toISOString(), "EEEE", locale)}</div>
                  <div className="num text-24 leading-none font-light">{format(d, "d")}</div>
                </div>
                <button
                  onClick={() => setCreating(d)}
                  className={cx("rounded-full p-1 opacity-0 transition group-hover:opacity-100", today ? "hover:bg-black/10" : "text-muted hover:bg-surface-2")}
                  aria-label={t("meetingOnDay")}
                >
                  <Plus size={16} />
                </button>
              </div>
              <div className="space-y-1.5">
                {!full && dayMeetings.length === 0 && <Skeleton className={cx("h-11", today && "!bg-black/10")} />}
                {dayMeetings.map((m) => {
                  const c = BRAND[MEETING_KIND[m.kind].color];
                  const movable = !editBlock(m);
                  return (
                    <button
                      key={m.id}
                      onClick={() => setViewing(m)}
                      draggable={movable}
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", m.id); setDragId(m.id); }}
                      onDragEnd={() => { setDragId(null); setDropDay(null); }}
                      title={movable ? t("dragMeeting") : undefined}
                      className={cx("group/m relative block w-full rounded-12 p-2.5 text-start transition hover:brightness-105", movable && "cursor-grab active:cursor-grabbing", dragId === m.id && "opacity-40")}
                      style={{ background: today ? "rgba(0,0,0,.85)" : c.bg, color: today ? COLOR.white : c.fg }}
                    >
                      {movable && <GripVertical size={13} className="absolute end-1.5 top-2 opacity-0 transition group-hover/m:opacity-60" aria-hidden />}
                      <div className="num text-11 font-medium opacity-75">{timeOf(m.start, locale)}</div>
                      <div dir="auto" className="line-clamp-2 text-start text-13 leading-5 font-medium wrap-anywhere">{m.title}</div>
                      <MeetingPlace meeting={m} className="mt-1 text-11 opacity-75" />
                    </button>
                  );
                })}
                {dayTasks.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => openTask(t.id)}
                    className={cx("flex w-full items-center gap-1.5 rounded-10 px-2 py-1.5 text-start text-12", today ? "bg-black/10" : "bg-surface-2 hover:bg-surface-3")}
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.status === "blocked" ? "var(--red)" : "var(--blue)" }} />
                    <span className="truncate">{t.title}</span>
                  </button>
                ))}
              </div>
            </motion.div>
          );
        })}
        <WeekendCard days={weekendDays} meetings={visible} tasks={due} onTask={openTask} onMeeting={setViewing} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-12 text-muted">
        {(Object.keys(MEETING_KIND) as MeetingKind[]).map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: BRAND[MEETING_KIND[k].color].bg }} /> {t(`kind.${k}`)}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-blue" /> {t("taskDeadline")}
        </span>
        <span className="hidden items-center gap-1.5 md:flex">
          <GripVertical size={12} /> {t("dragHint")}
        </span>
      </div>

      <AnimatePresence>
        {creating && <MeetingForm mode="create" date={creating} onClose={() => setCreating(null)} />}
        {editing && editingMeeting && <MeetingForm mode={editing.mode} meeting={editingMeeting} onClose={() => setEditing(null)} />}
        {viewing && !editing && (
          <Modal onClose={() => setViewing(null)}>
            <div className="rounded-22 p-6" style={{ background: BRAND[MEETING_KIND[viewing.kind].color].bg, color: BRAND[MEETING_KIND[viewing.kind].color].fg }}>
              <div className="eyebrow">{t(`kind.${viewing.kind}`)}</div>
              <h2 dir="auto" className="display mt-1 text-start text-26 wrap-anywhere">{viewing.title}</h2>
              <div className="mt-3 flex items-center gap-2 text-14 font-medium opacity-90">
                <Clock size={15} strokeWidth={1.8} /> {fmt(viewing.start, "EEEE d MMMM", locale)} · {timeOf(viewing.start, locale)} – {timeOf(viewing.end, locale)}
              </div>
              <MeetingPlace meeting={viewing} className="mt-1.5 text-14 font-medium opacity-90" />
            </div>
            <div className="space-y-4 p-6">
              {editBlock(viewing) ? (
                <p className="text-13 text-muted">{t(editBlock(viewing) === "not-creator" ? "notCreator" : "lockedProject")}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="soft" onClick={() => setEditing({ id: viewing.id, mode: "reschedule" })}>
                    <CalendarClock size={16} strokeWidth={1.8} /> {t("reschedule")}
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing({ id: viewing.id, mode: "edit" })}>
                    <Pencil size={15} strokeWidth={1.8} /> {t("edit")}
                  </Button>
                </div>
              )}
              {viewing.description && <p dir="auto" className="whitespace-pre-wrap text-start text-15 leading-7 wrap-anywhere">{viewing.description}</p>}
              {viewing.projectId && <Pill>{(() => { const p = projects.find((project) => project.id === viewing.projectId); return p ? projectName(p, common("lockedProject")) : ""; })()}</Pill>}
              <div>
                <div className="mb-2 text-12 font-medium text-muted">{t("participants")}</div>
                <div className="flex flex-wrap gap-2">
                  {members
                    .filter((m) => viewing.participantIds.includes(m.id))
                    .map((m) => (
                      <span key={m.id} className="flex items-center gap-1.5 rounded-legacy-11 bg-surface-2 py-1 ps-1 pe-3 text-13">
                        <Avatar member={m} size={22} /> {m.name}
                      </span>
                    ))}
                </div>
              </div>
              {viewing.mode === "online" && viewing.link ? (
                <a href={viewing.link} target="_blank" rel="noreferrer">
                  <Button variant="solid">
                    <Video size={16} strokeWidth={1.8} /> {t("joinOnline")}
                  </Button>
                </a>
              ) : (
                <div className="flex items-center gap-3 rounded-14 bg-surface-2 p-3.5">
                  <span className="hairline flex h-10 w-10 items-center justify-center rounded-legacy-11 bg-surface text-text">
                    <DoorOpen size={19} strokeWidth={1.7} />
                  </span>
                  <span>
                    <span className="block text-legacy-0.9062 font-medium">{t("inPersonAt", { room: viewing.room || t("defaultRoom") })}</span>
                    <span className="block text-legacy-0.7812 text-muted">{t("arriveEarly")}</span>
                  </span>
                </div>
              )}
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const t = useTranslations("calendar");
  return (
    <Overlay ref={holdPageRef} className="flex items-end justify-center sm:items-center sm:p-6" onClick={onClose}>
      <motion.div
        initial={{ y: 30, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 20, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-28 bg-bg shadow-2xl sm:rounded-28"
      >
        <CurvedScrollArea label={t("meetingDetails")} viewportClassName="p-2">
          <button onClick={onClose} className="absolute end-4 top-4 z-raised rounded-full p-1.5 opacity-70 hover:bg-black/10 hover:opacity-100" aria-label={t("close")}>
            <X size={18} />
          </button>
          {children}
        </CurvedScrollArea>
      </motion.div>
    </Overlay>
  );
}

function MeetingForm({ mode, date, meeting, onClose }: { mode: "create" | "edit" | "reschedule"; date?: Date; meeting?: Meeting; onClose: () => void }) {
  const t = useTranslations("calendar");
  const common = useTranslations("common");
  const locale = useLocale();
  const me = useMe()!;
  const { members, projects, addMeeting, updateMeeting } = useStore(useShallow((s) => ({ members: s.members, projects: s.projects, addMeeting: s.addMeeting, updateMeeting: s.updateMeeting })));
  const say = useUI((s) => s.say);
  const initial = meeting ? meetingTimes(meeting) : null;
  const [title, setTitle] = useState(meeting?.title ?? "");
  const [kind, setKind] = useState<MeetingKind>(meeting?.kind ?? "other");
  const [day, setDay] = useState(initial?.day ?? format(nextWorkday(date ?? new Date()), "yyyy-MM-dd"));
  const [from, setFrom] = useState(initial?.from ?? "10:00");
  const [to, setTo] = useState(initial?.to ?? "11:00");
  const [people, setPeople] = useState<string[]>(meeting?.participantIds ?? [me.id]);
  const [mode_, setMode] = useState<"room" | "online">(meeting?.mode ?? "room");
  const placesState = usePlaces();
  const [chosen, setRoom] = useState<string>(meeting?.room ?? "");
  const room = chosen && (placesState.places.some((p) => p.name === chosen) || chosen === meeting?.room) ? chosen : (placesState.places[0]?.name ?? "");
  const [link, setLink] = useState(meeting?.link ?? "");
  const [projectId, setProjectId] = useState<string>(meeting?.projectId ?? "");
  const [description, setDescription] = useState(meeting?.description ?? "");
  const [textError, setTextError] = useState("");
  const limits = useTextLimit(setTextError);
  const [error, setError] = useState<"slotInvalid" | "slotWeekend" | "slotOrder" | "slotHours" | "slotUnknown" | null>(null);
  const reschedule = mode === "reschedule";
  const unchanged = !!meeting && !!initial && day === initial.day && from === initial.from && to === initial.to
    && (reschedule || (title.trim() === meeting.title && kind === meeting.kind && mode_ === meeting.mode && room === (meeting.mode === "room" ? meeting.room : room)
      && link === meeting.link && (projectId || null) === meeting.projectId && description === meeting.description
      && [...people].sort().join() === [...meeting.participantIds].sort().join()));

  const save = () => {
    if (!reschedule && !title.trim()) return;
    setTextError("");
    const savedTitle = title === meeting?.title ? title : title.trim();
    const previousText = meeting && !meetingTextBecomesPlaintext(meeting.projectId, projectId || null, projects) ? meeting : undefined;
    if (!reschedule && (
      limits.reject("meetingTitle", savedTitle, previousText?.title)
      || limits.reject("meetingDescription", description, previousText?.description)
      || (mode_ === "online" && limits.reject("meetingLink", link, previousText?.link))
    )) return;
    let when: { start: string; end: string };
    try { when = slot(day, from, to); } catch (e) {
      const keys = { invalid: "slotInvalid", weekend: "slotWeekend", order: "slotOrder", hours: "slotHours" } as const;
      setError(e instanceof MeetingSlotError ? keys[e.code] : "slotUnknown");
      return;
    }
    if (meeting && reschedule) {
      updateMeeting(meeting.id, when);
      say(t("rescheduled", { title: meeting.title, date: fmt(when.start, "EEEE d MMMM", locale), time: timeOf(when.start, locale) }));
    } else {
      const fields = {
        title: savedTitle, kind, ...when, participantIds: people, mode: mode_,
        room: mode_ === "room" ? room : "", link: mode_ === "online" ? link : "", projectId: projectId || null, description,
      };
      if (meeting) { updateMeeting(meeting.id, fields); say(t("saved")); }
      else { addMeeting({ ...fields, createdBy: me.id }); say(t("created")); }
    }
    onClose();
  };

  const times = (
    <div className="grid grid-cols-3 gap-2">
      <DatePicker aria-label={t("day")} value={day} onChange={(v) => { setDay(v); setError(null); }} disabled={isWeekend} />
      <TimePicker
        aria-label={t("from")}
        min={WORK_START}
        max="16:45"
        value={from}
        onChange={(v) => {
          setFrom(v); setError(null);
          if (to <= v) {
            const m = Math.min(Number(WORK_END.slice(0, 2)) * 60 + Number(WORK_END.slice(3)), Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) + 60);
            setTo(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
          }
        }}
      />
      <TimePicker aria-label={t("to")} min={WORK_START} max={WORK_END} value={to} onChange={(v) => { setTo(v); setError(null); }} after={from} />
    </div>
  );
  const footer = (label: string, disabled: boolean) => (
    <>
      {error && <div role="alert" className="rounded-12 bg-red/10 px-3.5 py-2.5 text-13 text-red">{error === "slotHours" ? t(error, { start: WORK_START, end: WORK_END }) : t(error)}</div>}
      <div className="flex items-center justify-between gap-2">
        {reschedule ? <span /> : <AvatarStack members={members.filter((m) => people.includes(m.id))} size={26} max={6} />}
        <div className="flex gap-2">
          {meeting && <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>}
          <Button variant="solid" onClick={save} disabled={disabled}>{label}</Button>
        </div>
      </div>
    </>
  );

  if (reschedule && meeting) return (
    <Modal onClose={onClose}>
      <div className="space-y-4 p-5">
        <div>
          <div className="eyebrow text-muted">{t("rescheduleHeading")}</div>
          <div dir="auto" className="display mt-1 line-clamp-2 text-start text-24 wrap-anywhere">{meeting.title}</div>
          <div className="mt-1 text-13 text-muted">{t("currentTime", { date: fmt(meeting.start, "EEEE d MMMM", locale), from: timeOf(meeting.start, locale), to: timeOf(meeting.end, locale) })}</div>
        </div>
        {times}
        <p className="text-13 leading-6 text-faint">{t("rescheduleHint")}</p>
        {footer(t("saveNewTime"), unchanged)}
      </div>
    </Modal>
  );

  return (
    <Modal onClose={onClose}>
      <div className="space-y-4 p-5">
        <div>
          <div className="eyebrow text-muted">{meeting ? t("editMeeting") : t("createMeeting")}</div>
          <input autoFocus dir="auto" {...limits.bind("meetingTitle")} value={title} onChange={(e) => { setTitle(e.target.value); setTextError(""); }} placeholder={t("meetingTitle")} className="display mt-1 w-full bg-transparent text-start text-26 outline-none placeholder:text-faint focus-visible:outline-none" />
        </div>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(MEETING_KIND) as MeetingKind[]).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className="rounded-10 px-3 py-1.5 text-13 font-medium transition"
              style={kind === k ? { background: BRAND[MEETING_KIND[k].color].bg, color: BRAND[MEETING_KIND[k].color].fg } : { background: "var(--surface-2)", color: "var(--muted)" }}
            >
              {t(`kind.${k}`)}
            </button>
          ))}
        </div>
        {times}
        <div>
          <div className="mb-2 text-12 font-medium text-muted">{t("participants")}</div>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const on = people.includes(m.id);
              return (
                <button
                  key={m.id}
                  onClick={() => setPeople((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))}
                  className={cx("flex items-center gap-1.5 rounded-legacy-11 py-1 ps-1 pe-3 text-13 transition", on ? "bg-text text-bg" : "bg-surface-2 text-muted")}
                >
                  <Avatar member={m} size={22} /> {m.name.split(" ")[0]}
                </button>
              );
            })}
          </div>
        </div>
        <Select
          aria-label={t("project")}
          value={projectId}
          onChange={setProjectId}
          options={[{ value: "", label: t("noProject") }, ...projects.filter((p) => !p.locked || p.id === projectId).map((p) => ({ value: p.id, label: projectName(p, common("lockedProject")), leading: <ProjectMark project={p} size={20} /> }))]}
        />
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-0.5 rounded-12 bg-surface-2 p-0.5">
            {(
              [
                ["room", t("room"), DoorOpen],
                ["online", t("online"), Video],
              ] as const
            ).map(([v, label, Icon]) => (
              <button
                key={v}
                onClick={() => setMode(v)}
                className={cx("flex items-center justify-center gap-1.5 rounded-10 py-1.5 text-13 font-medium transition", mode_ === v ? "hairline bg-surface text-text shadow-card hairline" : "text-muted")}
              >
                <Icon size={14} strokeWidth={1.8} /> {label}
              </button>
            ))}
          </div>
          {mode_ === "room" ? (
            <PlacePicker value={room} onChange={setRoom} places={placesState.places} loading={placesState.loading} error={placesState.error} onAdd={placesState.add} />
          ) : (
            <input dir="ltr" {...limits.bind("meetingLink")} value={link} onChange={(e) => { setLink(e.target.value); setTextError(""); }} placeholder={t("meetingLink")} className={cx(inputCls, "text-start")} />
          )}
        </div>
        <textarea dir="auto" {...limits.bind("meetingDescription")} value={description} onChange={(e) => { setDescription(e.target.value); setTextError(""); }} placeholder={t("discussion")} rows={2} className={cx(inputCls, "max-h-48 resize-y text-start")} />
        {textError && <p role="alert" className="text-13 text-red">{textError}</p>}
        {footer(meeting ? t("saveChanges") : t("addCalendar"), !title.trim() || people.length === 0 || unchanged)}
      </div>
    </Modal>
  );
}

const WEEKEND_MOODS = [
  { icon: Moon, title: "moodSleepTitle", text: "moodSleepText" },
  { icon: Gamepad2, title: "moodPlayTitle", text: "moodPlayText" },
  { icon: Coffee, title: "moodCoffeeTitle", text: "moodCoffeeText" },
  { icon: Tent, title: "moodTripTitle", text: "moodTripText" },
] as const;

function WeekendCard({
  days,
  meetings,
  tasks,
  onTask,
  onMeeting,
}: {
  days: Date[];
  meetings: Meeting[];
  tasks: Task[];
  onTask: (id: string) => void;
  onMeeting: (m: Meeting) => void;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const mood = WEEKEND_MOODS[Math.floor(days[0].getTime() / (7 * 86_400_000)) % WEEKEND_MOODS.length];
  const Icon = mood.icon;
  const isWeekend = days.some((d) => isSameDay(d, new Date()));
  const onWeekend = (iso: string) => days.some((d) => isSameDay(parseISO(iso), d));
  const stray = [...meetings.filter((m) => onWeekend(m.start)), ...tasks.filter((t) => onWeekend(t.dueDate!))];
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.18 }}
      className="relative flex min-h-[140px] flex-col overflow-hidden rounded-22 p-4 md:min-h-[420px]"
      style={{ background: COLOR.brandInk, color: COLOR.onDark }}
    >
      <div className="text-12 opacity-60">{t(isWeekend ? "weekendNow" : "weekend")}</div>
      <div className="num text-legacy-0.8 opacity-60">
        {fmt(days[0].toISOString(), "EEEE d", locale)} – {fmt(days[1].toISOString(), "EEEE d", locale)}
      </div>
      <motion.div className="mt-6 md:mt-auto" animate={{ y: [0, -4, 0] }} transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}>
        <Icon size={40} strokeWidth={1.3} className="text-[var(--yellow)]" />
      </motion.div>
      <div className="display mt-3 text-legacy-1.35">{t(mood.title)}</div>
      <p className="mt-1 text-legacy-0.8 leading-6 opacity-70">{t(mood.text)}</p>
      {stray.length > 0 && (
        <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
          <div className="text-legacy-0.7 opacity-50">{t("weekendEvents")}</div>
          {stray.map((x) =>
            "kind" in x ? (
              <button key={x.id} dir="auto" onClick={() => onMeeting(x)} className="block w-full truncate rounded-legacy-9 bg-white/10 px-2 py-1 text-start text-12">
                {x.title}
              </button>
            ) : (
              <button key={x.id} onClick={() => onTask(x.id)} className="block w-full truncate rounded-legacy-9 bg-white/10 px-2 py-1 text-start text-12">
                {x.title}
              </button>
            ),
          )}
        </div>
      )}
    </motion.div>
  );
}
