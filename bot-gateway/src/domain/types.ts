export type EventType = 'one_time' | 'recurring';
export type TimeMode = 'any_time' | 'specific_slots';

export type BotProposedSlot = {
  date?: string;
  weekday?: number;
  time: string;
};

export type BotDraft = {
  title?: string;
  eventType?: EventType;
  timezone?: string;
  durationMinutes?: number;
  anonymousMode?: boolean;
  requireContact?: boolean;
  contactLabel?: string;
  requireComment?: boolean;
  commentLabel?: string;
  accessPasscode?: string;
  customSlug?: string;
  expirationDays?: number;
  oneTimeDates?: string[];
  recurringWeekdays?: number[];
  timeMode?: TimeMode;
  proposedSlots?: BotProposedSlot[];
  dailyStartTime?: string;
  dailyEndTime?: string;
  allowIfNeeded: boolean;
};

export type ConversationState = {
  key: string;
  chatId: number;
  threadId?: string;
  userId: number;
  chatType: 'private' | 'group' | 'supergroup' | 'channel' | 'unknown';
  draft: Partial<BotDraft>;
  clarificationCount: number;
  updatedAt: string;
};

export type MissingField = 'timezone' | 'duration' | 'dates' | 'recurring_weekdays' | 'time_mode' | 'time_window';

export type BotAction =
  | { type: 'reply'; text: string }
  | { type: 'create'; draft: BotDraft }
  | { type: 'status'; slug: string; mode: 'status' | 'top' }
  | { type: 'cancel' }
  | { type: 'create_blocked' }
  | { type: 'noop'; text: string };
