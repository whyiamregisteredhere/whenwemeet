export type ExtractedIntent = {
  rawText: string;
  eventType?: 'one_time' | 'recurring';
};

export interface IntentProvider {
  extractIntent(input: { text: string }): Promise<ExtractedIntent>;
}
