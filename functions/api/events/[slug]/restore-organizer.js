// POST /api/events/:slug/restore-organizer — Restore organizer access via email
import {
  handleOptions, jsonResponse, errorResponse,
  getOrganizerToken, verifyOrganizerToken,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  // This endpoint would typically send an email with a restore link.
  // In the Workers version, we can verify organizer access if they
  // still have the token in a cookie or header.
  const slug = params.slug;
  const orgToken = getOrganizerToken(request, slug);

  if (!orgToken)
    return errorResponse('No organizer token found. Access cannot be restored without the original token.', 400, request);

  const valid = await verifyOrganizerToken(env, slug, orgToken);
  if (!valid)
    return errorResponse('Invalid organizer token', 401, request);

  return jsonResponse({ ok: true, message: 'Organizer access confirmed' }, 200, request);
}
