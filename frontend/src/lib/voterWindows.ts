export type SlotVoter = { participant_id: string; name: string; anonymous: boolean };

export type VoterWindow = {
  startUTC: string;
  slotCount: number;
  voters: SlotVoter[];
};

// Back-to-back slots picked by exactly the same people collapse into one window,
// so a 14-day poll lists a handful of rows instead of hundreds of identical cards.
export function groupVoterWindows(
  slotStarts: string[],
  slotVotes: Record<string, SlotVoter[]>,
  slotDurationMinutes: number
): VoterWindow[] {
  const stepMs = Math.max(1, slotDurationMinutes) * 60_000;
  const windows: VoterWindow[] = [];
  let current: (VoterWindow & { key: string; endMs: number }) | null = null;
  for (const start of slotStarts) {
    const voters = slotVotes[start] || [];
    if (voters.length === 0) {
      current = null;
      continue;
    }
    const key = voters.map((v) => v.participant_id).sort().join('|');
    const startMs = Date.parse(start);
    if (current && current.key === key && current.endMs === startMs) {
      current.slotCount += 1;
      current.endMs = startMs + stepMs;
      continue;
    }
    current = { startUTC: start, slotCount: 1, voters, key, endMs: startMs + stepMs };
    windows.push(current);
  }
  return windows.map(({ startUTC, slotCount, voters }) => ({ startUTC, slotCount, voters }));
}
