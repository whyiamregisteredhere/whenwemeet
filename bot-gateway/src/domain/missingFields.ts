export function missingRequiredFields(input: { timezone?: string; duration?: number }): string[] {
  const out: string[] = [];
  if (!input.timezone) out.push('timezone');
  if (!input.duration) out.push('duration');
  return out;
}
