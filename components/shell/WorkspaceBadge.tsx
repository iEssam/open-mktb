"use client";

import { Avatar as DiceBearAvatar, Style } from "@dicebear/core";
import planets from "@dicebear/styles/planets.json";
import { useMemo } from "react";

const planetStyle = new Style(planets);

export function WorkspaceBadge({ id, size = 24 }: { id: string; size?: number }) {
  const src = useMemo(() => new DiceBearAvatar(planetStyle, { seed: id }).toDataUri(), [id]);
  return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-legacy-7" />;
}
