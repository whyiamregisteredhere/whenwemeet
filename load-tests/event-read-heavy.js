import http from 'k6/http';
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
    title: `k6 read-heavy ${Date.now()}`,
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

const vus = numberEnv('VUS', 20);
const duration = __ENV.DURATION || '2m';
const p95Ms = numberEnv('P95_MS', 700);
const p99Ms = numberEnv('P99_MS', 1500);
const maxFailedRate = numberEnv('MAX_FAILED_RATE', 0.01);
const minCheckRate = numberEnv('MIN_CHECK_RATE', 0.99);
const sleepMin = numberEnv('SLEEP_MIN_SEC', 0.2);
const sleepMax = numberEnv('SLEEP_MAX_SEC', 1.0);

export const options = {
  vus,
  duration,
  thresholds: {
    http_req_failed: [`rate<${maxFailedRate}`],
    http_req_duration: [`p(95)<${p95Ms}`, `p(99)<${p99Ms}`],
    checks: [`rate>${minCheckRate}`]
  }
};

export function setup() {
  const baseUrl = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
  const slug = (__ENV.EVENT_SLUG || '').trim() || createEvent(baseUrl);
  return { baseUrl, slug };
}

export default function (data) {
  const res = http.get(`${data.baseUrl}/api/events/${data.slug}`, {
    tags: { endpoint: 'get_event_public' }
  });

  check(res, {
    'get event status 200': (r) => r.status === 200,
    'response has event': (r) => {
      const body = r.json();
      return Boolean(body?.event?.slug);
    },
    'response has slots': (r) => {
      const body = r.json();
      return Array.isArray(body?.event_slots) && body.event_slots.length > 0;
    }
  });

  const pause = sleepMin + Math.random() * Math.max(0, sleepMax - sleepMin);
  sleep(pause);
}
