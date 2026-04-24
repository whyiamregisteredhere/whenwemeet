// POST /api/events/:slug/participants — Join an event
import {
  handleOptions, jsonResponse, errorResponse, uuid, sha256,
  generateToken, setParticipantCookie, checkRateLimit, verifyTurnstile,
  verifyAccessPasscode, parseJSON, now, corsHeaders,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;

  // Rate limit: 90 joins/min per IP
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimit(env, `join:${ip}`, 90, 60000)))
    return errorResponse('Rate limit exceeded', 429, request);

  // Turnstile
  if (!(await verifyTurnstile(env, request)))
    return errorResponse('Bot verification failed', 403, request);

  // Load event
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (event.is_locked) return errorResponse('Event is locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  // Access passcode check
  if (event.access_passcode_hash) {
    if (!(await verifyAccessPasscode(env, slug, body.access_passcode)))
      return errorResponse('Invalid access passcode', 403, request);
  }

  // Validate
  const name = (body.name || '').trim();
  if (!name || name.length > 100) return errorResponse('Name is required (max 100 chars)', 400, request);

  const timezone = body.timezone || event.event_timezone;

  // Check participant limit
  const { results: existing } = await env.DB.prepare(
    'SELECT id FROM participants WHERE event_id = ?'
  ).bind(event.id).all();
  if (existing.length >= 100) return errorResponse('Maximum participants reached', 400, request);

  // Create participant
  const participantId = uuid();
  const editToken = generateToken();
  const editTokenHash = await sha256(editToken);

  await env.DB.prepare(`
    INSERT INTO participants (id, event_id, name, timezone, edit_token_hash, contact_value, organizer_note, notification_email, notify_on_finalize, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '', '', 0, ?)
  `).bind(
    participantId, event.id, name, timezone, editTokenHash,
    body.contact_value || '', now(),
  ).run();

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
