// POST /api/events/:slug/restore-organizer — Restore organizer access from the organizer link
// (/restore/:slug#token=...). The token comes in the body, because the link is usually opened
// on a device that has no organizer cookie yet; a valid token sets that cookie.
import {
  handleOptions, jsonResponse, errorResponse, corsHeaders,
  getOrganizerToken, verifyOrganizerToken, setOrganizerCookie, parseJSON,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  let body = {};
  try { body = await parseJSON(request); }
  catch { /* no body: fall back to the header or cookie */ }

  const bodyToken = typeof body?.token === 'string' ? body.token.trim() : '';
  const orgToken = bodyToken || getOrganizerToken(request, slug);
  if (!orgToken)
    return errorResponse('Organizer link is incomplete.', 400, request);

  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Invalid organizer token', 401, request);

  return new Response(JSON.stringify({ status: 'restored', slug }), {
    status: 200,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'application/json',
      'Set-Cookie': setOrganizerCookie(slug, orgToken),
    },
  });
}
