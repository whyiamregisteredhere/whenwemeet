export class WebhookDedupeStore {
  async seen(): Promise<boolean> {
    return false;
  }
}
