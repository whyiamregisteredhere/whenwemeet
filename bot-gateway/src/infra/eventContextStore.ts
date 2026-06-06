import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export type EventContextRecord = {
  slug: string;
  chatId: number;
  threadId?: string;
  createdByUserId: number;
  participantUrl: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
};

type EventContextFile = {
  bySlug: Record<string, EventContextRecord>;
  latestSlugByChat: Record<string, string>;
};

export class EventContextStore {
  constructor(private readonly filePath: string, private readonly ttlMs: number) {}

  private emptyState(): EventContextFile {
    return { bySlug: {}, latestSlugByChat: {} };
  }

  private async loadAll(): Promise<EventContextFile> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<EventContextFile>;
      return {
        bySlug: parsed.bySlug ?? {},
        latestSlugByChat: parsed.latestSlugByChat ?? {}
      };
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') return this.emptyState();
      throw error;
    }
  }

  private async saveAll(state: EventContextFile): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(state, null, 2));
  }

  private prune(state: EventContextFile, now: number): EventContextFile {
    const next = this.emptyState();
    for (const [slug, record] of Object.entries(state.bySlug)) {
      const updatedAt = Date.parse(record.updatedAt || record.createdAt);
      if (Number.isFinite(updatedAt) && now-updatedAt <= this.ttlMs) {
        next.bySlug[slug] = record;
      }
    }
    for (const [chatId, slug] of Object.entries(state.latestSlugByChat)) {
      if (next.bySlug[slug]) {
        next.latestSlugByChat[chatId] = slug;
      }
    }
    return next;
  }

  async put(record: EventContextRecord, now: Date = new Date()): Promise<void> {
    const all = this.prune(await this.loadAll(), now.getTime());
    all.bySlug[record.slug] = {
      ...record,
      updatedAt: now.toISOString()
    };
    all.latestSlugByChat[String(record.chatId)] = record.slug;
    await this.saveAll(all);
  }

  async getLatestForChat(chatId: number, now: Date = new Date()): Promise<EventContextRecord | null> {
    const all = this.prune(await this.loadAll(), now.getTime());
    const slug = all.latestSlugByChat[String(chatId)];
    const record = slug ? (all.bySlug[slug] ?? null) : null;
    await this.saveAll(all);
    return record;
  }
}
