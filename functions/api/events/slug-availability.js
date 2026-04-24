// GET /api/events/slug-availability?slug=xxx
import { handleOptions, jsonResponse, errorResponse } from '../_helpers.js';
import { isValidCustomSlug } from '../_utils.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const url = new URL(request.url);
  const slug = url.searchParams.get('slug') || '';

  if (!isValidCustomSlug(slug))
    return jsonResponse({ available: false, reason: 'Invalid slug format' }, 200, request);

  const existing = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(slug).first();
  return jsonResponse({ available: !existing }, 200, request);
}
