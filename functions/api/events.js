// POST /api/events — Create a new event
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setOrganizerCookie, checkRateLimits, verifyTurnstile,
  parseJSON, now, corsHeaders,
} from './_helpers.js';
import { retentionDeadline, schedulePurge } from './_retention.js';
import { recordUsage } from './_usage.js';
import { validateCreateEvent, checkGeneratedSlots } from './_validate.js';
import { newSlug, generateSlots, generateAnyTimeSlots, proposedSlotsToDbSlots, isValidCustomSlug } from './_utils.js';
import { claimDiscordSetup, linkDiscordEvent } from './_discordLink.js';

const MAX_PARTICIPANTS = 100;
const MAX_BG_IMAGE_BYTES = 450 * 1024;
// Shared with POST /api/events/:slug/duplicate: a copy is a new event.
export const CREATE_RATE_LIMIT_WINDOWS = [
  { maxRequests: 2, windowMs: 30_000 },
  { maxRequests: 6, windowMs: 10 * 60_000 },
  { maxRequests: 12, windowMs: 60 * 60_000 },
  { maxRequests: 20, windowMs: 24 * 60 * 60_000 },
];

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  // Layered create limits: short burst, sustained burst, day cap.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimits(env, `create:${ip}`, CREATE_RATE_LIMIT_WINDOWS)))
    return errorResponse('Rate limit exceeded', 429, request);

  // Turnstile
  if (!(await verifyTurnstile(env, request, 'TURNSTILE_REQUIRE_ON_CREATE')))
    return errorResponse('Bot verification failed', 403, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid or oversized request body', 400, request); }

  // Opened from a Discord "Set up" link: claim that channel card first, so a double tap on
  // Create cannot make two events for one card.
  const discord = await claimDiscordSetup(env, body.discord_setup);
  if (discord.error) return errorResponse(discord.error, discord.status, request);

  let created;
  try {
    created = await createEvent(env, body);
  } catch (err) {
    await discord.restore();
    throw err;
  }
  if (created.error) {
    await discord.restore();
    return errorResponse(created.error, created.status, request);
  }
  if (discord.setup) await linkDiscordEvent(context, discord.setup, created.eventId);
  const { eventId, slug, organizerToken, title: normalizedTitle, eventType, event_timezone, createdAt } = created;

  // Response
  const headers = {
    ...corsHeaders(request),
    'Content-Type': 'application/json',
    'Set-Cookie': setOrganizerCookie(slug, organizerToken),
  };

  // Opportunistic retention cleanup; runs after the response is sent.
  schedulePurge(context);
  recordUsage(context, { counts: { events_created: 1 }, eventId, title: normalizedTitle });

  return new Response(JSON.stringify({
    id: eventId,
    slug,
    organizer_token: organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${slug}`,
    ...(discord.setup ? { posted_to_discord: true } : {}),
    event: {
      id: eventId,
      slug,
      title: normalizedTitle,
      event_type: eventType,
      event_timezone,
      created_at: createdAt,
    },
  }), { status: 201, headers });

}

/**
 * Validates the body and stores the event with its slots. Shared by the web API and the
 * Telegram bot; callers handle rate limits, bot checks and the response. Returns
 * { error, status } or the created event.
 */
export async function createEvent(env, body) {
  const checked = validateCreateEvent(body);
  if (checked.error) return { error: checked.error, status: 400 };
  const {
    eventType, timezone: event_timezone, title: normalizedTitle, slotDuration, bgImage, anyTime, hasProposed,
    oneTimeDates: cleanDates, weekdays, startDate: start_date, endDate: end_date,
    dailyStart: daily_start_time, dailyEnd: daily_end_time, contactLabel, commentLabel,
  } = checked.value;

  // Generate slots before writing anything, so a poll with no usable slots is never stored.
  let generated;
  try {
    if (hasProposed && !anyTime) {
      generated = proposedSlotsToDbSlots(body.proposed_slots, event_timezone, slotDuration, eventType);
    } else if (anyTime) {
      generated = generateAnyTimeSlots(
        eventType === 'one_time' ? cleanDates : [], eventType === 'recurring' ? weekdays : [],
        daily_start_time, daily_end_time, event_timezone, slotDuration,
      );
    } else {
      generated = generateSlots(start_date, end_date, daily_start_time, daily_end_time, event_timezone, slotDuration);
    }
  } catch {
    return { error: 'Invalid time slots', status: 400 };
  }
  const slotCheck = checkGeneratedSlots(generated);
  if (slotCheck.error) return { error: slotCheck.error, status: 400 };
  // A one-time poll keeps only times that have not ended yet: nobody can meet in the past,
  // and a late-evening create must not offer that morning's hours.
  const nowMs = Date.now();
  const slots = eventType === 'one_time'
    ? slotCheck.value.filter((s) => Date.parse(s.slot_end_utc) > nowMs)
    : slotCheck.value;
  if (slots.length === 0) return { error: 'All chosen times are in the past', status: 400 };

  // Custom slug
  const customSlug = !!body.custom_slug;
  let slug;
  if (customSlug) {
    if (typeof body.custom_slug !== 'string' || !isValidCustomSlug(body.custom_slug))
      return { error: 'Invalid custom slug format', status: 400 };
    const existing = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(body.custom_slug).first();
    if (existing) return { error: 'Slug already taken', status: 409 };
    slug = body.custom_slug;
  } else {
    slug = newSlug();
  }

  if (bgImage.length > MAX_BG_IMAGE_BYTES)
    return { error: 'Background image too large', status: 400 };

  // Access passcode
  let passcodeHash = '';
  if (body.access_passcode) {
    if (typeof body.access_passcode !== 'string' || body.access_passcode.length < 8 || body.access_passcode.length > 128)
      return { error: 'Passcode must be 8-128 characters', status: 400 };
    passcodeHash = await sha256(body.access_passcode);
  }


  // Organizer token
  const organizerToken = generateToken();
  const organizerTokenHash = await sha256(organizerToken);

  const eventId = uuid();
  const createdAt = now();
  // Deletion date follows the retention policy (functions/api/_retention.js); the
  // per-event expiration_days choice is no longer offered or honoured.
  const eventExpiresAt = retentionDeadline({
    event_type: eventType, end_date, created_at: createdAt, last_accessed_at: createdAt,
  });

  // Arrays → JSON strings for D1
  const oneTimeDates = JSON.stringify(eventType === 'one_time' ? cleanDates : []);
  const recurringWeekdays = JSON.stringify(eventType === 'recurring' ? weekdays : []);

  // Event and slots go in one batch (one transaction), so a failure never leaves an event
  // without slots. The slug's UNIQUE constraint settles races between concurrent creates.
  const buildStatements = (eventSlug) => [
    env.DB.prepare(`
      INSERT INTO events (
        id, slug, title, background_image_data_url, event_type, event_timezone,
        slot_duration_minutes, allow_if_needed, anonymous_mode,
        require_contact, contact_label, require_comment, comment_label,
        any_time, one_time_dates, recurring_weekdays,
        access_passcode_hash, start_date, end_date, daily_start_time, daily_end_time,
        is_locked, organizer_token_hash, created_at, expires_at, last_accessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).bind(
      eventId, eventSlug, normalizedTitle, bgImage,
      eventType, event_timezone,
      slotDuration,
      body.allow_if_needed ? 1 : 0,
      body.anonymous_mode ? 1 : 0,
      body.require_contact ? 1 : 0,
      contactLabel,
      body.require_comment ? 1 : 0,
      commentLabel,
      anyTime ? 1 : 0,
      oneTimeDates, recurringWeekdays,
      passcodeHash, start_date, end_date, daily_start_time, daily_end_time,
      organizerTokenHash, createdAt, eventExpiresAt, createdAt,
    ),
    ...slots.map(s =>
      env.DB.prepare(`
        INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(uuid(), eventId, s.slot_start_utc, s.slot_end_utc, s.day_key, s.day_label, s.day_sort, s.time_key, s.time_label, s.time_sort)
    ),
  ];

  for (let attempt = 0; ; attempt++) {
    try {
      await env.DB.batch(buildStatements(slug));
      break;
    } catch (err) {
      if (!isSlugTaken(err)) throw err;
      if (customSlug) return { error: 'Slug already taken', status: 409 };
      if (attempt >= 2) return { error: 'Could not reserve a link, please try again', status: 503 };
      slug = newSlug();
    }
  }

  return { eventId, slug, organizerToken, title: normalizedTitle, eventType, event_timezone, createdAt };
}

function isSlugTaken(err) {
  return /UNIQUE constraint failed: events\.slug/i.test(String(err?.message || err));
}
