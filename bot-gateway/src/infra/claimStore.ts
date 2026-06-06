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
  constructor(private readonly filePath: string) {}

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

  async put(record: ClaimRecord): Promise<void> {
    const all = await this.loadAll();
    all[record.code] = record;
    await this.saveAll(all);
  }

  async consume(code: string, userId: number): Promise<ClaimRecord | null> {
    const all = await this.loadAll();
    const found = all[code];
    if (!found || found.userId !== userId) return null;
    delete all[code];
    await this.saveAll(all);
    return found;
  }
}
