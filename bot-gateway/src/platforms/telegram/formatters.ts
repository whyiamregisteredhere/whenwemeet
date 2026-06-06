export function helpText(): string {
  return 'I can create a scheduling poll here.\n\nTry something like:\n@whenwemeetbot create a vote for next week after 6pm';
}

export function missingSlugText(command: 'status' | 'top'): string {
  return `Send /${command} EVENT_SLUG\nExample: /${command} team-sync\nYou can also reply to a poll message and send /${command}.`;
}

export function missingTimezoneText(): string {
  return 'What timezone should I use for this poll?\nExample: America/Toronto';
}

export function missingDurationText(): string {
  return 'How long is each session?\nExample: 60 minutes';
}

export function missingDatesText(): string {
  return 'Which days should I include?\nExample: Jun 10 and Jun 12';
}

export function missingRecurringWeekdaysText(): string {
  return 'Which weekdays should repeat each week?\nExample: every Tuesday and Thursday';
}

export function missingTimeWindowText(): string {
  return 'What time window should I use?\nExample: 18:00-21:00 or evening';
}

export function missingSpecificTimesText(): string {
  return 'Which exact times should I include?\nExample: 2026-06-10 18:00 and 2026-06-11 19:00';
}

export function createdGroupText(input: { participantUrl: string; timezone: string; dateSummary: string; timeSummary: string; durationSummary: string }): string {
  return `Poll created.\nVote here: ${input.participantUrl}\n\nTimezone: ${input.timezone}\n${input.dateSummary}\n${input.timeSummary}\nDuration: ${input.durationSummary}`;
}

export function createdPrivateText(input: { organizerUrl: string; participantUrl: string; dateSummary: string; timeSummary: string; durationSummary: string }): string {
  return `Poll created.\n\nOrganizer link:\n${input.organizerUrl}\nParticipant link:\n${input.participantUrl}\n\n${input.dateSummary}\n${input.timeSummary}\nDuration: ${input.durationSummary}`;
}

export function organizerDmSentText(): string {
  return 'I sent the organizer link to you privately.';
}

export function dmFailedClaimText(claimCode: string, participantUrl: string): string {
  return `Poll created.\nVote here: ${participantUrl}\n\nI could not send you the organizer link privately.\nStart a private chat with me, then send /claim ${claimCode}`;
}

export function canceledText(): string {
  return 'Draft canceled.\nStart again anytime by tagging me with a scheduling request.';
}

export function unsupportedText(): string {
  return 'I can help create scheduling polls and show poll status.\nI cannot do that action here.';
}

export function oversizedText(): string {
  return 'That request is too large or too broad for the bot.\nPlease send a shorter scheduling request.';
}

export function clarificationCapText(): string {
  return 'I still do not have enough clear information to create the poll.\nPlease send the dates, timezone, and duration in one message.';
}

export function createFailureText(): string {
  return 'I could not create that poll right now.\nPlease try again in a moment.';
}

export function rateLimitedText(): string {
  return 'You are sending requests too quickly.\nPlease wait a moment and try again.';
}

export function createDisabledText(): string {
  return 'Poll creation is temporarily disabled for the bot.\nPlease create the poll on whenwemeet.io for now.';
}

export function groupUsageDisabledText(): string {
  return 'Group use is temporarily disabled for this bot.\nSend me a direct message instead.';
}

export function statusNoVotesText(participantUrl: string): string {
  return `No one has voted yet.\nShare this link with participants:\n${participantUrl}`;
}

export function statusOpenText(input: { title: string; participantCount: number; slots: string[] }): string {
  const rows = input.slots.map((slot, index) => `${index + 1}. ${slot}`).join('\n');
  return `Current status for ${input.title}\n\nResponses: ${input.participantCount}\nTop times:\n${rows}`;
}

export function topSlotsText(input: { title: string; participantCount: number; slots: string[]; participantUrl?: string }): string {
  const rows = input.slots.length > 0
    ? input.slots.map((slot, index) => `${index + 1}. ${slot}`).join('\n')
    : 'No ranked times yet.';
  const share = input.participantUrl ? `\n\nVote link: ${input.participantUrl}` : '';
  return `Top times for ${input.title}\n\nResponses: ${input.participantCount}\n${rows}${share}`;
}

export function statusErrorText(): string {
  return 'I could not load that poll right now.\nCheck the slug and try again.';
}

export function statusLockedText(input: { title: string; finalLabel: string }): string {
  return `${input.title} is finalized.\nFinal time: ${input.finalLabel}`;
}

export function dmDeliveryDeferredText(): string {
  return 'I could not send the organizer link privately yet. Start a private chat with me and try again.';
}

export function claimSuccessText(privateText: string): string {
  return privateText;
}

export function claimInvalidText(): string {
  return 'That claim code is invalid or expired.\nIf you still need the organizer link, create the poll again or ask the bot to resend it.';
}
