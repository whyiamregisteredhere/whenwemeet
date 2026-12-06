import { Buffer } from 'node:buffer';

if (!globalThis.atob) {
  globalThis.atob = (input) => Buffer.from(input, 'base64').toString('binary');
}

if (!globalThis.btoa) {
  globalThis.btoa = (input) => Buffer.from(input, 'binary').toString('base64');
}

class FakeKV {
  constructor() {
    this.store = new Map();
    this.putCalls = [];
  }

  async get(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }

  async put(key, value, options = {}) {
    const ttl = options.expirationTtl;
    if (typeof ttl === 'number' && ttl < 60) {
      throw new Error(`KV PUT failed: 400 Invalid expiration_ttl of ${ttl}. Expiration TTL must be at least 60.`);
    }
    this.store.set(key, value);
    this.putCalls.push({ key, value, options });
  }
}

class FakeStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql.replace(/\s+/g, ' ').trim();
    this.args = [];
  }

  bind(...args) {
    this.args = args;
    return this;
  }

  async first() {
    return this.db._first(this.sql, this.args);
  }

  async all() {
    return this.db._all(this.sql, this.args);
  }

  async run() {
    return this.db._run(this.sql, this.args);
  }
}

export class FakeDB {
  constructor() {
    this.events = [];
    this.eventSlots = [];
    this.participants = [];
    this.availability = [];
  }

  prepare(sql) {
    return new FakeStatement(this, sql);
  }

  async batch(statements) {
    const results = [];
    for (const statement of statements) {
      results.push(await statement.run());
    }
    return results;
  }

  _findEventBySlug(slug) {
    return this.events.find((event) => event.slug === slug) || null;
  }

  async _first(sql, args) {
    if (sql.includes('SELECT id FROM events WHERE slug = ?')) {
      const event = this._findEventBySlug(args[0]);
      return event ? { id: event.id } : null;
    }

    if (sql.includes('SELECT organizer_token_hash FROM events WHERE slug = ?')) {
      const event = this._findEventBySlug(args[0]);
      return event ? { organizer_token_hash: event.organizer_token_hash } : null;
    }

    if (sql.includes('SELECT * FROM events WHERE slug = ?')) {
      return this._findEventBySlug(args[0]);
    }

    if (sql.includes('SELECT id, is_locked, allow_if_needed FROM events WHERE slug = ?')) {
      const event = this._findEventBySlug(args[0]);
      return event ? { id: event.id, is_locked: event.is_locked, allow_if_needed: event.allow_if_needed } : null;
    }

    if (sql.includes('SELECT id, is_locked FROM events WHERE slug = ?')) {
      const event = this._findEventBySlug(args[0]);
      return event ? { id: event.id, is_locked: event.is_locked } : null;
    }

    if (sql.includes('SELECT access_passcode_hash FROM events WHERE slug = ?')) {
      const event = this._findEventBySlug(args[0]);
      return event ? { access_passcode_hash: event.access_passcode_hash || '' } : null;
    }

    if (sql.includes('SELECT p.edit_token_hash FROM participants p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND e.slug = ?')) {
      const event = this._findEventBySlug(args[1]);
      const participant = this.participants.find((entry) => entry.id === args[0] && event && entry.event_id === event.id);
      return participant ? { edit_token_hash: participant.edit_token_hash } : null;
    }

    throw new Error(`Unhandled first() SQL: ${sql}`);
  }

