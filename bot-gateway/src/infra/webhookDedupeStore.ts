import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

type DedupeFile = Record<string, string>;

export class WebhookDedupeStore {
  constructor(private readonly filePath: string, private readonly ttlMs: number) {}

  private async loadAll(): Promise<DedupeFile> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      return (JSON.parse(raw) as DedupeFile) ?? {};
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return {};
      throw error;
    }
  }

  private async saveAll(state: DedupeFile): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(state, null, 2));
  }

  private prune(state: DedupeFile, now: number): DedupeFile {
    const next: DedupeFile = {};
    for (const [key, value] of Object.entries(state)) {
      const seenAt = Date.parse(value);
      if (Number.isFinite(seenAt) && now-seenAt <= this.ttlMs) {
        next[key] = value;
      }
    }
    return next;
  }

  async seen(key: string, now: Date = new Date()): Promise<boolean> {
    const current = await this.loadAll();
    const pruned = this.prune(current, now.getTime());
    const exists = Boolean(pruned[key]);
    pruned[key] = now.toISOString();
    await this.saveAll(pruned);
    return exists;
  }
}
