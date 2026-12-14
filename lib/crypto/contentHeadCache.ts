import { CryptoError } from "./cryptoErrors";
import { advanceContentHead, contentHeadId, type ContentHead } from "./contentCheckpoint";

export interface HeadStorage {
  loadAll(owner: string): Promise<ContentHead[]>;
  advance(owner: string, heads: ContentHead[]): Promise<void>;
}

const same = (a: ContentHead, b: ContentHead) =>
  a.revision === b.revision && a.keyVersion === b.keyVersion && a.digest === b.digest && (a.parentTaskId ?? null) === (b.parentTaskId ?? null);

export class DeletedHeadError extends Error {}

export class ContentHeadCache {
  private heads = new Map<string, Map<string, ContentHead>>();
  private loading = new Map<string, Promise<Map<string, ContentHead>>>();
  private pending = new Map<string, Map<string, ContentHead>>();
  private early = new Map<string, ContentHead[]>();

  constructor(private readonly storage: HeadStorage) {}

  private load(owner: string): Promise<Map<string, ContentHead>> {
    const known = this.heads.get(owner);
    if (known) return Promise.resolve(known);
    let p = this.loading.get(owner);
    if (!p) {
      p = this.storage.loadAll(owner).then((all) => {
        const m = new Map<string, ContentHead>();
        for (const h of all) m.set(contentHeadId(h), h);
        this.heads.set(owner, m);
        this.noteAdvanced(owner, this.early.get(owner) ?? []);
        this.early.delete(owner);
        return m;
      }).finally(() => this.loading.delete(owner));
      this.loading.set(owner, p);
    }
    return p;
  }

  private current(owner: string, id: string, stored: Map<string, ContentHead>): ContentHead | null {
    return this.pending.get(owner)?.get(id) ?? stored.get(id) ?? null;
  }

  async accept(owner: string, head: ContentHead): Promise<void> {
    const stored = await this.load(owner);
    const id = contentHeadId(head);
    const previous = this.current(owner, id, stored);
    advanceContentHead(previous, head);
    if (previous && same(previous, head)) return;
    (this.pending.get(owner) ?? this.pending.set(owner, new Map()).get(owner)!).set(id, head);
  }

  async assertAbsent(owner: string, identity: Pick<ContentHead, "projectId" | "table" | "rowId" | "field">): Promise<void> {
    const stored = await this.load(owner);
    if (this.current(owner, contentHeadId(identity), stored)) throw new CryptoError("encryptedFieldRemoved", "Previously authenticated encrypted field was removed");
  }

  async assertNotDeleted(owner: string, projectId: string, table: string, rowId: string): Promise<void> {
    const stored = await this.load(owner);
    if (this.current(owner, contentHeadId({ projectId, table, rowId, field: "__deleted" }), stored)) throw new DeletedHeadError("Deleted encrypted content was replayed");
  }

  async flush(owner: string): Promise<void> {
    const queued = this.pending.get(owner);
    if (!queued?.size) return;
    this.pending.delete(owner);
    const heads = [...queued.values()];
    try {
      await this.storage.advance(owner, heads);
    } catch (error) {
      this.heads.delete(owner);
      throw error;
    }
    this.noteAdvanced(owner, heads);
  }

  noteAdvanced(owner: string, heads: readonly ContentHead[]): void {
    const stored = this.heads.get(owner);
    if (!stored) {
      if (this.loading.has(owner)) (this.early.get(owner) ?? this.early.set(owner, []).get(owner)!).push(...heads);
      return;
    }
    for (const h of heads) {
      const id = contentHeadId(h), prev = stored.get(id);
      if (!prev || h.revision > prev.revision || (h.revision === prev.revision && h.keyVersion >= prev.keyVersion)) stored.set(id, h);
    }
  }

  reset(): void {
    this.heads.clear();
    this.loading.clear();
    this.pending.clear();
    this.early.clear();
  }
}
