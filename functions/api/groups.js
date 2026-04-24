// POST /api/groups — Create a group
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  checkRateLimit, parseJSON, now,
} from './_helpers.js';
import { newSlug } from './_utils.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!(await checkRateLimit(env, `group:${ip}`, 10, 60000)))
    return errorResponse('Rate limit exceeded', 429, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const name = (body.name || '').trim();
  if (!name || name.length > 200) return errorResponse('Group name required (max 200 chars)', 400, request);

  const groupId = uuid();
  const slug = newSlug();

  await env.DB.prepare(`
    INSERT INTO groups (id, slug, name, created_at) VALUES (?, ?, ?, ?)
  `).bind(groupId, slug, name, now()).run();

  return jsonResponse({ id: groupId, slug, name }, 201, request);
}
