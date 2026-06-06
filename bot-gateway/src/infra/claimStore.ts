import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export type ClaimRecord = {
  code: string;
  userId: number;
  privateText: string;
  createdAt: string;
};

type ClaimFile = Record<string, ClaimRecord>;

export class ClaimStore {
  constructor(private readonly filePath: string, private readonly ttlMs: number) {}

  private async loadAll(): Promise<ClaimFile> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      return (JSON.parse(raw) as ClaimFile) ?? {};
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return {};
      throw error;
    }
  }

  private async saveAll(state: ClaimFile): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(state, null, 2));
  }

  private prune(state: ClaimFile, now: number): ClaimFile {
    const next: ClaimFile = {};
    for (const [key, value] of Object.entries(state)) {
      const createdAt = Date.parse(value.createdAt);
      if (Number.isFinite(createdAt) && now - createdAt <= this.ttlMs) {
        next[key] = value;
      }
    }
    return next;
  }

  async put(record: ClaimRecord): Promise<void> {
    const all = await this.loadAll();
    all[record.code] = record;
    await this.saveAll(all);
  }

  async consume(code: string, userId: number, now: Date = new Date()): Promise<ClaimRecord | null> {
    const all = await this.loadAll();
    const pruned = this.prune(all, now.getTime());
    const found = pruned[code];
    if (!found || found.userId !== userId) {
      if (Object.keys(pruned).length !== Object.keys(all).length) {
        await this.saveAll(pruned);
      }
      return null;
    }
    delete pruned[code];
    await this.saveAll(pruned);
    return found;
  }
}
