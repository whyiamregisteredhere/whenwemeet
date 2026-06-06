import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ConversationState } from '../domain/types.js';

export class BotStateStore {
  constructor(private readonly filePath: string, private readonly ttlMs: number) {}

  private async loadAll(): Promise<Record<string, ConversationState>> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, ConversationState>;
      return parsed ?? {};
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        return {};
      }
      throw error;
    }
  }

  private async saveAll(state: Record<string, ConversationState>): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(state, null, 2));
  }

  private prune(state: Record<string, ConversationState>, now: number): Record<string, ConversationState> {
    const next: Record<string, ConversationState> = {};
    for (const [key, value] of Object.entries(state)) {
      const updatedAt = Date.parse(value.updatedAt);
      if (Number.isFinite(updatedAt) && now - updatedAt <= this.ttlMs) {
        next[key] = value;
      }
    }
    return next;
  }

  async get(key: string, now: Date = new Date()): Promise<ConversationState | null> {
    const state = await this.loadAll();
    const pruned = this.prune(state, now.getTime());
    if (Object.keys(pruned).length !== Object.keys(state).length) {
      await this.saveAll(pruned);
    }
    return pruned[key] ?? null;
  }

  async put(entry: ConversationState): Promise<void> {
    const state = await this.loadAll();
    state[entry.key] = entry;
    await this.saveAll(state);
  }

  async delete(key: string): Promise<void> {
    const state = await this.loadAll();
    delete state[key];
    await this.saveAll(state);
  }

  async ping(): Promise<boolean> {
    const state = await this.loadAll();
    return typeof state === 'object';
  }
}
