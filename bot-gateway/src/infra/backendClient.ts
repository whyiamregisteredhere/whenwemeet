import type { BotConfig } from '../config.js';
import type { BotDraft } from '../domain/types.js';

export type BotCreateResult = {
  slug: string;
  participantUrl: string;
  organizerUrl: string;
  timezone: string;
  dateSummary: string;
  timeSummary: string;
  durationSummary: string;
};

export type BotStatusResult = {
  title: string;
  participantCount: number;
  topSlots: Array<{ label: string; availableCount: number; ifNeededCount: number; cannotMakeCount: number }>;
  finalLabel: string;
  participantUrl?: string;
  isLocked: boolean;
};

export interface BackendClientLike {
  health(): Promise<{ ok: boolean; baseUrl: string }>;
  createEvent(draft: BotDraft): Promise<BotCreateResult>;
  status(slug: string): Promise<BotStatusResult>;
  registerChatContext(input: { slug: string; chatId: number; threadId?: string }): Promise<void>;
}

export class BackendClient implements BackendClientLike {
  constructor(private readonly config: BotConfig) {}

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.config.backendToken}`
    };
  }

  async health(): Promise<{ ok: boolean; baseUrl: string }> {
    try {
      const response = await fetch(`${this.config.backendBaseUrl}/healthz`);
      return { ok: response.ok, baseUrl: this.config.backendBaseUrl };
    } catch {
      return { ok: false, baseUrl: this.config.backendBaseUrl };
    }
  }

  async createEvent(draft: BotDraft): Promise<BotCreateResult> {
    const response = await fetch(`${this.config.backendBaseUrl}/internal/bot/v1/events/create`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ request_id: crypto.randomUUID(), platform: 'telegram', draft: {
        title: draft.title ?? '',
        custom_slug: draft.customSlug ?? '',
        access_passcode: draft.accessPasscode ?? '',
        expiration_days: draft.expirationDays ?? 0,
        event_type: draft.eventType ?? 'one_time',
        event_timezone: draft.timezone ?? 'UTC',
        slot_duration_minutes: draft.durationMinutes ?? 60,
        allow_if_needed: draft.allowIfNeeded,
        anonymous_mode: draft.anonymousMode ?? false,
        require_contact: draft.requireContact ?? false,
        contact_label: draft.contactLabel ?? '',
        require_comment: draft.requireComment ?? false,
        comment_label: draft.commentLabel ?? '',
        one_time_dates: draft.oneTimeDates ?? [],
        recurring_weekdays: draft.recurringWeekdays ?? [],
        any_time: draft.timeMode !== 'specific_slots',
        daily_start_time: draft.dailyStartTime ?? '',
        daily_end_time: draft.dailyEndTime ?? '',
        proposed_slots: (draft.proposedSlots ?? []).map((slot) => ({
          date: slot.date,
          weekday: slot.weekday,
          time: slot.time
        }))
      } })
    });
    if (!response.ok) {
      throw new Error(`backend_create_failed:${response.status}`);
    }
    const parsed = await response.json() as {
      links: { participant_url: string; organizer_url: string };
      event: { slug: string; event_timezone: string };
      summary: { date_summary: string; time_summary: string; duration_summary: string };
    };
    return {
      slug: parsed.event.slug,
      participantUrl: parsed.links.participant_url,
      organizerUrl: parsed.links.organizer_url,
      timezone: parsed.event.event_timezone,
      dateSummary: parsed.summary.date_summary,
      timeSummary: parsed.summary.time_summary,
      durationSummary: parsed.summary.duration_summary
    };
  }

  async status(slug: string): Promise<BotStatusResult> {
    const response = await fetch(`${this.config.backendBaseUrl}/internal/bot/v1/events/${slug}/status`, {
      headers: { authorization: `Bearer ${this.config.backendToken}` }
    });
    if (!response.ok) {
      throw new Error(`backend_status_failed:${response.status}`);
    }
    const parsed = await response.json() as {
      event: { title: string; is_locked: boolean };
      responses: { participant_count: number };
      top_slots: Array<{ label: string; available_count: number; if_needed_count: number; cannot_make_count: number }>;
      locked: { final_label: string };
      links?: { participant_url?: string };
    };
    return {
      title: parsed.event.title,
      participantCount: parsed.responses.participant_count,
      topSlots: parsed.top_slots.map((slot) => ({
        label: slot.label,
        availableCount: slot.available_count,
        ifNeededCount: slot.if_needed_count,
        cannotMakeCount: slot.cannot_make_count
      })),
      finalLabel: parsed.locked.final_label,
      participantUrl: parsed.links?.participant_url,
      isLocked: parsed.event.is_locked
    };
  }

  async registerChatContext(input: { slug: string; chatId: number; threadId?: string }): Promise<void> {
    const response = await fetch(`${this.config.backendBaseUrl}/internal/bot/v1/events/${input.slug}/register-chat-context`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        request_id: crypto.randomUUID(),
        platform: 'telegram',
        chat_id: String(input.chatId),
        thread_id: input.threadId ?? ''
      })
    });
    if (!response.ok) {
      throw new Error(`backend_chat_context_failed:${response.status}`);
    }
  }
}
