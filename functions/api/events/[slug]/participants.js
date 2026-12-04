// POST /api/events/:slug/participants — Join an event
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setParticipantCookie, checkRateLimits, verifyTurnstile,
  verifyAccessPasscode, parseJSON, optionalText, now, corsHeaders, getOrganizerToken, verifyOrganizerToken,
} from '../../_helpers.js';
import { isValidTimezone } from '../../_validate.js';
import { recordUsage } from '../../_usage.js';

const MAX_PARTICIPANTS = 100;
const JOIN_RATE_LIMIT_WINDOWS = [
  { maxRequests: 5, windowMs: 30_000 },
  { maxRequests: 20, windowMs: 10 * 60_000 },
  { maxRequests: 100, windowMs: 24 * 60 * 60_000 },
];

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;

  // Layered join limits: allow normal retries, slow scripted bursts.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimits(env, `join:${ip}`, JOIN_RATE_LIMIT_WINDOWS)))
    return errorResponse('Rate limit exceeded', 429, request);

  // Turnstile
  if (!(await verifyTurnstile(env, request, 'TURNSTILE_REQUIRE_ON_JOIN')))
    return errorResponse('Bot verification failed', 403, request);

  // Load event
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (event.is_locked) return errorResponse('Event is locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const organizerToken = getOrganizerToken(request, slug);
  const organizerBypass = organizerToken ? await verifyOrganizerToken(env, slug, organizerToken) : false;

  // Access passcode check
  if (!organizerBypass && event.access_passcode_hash) {
    if (!(await verifyAccessPasscode(env, slug, body.access_passcode)))
      return errorResponse('Invalid access passcode', 403, request);
  }

  // Validate
  // Anonymous events hide the name field from participants, so they join without one.
  if (body.name !== undefined && body.name !== null && typeof body.name !== 'string')
    return errorResponse('Name must be text', 400, request);
  const providedName = (typeof body.name === 'string' ? body.name : '').trim();
  const name = providedName || (event.anonymous_mode ? 'Anonymous' : '');
  if (!name || name.length > 100) return errorResponse('Name is required (max 100 chars)', 400, request);

  // Shown only to the organizer (see GET /api/events/:slug).
  const contact = optionalText(body, 'contact_value', 200, 'Contact', { truncate: true });
  if (contact.error) return errorResponse(contact.error, 400, request);
  const note = optionalText(body, 'organizer_note', 500, 'Note', { truncate: true });
  if (note.error) return errorResponse(note.error, 400, request);
  const contactValue = contact.value;
  const organizerNote = note.value;

  const timezone = body.timezone || event.event_timezone;
  if (!isValidTimezone(timezone)) return errorResponse('Unknown timezone', 400, request);

  // Create participant
  const participantId = uuid();
  const editToken = generateToken();
  const editTokenHash = await sha256(editToken);

  // The participant cap is checked inside the INSERT, so concurrent joins cannot overshoot it.
  const inserted = await env.DB.prepare(`
    INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, contact_value, organizer_note, notification_email, notify_on_finalize, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM participants WHERE event_id = ?) < ?
  `).bind(
    participantId, event.id, name, timezone, editTokenHash,
    contactValue, organizerNote, '', 0, now(),
    event.id, MAX_PARTICIPANTS,
  ).run();
  if (!inserted?.meta?.changes) return errorResponse('Maximum participants reached', 400, request);
  recordUsage(context, { counts: { participants_joined: 1 }, eventId: event.id, title: event.title });

  // Set cookie
  const headers = {
    ...corsHeaders(request),
    'Content-Type': 'application/json',
    'Set-Cookie': setParticipantCookie(slug, participantId, editToken),
  };

  return new Response(JSON.stringify({
    id: participantId,
    name,
    timezone,
    edit_token: editToken,
  }), { status: 201, headers });
}
