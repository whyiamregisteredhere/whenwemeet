// POST /api/events/:slug/share-message — Generate shareable text
import {
  handleOptions, jsonResponse, errorResponse,
  getOrganizerToken, verifyOrganizerToken,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare('SELECT id, title, event_timezone FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  const url = `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${slug}`;
  const message = `📅 ${event.title}\n\nPlease fill in your availability:\n${url}`;

  return jsonResponse({ message, url }, 200, request);
}
