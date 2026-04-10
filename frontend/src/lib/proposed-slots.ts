const SLOT_KEY_SEP = '__';

export function toProposedSlotKey(dayKey: string, time: string): string {
  return `${dayKey}${SLOT_KEY_SEP}${time}`;
}

export function parseProposedSlotKey(key: string): { dayKey: string; time: string } | null {
  const parts = key.split(SLOT_KEY_SEP);
  if (parts.length !== 2) {
    return null;
  }
  return { dayKey: parts[0], time: parts[1] };
}