  async _all(sql, args) {
    if (sql.includes('SELECT id FROM participants WHERE event_id = ?')) {
      return {
        results: this.participants
          .filter((participant) => participant.event_id === args[0])
          .map((participant) => ({ id: participant.id })),
      };
    }

    if (sql.includes('SELECT slot_start_utc FROM event_slots WHERE event_id = ?')) {
      return { results: this.eventSlots.filter((slot) => slot.event_id === args[0]).map((slot) => ({ slot_start_utc: slot.slot_start_utc })) };
    }

    if (sql.includes('SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?')) {
      return {
        results: this.eventSlots
          .filter((slot) => slot.event_id === args[0])
          .map((slot) => ({
            slot_start_utc: slot.slot_start_utc,
            slot_end_utc: slot.slot_end_utc,
          })),
      };
    }

    if (sql.includes('SELECT a.slot_start_utc, a.slot_end_utc, a.vote_type FROM availability a JOIN participants p ON p.id = a.participant_id WHERE p.event_id = ?')) {
      const participantIds = new Set(
        this.participants
          .filter((participant) => participant.event_id === args[0])
          .map((participant) => participant.id)
      );
      return {
        results: this.availability
          .filter((row) => participantIds.has(row.participant_id))
          .map((row) => ({
            slot_start_utc: row.slot_start_utc,
            slot_end_utc: row.slot_end_utc,
            vote_type: row.vote_type,
          })),
      };
    }

    if (sql.includes('SELECT p.timezone, a.slot_start_utc, a.slot_end_utc, a.vote_type FROM participants p LEFT JOIN availability a ON a.participant_id = p.id WHERE p.id = ?')) {
      const participant = this.participants.find((entry) => entry.id === args[0]);
      if (!participant) return { results: [] };
      const rows = this.availability.filter((row) => row.participant_id === participant.id);
      if (rows.length === 0) {
        return { results: [{ timezone: participant.timezone, slot_start_utc: null, slot_end_utc: null, vote_type: null }] };
      }
      return {
        results: rows.map((row) => ({
          timezone: participant.timezone,
          slot_start_utc: row.slot_start_utc,
          slot_end_utc: row.slot_end_utc,
          vote_type: row.vote_type,
        })),
      };
    }

    throw new Error(`Unhandled all() SQL: ${sql}`);
  }

  async _run(sql, args) {
    if (sql.startsWith('DELETE FROM events WHERE id IN (SELECT id FROM events WHERE')) {
      // Retention purge: covered against real SQLite in retention.test.mjs.
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith('INSERT INTO events')) {
      const [
        id,
        slug,
        title,
        background_image_data_url,
        event_type,
        event_timezone,
        slot_duration_minutes,
        allow_if_needed,
        anonymous_mode,
        require_contact,
        contact_label,
        require_comment,
        comment_label,
        any_time,
        one_time_dates,
        recurring_weekdays,
        access_passcode_hash,
        start_date,
        end_date,
        daily_start_time,
        daily_end_time,
        organizer_token_hash,
        created_at,
        expires_at,
        last_accessed_at,
      ] = args;
      this.events.push({
        id,
        slug,
        title,
        background_image_data_url,
        event_type,
        event_timezone,
        slot_duration_minutes,
        allow_if_needed,
        anonymous_mode,
        require_contact,
        contact_label,
        require_comment,
        comment_label,
        any_time,
        one_time_dates,
        recurring_weekdays,
        access_passcode_hash,
        start_date,
        end_date,
        daily_start_time,
        daily_end_time,
        organizer_token_hash,
        created_at,
        expires_at,
        last_accessed_at,
        is_locked: 0,
      });
      return { success: true };
    }

    if (sql.startsWith('INSERT INTO event_slots')) {
      const [id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort] = args;
      this.eventSlots.push({ id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort });
      return { success: true };
    }

    if (sql.startsWith('INSERT INTO participants')) {
      const [id, event_id, name, timezone, edit_token_hash, contact_value, organizer_note, notification_email, notify_on_finalize, created_at, , maxParticipants] = args;
      if (this.participants.filter((entry) => entry.event_id === event_id).length >= maxParticipants) {
        return { success: true, meta: { changes: 0 } };
      }
      this.participants.push({
        id,
        event_id,
        name,
        timezone,
        edit_token_hash,
        contact_value,
        organizer_note,
        notification_email,
        notify_on_finalize,
        created_at,
      });
      return { success: true, meta: { changes: 1 } };
    }

    if (sql.startsWith('DELETE FROM availability WHERE participant_id = ? AND slot_start_utc = ?')) {
      const [participantId, start] = args;
      this.availability = this.availability.filter((entry) => !(entry.participant_id === participantId && entry.slot_start_utc === start));
      return { success: true };
    }

    if (sql.startsWith('UPDATE availability SET vote_type = ? WHERE participant_id = ? AND slot_start_utc = ?')) {
      const [voteType, participantId, start] = args;
      for (const entry of this.availability) {
        if (entry.participant_id === participantId && entry.slot_start_utc === start) entry.vote_type = voteType;
      }
      return { success: true };
    }

    if (sql.startsWith('DELETE FROM availability WHERE participant_id = ?')) {
      const participantId = args[0];
      this.availability = this.availability.filter((entry) => entry.participant_id !== participantId);
      return { success: true };
    }

    if (sql.startsWith('UPDATE participants SET timezone = ? WHERE id = ?')) {
      const [timezone, participantId] = args;
      const participant = this.participants.find((entry) => entry.id === participantId);
      if (participant) participant.timezone = timezone;
      return { meta: { changes: participant ? 1 : 0 } };
    }

    if (sql.startsWith('INSERT INTO availability')) {
      const [id, participant_id, slot_start_utc, slot_end_utc, vote_type] = args;
      this.availability.push({ id, participant_id, slot_start_utc, slot_end_utc, vote_type });
      return { success: true };
    }

    throw new Error(`Unhandled run() SQL: ${sql}`);
  }
}

