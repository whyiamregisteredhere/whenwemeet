export function createSummary(input: { title?: string }): string {
  return input.title?.trim() || 'Untitled event';
}
