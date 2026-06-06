import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ConversationState } from '../domain/types.js';

export class BotStateStore {
  constructor(private readonly filePath: string) {}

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

  async get(key: string): Promise<ConversationState | null> {
    const state = await this.loadAll();
    return state[key] ?? null;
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
