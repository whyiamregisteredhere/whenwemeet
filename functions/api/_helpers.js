// Shared helpers for whenwemeet.io Cloudflare Workers API
// Auth, CORS, rate limiting, response helpers, crypto

// ============================================================
// CORS
// ============================================================
const ALLOWED_ORIGINS = [
  'https://whenwemeet.io',
  'https://www.whenwemeet.io',
  'http://localhost:5173',   // Vite dev
  'http://localhost:8788',   // Wrangler dev
];

export function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Organizer-Token, X-Edit-Token, X-Participant-Id, X-Turnstile-Token',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Max-Age': '86400',
  };
}

export function handleOptions(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

// ============================================================
// JSON Response
// ============================================================
export function jsonResponse(data, status = 200, request = null) {
  const headers = {
    'Content-Type': 'application/json',
    // Event data can include organizer-only fields; keep it out of shared and browser caches.
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(request ? corsHeaders(request) : {}),
  };
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(message, status = 400, request = null) {
  return jsonResponse({ error: message }, status, request);
}

// ============================================================
// UUID
// ============================================================
export function uuid() {
  return crypto.randomUUID();
}

// ============================================================
// Crypto — SHA-256 hashing, constant-time compare, token generation
// ============================================================
export async function sha256(input) {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function generateToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

// ============================================================
// Auth — Organizer token from cookie or header
// ============================================================
export function getOrganizerToken(request, slug) {
  // Check header first
  const headerToken = request.headers.get('X-Organizer-Token');
  if (headerToken) return headerToken;

  // Check cookie
  const value = readCookie(request, 'org', slug);
  if (value) {
    try { return atob(value); } catch { return null; }
  }
  return null;
}

// Cookies set before the rename to whenwemeet are still honoured until they expire.
const COOKIE_PREFIXES = ['whenwemeet', 'when2plan'];

function readCookie(request, kind, slug) {
  const cookie = request.headers.get('Cookie') || '';
  for (const prefix of COOKIE_PREFIXES) {
    const match = cookie.match(new RegExp(`(?:^|;\\s*)${prefix}_${kind}_${escapeRegExp(slug)}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

// The slug comes from the URL; escape it so it can only match its own cookie.
function escapeRegExp(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function verifyOrganizerToken(env, slug, token) {
  if (!token) return false;
  const hash = await sha256(token);
  const event = await env.DB.prepare('SELECT organizer_token_hash FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return false;
  return constantTimeEqual(hash, event.organizer_token_hash);
}

export function getParticipantAuth(request, slug) {
  // Check headers first
  const editToken = request.headers.get('X-Edit-Token');
  const participantId = request.headers.get('X-Participant-Id');
  if (editToken && participantId) return { editToken, participantId };

  // Check cookie
  const value = readCookie(request, 'part', slug);
  if (value) {
    try {
      const decoded = atob(value);
      const [pid, token] = decoded.split(':');
      if (pid && token) return { editToken: token, participantId: pid };
    } catch { /* invalid cookie */ }
  }
  return null;
}

// A participant's edit token only counts for the event they joined: the participant must
// belong to the event named by `slug`, or a token from one event would unlock another.
export async function verifyParticipantToken(env, slug, participantId, editToken) {
  if (!slug || !editToken || !participantId) return false;
  const hash = await sha256(editToken);
  const p = await env.DB.prepare(
    'SELECT p.edit_token_hash FROM participants p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND e.slug = ?'
  ).bind(participantId, slug).first();
  if (!p) return false;
  return constantTimeEqual(hash, p.edit_token_hash);
}

// ============================================================
// Cookies
// ============================================================
export function setOrganizerCookie(slug, token, maxAge = 60 * 60 * 24 * 90) {
  const value = btoa(token);
  return `whenwemeet_org_${slug}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function setParticipantCookie(slug, participantId, editToken, maxAge = 60 * 60 * 24 * 90) {
  const value = btoa(`${participantId}:${editToken}`);
  return `whenwemeet_part_${slug}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// ============================================================
// Rate Limiting (fixed windows; counters in D1, KV as fallback)
// ============================================================
// Counters live in D1 (rate_limits): one upsert per check against a budget of 100,000 writes
// a day. KV allows only 1,000 writes a day, and once those ran out every limit switched off
// for the rest of the day. KV is kept as a fallback for when D1 cannot count (for example a
// database created before the rate_limits table).
/** `cost` counts one request as several units (e.g. rows written); default 1. */
export async function checkRateLimit(env, key, maxRequests, windowMs, nowMs = Date.now(), cost = 1) {
  // Local test servers only (tools/e2e_edge_server.sh): every request comes from one address.
  if (env.RATE_LIMITS === 'off') return true;
  const bucket = Math.floor(nowMs / windowMs);
  if (env.DB) {
    try {
      // `window` holds the end of the window in ms, so expired counters can be deleted.
      const row = await env.DB.prepare(
        `INSERT INTO rate_limits (key, "window", count) VALUES (?, ?, ?)
         ON CONFLICT(key, "window") DO UPDATE SET count = count + excluded.count
         RETURNING count`
      ).bind(`${key}:${windowMs}`, String((bucket + 1) * windowMs), cost).first();
      if (row && row.count !== undefined) return Number(row.count) <= maxRequests;
    } catch (err) {
      console.warn('rate limit D1 unavailable; trying KV', err?.message || err);
    }
  }
  return checkRateLimitKV(env, key, maxRequests, windowMs, bucket, cost);
}

async function checkRateLimitKV(env, key, maxRequests, windowMs, bucket, cost) {
  if (!env.RATE_LIMIT_KV) return true; // skip if KV not bound
  const windowKey = `rl:${key}:${windowMs}:${bucket}`;
  try {
    const current = parseInt(await env.RATE_LIMIT_KV.get(windowKey) || '0', 10);
    if (current + cost > maxRequests) return false;
    await env.RATE_LIMIT_KV.put(windowKey, String(current + cost), {
      // Cloudflare KV rejects TTLs below 60 seconds.
      expirationTtl: Math.max(60, Math.ceil(windowMs / 1000) + 10)
    });
  } catch (err) {
    // Fail open: KV errors (including the free plan's 1,000 writes/day cap) must not block
    // people from creating polls or voting. Rate limiting is abuse protection, not correctness.
    console.warn('rate limit KV unavailable; allowing request', err?.message || err);
  }
  return true;
}

export async function checkRateLimits(env, key, windows, { cost = 1 } = {}) {
  for (const window of windows) {
    if (!(await checkRateLimit(env, key, window.maxRequests, window.windowMs, Date.now(), cost))) {
      return false;
    }
  }
  return true;
}

// ============================================================
// Turnstile verification
// ============================================================
function envFlagEnabled(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true';
}

export async function verifyTurnstile(env, request, requirementFlag = null) {
  const turnstileEnabled = envFlagEnabled(env.TURNSTILE_ENABLED, false);
  if (!turnstileEnabled) return true;

  if (requirementFlag && !envFlagEnabled(env[requirementFlag], false)) {
    return true;
  }

  const secret = env.TURNSTILE_SECRET || env.TURNSTILE_SECRET_KEY;
  if (!secret) return false;
  const turnstileToken = request.headers.get('X-Turnstile-Token');
  if (!turnstileToken) return false;
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret, response: turnstileToken, remoteip: ip }),
  });
  const data = await res.json();
  return data.success === true;
}

// ============================================================
// Timestamp helpers
// ============================================================
export function now() {
  return new Date().toISOString();
}

export function expiresAt(days = 90) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

// ============================================================
// Request body parsing (with size limit)
// ============================================================
const MAX_BODY_BYTES = 128 * 1024; // 128KB

export async function parseJSON(request) {
  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (contentLength > MAX_BODY_BYTES) throw new Error('Request body too large');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new Error('Request body too large');
  const body = JSON.parse(text);
  // Every endpoint reads fields off an object; `null`, arrays and bare values are bad requests.
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Request body must be a JSON object');
  return body;
}

/**
 * Reads an optional text field. Returns { value } (trimmed, '' when absent) or { error }.
 * Non-strings are rejected. Text longer than `max` is rejected, or cut to `max` with
 * `{ truncate: true }` (joining should never fail over an over-long note).
 */
export function optionalText(body, field, max, label = field, { truncate = false } = {}) {
  const raw = body[field];
  if (raw === undefined || raw === null) return { value: '' };
  if (typeof raw !== 'string') return { error: `${label} must be text` };
  const value = raw.trim();
  if (value.length > max) {
    if (truncate) return { value: value.slice(0, max) };
    return { error: `${label} is too long (max ${max} characters)` };
  }
  return { value };
}

// ============================================================
// Access passcode verification
// ============================================================
export async function verifyAccessPasscode(env, slug, passcode) {
  const event = await env.DB.prepare('SELECT access_passcode_hash FROM events WHERE slug = ?').bind(slug).first();
  if (!event || !event.access_passcode_hash) return true; // no passcode required
  if (!passcode) return false;
  const hash = await sha256(passcode);
  return constantTimeEqual(hash, event.access_passcode_hash);
}
