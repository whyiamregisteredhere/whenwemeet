import http from 'k6/http';
import exec from 'k6/execution';
import { check, fail, sleep } from 'k6';

function numberEnv(name, fallback) {
  const raw = __ENV[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const eventsCount = Math.max(1, Math.floor(numberEnv('EVENTS', 1)));
const votersPerEvent = Math.max(1, Math.floor(numberEnv('VOTERS_PER_EVENT', 30)));
const vus = Math.max(1, Math.floor(numberEnv('VUS', eventsCount * votersPerEvent)));
const duration = __ENV.DURATION || '90s';
const p95Ms = numberEnv('P95_MS', 1000);
const p99Ms = numberEnv('P99_MS', 2000);
const maxFailedRate = numberEnv('MAX_FAILED_RATE', 0.02);
const minCheckRate = numberEnv('MIN_CHECK_RATE', 0.98);
const updateProbability = Math.max(0, Math.min(1, numberEnv('UPDATE_PROBABILITY', 0.35)));
const sleepMin = numberEnv('SLEEP_MIN_SEC', 0.2);
const sleepMax = numberEnv('SLEEP_MAX_SEC', 0.8);

export const options = {
  vus,
  duration,
  thresholds: {
    http_req_failed: [`rate<${maxFailedRate}`],
    http_req_duration: [`p(95)<${p95Ms}`, `p(99)<${p99Ms}`],
    checks: [`rate>${minCheckRate}`],
  },
};

function buildProposedSlots() {
  return [
    { date: '2026-01-12', time: '09:00' },
    { date: '2026-01-12', time: '09:30' },
    { date: '2026-01-12', time: '10:00' },
    { date: '2026-01-12', time: '10:30' },
    { date: '2026-01-12', time: '11:00' },
    { date: '2026-01-12', time: '11:30' },
    { date: '2026-01-12', time: '12:00' },
    { date: '2026-01-12', time: '12:30' },
  ];
}

function createEvent(baseUrl, index) {
  const payload = JSON.stringify({
    title: `k6 multi ${index} ${Date.now()}`,
    event_type: 'one_time',
    event_timezone: 'UTC',
    slot_duration_minutes: 30,
    allow_if_needed: true,
    proposed_slots: buildProposedSlots(),
  });
  const res = http.post(`${baseUrl}/api/events`, payload, {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'create_event' },
  });
  if (!check(res, { 'create event 201': (r) => r.status === 201 })) {
    fail(`create event failed status=${res.status} body=${res.body}`);
  }
  const body = res.json();
  if (!body?.slug) fail('create event missing slug');
  return body.slug;
}

function fetchSlots(baseUrl, slug) {
  const res = http.get(`${baseUrl}/api/events/${slug}`, {
    tags: { endpoint: 'get_event_public' },
  });
  if (!check(res, { 'fetch event 200': (r) => r.status === 200 })) {
    fail(`fetch slots failed status=${res.status} body=${res.body}`);
  }
  const body = res.json();
  const slots = Array.isArray(body?.event_slots) ? body.event_slots.map((s) => s.slot_start_utc) : [];
  if (slots.length === 0) fail('no slots returned');
  return slots;
}

function chooseSlots(slotStarts) {
  const count = Math.max(1, Math.min(3, Math.floor(Math.random() * 3) + 1));
  const shuffled = slotStarts.slice().sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

const vuState = {
  init: false,
  eventIndex: 0,
  slug: '',
  slotStarts: [],
  participantId: '',
  editToken: '',
  timezone: 'UTC',
};

export function setup() {
  const baseUrl = (__ENV.BASE_URL || 'http://backend-go:8080').replace(/\/$/, '');
  const events = [];
  for (let i = 0; i < eventsCount; i += 1) {
    events.push(createEvent(baseUrl, i));
  }
  return { baseUrl, events };
}

function initVu(data) {
  if (vuState.init) return;
  const vuId = exec.vu.idInTest || 1;
  const eventIndex = Math.floor((vuId - 1) / votersPerEvent) % data.events.length;
  const slug = data.events[eventIndex];
  const slots = fetchSlots(data.baseUrl, slug);
  const timezoneOptions = ['UTC', 'America/Toronto', 'Europe/Berlin', 'Asia/Tokyo'];
  const timezone = timezoneOptions[(vuId - 1) % timezoneOptions.length];

  const participantPayload = JSON.stringify({
    name: `k6-vu-${vuId}`,
    timezone,
    anonymous: false,
  });
  const participantRes = http.post(`${data.baseUrl}/api/events/${slug}/participants`, participantPayload, {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'create_participant' },
  });
  if (!check(participantRes, { 'create participant 201': (r) => r.status === 201 })) {
    fail(`create participant failed status=${participantRes.status} body=${participantRes.body}`);
  }
  const body = participantRes.json();
  vuState.init = true;
  vuState.eventIndex = eventIndex;
  vuState.slug = slug;
  vuState.slotStarts = slots;
  vuState.participantId = body?.participant?.id || '';
  vuState.editToken = body?.edit_token || '';
  vuState.timezone = timezone;
  if (!vuState.participantId || !vuState.editToken) fail('participant missing id/edit token');
}

export default function (data) {
  initVu(data);

  const getRes = http.get(`${data.baseUrl}/api/events/${vuState.slug}`, {
    headers: {
      'X-Participant-Id': vuState.participantId,
      'X-Edit-Token': vuState.editToken,
    },
    tags: { endpoint: 'get_event_authorized' },
  });

  check(getRes, {
    'authorized event 200': (r) => r.status === 200,
    'authorized payload has my_availability': (r) => Array.isArray(r.json()?.my_availability),
  });

  if (Math.random() < updateProbability) {
    const chosen = chooseSlots(vuState.slotStarts);
    const ifNeeded = Math.random() < 0.5 ? chooseSlots(vuState.slotStarts).filter((s) => !chosen.includes(s)) : [];
    const payload = JSON.stringify({
      timezone: vuState.timezone,
      edit_token: vuState.editToken,
      slot_start_utc: chosen,
      if_needed_slot_start_utc: ifNeeded,
    });
    const updateRes = http.put(
      `${data.baseUrl}/api/events/${vuState.slug}/participants/${vuState.participantId}/availability`,
      payload,
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'replace_availability' },
      }
    );
    check(updateRes, { 'replace availability 200': (r) => r.status === 200 });
  }

  const pause = sleepMin + Math.random() * Math.max(0, sleepMax - sleepMin);
  sleep(pause);
}
