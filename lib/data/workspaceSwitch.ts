export async function transitionWorkspace<T>(deps: {
  cancelPending(): void;
  snapshot(): T;
  save(snapshot: T): Promise<void>;
  select(): Promise<void>;
  detach(): void;
  navigate(): void;
}) {
  deps.cancelPending();
  await deps.save(deps.snapshot());
  deps.cancelPending();
  await deps.select();
  deps.detach();
  deps.navigate();
}
