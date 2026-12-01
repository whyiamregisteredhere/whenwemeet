// POST /api/groups/:group_slug/events — Create event in a group
import { retentionDeadline } from '../../_retention.js';
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setOrganizerCookie, parseJSON, now, corsHeaders,
} from '../../_helpers.js';
import { newSlug, generateSlots, generateAnyTimeSlots } from '../../_utils.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const groupSlug = params.group_slug;
  const group = await env.DB.prepare('SELECT id FROM groups WHERE slug = ?').bind(groupSlug).first();
  if (!group) return errorResponse('Group not found', 404, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const { title, event_timezone, start_date, end_date, daily_start_time, daily_end_time } = body;
  if (!title || !event_timezone || !start_date || !end_date || !daily_start_time || !daily_end_time)
    return errorResponse('Missing required fields', 400, request);

  const slotDuration = body.slot_duration_minutes || 30;
  const slug = newSlug();
  const eventId = uuid();
  const organizerToken = generateToken();
  const organizerTokenHash = await sha256(organizerToken);
  const createdAt = now();

  await env.DB.prepare(`
    INSERT INTO events (
      id, slug, title, background_image_data_url, event_type, event_timezone,
      slot_duration_minutes, allow_if_needed, anonymous_mode,
      require_contact, contact_label, require_comment, comment_label,
      any_time, one_time_dates, recurring_weekdays,
      access_passcode_hash, start_date, end_date, daily_start_time, daily_end_time,
      is_locked, organizer_token_hash, created_at, expires_at, last_accessed_at
    ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, '', ?, '', ?, '[]', '[]', '', ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).bind(
    eventId, slug, title.trim(),
    body.event_type || 'one_time', event_timezone, slotDuration,
    body.allow_if_needed ? 1 : 0, body.anonymous_mode ? 1 : 0,
    body.require_contact ? 1 : 0, body.require_comment ? 1 : 0,
    body.any_time ? 1 : 0,
    start_date, end_date, daily_start_time, daily_end_time,
    organizerTokenHash, createdAt, retentionDeadline({ event_type: body.event_type || 'one_time', end_date: end_date, created_at: createdAt, last_accessed_at: createdAt }), createdAt,
  ).run();

  // Generate slots
  const slots = generateSlots(start_date, end_date, daily_start_time, daily_end_time, event_timezone, slotDuration);
  if (slots.length > 0) {
    const batchSize = 50;
    for (let i = 0; i < slots.length; i += batchSize) {
      const batch = slots.slice(i, i + batchSize).map(s =>
        env.DB.prepare(`
          INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(uuid(), eventId, s.slot_start_utc, s.slot_end_utc, s.day_key, s.day_label, s.day_sort, s.time_key, s.time_label, s.time_sort)
      );
      await env.DB.batch(batch);
    }
  }

  // Link to group
  await env.DB.prepare(
    'INSERT INTO group_events (group_id, event_id, added_at) VALUES (?, ?, ?)'
  ).bind(group.id, eventId, createdAt).run();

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
