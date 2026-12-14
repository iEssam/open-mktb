"use client";

import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity, type AnimationPlaybackControls } from "motion/react";
import { Bell, CalendarDays, Flower2, FolderKanban, House, Lock, LogOut, Moon, Mountain, Search, Settings, Sun, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Avatar, cx, IconButton, Logo, ProjectMark } from "@/components/ui";
import { IntentLink } from "@/components/ui/IntentLink";
import { Select } from "@/components/ui/Select";
import { useFullyLoaded } from "@/lib/data/loadState";
import { AVATAR_PX, AVATAR_QUALITY, compressSquare } from "@/lib/image";
import { dataUrlToBlob, uploadAvatar } from "@/lib/avatarStore";
import { avatarUrl } from "@/lib/domain/profiles";
import { TaskSheet } from "@/components/task/TaskSheet";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { CommandMenu, useModifierKey } from "./CommandMenu";
import { InvitesRuntime } from "@/components/invites/InvitesRuntime";
import { InviteEntry } from "@/components/invites/InviteEntry";
import { useInvites } from "@/lib/invites/store";
import { sidebarEntries } from "@/lib/invites/view";
import { useProjectMenu } from "@/components/task/menus";
import { NudgeCenter, NudgeToast } from "@/components/task/Nudges";
import { useCodeAlerts } from "@/components/task/CodeBlock";
import { useMe, useStore } from "@/lib/store";
import { DEMO_MODE } from "@/lib/mode";
import { useUI } from "@/lib/ui";
import { WORK_STATUS } from "@/lib/labels";
import type { WorkStatus } from "@/lib/types";
import { useProjectStatuses } from "@/lib/useProjectStatus";
import { WorkspaceMenu } from "./WorkspaceSwitcher";
import { IntegrationStatusProvider } from "@/components/integrations/IntegrationStatus";
import { useAccountActions } from "./useAccountActions";
import { PresenceNote } from "./PresenceNote";
import { usePresence, usePresenceActions } from "@/lib/usePresence";
import { projectName } from "@/lib/projectName";
import { COLOR, EASE, SHADOW, SPRING, STRETCH_SPRING } from "@/lib/design/tokens";
import { isTheme, THEMES, type Theme } from "@/lib/design/theme";
import { MENU_ITEM, MENU_TONE } from "@/components/ui/MenuItem";
import { SURFACE } from "@/components/ui/surface";

