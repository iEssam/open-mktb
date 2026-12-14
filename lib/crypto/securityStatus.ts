export type DeviceState = "loading" | "unsupported" | "none" | "needs-device" | "pending" | "needs-setup-code" | "revoked" | "ready";
export type ProjectLock = "verify" | "mismatch" | "rotation" | "no-key" | "key-rejected";

export interface LockedProject { id: string; lock: ProjectLock; supervisor: boolean; detail?: string }
export interface StatusInput {
  device: DeviceState;
  requests: { id: string; label: string }[];
  identityChanges: { id: string; name: string }[];
  locked: LockedProject[];
  legacyUpgrade: boolean;
}
export type AttentionKind = "device-request" | "identity-changed" | "legacy-upgrade" | "projects-verify" | "projects-mismatch" | "rotation-yours" | "rotation-waiting" | "key-rejected" | "key-missing";
export interface Attention {
  kind: AttentionKind;
  tone: "danger" | "warning" | "info";
  ids: string[];
  label?: string;
  name?: string;
  detail?: string;
}
export interface SecurityStatus {
  device: DeviceState;
  tone: "ok" | "attention" | "progress" | "blocked" | "neutral";
  step?: { at: number; of: number };
  items: Attention[];
}

export function attentionItems(input: StatusInput): Attention[] {
  const items: Attention[] = [];
  for (const r of input.requests) items.push({ kind: "device-request", tone: "warning", ids: [r.id], label: r.label });
  if (input.identityChanges.length) items.push({ kind: "identity-changed", tone: "warning", ids: input.identityChanges.map(p => p.id), name: input.identityChanges[0].name });
  if (input.legacyUpgrade) items.push({ kind: "legacy-upgrade", tone: "warning", ids: [] });
  const add = (lock: ProjectLock, kind: AttentionKind, tone: Attention["tone"], supervisor?: boolean) => {
    const projects = input.locked.filter(p => p.lock === lock && (supervisor === undefined || p.supervisor === supervisor));
    if (projects.length) items.push({ kind, tone, ids: projects.map(p => p.id), ...(kind === "key-rejected" ? { detail: projects.find(p => p.detail)?.detail } : {}) });
  };
  add("verify", "projects-verify", "info");
  add("mismatch", "projects-mismatch", "danger");
  add("rotation", "rotation-yours", "warning", true);
  add("rotation", "rotation-waiting", "info", false);
  add("key-rejected", "key-rejected", "danger");
  add("no-key", "key-missing", "info");
  return items;
}

export function securityStatus(input: StatusInput): SecurityStatus {
  switch (input.device) {
    case "loading": case "none": return { device: input.device, tone: "neutral", items: [] };
    case "unsupported": case "revoked": return { device: input.device, tone: "blocked", items: [] };
    case "needs-device": return { device: input.device, tone: "progress", items: [] };
    case "pending": return { device: input.device, tone: "progress", step: { at: 1, of: 2 }, items: [] };
    case "needs-setup-code": return { device: input.device, tone: "progress", step: { at: 2, of: 2 }, items: [] };
    case "ready": {
      const items = attentionItems(input);
      return { device: input.device, tone: items.length ? "attention" : "ok", items };
    }
  }
}

export function lockFromReason(kind: "device" | "project-code" | "rotation" | "grant-rejected" | "no-key" | "loading"): ProjectLock | null {
  switch (kind) {
    case "project-code": return "verify";
    case "rotation": return "rotation";
    case "grant-rejected": return "key-rejected";
    case "no-key": return "no-key";
    default: return null;
  }
}
