export function statusSummary(input: { participantCount: number }): string {
  return `Responses: ${input.participantCount}`;
}
