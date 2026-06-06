export function isSchedulingIntent(text: string): boolean {
  const value = text.toLowerCase();
  return value.includes('vote') || value.includes('poll') || value.includes('schedule');
}
