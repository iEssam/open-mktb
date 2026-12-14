"use client";

import { isComposingKey } from "@/lib/keyboard";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { MapPin, Plus } from "lucide-react";
import { cx, inputCls } from "@/components/ui";
import { useTextLimit } from "@/components/ui/useTextLimit";
import type { Place } from "@/lib/places/validation";

export function PlacePicker({ value, onChange, places, loading, error, onAdd }: {
  value: string; onChange: (name: string) => void; places: Place[]; loading: boolean; error: string;
  onAdd: (name: string) => Promise<Place | null>;
}) {
  const t = useTranslations("calendar");
  const [adding, setAdding] = useState(false);
  const limits = useTextLimit();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const open = adding || (!loading && places.length === 0);
  async function add() {
    if (!draft.trim() || busy) return;
    if (limits.reject("placeName", draft.replace(/\s+/g, " ").trim())) return;
    setBusy(true);
    const place = await onAdd(draft);
    setBusy(false);
    if (place) { onChange(place.name); setDraft(""); setAdding(false); }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {loading && <span role="status" className="px-1 py-1.5 text-13 text-faint">{t("placesLoading")}</span>}
        {places.map((p) => (
          <button key={p.id} type="button" onClick={() => onChange(p.name)}
            className={cx("flex items-center gap-1.5 rounded-10 px-3 py-1.5 text-13 transition", value === p.name ? "bg-text text-bg" : "bg-surface-2 text-muted hover:text-text")}>
            <MapPin size={13} strokeWidth={1.8} /> {p.name}
          </button>
        ))}
        {!open && !loading && (
          <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-10 border border-dashed border-line-strong px-3 py-1.5 text-13 text-muted transition hover:text-text">
            <Plus size={13} strokeWidth={1.8} /> {t("newPlace")}
          </button>
        )}
      </div>
      {open && (
        <div className="flex gap-2">
          <input autoFocus={adding} dir="auto" value={draft} {...limits.bind("placeName")} onChange={(e) => setDraft(e.target.value)} placeholder={t("placePlaceholder")}
            onKeyDown={(e) => {
              if (isComposingKey(e.nativeEvent)) return;
              if (e.key === "Enter") { e.preventDefault(); void add(); }
              if (e.key === "Escape" && places.length) setAdding(false);
            }}
            className={cx(inputCls, "flex-1")} aria-label={t("placeName")} />
          <button type="button" disabled={!draft.trim() || busy} onClick={() => void add()} className="rounded-10 bg-text px-3 text-13 font-medium text-bg disabled:opacity-40">
            {busy ? "…" : t("add")}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-12 text-red">{error}</p>}
    </div>
  );
}
