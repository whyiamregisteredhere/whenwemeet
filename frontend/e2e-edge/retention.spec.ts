import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { closeAll, expectNoRawErrorText, newUser } from './support';

// Privacy promise: one-time events are deleted 14 days after their last date, with their
// votes and names. The API refuses to create past events, so the test backdates a real event
// in the local D1 file served by tools/e2e_edge_server.sh.

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

function localD1File(): string | null {
  const dir = join(process.env.PW_EDGE_STATE_DIR || join(process.env.TMPDIR || tmpdir(), 'whenwemeet-e2e-edge'), 'state/v3/d1/miniflare-D1DatabaseObject');
  try {
    const file = readdirSync(dir).find((name) => name.endsWith('.sqlite') && name !== 'metadata.sqlite');
    return file ? join(dir, file) : null;
  } catch {
    return null;
  }
}

function sqliteAvailable(): boolean {
  try {
    execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function createOneTime(request: import('@playwright/test').APIRequestContext, lastDate: string) {
  const response = await request.post('/api/events', {
    data: {
      title: 'Old dinner',
      event_type: 'one_time',
      any_time: true,
      one_time_dates: [lastDate],
      daily_start_time: '18:00',
      daily_end_time: '19:00',
      event_timezone: 'UTC',
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { slug: string };
}

// The dev server holds the same SQLite file; wait for its write lock instead of failing
// with "database is locked" while other tests are writing.
const BUSY = ['-cmd', '.timeout 10000'];

test('an event past its retention date is deleted when opened', async ({ browser, request }, testInfo) => {
  const db = localD1File();
  test.skip(!db || !sqliteAvailable(), 'needs the local D1 file and the sqlite3 CLI');

  const expired = await createOneTime(request, dayOffset(3));
  const kept = await createOneTime(request, dayOffset(3));
  const join = await request.post(`/api/events/${expired.slug}/participants`, { data: { name: 'Ann', timezone: 'UTC' } });
  expect(join.status()).toBe(201);

  // Backdate: last date 16 days ago (past the 14-day grace period).
  const old = dayOffset(-16);
  execFileSync('sqlite3', [...BUSY, db!, `UPDATE events SET start_date='${old}', end_date='${old}' WHERE slug='${expired.slug}'`]);

  expect((await request.get(`/api/events/${kept.slug}`)).status(), 'future event kept').toBe(200);
  expect((await request.get(`/api/events/${expired.slug}`)).status(), 'past retention').toBe(404);
  expect((await request.get(`/api/events/${expired.slug}`)).status(), 'stays gone').toBe(404);
  const leftover = execFileSync('sqlite3', [...BUSY, db!, `SELECT COUNT(*) FROM participants WHERE name='Ann' AND event_id NOT IN (SELECT id FROM events)`], { encoding: 'utf8' });
  expect(leftover.trim(), 'voters are deleted with the event').toBe('0');

  const visitor = await newUser(browser, testInfo, 'UTC');
  try {
    await visitor.page.goto(`/e/${expired.slug}`);
    await expect(visitor.page.getByText('Event not found').first()).toBeVisible();
    await expectNoRawErrorText(visitor.page);
  } finally {
    await closeAll([visitor]);
  }
});

test('the API reports the real deletion date', async ({ request }) => {
  const lastDate = dayOffset(3);
  const created = await createOneTime(request, lastDate);
  const view = await (await request.get(`/api/events/${created.slug}`)).json();
  const expected = new Date(Date.parse(`${lastDate}T00:00:00Z`) + 15 * 86_400_000).toISOString();
  expect(view.expires_at).toBe(expected);
});
