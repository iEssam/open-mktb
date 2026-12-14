"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, ImageUp, Lock, LockOpen, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useCrypto } from "@/lib/crypto/useCrypto";
import { DEMO_MODE } from "@/lib/mode";
import { Avatar, Button, cx, inputCls, ProjectMark, Segmented } from "@/components/ui";
import { BRAND, BRAND_COLORS } from "@/lib/labels";
import { compressSquare, ImageError } from "@/lib/image";
import { uid } from "@/lib/domain/ids";
import { isProjectGoalAllowed, PROJECT_GOAL_MAX_LENGTH } from "@/lib/domain/projects";
import { roleIn } from "@/lib/roles";
import { useMe, useStore } from "@/lib/store";
import type { BrandColor, GitlabSettings, Project, ProjectMarkKind, Role } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { CurvedScrollArea } from "@/components/ui/CurvedScrollArea";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { EncryptedText } from "@/components/ui/EncryptedText";
import { IntegrationConnections } from "./IntegrationConnections";
import { GitAutomationSettings, useGitAutomationDraft } from "./GitAutomationSettings";
import { holdPageRef } from "@/lib/holdPageBehind";
import { SPRING } from "@/lib/design/tokens";
import { Overlay } from "@/components/ui/Overlay";

const SHAPE_OPTIONS = 6;
type ProjectTab = "details" | "appearance" | "team" | "code" | "automation";

function randomShapeSeeds(count = SHAPE_OPTIONS) {
  return Array.from({ length: count }, uid);
}

