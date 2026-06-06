import type { BotConfig } from '../config.js';

export class BackendClient {
  constructor(private readonly config: BotConfig) {}

  async health(): Promise<{ ok: boolean; baseUrl: string }> {
    return { ok: true, baseUrl: this.config.backendBaseUrl };
  }
}
