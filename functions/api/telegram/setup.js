// POST /api/telegram/setup — the Mini App asks what a /whenwemeet card is for.
// Body: { init_data, setup_id }. Only the person who typed the command may set it up.
import { errorResponse, jsonResponse, parseJSON } from '../_helpers.js';
import { telegramEnabled, verifyInitData } from '../_telegram.js';

export async function loadSetupFor(env, body) {
  const auth = await verifyInitData(body?.init_data, env.TELEGRAM_BOT_TOKEN);
  if (!auth) return { error: 'Open this from Telegram', status: 401 };
  if (!body.setup_id) return { auth, setup: null };
  const setup = await env.DB.prepare(
    'SELECT id, chat_id, message_id, creator_id, title FROM telegram_setups WHERE id = ?',
  ).bind(String(body.setup_id)).first();
  if (!setup) return { error: 'This card was already used or has expired. Type /whenwemeet in the group again.', status: 404 };
  if (Number(setup.creator_id) !== auth.user.id) {
    return { error: 'Only the person who started this card can set it up.', status: 403 };
  }
  return { auth, setup };
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!telegramEnabled(env)) return errorResponse('Not found', 404, request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);
  let body;
  try { body = await parseJSON(request); } catch { return errorResponse('Invalid request body', 400, request); }
  const loaded = await loadSetupFor(env, body);
  if (loaded.error) return errorResponse(loaded.error, loaded.status, request);
  return jsonResponse({ title: loaded.setup?.title || '', in_group: Boolean(loaded.setup) }, 200, request);
}
