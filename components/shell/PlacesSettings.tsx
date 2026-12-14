"use client";
import { useState } from "react";
import { useUI } from "@/lib/ui";
import { useTranslations } from "next-intl";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, cx, IconButton, inputCls, Skeleton } from "@/components/ui";
import { useTextLimit } from "@/components/ui/useTextLimit";
import { usePlaces } from "@/lib/places/usePlaces";

export function PlacesSettings({ workspaceId }: { workspaceId?: string }) {
  const t = useTranslations("workspaces");
  const tc = useTranslations("confirm");
  const { places, loading, canManage, error, add, rename, remove } = usePlaces(workspaceId);
  const limits = useTextLimit();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  return (
    <section aria-label={t("placesLabel")} className="space-y-4">
      <p className="text-13 leading-6 text-muted">{t("placesDescription")}</p>
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (limits.reject("placeName", draft.replace(/\s+/g, " ").trim())) return; if (await add(draft)) setDraft(""); }}>
        <input dir="auto" aria-label={t("newPlace")} placeholder={t("newPlacePlaceholder")} {...limits.bind("placeName")} value={draft} onChange={(e) => setDraft(e.target.value)} className={cx(inputCls, "flex-1")} />
        <Button type="submit" variant="solid" disabled={!draft.trim()}><Plus size={15} strokeWidth={2} /> {t("add")}</Button>
      </form>
      {error && <p role="alert" className="text-13 text-red">{error}</p>}
      {loading && (
        <div role="status" aria-label={t("loading")} className="divide-y-[0.5px] divide-line">
          {[0, 1, 2].map((i) => <div key={i} className="flex min-h-12 items-center gap-3 py-1.5"><Skeleton className="size-4 rounded-full" /><Skeleton className="h-3.5 w-40" /></div>)}
        </div>
      )}
      {!loading && places.length === 0 && <p className="py-4 text-center text-14 text-muted">{t("noPlaces")}</p>}
      <ul className="divide-y-[0.5px] divide-line">
        {places.map((p) => (
          <li key={p.id} className="flex min-h-12 items-center gap-3 py-1.5">
            <MapPin size={15} strokeWidth={1.8} className="shrink-0 text-faint" />
            {editing?.id === p.id ? (
              <form className="flex flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); if (limits.reject("placeName", editing.name.replace(/\s+/g, " ").trim())) return; if (await rename(p.id, editing.name)) setEditing(null); }}>
                <input autoFocus dir="auto" aria-label={t("placeName", { name: p.name })} {...limits.bind("placeName")} value={editing.name} onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} className={cx(inputCls, "flex-1")} />
                <Button type="submit" variant="solid" disabled={!editing.name.trim() || editing.name.trim() === p.name}>{t("save")}</Button>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>{t("cancel")}</Button>
              </form>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate text-15">{p.name}</span>
                {canManage && <IconButton aria-label={t("editPlace", { name: p.name })} onClick={() => setEditing({ id: p.id, name: p.name })}><Pencil size={15} strokeWidth={1.75} /></IconButton>}
                {canManage && <IconButton aria-label={t("deletePlace", { name: p.name })} className="hover:!bg-red/10 hover:!text-red" onClick={() => useUI.getState().ask({ title: tc("deletePlaceTitle"), body: t("deletePlaceConfirm", { name: p.name }), confirmLabel: tc("delete"), danger: true, onConfirm: () => void remove(p.id) })}><Trash2 size={15} strokeWidth={1.75} /></IconButton>}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
