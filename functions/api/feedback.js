// POST /api/feedback — Submit feedback
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  checkRateLimit, verifyTurnstile, parseJSON, hashIP, now,
} from './_helpers.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimit(env, `feedback:${ip}`, 6, 60000)))
    return errorResponse('Rate limit exceeded', 429, request);

  if (!(await verifyTurnstile(env, request, 'TURNSTILE_REQUIRE_ON_FEEDBACK')))
    return errorResponse('Bot verification failed', 403, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const message = (body.message || '').trim();
  if (!message || message.length > 2000) return errorResponse('Message required (max 2000 chars)', 400, request);

  const ipHash = await hashIP(request);

  await env.DB.prepare(`
    INSERT INTO feedback (id, page, category, message, contact, ip_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    uuid(), body.page || '', body.category || '', message,
    body.contact || '', ipHash, now(),
  ).run();

  return jsonResponse({ ok: true }, 201, request);
}
