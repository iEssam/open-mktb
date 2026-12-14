"use client";
import { INPUT_LIMITS } from "../inputLimits";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { DEMO_MODE } from "@/lib/mode";
import type { Place } from "./validation";
import { PlaceError, placeErrorKey, type PlaceErrorKey } from "./errors";

async function call(method: string, workspaceId?: string, body?: unknown) {
  const url = workspaceId ? `/api/places?workspace=${encodeURIComponent(workspaceId)}` : "/api/places";
  const response = await fetch(url, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new PlaceError(typeof data.error === "string" ? data.error : "place-error");
  return data;
}

export function usePlaces(workspaceId?: string) {
  const t = useTranslations("calendar");
  const [places, setPlaces] = useState<Place[]>(() => DEMO_MODE ? (t.raw("defaultPlaces") as string[]).map((name) => ({ id: name, name })) : []);
  const [loading, setLoading] = useState(!DEMO_MODE);
  const [canManage, setCanManage] = useState(DEMO_MODE);
  const [error, setError] = useState<PlaceErrorKey | null>(null);
  const load = useCallback(async () => {
    if (DEMO_MODE) return;
    try { const data = await call("GET", workspaceId); setPlaces(data.places); setCanManage(!!data.canManage); setError(null); }
    catch (e) { setError(placeErrorKey(e)); }
    finally { setLoading(false); }
  }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);

  async function act<T>(run: () => Promise<T>): Promise<T | null> {
    try { const result = await run(); setError(null); return result; }
    catch (e) { setError(placeErrorKey(e)); return null; }
  }
  const add = (name: string) => act(async () => {
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean || clean.length > INPUT_LIMITS.placeName) throw new PlaceError("invalid-name");
    if (places.some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new PlaceError("place-exists");
    const place: Place = DEMO_MODE ? { id: clean, name: clean } : (await call("POST", workspaceId, { name: clean })).place;
    setPlaces((all) => [...all, place]);
    return place;
  });
  const rename = (id: string, name: string) => act(async () => {
    const place: Place = DEMO_MODE ? { id, name: name.trim() } : (await call("PATCH", workspaceId, { id, name })).place;
    setPlaces((all) => all.map((p) => (p.id === id ? place : p)));
    return place;
  });
  const remove = (id: string) => act(async () => {
    if (!DEMO_MODE) await call("DELETE", workspaceId, { id });
    setPlaces((all) => all.filter((p) => p.id !== id));
    return true;
  });
  return { places, loading, canManage, error: error ? t(error) : "", add, rename, remove, reload: load };
}
