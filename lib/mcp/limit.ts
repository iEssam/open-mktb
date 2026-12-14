export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number, private now: () => number = Date.now) {}
  take(key: string): boolean {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (recent.length >= this.max) { this.hits.set(key, recent); return false; }
    recent.push(t);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((x) => t - x < this.windowMs)) this.hits.delete(k);
    return true;
  }
}

export class DbRateLimiter {
  constructor(private max: number, private prefix: "r" | "w", private counter?: (key: string, max: number, seconds: number) => Promise<boolean>) {}
  async take(userId: string): Promise<boolean> {
    const take = this.counter ?? (await import("./oauth/store")).store.take;
    return take(`${this.prefix}:${userId}`, this.max, 60);
  }
}
