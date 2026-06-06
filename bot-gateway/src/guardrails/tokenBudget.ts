type SeenMap = Map<string, number[]>;

function prune(values: number[], now: number, windowMs: number): number[] {
  return values.filter((value) => now - value <= windowMs);
}

export class ExtractionBudgetStore {
  private readonly seen: SeenMap = new Map();

  allow(key: string, limit: number, windowMs: number, now: Date = new Date()): boolean {
    if (limit <= 0) return false;
    const current = prune(this.seen.get(key) ?? [], now.getTime(), windowMs);
    if (current.length >= limit) {
      this.seen.set(key, current);
      return false;
    }
    current.push(now.getTime());
    this.seen.set(key, current);
    return true;
  }
}