export function ProjectForm({ project, onClose, onSaved }: { project?: Project; onClose: () => void; onSaved?: (id: string) => void }) {
  const roleLabel = useTranslations("labels.role");
  const t = useTranslations("projectForm");
  const limits = useTextLimit();
  const colorLabel = useTranslations("labels.color");
  const imageError = useTranslations("imageErrors");
  const automationText = useTranslations("gitAutomation");
  const automation = useGitAutomationDraft(DEMO_MODE ? undefined : project?.id);
  const [saving, setSaving] = useState(false);
  const me = useMe()!;
  const { members, createProject, updateProject, setGitlab } = useStore(useShallow((s) => ({ members: s.members, createProject: s.createProject, updateProject: s.updateProject, setGitlab: s.setGitlab })));
  const [gitlab, setGitlabDraft] = useState<GitlabSettings>(project?.gitlab ?? { path: "", autoReview: true, autoDone: true });
  const [initialName] = useState(project?.name ?? "");
  const [name, setName] = useState(initialName);
  const [initialGoal] = useState(project?.goal ?? "");
  const [goal, setGoal] = useState(initialGoal);
  const goalOverLimit = goal.length > PROJECT_GOAL_MAX_LENGTH;
  const goalInvalid = !isProjectGoalAllowed(goal, initialGoal);
  const goalField = useRef<HTMLTextAreaElement>(null);
  const [color, setColor] = useState<BrandColor>(project?.color ?? "blue");
  const [shapeSeeds, setShapeSeeds] = useState(() => {
    if (!project || project.mark.type === "image") return randomShapeSeeds();
    const seed = project.mark.type === "shape" ? project.mark.seed : project.id;
    return [seed, ...randomShapeSeeds(SHAPE_OPTIONS - 1)];
  });
  const [selectedSeed, setSelectedSeed] = useState(shapeSeeds[0]);
  const [image, setImage] = useState(project?.mark.type === "image" ? project.mark.src : undefined);
  const [markMode, setMarkMode] = useState<"shape" | "image">(image === undefined ? "shape" : "image");
  const [loadingImage, setLoadingImage] = useState(false);
  const imageIncomplete = markMode === "image" && (image === undefined || loadingImage);
  const mark: ProjectMarkKind = markMode === "image" && image !== undefined ? { type: "image", src: image } : { type: "shape", seed: selectedSeed };
  const [imageFailure, setImageFailure] = useState<ImageError["code"] | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>(() =>
    project ? Object.fromEntries(project.memberIds.map((id) => [id, roleIn(project, id)!])) : { [me.id]: "supervisor" },
  );
  const fileRef = useRef<HTMLInputElement>(null);
  const editing = !!project;
  const tabsId = useId();
  const [tab, setTab] = useState<ProjectTab>("details");
  const tabs: ProjectTab[] = ["details", "appearance", ...(!editing ? ["team" as const] : []), "code", ...(editing && !DEMO_MODE ? ["automation" as const] : [])];
  const selectTab = (next: ProjectTab) => {
    setTab(next);
    const viewport = document.getElementById(`${tabsId}-viewport`);
    if (viewport) viewport.scrollTop = 0;
  };
  const [encrypted, setEncrypted] = useState(false);
  const cryptoStatus = useCrypto((s) => s.status);
  const refreshCrypto = useCrypto((s) => s.refresh);
  useEffect(() => {
    if (!DEMO_MODE && !editing) void refreshCrypto();
  }, [editing, refreshCrypto]);
  const canEncrypt = !DEMO_MODE && cryptoStatus === "ready";
  const encryptionNeedsSetup = !editing && encrypted && !canEncrypt;
  const lockedToInvites = encrypted && canEncrypt;

  const cycle = (id: string) =>
    setRoles((r) => {
      if (id === me.id && !editing) return r;
      const cur = r[id];
      const next = { ...r };
      if (!cur) next[id] = "developer";
      else if (cur === "developer") next[id] = "supervisor";
      else delete next[id];
      return next;
    });

  const save = async () => {
    if (saving || !name.trim() || imageIncomplete || encryptionNeedsSetup) return;
    const savedName = name === initialName ? initialName : name.trim();
    if (limits.reject("projectName", savedName, editing ? initialName : undefined)) return;
    if (goalInvalid) {
      selectTab("details");
      requestAnimationFrame(() => goalField.current?.focus());
      return;
    }
    if (automation.dirty) {
      setSaving(true);
      const saved = await automation.save();
      setSaving(false);
      if (!saved) {
        selectTab("automation");
        return;
      }
    }
    let id: string;
    if (editing) {
      updateProject(project.id, { ...(savedName !== initialName ? { name: savedName } : {}), ...(goal !== initialGoal ? { goal } : {}), color, mark });
      id = project.id;
    } else {
      id = createProject({ name: savedName, goal, color, mark, members: roles, encrypted: encrypted && canEncrypt });
    }
    if (DEMO_MODE) setGitlab(id, { ...gitlab, path: gitlab.path.trim().replace(/^https?:\/\/[^/]+\//, "").replace(/\.git$/, "") });
    onSaved?.(id);
    onClose();
  };

  const preview = { id: project?.id ?? "", mark };

  return (
    <Overlay ref={holdPageRef} className="flex items-end justify-center sm:items-center sm:p-6" onClick={saving ? undefined : onClose}>
      <motion.div
        initial={{ y: 30, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 20, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-28 bg-bg shadow-dialog sm:rounded-28"
      >
        <div inert={saving} className="relative m-2 shrink-0 rounded-22 p-4 transition-colors sm:px-6" style={{ background: BRAND[color].bg, color: BRAND[color].fg }}>
          <button type="button" onClick={onClose} className="absolute end-1.5 top-1.5 z-raised grid size-11 cursor-pointer place-items-center rounded-full opacity-70 transition hover:bg-black/15 hover:opacity-100 focus-visible:bg-black/15 focus-visible:opacity-100" aria-label={t("close")}>
            <X size={18} aria-hidden />
          </button>
          <div className="eyebrow">{editing ? t("edit") : t("new")}</div>
          <div className="mt-2 flex items-center gap-3">
            <ProjectMark project={preview} size={48} />
            <input
              autoFocus
              dir="auto"
              {...limits.bind("projectName")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label={t("name")}
              placeholder={t("name")}
              className="display w-full bg-transparent text-28 outline-none placeholder:text-current placeholder:opacity-50 focus-visible:outline-none"
            />
          </div>
        </div>

        <div inert={saving} role="tablist" aria-label={t("settings")} className="mx-4 mt-2 flex shrink-0 gap-0.5 rounded-12 bg-surface-2 p-0.5 sm:mx-5">
          {tabs.map((item, index) => (
            <button
              key={item}
              id={`${tabsId}-tab-${item}`}
              type="button"
              role="tab"
              aria-selected={tab === item}
              aria-controls={`${tabsId}-panel-${item}`}
              tabIndex={tab === item ? 0 : -1}
              onClick={() => selectTab(item)}
              onKeyDown={(event) => {
                const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
                let nextIndex: number;
                if (event.key === "Home") nextIndex = 0;
                else if (event.key === "End") nextIndex = tabs.length - 1;
                else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  const forward = event.key === (rtl ? "ArrowLeft" : "ArrowRight");
                  nextIndex = (index + (forward ? 1 : -1) + tabs.length) % tabs.length;
                } else return;
                event.preventDefault();
                const next = tabs[nextIndex];
                selectTab(next);
                document.getElementById(`${tabsId}-tab-${next}`)?.focus();
              }}
              className={cx("min-h-10 min-w-0 flex-1 rounded-10 px-1 text-13 font-medium transition", tab === item ? "hairline bg-surface text-text shadow-card" : "text-muted hover:text-text")}
            >
              {t(`tabs.${item}`)}
            </button>
          ))}
        </div>

        <CurvedScrollArea inert={saving} label={t("settings")} viewportProps={{ id: `${tabsId}-viewport`, tabIndex: -1 }}>
          <ProjectPanel id={tabsId} name="details" active={tab}>
            <div className="space-y-1.5">
              <label htmlFor={`${tabsId}-goal`} className="block text-13 font-medium text-muted">{t("goalLabel")}</label>
              <textarea
                {...limits.bind("projectDescription")}
                ref={goalField}
                id={`${tabsId}-goal`}
                dir="auto"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                aria-invalid={goalInvalid || undefined}
                aria-describedby={goalOverLimit ? `${tabsId}-goal-count ${tabsId}-goal-limit` : `${tabsId}-goal-count`}
                placeholder={t("goal")}
                rows={3}
                className={cx(inputCls, "max-h-48 resize-y text-start")}
              />
              <div className={cx("flex flex-wrap justify-between gap-x-3 text-12", goalOverLimit ? "text-red" : "text-muted")}>
                {goalOverLimit && <p id={`${tabsId}-goal-limit`}>{t("goalTooLong", { max: PROJECT_GOAL_MAX_LENGTH })}</p>}
                <span id={`${tabsId}-goal-count`} className="num ms-auto" dir="ltr">{t("goalCount", { count: goal.length, max: PROJECT_GOAL_MAX_LENGTH })}</span>
              </div>
            </div>
          </ProjectPanel>

          <ProjectPanel id={tabsId} name="appearance" active={tab}>
            <Field label={t("color")}>
              <div className="flex gap-2.5">
                {BRAND_COLORS.map((c) => (
                  <button key={c} onClick={() => setColor(c)} className="hairline flex h-9 w-9 items-center justify-center rounded-full transition hover:scale-110" style={{ background: BRAND[c].bg, color: BRAND[c].fg }} aria-label={colorLabel(c)}>
                    {color === c && <Check size={16} strokeWidth={2.5} />}
                  </button>
                ))}
              </div>
            </Field>

            <Field label={t("mark")}>
              <div className="space-y-3">
                <Segmented variant="halves" label={t("mark")} value={markMode} onChange={setMarkMode}
                  options={[{ value: "shape", label: <bdi>{t("shapeMark")}</bdi> }, { value: "image", label: t("imageMark") }]} />
                {markMode === "shape" ? (
                  <>
                    <div role="group" aria-label={t("shapeMark")} className="flex flex-wrap gap-1.5">
                      {shapeSeeds.map((seed, index) => (
                        <button
                          key={seed}
                          type="button"
                          aria-label={t("shapeOption", { number: index + 1 })}
                          aria-pressed={selectedSeed === seed}
                          onClick={() => setSelectedSeed(seed)}
                          className={cx("relative rounded-legacy-13 border p-1 transition hover:bg-surface-2", selectedSeed === seed ? "border-blue bg-blue/10" : "border-transparent")}
                        >
                          <ProjectMark project={{ id: seed, mark: { type: "shape", seed } }} size={40} />
                          {selectedSeed === seed && <Check size={14} aria-hidden className="absolute bottom-0 end-0 rounded-full bg-blue p-0.5 text-white" />}
                        </button>
                      ))}
                    </div>
                    <Button type="button" variant="ghost" onClick={() => setShapeSeeds(randomShapeSeeds())}>
                      <RefreshCw size={15} aria-hidden /> {t("regenerateShapes")}
                    </Button>
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-3">
                      {image !== undefined && <ProjectMark project={preview} size={44} />}
                      <Button type="button" variant="soft" disabled={loadingImage} onClick={() => fileRef.current?.click()}>
                        <ImageUp size={15} aria-hidden /> {t(image === undefined ? "uploadImage" : "changeImage")}
                      </Button>
                    </div>
                    {imageFailure && <p role="alert" className="text-12 text-red">{imageError(imageFailure)}</p>}
                  </div>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    setImageFailure(null);
                    setLoadingImage(true);
                    try {
                      const { dataUrl } = await compressSquare(f, 192, 0.85);
                      setImage(dataUrl);
                    } catch (error) {
                      setImageFailure(error instanceof ImageError ? error.code : "compressionFailed");
                    } finally {
                      setLoadingImage(false);
                    }
                  }}
                />
              </div>
            </Field>
          </ProjectPanel>

          {!editing && (
            <ProjectPanel id={tabsId} name="team" active={tab}>
              <Field label={t("membersHint")}>
                <div className="flex flex-wrap gap-2">
                  {members.map((m) => {
                    const r = roles[m.id];
                    return (
                      <button
                        key={m.id}
                        disabled={lockedToInvites && m.id !== me.id}
                        onClick={() => cycle(m.id)}
                        className={cx("flex items-center gap-2 rounded-12 py-1 ps-1 pe-3 text-13 transition disabled:cursor-not-allowed disabled:opacity-40", r ? "hairline bg-surface text-text" : "bg-surface-2 text-muted")}
                      >
                        <Avatar member={m} size={26} />
                        <span>{m.name.split(" ")[0]}</span>
                        <AnimatePresence mode="wait" initial={false}>
                          {r && (
                            <motion.span key={r} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cx("rounded-6 px-1.5 text-11 font-medium", r === "supervisor" ? "bg-text text-bg" : "bg-surface-3 text-muted")}>
                              {roleLabel(r)}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </button>
                    );
                  })}
                </div>
              </Field>

              {!DEMO_MODE && (
                <Field label={t("privacy")}>
                  <div className="overflow-hidden rounded-14 bg-surface hairline">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={encrypted}
                      aria-describedby={!canEncrypt && cryptoStatus !== "loading" ? `${tabsId}-privacy-hint` : undefined}
                      disabled={!canEncrypt}
                      onClick={() => { if (!encrypted) setRoles({ [me.id]: "supervisor" }); setEncrypted((v) => !v); }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start text-legacy-0.85 transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center gap-2.5">
                        <motion.span key={String(encrypted && canEncrypt)} initial={{ scale: 0.6, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={SPRING.pop} className={cx("shrink-0", encrypted && canEncrypt && "text-green")}>
                          {encrypted && canEncrypt ? <Lock size={16} strokeWidth={1.9} /> : <LockOpen size={16} strokeWidth={1.7} />}
                        </motion.span>
                        <span>
                          <span className="block font-medium">{t("encryptTasks")}</span>
                          <EncryptedText className="text-12 text-muted" active={encrypted && canEncrypt} text={t("encryptionDescription")} />
                        </span>
                      </span>
                      <span className={cx("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors", encrypted && canEncrypt ? "bg-green" : "bg-surface-3")}>
                        <motion.span layout transition={SPRING.toggle} className={cx("absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow", encrypted && canEncrypt ? "start-[18px]" : "start-[2px]")} />
                      </span>
                    </button>
                  </div>
                  {!canEncrypt && cryptoStatus !== "loading" && (
                    <p id={`${tabsId}-privacy-hint`} className="mt-1.5 text-12 text-faint">
                      {cryptoStatus === "unsupported" ? t("unsupported") : t("enableFirst")}{" "}
                      {cryptoStatus !== "unsupported" && (
                        <Link href="/security" onClick={onClose} className="text-blue">
                          {t("openSecurity")}
                        </Link>
                      )}
                    </p>
                  )}
                  {encrypted && canEncrypt && <p className="mt-1.5 text-12 text-faint">{t("encryptionPermanent")}</p>}
                </Field>
              )}
            </ProjectPanel>
          )}

          <ProjectPanel id={tabsId} name="code" active={tab}>
            {DEMO_MODE ? (
              <>
                <div className="overflow-hidden rounded-14 bg-surface hairline">
                  <input
                    dir="ltr"
                    value={gitlab.path}
                    onChange={(e) => setGitlabDraft((g) => ({ ...g, path: e.target.value }))}
                    placeholder="group/repo"
                    className="num w-full bg-transparent px-4 py-3 text-start text-14 outline-none placeholder:text-faint"
                  />
                  <Toggle on={gitlab.autoReview} onChange={(v) => setGitlabDraft((g) => ({ ...g, autoReview: v }))}>
                    {t("moveOnOpen")}
                  </Toggle>
                  <Toggle on={gitlab.autoDone} onChange={(v) => setGitlabDraft((g) => ({ ...g, autoDone: v }))}>
                    {t("doneOnMerge")}
                  </Toggle>
                </div>
                <p className="mt-1.5 text-12 text-faint">{t("branchHint")}</p>
              </>
            ) : project ? (
              <IntegrationConnections projectId={project.id} />
            ) : (
              <p className="text-13 text-muted">{t("connectAfterCreation")}</p>
            )}
          </ProjectPanel>
          {project && !DEMO_MODE && (
            <ProjectPanel id={tabsId} name="automation" active={tab}>
              <GitAutomationSettings draft={automation} />
            </ProjectPanel>
          )}
        </CurvedScrollArea>
        <div className="shrink-0 space-y-2 border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {encryptionNeedsSetup && (
            <p role="alert" className="text-12 leading-5 text-muted">
              {t("enableFirst")}{" "}
              <Link href="/security" onClick={onClose} className="text-blue underline-offset-2 hover:underline">{t("openSecurity")}</Link>
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              {t("cancel")}
            </Button>
            <Button variant="solid" className="whitespace-nowrap" onClick={() => void save()} disabled={saving || !name.trim() || imageIncomplete || encryptionNeedsSetup}>
              {saving ? automationText("saving") : editing ? t("save") : t("create")}
            </Button>
          </div>
        </div>
      </motion.div>
    </Overlay>
  );
}

function ProjectPanel({ id, name, active, children }: { id: string; name: ProjectTab; active: ProjectTab; children: ReactNode }) {
  return (
    <div id={`${id}-panel-${name}`} role="tabpanel" aria-labelledby={`${id}-tab-${name}`} hidden={active !== name} tabIndex={0} className="space-y-5 p-5">
      {children}
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-legacy-0.85 transition border-t border-line hover:bg-surface-2">
      <span>{children}</span>
      <span className={cx("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors", on ? "bg-green" : "bg-surface-3")}>
        <motion.span layout transition={SPRING.toggle} className={cx("absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow", on ? "start-[18px]" : "start-[2px]")} />
      </span>
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-12 font-medium text-muted">{label}</div>
      {children}
    </div>
  );
}