/** Photos saved inside the profile row (base64) ship with every member list: move your own to the avatars bucket once. */
function useMoveOwnAvatar() {
  const me = useMe();
  const updateMember = useStore((s) => s.updateMember);
  const photo = me?.avatar.kind === "photo" ? me.avatar.photo : null;
  const id = me?.id;
  useEffect(() => {
    if (DEMO_MODE || !id || !photo?.startsWith("data:image/")) return;
    let cancelled = false;
    (async () => {
      const { blob } = await compressSquare(new File([dataUrlToBlob(photo)], "avatar", { type: "image/webp" }), AVATAR_PX, AVATAR_QUALITY);
      if (cancelled) return;
      const photoKey = await uploadAvatar(id, blob);
      const current = useStore.getState().members.find((m) => m.id === id);
      if (!cancelled && current?.avatar.photo === photo) updateMember(id, { avatar: { ...current.avatar, kind: "photo", photo: avatarUrl(id, photoKey), photoKey } });
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [id, photo, updateMember]);
}

export function Shell({ children }: { children: ReactNode }) {
  const taskOpen = useUI((s) => !!s.openTaskId);
  const me = useMe();
  const router = useRouter();

  useEffect(() => {
    if (!me) router.replace(DEMO_MODE ? "/" : "/login");
  }, [me, router]);

  useCodeAlerts();
  useMoveOwnAvatar();
  const tasks = useStore(s => s.tasks);
  useEffect(() => {
    const taskId = new URL(window.location.href).searchParams.get("task");
    if (taskId && tasks.some(t => t.id === taskId)) {
      useUI.getState().openTask(taskId);
      const url = new URL(window.location.href);
      url.searchParams.delete("task");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }, [tasks]);
  if (!me) return null;

  return (
    <IntegrationStatusProvider userId={me.id}>
    <div className="min-h-dvh">
      <div className="contents" inert={taskOpen}>
        <Sidebar />
        <div className="lg:ps-[15rem]">
          <TopBar />
          <main className="mx-auto max-w-[84rem] px-4 pt-1 pb-28 sm:px-6 lg:px-10 lg:pb-16 2xl:px-14">{children}</main>
        </div>
        <TabBar />
      </div>
      <TaskSheet />
      <CommandMenu />
      <ContextMenu />
      <NudgeToast />
      <Toast />
      {!DEMO_MODE && <InvitesRuntime />}
    </div>
    </IntegrationStatusProvider>
  );
}

function useNav() {
  const me = useMe()!;
  const t = useTranslations("shell");
  return [
    { href: "/home", label: t("home"), icon: House },
    { href: "/projects", label: t("projects"), icon: FolderKanban },
    { href: "/calendar", label: t("calendar"), icon: CalendarDays },
    { href: `/profile/${me.id}`, label: t("profile"), icon: UserRound },
  ];
}

function useActive() {
  const path = usePathname()!;
  return (href: string) => path === href || (href !== "/home" && path.startsWith(href));
}

function Sidebar() {
  const t = useTranslations("shell");
  const common = useTranslations("common");
  const path = usePathname()!;
  const nav = useNav();
  const isActive = useActive();
  const me = useMe()!;
  const statuses = useProjectStatuses();
  const projectMenu = useProjectMenu();
  const projects = useStore((s) => s.projects).filter((p) => p.memberIds.includes(me.id) && p.status !== "buried");
  const invitations = useInvites((s) => s.items);
  const entries = sidebarEntries(projects, DEMO_MODE ? [] : invitations, me.id);

  return (
    <aside className="fixed inset-y-0 start-0 z-nav hidden w-[15rem] flex-col border-e-[0.5px] border-line-strong bg-bg px-3.5 pt-7 pb-4 lg:flex">
      <Link href="/home" className="mb-9 px-2.5">
        <Logo size={25} />
      </Link>
      <nav className="space-y-0.5">
        {nav.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <IntentLink
              key={href}
              href={href}
              className={cx("relative flex items-center gap-3 rounded-10 px-2.5 py-2 text-legacy-0.9062 font-medium transition", active ? "text-text" : "text-muted hover:text-text")}
            >
              {active && (
                <motion.span layoutId="nav-active" className="hairline absolute inset-0 rounded-10 bg-surface-2" transition={SPRING.legacyNavIndicator} />
              )}
              <Icon size={18} strokeWidth={1.75} className="relative" />
              <span className="relative">{label}</span>
            </IntentLink>
          );
        })}
      </nav>

      <div className="mt-9 mb-1.5 px-2.5 text-12 font-medium text-faint">{t("myProjects")}</div>
      <div className="space-y-0.5">
        {entries.map((entry) => {
          if (entry.kind === "invite") {
            const inv = entry.invitation;
            return <InviteEntry key={`invite:${inv.id}`} inv={inv} userId={me.id} active={path.startsWith(`/projects/${inv.project_id}`)} />;
          }
          const p = entry.project;
          const active = path.startsWith(`/projects/${p.id}`);
          return (
            <IntentLink
              key={p.id}
              href={`/projects/${p.id}`}
              onContextMenu={projectMenu(p)}
              className={cx(
                "flex items-center gap-3 rounded-10 px-2.5 py-1.5 text-14 transition",
                active ? "bg-surface-2 text-text" : "text-muted hover:text-text",
                statuses.get(p.id)?.status === "paused" && !active && "opacity-50",
              )}
            >
              <ProjectMark project={p} size={22} />
              <span className="truncate">{projectName(p, common("lockedProject"))}</span>
              {p.encrypted && <Lock size={12} strokeWidth={1.8} className="shrink-0 opacity-60" aria-label={t("encryptedProject")} />}
            </IntentLink>
          );
        })}
      </div>

      <div className="mt-auto">
        <UserMenu />
      </div>
    </aside>
  );
}

function UserMenu({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("shell");
  const statusLabel = useTranslations("labels.workStatus");
  const me = useMe()!;
  const router = useRouter();
  const { signOut } = useAccountActions();
  const presence = usePresence(me);
  const { setOverride, clearOverride } = usePresenceActions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  const ws = WORK_STATUS[presence.status];
  return (
    <div className="relative" ref={ref}>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: compact ? -6 : 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: compact ? -6 : 6 }}
            transition={{ duration: 0.16, ease: EASE.outQuint }}
            className={cx(SURFACE.popover, "absolute min-w-[15rem] p-1.5", compact ? "end-0 top-full z-dropdown mt-2 w-[16rem] max-w-[calc(100vw-2rem)]" : "inset-x-0 bottom-full mb-2")}
          >
            {compact && <><Link href={`/profile/${me.id}`} onClick={() => setOpen(false)} className="block rounded-10 px-3 pt-1.5 pb-1.5 transition hover:bg-surface-overlay-hover">
              <div className="truncate text-15 font-medium">{me.name}</div>
              <div className="truncate text-12 text-muted">{me.title}</div>
            </Link>
            <div className="mx-2 my-1 h-px bg-line" /></>}
            <div className="eyebrow px-3 pt-1.5 pb-1 text-muted">{t("myStatus")}</div>
            <div role="radiogroup" aria-label={t("myStatus")} className="mx-1 grid grid-cols-2 gap-1 rounded-12 bg-surface-2/70 p-1">
              {(Object.keys(WORK_STATUS) as WorkStatus[]).map((k) => {
                const S = WORK_STATUS[k];
                const on = presence.status === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setOverride(k, me.override?.until ?? null);
                      setOpen(false);
                    }}
                    className={cx(
                      "relative flex min-h-9 min-w-0 items-center gap-2 rounded-legacy-9 px-2.5 py-1.5 text-start text-13 leading-5 transition",
                      on ? "font-medium text-text" : "text-muted hover:bg-surface/60 hover:text-text",
                    )}
                    style={on ? { background: `color-mix(in oklab, ${S.color} 22%, var(--surface))`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${S.color} 55%, transparent)` } : undefined}
                  >
                    <span className="size-2 shrink-0 rounded-full" style={{ background: S.color }} />
                    <span className="min-w-0 flex-1 whitespace-nowrap">{statusLabel(k)}</span>
                  </button>
                );
              })}
            </div>
            <PresenceNote presence={presence} onResume={() => { clearOverride(); setOpen(false); }} />
            <div className="mx-2 my-1.5 h-px bg-line" />
            <MenuItem icon={Settings} label={t("settings")} onClick={() => (setOpen(false), router.push("/settings"))} />
            <MenuItem icon={LogOut} label={DEMO_MODE ? t("switchAccount") : t("signOut")} onClick={() => { setOpen(false); signOut(); }} />
          </motion.div>
        )}
      </AnimatePresence>
      {compact ? (
        <button onClick={() => setOpen((o) => !o)} aria-label={t("myAccount")} aria-haspopup="menu" aria-expanded={open} className="flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95">
          <Avatar member={me} size={30} status />
        </button>
      ) : (
        <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 rounded-12 p-2 text-start transition hover:bg-surface-2">
          <Avatar member={me} size={36} status />
          <span className="min-w-0">
            <span className="block truncate text-14 font-medium">{me.name}</span>
            <span className="flex items-center gap-1 truncate text-12 text-muted">
              <ws.icon size={12} strokeWidth={1.75} /> {statusLabel(presence.status)}
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof LogOut; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button className={cx(MENU_ITEM.account, danger ? "text-red/90 hover:bg-red/10 hover:text-red" : MENU_TONE.muted)} onClick={onClick}>
      <Icon size={15} strokeWidth={1.75} /> {label}
    </button>
  );
}

function TopBar() {
  const t = useTranslations("shell");
  const me = useMe()!;
  const full = useFullyLoaded();
  const unread = useStore((s) => (full ? s.nudges.filter((n) => n.toId === me.id && !n.read).length : 0));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <header className="sticky top-0 z-sticky bg-bg/80 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-14 max-w-[84rem] items-center justify-between px-4 sm:px-6 lg:px-10 2xl:px-14">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/home" className="hidden h-10 shrink-0 items-center min-[340px]:flex lg:!hidden">
            <Logo size={21} />
          </Link>
          <WorkspaceMenu />
        </div>
        <div className="flex shrink-0 items-center gap-0 min-[330px]:gap-1">
          <SearchTrigger />
          <ThemePicker />
          <div className="relative" ref={ref}>
            <IconButton onClick={() => setOpen((o) => !o)} aria-label={t("notifications")} className={cx("relative !h-10 !w-10 lg:!h-9 lg:!w-9", unread ? "text-text" : "")}>
              <Bell size={18} strokeWidth={1.75} className={unread ? "wiggle" : ""} key={unread} />
              {unread > 0 && <span className="absolute top-[0.6875rem] end-[0.6875rem] h-2 w-2 rounded-full bg-red ring-2 ring-bg lg:top-2 lg:end-2" />}
            </IconButton>
            <AnimatePresence>{open && <NudgeCenter onClose={() => setOpen(false)} />}</AnimatePresence>
          </div>
          <div className="lg:hidden">
            <UserMenu compact />
          </div>
        </div>
      </div>
    </header>
  );
}

const THEME_ICONS = { light: Sun, dark: Moon, alula: Mountain, khuzama: Flower2 };

function ThemePicker() {
  const t = useTranslations("shell");
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const anchor = useRef<HTMLDivElement>(null);

  return (
    <div ref={anchor}>
      <Select
        iconOnly
        compact
        aria-label={t("selectTheme", { theme: t(`themes.${theme}`) })}
        className="!h-10 !w-10 lg:!h-9 lg:!w-9"
        value={theme}
        options={THEMES.map((value) => {
          const Icon = THEME_ICONS[value];
          return { value, label: t(`themes.${value}`), leading: <Icon size={16} strokeWidth={1.75} aria-hidden="true" /> };
        })}
        onChange={(next) => {
          if (isTheme(next) && next !== theme && anchor.current) {
            switchTheme(anchor.current, next, () => setTheme(next));
          }
        }}
      />
    </div>
  );
}

function SearchTrigger() {
  const t = useTranslations("commandMenu");
  const mod = useModifierKey();
  const open = useUI((state) => state.openCommand);
  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={t("label")}
        aria-keyshortcuts="Control+K Meta+K"
        className="me-1 hidden h-9 w-52 items-center gap-2 rounded-10 border-[0.5px] border-line-strong bg-surface px-3 text-13 text-faint transition hover:bg-surface-2 hover:text-muted active:scale-[0.99] md:inline-flex lg:w-60"
      >
        <Search size={15} strokeWidth={1.9} aria-hidden="true" />
        <span className="flex-1 text-start">{t("label")}</span>
        <kbd aria-hidden="true" className="font-sans text-11 font-medium">{mod}K</kbd>
      </button>
      <IconButton onClick={open} aria-label={t("label")} aria-keyshortcuts="Control+K Meta+K" className="!h-10 !w-10 md:hidden">
        <Search size={18} strokeWidth={1.75} />
      </IconButton>
    </>
  );
}

const THEME_WAVE_MS = 860;
function switchTheme(anchor: HTMLElement, next: Theme, applyTheme: () => void) {
  const root = document.documentElement;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return applyTheme();
  if (root.dataset.themeSwitching !== undefined) return;

  const b = anchor.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 48;
  root.style.setProperty("--vt-x", `${x}px`);
  root.style.setProperty("--vt-y", `${y}px`);
  root.style.setProperty("--vt-R", `${R}px`);
  root.style.setProperty("--vt-d", `${THEME_WAVE_MS}ms`);
  root.dataset.themeSwitching = next;

  const ring = document.createElement("div");
  ring.className = "theme-ring";
  const r = R - 22;
  Object.assign(ring.style, { left: `${x - r}px`, top: `${y - r}px`, width: `${r * 2}px`, height: `${r * 2}px` });

  const t = (doc as Document & { startViewTransition: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } }).startViewTransition(() => {
    flushSync(applyTheme);
    root.dataset.theme = next;
    document.body.appendChild(ring);
    ring.animate([{ opacity: 1 }, { opacity: 1, offset: 0.72 }, { opacity: 0 }], { duration: THEME_WAVE_MS, easing: "linear", fill: "forwards" });
  });
  const done = () => {
    ring.remove();
    delete root.dataset.themeSwitching;
  };
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(done);
  setTimeout(() => root.dataset.themeSwitching === next && !ring.isConnected && delete root.dataset.themeSwitching, THEME_WAVE_MS + 2000);
}

function TabBar() {
  const nav = useNav();
  const isActive = useActive();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-nav border-t-[0.5px] border-line-strong bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 lg:hidden">
      <div className="mx-auto flex max-w-md justify-around px-2 pt-1.5 pb-1">
        {nav.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <IntentLink key={href} href={href} className={cx("flex flex-1 flex-col items-center gap-0.5 py-1 text-legacy-0.6562 font-medium transition", active ? "text-text" : "text-faint")}>
              <Icon size={22} strokeWidth={active ? 2 : 1.6} />
              {label}
            </IntentLink>
          );
        })}
      </div>
    </nav>
  );
}


const spring = (response: number, dampingFraction: number) => ({
  type: "spring" as const,
  stiffness: ((2 * Math.PI) / response) ** 2,
  damping: (4 * Math.PI * dampingFraction) / response,
  mass: 1,
});
const DROP = spring(0.42, 0.64);
const MORPH = spring(0.5, 0.74);
const SOFT = spring(0.32, 1);
const SETTLE = spring(0.34, 0.9);
const SNAP = spring(0.38, 0.68);
const COMPACT = 44;

const rubber = (x: number, d = 64, c = 0.55) => (1 - 1 / ((x * c) / d + 1)) * d;

type ToastData = NonNullable<ReturnType<typeof useUI.getState>["toast"]>;

function Toast() {
  const toast = useUI((s) => s.toast);
  const dismiss = useUI((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-command flex justify-center px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <AnimatePresence>{toast && <Island toast={toast} dismiss={dismiss} />}</AnimatePresence>
    </div>
  );
}

function Island({ toast, dismiss }: { toast: ToastData; dismiss: () => void }) {
  const toastText = useTranslations("toast");
  const reduce = !!useReducedMotion();
  const [phase, setPhase] = useState<"compact" | "open" | "closing">("compact");
  const [size, setSize] = useState({ w: COMPACT, h: COMPACT });
  const inner = useRef<HTMLDivElement>(null);
  const timer = useRef<AnimationPlaybackControls | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const life = toast.action ? 5 : 2.8;

  const y = useMotionValue(0);
  const vy = useVelocity(y);
  const pull = useTransform(y, [0, 48], [1, 1.06], { clamp: true });
  const sy = useSpring(useTransform(vy, [-1800, 0, 1800], [1.08, 1, 1.05]), STRETCH_SPRING);
  const sx = useSpring(useTransform(vy, [-1800, 0, 1800], [0.93, 1, 0.97]), STRETCH_SPRING);
  const scaleX = useTransform(() => (reduce ? 1 : sx.get() * pull.get()));
  const scaleY = useTransform(() => (reduce ? 1 : sy.get() * pull.get()));
  const progress = useMotionValue(1);

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const close = useCallback(() => {
    timer.current?.stop();
    setPhase("closing");
    closing.current = setTimeout(dismiss, reduce ? 0 : 240);
  }, [dismiss, reduce]);

  useEffect(() => {
    if (closing.current) clearTimeout(closing.current);
    const t = setTimeout(() => setPhase("open"), reduce ? 0 : 230);
    progress.set(1);
    timer.current?.stop();
    timer.current = animate(progress, 0, { duration: life, ease: "linear", delay: 0.3, onComplete: close });
    return () => {
      clearTimeout(t);
      timer.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  useEffect(() => () => document.body.classList.remove("island-dragging"), []);

  const open = phase === "open";
  const w = open ? size.w : COMPACT;
  const h = open ? size.h : COMPACT;
  const pause = () => timer.current?.pause();
  const resume = () => phase === "open" && timer.current?.play();
  const t = (x: object) => (reduce ? { duration: 0.18 } : x);

  return (
    <motion.div
      initial={{ y: -72, scale: 0.5, opacity: 0 }}
      animate={{ y: 0, scale: 1, opacity: 1 }}
      exit={{ y: -56, scale: 0.55, opacity: 0, transition: t(SETTLE) }}
      transition={t(DROP)}
      whileTap={reduce ? undefined : { scale: 0.975 }}
      style={{ originY: 0 }}
      className="pointer-events-auto"
      onHoverStart={pause}
      onHoverEnd={resume}
    >
      <motion.div
        role="status"
        aria-live="polite"
        animate={{ width: w, height: h, borderRadius: Math.min(h / 2, 26) }}
        initial={false}
        transition={t(phase === "closing" ? SETTLE : MORPH)}
        style={{ y, scaleX, scaleY, originY: 0, background: COLOR.toast, color: COLOR.toastText, boxShadow: SHADOW.toast }}
        className="flex cursor-grab touch-none overflow-hidden outline-none select-none active:cursor-grabbing"
        onMouseDown={(e) => e.preventDefault()}
        onPanStart={() => {
          pause();
          window.getSelection()?.removeAllRanges();
          document.body.classList.add("island-dragging");
        }}
        onPan={(_, info) => y.set(info.offset.y < 0 ? info.offset.y : rubber(info.offset.y))}
        onPanEnd={(_, info) => {
          document.body.classList.remove("island-dragging");
          const v = info.velocity.y;
          if (info.offset.y < -24 || v < -450) {
            timer.current?.stop();
            animate(y, -180, { ...spring(0.45, 1), velocity: v });
            dismiss();
          } else {
            animate(y, 0, { ...SNAP, velocity: v });
            resume();
          }
        }}
      >
        <div ref={inner} className="flex w-max max-w-[min(92vw,26rem)] shrink-0 items-center gap-3 p-1.5">
          <IslandIcon id={toast.id} progress={progress} showRing={open} />
          <AnimatePresence mode="popLayout" initial={false}>
            {open && (
              <motion.div
                key={toast.id}
                initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94, filter: "blur(8px)" }}
                animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, filter: "blur(6px)", transition: { duration: 0.12 } }}
                transition={t({ ...SOFT, delay: 0.07 })}
                className="flex min-w-0 items-center gap-3"
              >
                <span className="min-w-0 py-1 pe-2 text-14 leading-5 font-medium">{toast.key ? toastText(toast.key) : toast.text}</span>
                {toast.action && (
                  <motion.button
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={t({ ...spring(0.36, 0.6), delay: 0.14 })}
                    whileTap={{ scale: 0.9 }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      toast.action!.run();
                      close();
                    }}
                    className="me-0.5 shrink-0 rounded-full bg-white/14 px-3.5 py-1.5 text-13 font-medium text-white transition-colors hover:bg-white/24"
                  >
                    {toast.action.label}
                  </motion.button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  );
}

function IslandIcon({ id, progress, showRing }: { id: number; progress: ReturnType<typeof useMotionValue<number>>; showRing: boolean }) {
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
      <motion.svg className="absolute -inset-[2px] -rotate-90" viewBox="0 0 36 36" aria-hidden animate={{ opacity: showRing ? 1 : 0 }} transition={SOFT}>
        <circle cx="18" cy="18" r="16.5" fill="none" stroke="rgb(255 255 255 / .1)" strokeWidth="1.5" />
        <motion.circle cx="18" cy="18" r="16.5" fill="none" stroke="var(--green)" strokeWidth="1.8" strokeLinecap="round" style={{ pathLength: progress }} />
      </motion.svg>
      <motion.span key={id} initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring(0.4, 0.5), delay: 0.06 }} className="flex h-6 w-6 items-center justify-center rounded-full bg-green">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={COLOR.white} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.18, duration: 0.26, ease: EASE.draw }} />
        </svg>
      </motion.span>
    </span>
  );
}
