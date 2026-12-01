// POST /api/events — Create a new event
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setOrganizerCookie, checkRateLimits, verifyTurnstile,
  parseJSON, now, corsHeaders,
} from './_helpers.js';
import { retentionDeadline, schedulePurge } from './_retention.js';
import { newSlug, generateSlots, generateAnyTimeSlots, proposedSlotsToDbSlots, isValidCustomSlug } from './_utils.js';

const MAX_PARTICIPANTS = 100;
const MAX_BG_IMAGE_BYTES = 450 * 1024;
const CREATE_RATE_LIMIT_WINDOWS = [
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

  // Title is optional in the product UI. Only timezone is required here.
  const { event_timezone } = body;
  if (!event_timezone)
    return errorResponse('Missing required fields', 400, request);
  const normalizedTitle = typeof body.title === 'string' && body.title.trim()
    ? body.title.trim()
    : 'Untitled event';

  // Determine mode: proposed_slots (user picked specific cells) or any_time (full grid)
  const hasProposedSlots = Array.isArray(body.proposed_slots) && body.proposed_slots.length > 0;
  const anyTime = !!body.any_time;

  // Derive start_date, end_date, daily_start_time, daily_end_time
  let start_date, end_date, daily_start_time, daily_end_time;

  if (hasProposedSlots && !anyTime) {
    // Derive from proposed slots
    const dates = body.proposed_slots.filter(s => s.date).map(s => s.date).sort();
    const times = body.proposed_slots.map(s => s.time).sort();
    start_date = dates[0] || '2000-01-01';
    end_date = dates[dates.length - 1] || start_date;
    daily_start_time = times[0] || '00:00';
    // End time = last slot start + duration
    const lastTime = times[times.length - 1] || '23:30';
    const [lh, lm] = lastTime.split(':').map(Number);
    const endMin = lh * 60 + lm + (body.slot_duration_minutes || 30);
    daily_end_time = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
  } else if (anyTime) {
    // any_time mode: frontend sends daily_start_time/daily_end_time
    daily_start_time = body.daily_start_time;
    daily_end_time = body.daily_end_time;
    if (!daily_start_time || !daily_end_time)
      return errorResponse('Missing daily time range for any-time mode', 400, request);
    // Derive dates from one_time_dates or recurring range
    const otd = body.one_time_dates || [];
    if (otd.length > 0) {
      const sorted = [...otd].sort();
      start_date = sorted[0];
      end_date = sorted[sorted.length - 1];
    } else {
      const today = new Date().toISOString().slice(0, 10);
      start_date = today;
      const fourWeeks = new Date();
      fourWeeks.setDate(fourWeeks.getDate() + 27);
      end_date = fourWeeks.toISOString().slice(0, 10);
    }
  } else {
    // Legacy: explicit start_date/end_date (backward compat)
    start_date = body.start_date;
    end_date = body.end_date;
    daily_start_time = body.daily_start_time;
    daily_end_time = body.daily_end_time;
    if (!start_date || !end_date || !daily_start_time || !daily_end_time)
      return errorResponse('Missing required fields', 400, request);
  }

  if (normalizedTitle.length > 200) return errorResponse('Title too long', 400, request);

  // Slot duration
  const slotDuration = body.slot_duration_minutes || 30;
  if (slotDuration < 15 || slotDuration > 1440 || slotDuration % 15 !== 0)
    return errorResponse('Invalid slot duration', 400, request);

  // Custom slug
  let slug;
  if (body.custom_slug) {
    if (!isValidCustomSlug(body.custom_slug))
      return errorResponse('Invalid custom slug format', 400, request);
    const existing = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(body.custom_slug).first();
    if (existing) return errorResponse('Slug already taken', 409, request);
    slug = body.custom_slug;
  } else {
    slug = newSlug();
  }

  // Background image validation
  const bgImage = body.background_image_data_url || '';
  if (bgImage.length > MAX_BG_IMAGE_BYTES)
    return errorResponse('Background image too large', 400, request);

  // Access passcode
  let passcodeHash = '';
  if (body.access_passcode) {
    if (body.access_passcode.length < 8 || body.access_passcode.length > 128)
      return errorResponse('Passcode must be 8-128 characters', 400, request);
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
    event_type: body.event_type || 'one_time', end_date, created_at: createdAt, last_accessed_at: createdAt,
  });

  // Arrays → JSON strings for D1
  const oneTimeDates = JSON.stringify(body.one_time_dates || []);
  const recurringWeekdays = JSON.stringify(body.recurring_weekdays || []);

  // Insert event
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
    eventId, slug, normalizedTitle, bgImage,
    body.event_type || 'one_time', event_timezone,
    slotDuration,
    body.allow_if_needed ? 1 : 0,
    body.anonymous_mode ? 1 : 0,
    body.require_contact ? 1 : 0,
    body.contact_label || '',
    body.require_comment ? 1 : 0,
    body.comment_label || '',
    body.any_time ? 1 : 0,
    oneTimeDates, recurringWeekdays,
    passcodeHash, start_date, end_date, daily_start_time, daily_end_time,
    organizerTokenHash, createdAt, eventExpiresAt, createdAt,
  ).run();

  // Generate and insert slots
  let slots;
  if (hasProposedSlots && !anyTime) {
    // Convert frontend proposed_slots to DB slot format
    slots = proposedSlotsToDbSlots(body.proposed_slots, event_timezone, slotDuration, body.event_type || 'one_time');
  } else if (anyTime) {
    slots = generateAnyTimeSlots(
      body.one_time_dates || [], body.recurring_weekdays || [],
      daily_start_time, daily_end_time, event_timezone, slotDuration,
    );
  } else {
    slots = generateSlots(start_date, end_date, daily_start_time, daily_end_time, event_timezone, slotDuration);
  }

  if (slots.length > 0) {
    const statements = slots.map(s =>
      env.DB.prepare(`
        INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(uuid(), eventId, s.slot_start_utc, s.slot_end_utc, s.day_key, s.day_label, s.day_sort, s.time_key, s.time_label, s.time_sort)
    );
    await env.DB.batch(statements);
  }

  // Response
  const headers = {
    ...corsHeaders(request),
    'Content-Type': 'application/json',
    'Set-Cookie': setOrganizerCookie(slug, organizerToken),
  };

  // Opportunistic retention cleanup; runs after the response is sent.
  schedulePurge(context);

  return new Response(JSON.stringify({
    id: eventId,
    slug,
    organizer_token: organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${slug}`,
    event: {
      id: eventId,
      slug,
      title: normalizedTitle,
      event_type: body.event_type || 'one_time',
      event_timezone,
      created_at: createdAt,
    },
  }), { status: 201, headers });

}
