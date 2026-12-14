"use client";

import { ImageUp, Shuffle, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Avatar, Button, cx } from "@/components/ui";
import { AVATAR_PX, AVATAR_QUALITY, compressSquare, formatBytes, ImageError } from "@/lib/image";
import { uploadAvatar } from "@/lib/avatarStore";
import { avatarUrl } from "@/lib/domain/profiles";
import { DEMO_MODE } from "@/lib/mode";
import { type Avatar as AvatarT, type AvatarKind, type Member } from "@/lib/types";

const KINDS: AvatarKind[] = ["blob", "photo"];

export function AvatarPicker({ member, onChange }: { member: Member; onChange: (a: AvatarT) => void }) {
  const t = useTranslations("avatarPicker");
  const imageError = useTranslations("imageErrors");
  const locale = useLocale();
  const a = member.avatar.kind === "monogram" ? { ...member.avatar, kind: "blob" as const } : member.avatar;
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ kind: "compressed"; original: number; compressed: number } | { kind: "error"; code: ImageError["code"] } | null>(null);
  const [blobPage, setBlobPage] = useState(0);
  const set = (patch: Partial<AvatarT>) => onChange({ ...a, ...patch });
  const preview = (patch: Partial<AvatarT>) => ({ ...member, avatar: { ...a, ...patch } });

  const upload = async (file: File) => {
    setBusy(true);
    setInfo(null);
    try {
      const { dataUrl, bytes, blob } = await compressSquare(file, AVATAR_PX, AVATAR_QUALITY);
      if (DEMO_MODE) set({ kind: "photo", photo: dataUrl, photoKey: null });
      else {
        // Stored as a file in the private avatars bucket; the profile keeps only its key.
        const photoKey = await uploadAvatar(member.id, blob, a.photoKey).catch(() => { throw new ImageError("uploadFailed"); });
        set({ kind: "photo", photo: avatarUrl(member.id, photoKey), photoKey });
      }
      setInfo({ kind: "compressed", original: file.size, compressed: bytes });
    } catch (e) {
      setInfo({ kind: "error", code: e instanceof ImageError ? e.code : "compressionFailed" });
    } finally {
      setBusy(false);
    }
  };

  const seeds = Array.from({ length: 8 }, (_, i) => `${member.id}-${blobPage * 8 + i}`);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-0.5 rounded-12 bg-surface-2 p-0.5">
        {KINDS.map((kind) => (
          <button
            key={kind}
            onClick={() => (kind === "photo" && !a.photo ? fileRef.current?.click() : set({ kind }))}
            className={cx("rounded-10 py-1.5 text-13 font-medium transition", a.kind === kind ? "hairline bg-surface text-text shadow-card" : "text-muted")}
          >
            {t(kind === "blob" ? "creature" : "photo")}
          </button>
        ))}
      </div>

      {a.kind === "blob" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2.5">
            {seeds.map((seed) => (
              <button key={seed} onClick={() => set({ seed })} className={cx("rounded-full p-1 transition hover:scale-105", a.seed === seed ? "ring-2 ring-text" : "ring-1 ring-line-strong")}>
                <Avatar member={preview({ kind: "blob", seed })} size={44} />
              </button>
            ))}
          </div>
          <Button variant="ghost" className="!h-8 !px-2.5 !text-13" onClick={() => setBlobPage((p) => p + 1)}>
            <Shuffle size={14} strokeWidth={1.8} /> {t("more")}
          </Button>
        </div>
      )}

      {a.kind === "photo" && a.photo && (
        <div className="flex items-center gap-3">
          <Avatar member={member} size={56} />
          <Button variant="soft" className="!h-8 !text-13" onClick={() => fileRef.current?.click()} disabled={busy}>
            <ImageUp size={14} strokeWidth={1.8} /> {t("change")}
          </Button>
          <Button variant="ghost" className="!h-8 !text-13" onClick={() => set({ kind: "blob", photo: null, photoKey: null })}>
            <Trash2 size={14} strokeWidth={1.8} /> {t("remove")}
          </Button>
        </div>
      )}

      {busy && <div className="text-12 text-muted">{t("compressing")}</div>}
      {info && <div className="text-12 text-muted">{info.kind === "error" ? imageError(info.code) : t("compressed", { original: formatBytes(info.original, locale), compressed: formatBytes(info.compressed, locale) })}</div>}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
