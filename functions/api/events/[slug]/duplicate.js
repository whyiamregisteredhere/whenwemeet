// POST /api/events/:slug/duplicate — Clone event (organizer only)
import { retentionDeadline } from '../../_retention.js';
import { recordUsage } from '../../_usage.js';
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, getOrganizerToken, verifyOrganizerToken,
  setOrganizerCookie, now, corsHeaders, checkRateLimits,
} from '../../_helpers.js';
import { newSlug } from '../../_utils.js';
import { CREATE_RATE_LIMIT_WINDOWS } from '../../events.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  // A copy is a new event: it counts against the same per-IP create limits.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimits(env, `create:${ip}`, CREATE_RATE_LIMIT_WINDOWS)))
    return errorResponse('Rate limit exceeded', 429, request);

  const slug = params.slug;
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  const newEventSlug = newSlug();
  const newEventId = uuid();
  const organizerToken = generateToken();
  const organizerTokenHash = await sha256(organizerToken);
  const createdAt = now();
  const title = event.title + ' (copy)';

  await env.DB.prepare(`
    INSERT INTO events (
      id, slug, title, background_image_data_url, event_type, event_timezone,
      slot_duration_minutes, allow_if_needed, anonymous_mode,
      require_contact, contact_label, require_comment, comment_label,
      any_time, one_time_dates, recurring_weekdays,
      access_passcode_hash, start_date, end_date, daily_start_time, daily_end_time,
      is_locked, organizer_token_hash, created_at, expires_at, last_accessed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).bind(
    newEventId, newEventSlug, title, event.background_image_data_url,
    event.event_type, event.event_timezone, event.slot_duration_minutes,
    event.allow_if_needed, event.anonymous_mode,
    event.require_contact, event.contact_label, event.require_comment, event.comment_label,
    event.any_time, event.one_time_dates, event.recurring_weekdays,
    event.access_passcode_hash, event.start_date, event.end_date,
    event.daily_start_time, event.daily_end_time,
    organizerTokenHash, createdAt, retentionDeadline({ event_type: event.event_type, end_date: event.end_date, created_at: createdAt, last_accessed_at: createdAt }), createdAt,
  ).run();

  // Copy slots
  const { results: slots } = await env.DB.prepare(
    'SELECT * FROM event_slots WHERE event_id = ?'
  ).bind(event.id).all();

  if (slots.length > 0) {
    const batchSize = 50;
    for (let i = 0; i < slots.length; i += batchSize) {
      const batch = slots.slice(i, i + batchSize).map(s =>
        env.DB.prepare(`
          INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(uuid(), newEventId, s.slot_start_utc, s.slot_end_utc, s.day_key, s.day_label, s.day_sort, s.time_key, s.time_label, s.time_sort)
      );
      await env.DB.batch(batch);
    }
  }

  recordUsage(context, { counts: { events_created: 1, events_duplicated: 1 }, eventId: newEventId, title });

  const headers = {
    ...corsHeaders(request),
    'Content-Type': 'application/json',
    'Set-Cookie': setOrganizerCookie(newEventSlug, organizerToken),
  };

  return new Response(JSON.stringify({
    id: newEventId,
    slug: newEventSlug,
    organizer_token: organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${newEventSlug}`,
    source_slug: slug,
    // Same shape as POST /api/events (DuplicateEventResponse in frontend/src/types/api.ts).
    event: {
      id: newEventId,
      slug: newEventSlug,
      title,
      event_type: event.event_type,
      event_timezone: event.event_timezone,
      created_at: createdAt,
    },
  }), { status: 201, headers });
}
