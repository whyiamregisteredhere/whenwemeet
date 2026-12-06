// Chat platforms that show an event outside the web page: a Telegram group card and a
// Discord channel card.
//
// An event is the same everywhere: created by createEvent() (functions/api/events.js), opened
// at /e/:slug, voted and closed through the same API. A platform only adds a link table
// (telegram_events, discord_events) and a card it keeps current. Every handler that changes what a card shows
// calls eventChanged(), so a change made on the web reaches the chat and the other way round,
// and a new platform is one more line here.
import { refreshTelegramCard } from './_telegram.js';
import { refreshDiscordCard } from './_discord.js';

/**
 * Re-renders the event's cards on every platform it is linked to. Runs after the response.
 * `force` skips the per-event throttle (for changes the organizer makes); `announce` also
 * posts the final time, when it is new.
 */
export function eventChanged(context, eventId, { force = false, announce = false } = {}) {
  return Promise.all([
    refreshTelegramCard(context, eventId, { force, announce }),
    refreshDiscordCard(context, eventId, { force, announce }),
  ]);
}
