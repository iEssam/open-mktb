export type WorkspaceScope = { userId: string; workspaceId: string; isDefault: boolean; epoch: number };
let current: WorkspaceScope | null = null;
let epoch = 0;
const resets = new Set<() => void>();
export function onWorkspaceScopeChange(reset: () => void) { resets.add(reset); return () => { resets.delete(reset); }; }
export function bindWorkspaceScope(userId: string, workspaceId: string, isDefault = false) {
  if (current?.userId === userId && current.workspaceId === workspaceId) return current;
  for (const reset of resets) reset();
  return current = { userId, workspaceId, isDefault, epoch: ++epoch };
}
export function workspaceScope() {
  if (!current) throw new Error("No workspace selected");
  return current;
}
export function clearWorkspaceScope() { for (const reset of resets) reset(); current = null; epoch++; }
export function assertWorkspaceScope(scope: WorkspaceScope) {
  if (scope !== current) throw new Error("Workspace changed; previous operation cancelled");
}
export function scopeRecordSteps(steps: Record<string, unknown>[], workspaceId: string) {
  return steps.map(step => ({ ...step,
    ...(step.action === "insert" ? { row: { ...step.row as object, workspace_id: workspaceId } } : {}),
    ...(step.action === "replace_composite" ? {
      rows: (step.rows as object[]).map(row => ({ ...row, workspace_id: workspaceId })),
      expectedRows: (step.expectedRows as object[]).map(row => ({ ...row, workspace_id: workspaceId })),
    } : {}),
  }));
}
