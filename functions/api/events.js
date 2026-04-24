// POST /api/events — Create a new event
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setOrganizerCookie, checkRateLimit, verifyTurnstile,
  parseJSON, now, expiresAt, corsHeaders,
} from './_helpers.js';
import { newSlug, generateSlots, generateAnyTimeSlots, isValidCustomSlug } from './_utils.js';

const MAX_PARTICIPANTS = 100;
const MAX_BG_IMAGE_BYTES = 450 * 1024;

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  // Rate limit: 6 creates/min per IP
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimit(env, `create:${ip}`, 6, 60000)))
    return errorResponse('Rate limit exceeded', 429, request);

  // Turnstile
  if (!(await verifyTurnstile(env, request)))
    return errorResponse('Bot verification failed', 403, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid or oversized request body', 400, request); }

  // Validate required fields
  const { title, event_timezone, start_date, end_date, daily_start_time, daily_end_time } = body;
  if (!title || !event_timezone || !start_date || !end_date || !daily_start_time || !daily_end_time)
    return errorResponse('Missing required fields', 400, request);

  if (title.length > 200) return errorResponse('Title too long', 400, request);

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

  // Expiration
  const expirationDays = Math.min(30, Math.max(1, body.expiration_days || 14));

  // Organizer token
  const organizerToken = generateToken();
  const organizerTokenHash = await sha256(organizerToken);

  const eventId = uuid();
  const createdAt = now();
  const eventExpiresAt = expiresAt(expirationDays);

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
    eventId, slug, title.trim(), bgImage,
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
  if (body.any_time) {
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

  return new Response(JSON.stringify({
    id: eventId,
    slug,
    organizer_token: organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${slug}`,
  }), { status: 201, headers });
}