export function createEnv(overrides = {}) {
  const env = {
    RATE_LIMIT_KV: new FakeKV(),
    DB: new FakeDB(),
    APP_ORIGIN: 'https://whenwemeet.io',
    TURNSTILE_ENABLED: 'false',
    ...overrides,
  };
  return env;
}

export function createJsonRequest(url, method, body, { headers = {} } = {}) {
  const requestHeaders = new Headers({
    'Content-Type': 'application/json',
    'CF-Connecting-IP': '203.0.113.10',
    ...headers,
  });
  return new Request(url, {
    method,
    headers: requestHeaders,
    body: body == null ? undefined : JSON.stringify(body),
  });
}

export async function readJson(response) {
  return JSON.parse(await response.text());
}

export async function createEventThroughHandler(onRequest, env, { ip = '203.0.113.10', title = 'Rate test', narrow = false } = {}) {
  const request = createJsonRequest('https://whenwemeet.io/api/events', 'POST', {
    title,
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 30,
    allow_if_needed: true,
    ...(narrow
      // Two slots: for tests that compare the whole heatmap.
      ? { proposed_slots: [{ date: '2027-06-15', time: '09:00' }, { date: '2027-06-15', time: '09:30' }] }
      // Covers every time the rate-limit tests vote on (votes must be real slots of the event).
      : { any_time: true, one_time_dates: ['2027-06-15', '2027-06-16'], daily_start_time: '00:00', daily_end_time: '24:00' }),
  }, { headers: { 'CF-Connecting-IP': ip } });
  return onRequest({ request, env, params: {} });
}

export async function createParticipantThroughHandler(onRequest, env, slug, { ip = '203.0.113.11', name = 'Alice', passcode, organizerToken } = {}) {
  const payload = { name, timezone: 'UTC' };
  if (passcode) payload.access_passcode = passcode;
  const request = createJsonRequest(`https://whenwemeet.io/api/events/${slug}/participants`, 'POST', payload, {
    headers: {
      'CF-Connecting-IP': ip,
      ...(organizerToken ? { 'X-Organizer-Token': organizerToken } : {}),
    },
  });
  return onRequest({ request, env, params: { slug } });
}

export async function replaceAvailabilityThroughHandler(onRequest, env, slug, participantId, editToken, availability, { ip = '203.0.113.12' } = {}) {
  return replaceAvailabilityPayloadThroughHandler(
    onRequest,
    env,
    slug,
    participantId,
    editToken,
    { availability },
    { ip },
  );
}

export async function replaceAvailabilityPayloadThroughHandler(onRequest, env, slug, participantId, editToken, payload, { ip = '203.0.113.12' } = {}) {
  const request = createJsonRequest(
    `https://whenwemeet.io/api/events/${slug}/participants/${participantId}/availability`,
    'PUT',
    payload,
    {
      headers: {
        'CF-Connecting-IP': ip,
        'X-Participant-Id': participantId,
        'X-Edit-Token': editToken,
      },
    },
  );
  return onRequest({ request, env, params: { slug, participant_id: participantId } });
}
