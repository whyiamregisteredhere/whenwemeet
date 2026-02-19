import http from 'k6/http';
import exec from 'k6/execution';
import { check, fail, sleep } from 'k6';

function numberEnv(name, fallback) {
  const raw = __ENV[name];
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
}

function shuffle(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildProposedSlots() {
  return [
    { date: '2026-01-12', time: '09:00' },
    { date: '2026-01-12', time: '09:30' },
    { date: '2026-01-12', time: '10:00' },
    { date: '2026-01-12', time: '10:30' },
    { date: '2026-01-12', time: '11:00' },
    { date: '2026-01-12', time: '11:30' },
    { date: '2026-01-12', time: '12:00' },
    { date: '2026-01-12', time: '12:30' }
  ];
}

function createEvent(baseUrl) {
  const payload = JSON.stringify({
    title: `k6 mixed-voting ${Date.now()}`,
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 30,
    allow_if_needed: false,
    proposed_slots: buildProposedSlots()
  });
  const res = http.post(`${baseUrl}/api/events`, payload, {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'create_event' }
  });
  const ok = check(res, {
    'setup create event status 201': (r) => r.status === 201
  });
  if (!ok) {
    fail(`failed to create event in setup: status=${res.status} body=${res.body}`);
  }
  const body = res.json();
  if (!body?.slug) {
    fail('setup create event returned no slug');
  }
  return body.slug;
}

const vus = numberEnv('VUS', 15);
const duration = __ENV.DURATION || '3m';
const p95Ms = numberEnv('P95_MS', 1000);
const p99Ms = numberEnv('P99_MS', 2000);
const maxFailedRate = numberEnv('MAX_FAILED_RATE', 0.02);
const minCheckRate = numberEnv('MIN_CHECK_RATE', 0.98);
const sleepMin = numberEnv('SLEEP_MIN_SEC', 0.5);
const sleepMax = numberEnv('SLEEP_MAX_SEC', 1.5);
const updateProbability = Math.max(0, Math.min(1, numberEnv('UPDATE_PROBABILITY', 0.35)));

export const options = {
  vus,
  duration,
  thresholds: {
    http_req_failed: [`rate<${maxFailedRate}`],
    http_req_duration: [`p(95)<${p95Ms}`, `p(99)<${p99Ms}`],
    checks: [`rate>${minCheckRate}`]
  }
};

const vuState = {
  participantId: '',
  editToken: '',
  slotStarts: [],
  timezone: ''
};

export function setup() {
  const baseUrl = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
  const slug = (__ENV.EVENT_SLUG || '').trim() || createEvent(baseUrl);
  return { baseUrl, slug };
}

function fetchSlots(baseUrl, slug) {
  const res = http.get(`${baseUrl}/api/events/${slug}`, {
    tags: { endpoint: 'get_event_public' }
  });
  const ok = check(res, {
    'fetch slots status 200': (r) => r.status === 200
  });
  if (!ok) {
    fail(`failed to fetch event slots: status=${res.status} body=${res.body}`);
  }
  const body = res.json();
  const slotStarts = Array.isArray(body?.event_slots) ? body.event_slots.map((slot) => slot.slot_start_utc) : [];
  if (slotStarts.length === 0) {
    fail('event has no slots');
  }
  return slotStarts;
}

function ensureParticipant(data) {
  if (vuState.participantId && vuState.editToken && vuState.slotStarts.length > 0) {
    return;
  }

  if (vuState.slotStarts.length === 0) {
    vuState.slotStarts = fetchSlots(data.baseUrl, data.slug);
  }

  const timezoneChoices = ['UTC', 'America/New_York', 'Europe/Berlin', 'Asia/Tokyo'];
  vuState.timezone = timezoneChoices[Math.floor(Math.random() * timezoneChoices.length)];
  const vuId = exec.vu.idInTest || 0;
  const payload = JSON.stringify({
    name: `k6-user-${vuId}`,
    timezone: vuState.timezone,
    anonymous: false
  });

  const res = http.post(`${data.baseUrl}/api/events/${data.slug}/participants`, payload, {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'create_participant' }
  });
  const ok = check(res, {
    'create participant status 201': (r) => r.status === 201
  });
  if (!ok) {
    fail(`create participant failed: status=${res.status} body=${res.body}`);
  }
  const body = res.json();
  vuState.participantId = body?.participant?.id || '';
  vuState.editToken = body?.edit_token || '';
  if (!vuState.participantId || !vuState.editToken) {
    fail('create participant returned missing credentials');
  }
}

function chooseSlots(slotStarts) {
  const maxPick = Math.min(slotStarts.length, 3);
  const pickCount = Math.max(1, Math.floor(Math.random() * maxPick) + 1);
  return shuffle(slotStarts).slice(0, pickCount);
}

export default function (data) {
  ensureParticipant(data);

  const eventRes = http.get(`${data.baseUrl}/api/events/${data.slug}`, {
    headers: {
      'X-Participant-Id': vuState.participantId,
      'X-Edit-Token': vuState.editToken
    },
    tags: { endpoint: 'get_event_authorized' }
  });

  check(eventRes, {
    'authorized get event status 200': (r) => r.status === 200,
    'authorized get has my_availability': (r) => Array.isArray(r.json()?.my_availability)
  });

  if (Math.random() < updateProbability) {
    const chosen = chooseSlots(vuState.slotStarts);
    const payload = JSON.stringify({
      timezone: vuState.timezone,
      edit_token: vuState.editToken,
      slot_start_utc: chosen,
      if_needed_slot_start_utc: []
    });

    const updateRes = http.put(
      `${data.baseUrl}/api/events/${data.slug}/participants/${vuState.participantId}/availability`,
      payload,
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'replace_availability' }
      }
    );
    check(updateRes, {
      'replace availability status 200': (r) => r.status === 200
    });
  }

  const pause = sleepMin + Math.random() * Math.max(0, sleepMax - sleepMin);
  sleep(pause);
}
