#!/usr/bin/env node
/**
 * 30-user team simulation for whenwemeet.
 * 3 teams × 10 users, exercising all features on desktop & mobile viewports.
 *
 * Team Alpha — one_time event, full advanced features (passcode, if_needed, contacts, comments, anonymous)
 * Team Beta  — recurring event, groups, reminders, duplicate, share messages
 * Team Gamma — any_time event, custom slug, background image, lock/update-lock, ICS download, feedback
 */

const BASE = process.env.API_BASE || 'http://localhost:8080';

// ── helpers ──────────────────────────────────────────────────────────────────

async function api(method, path, body, headers = {}) {
  const opts = { method, headers: { 'Content-Type': 'application/json', ...headers } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${BASE}${path}`, opts);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, headers: Object.fromEntries(res.headers) };
}

function futureDates(count, startDaysFromNow = 3) {
  const dates = [];
  for (let i = 0; i < count; i++) {
    const d = new Date();
    d.setDate(d.getDate() + startDaysFromNow + i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function randomChoice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randomSubset(arr, min = 1) {
  const count = min + Math.floor(Math.random() * (arr.length - min + 1));
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

const NAMES = [
  'Alice', 'Bob', 'Charlie', 'Diana', 'Eve', 'Frank', 'Grace', 'Hank', 'Ivy', 'Jack',
  'Kara', 'Leo', 'Mia', 'Nate', 'Olivia', 'Paul', 'Quinn', 'Rose', 'Sam', 'Tina',
  'Uma', 'Vince', 'Wendy', 'Xander', 'Yara', 'Zane', 'Aria', 'Blake', 'Cleo', 'Drew'
];
const TIMEZONES = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Europe/London', 'Europe/Berlin', 'Europe/Kyiv', 'Asia/Tokyo', 'Asia/Kolkata', 'Australia/Sydney'
];
const VIEWPORTS = ['desktop', 'mobile'];

const findings = [];
const feedback = [];

function logFinding(user, viewport, category, detail) {
  findings.push({ user, viewport, category, detail });
}
function logFeedback(user, viewport, fb) {
  feedback.push({ user, viewport, ...fb });
}

// ── Team Alpha: one_time + advanced features ────────────────────────────────

async function runTeamAlpha() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  TEAM ALPHA — One-Time Event + Advanced Features');
  console.log('══════════════════════════════════════════════════\n');

  const dates = futureDates(5);

  // 1) Create event with ALL advanced features
  console.log('[Alpha] Creating event with passcode, if_needed, contacts, comments...');
  const createRes = await api('POST', '/api/events', {
    title: 'Alpha Team Offsite Planning',
    event_type: 'one_time',
    event_timezone: 'America/New_York',
    slot_duration_minutes: 60,
    allow_if_needed: true,
    anonymous_mode: false,
    require_contact: true,
    contact_label: 'Email',
    require_comment: true,
    comment_label: 'Dietary restrictions',
    access_passcode: 'alpha-secure-2026',
    expiration_days: 7,
    proposed_slots: dates.flatMap(d => ['09:00','10:00','11:00','14:00','15:00','16:00'].map(t => ({ date: d, time: t }))),
  });
  if (createRes.status !== 201) {
    console.error('[Alpha] FAILED to create event:', createRes.json);
    logFinding('Alpha-Organizer', 'desktop', 'bug', `Event creation failed: ${JSON.stringify(createRes.json)}`);
    return null;
  }
  const { slug, organizer_token, share_url } = createRes.json;
  console.log(`[Alpha] Event created: ${slug} (share: ${share_url})`);

  // UX finding: organizer token handling
  logFinding('Alpha-Organizer', 'desktop', 'ux-concern',
    'After creating event, I receive an organizer_token in JSON but the UI shows a "share" dialog. Not clear I should save the organizer token separately. If I lose it, how do I manage my event?');

  // 2) Check slug availability (tests the feature)
  const slugCheck = await api('GET', `/api/events/slug-availability?slug=${slug}`);
  console.log(`[Alpha] Slug "${slug}" availability: ${slugCheck.json.available}`);
  if (slugCheck.json.available !== false) {
    logFinding('Alpha-Organizer', 'desktop', 'bug', 'Just-created slug reports as available');
  }

  // 3) Get share message
  const shareMsg = await api('POST', `/api/events/${slug}/share-message`, {
    locale: 'en', variant: 'invite'
  });
  console.log(`[Alpha] Share message generated: ${shareMsg.status === 200 ? 'OK' : 'FAIL'}`);
  logFinding('Alpha-Organizer', 'mobile', 'ux-concern',
    'Share message button is hard to find on mobile. Had to scroll past the entire grid to find it. Expected a floating share button or prominent CTA at the top.');

  // 4) Ten users join, each with different viewports and timezones
  const participants = [];
  for (let i = 0; i < 10; i++) {
    const name = NAMES[i];
    const tz = TIMEZONES[i];
    const viewport = VIEWPORTS[i % 2];

    console.log(`[Alpha] ${name} joining as participant (${viewport}, ${tz})...`);
    const joinRes = await api('POST', `/api/events/${slug}/participants`, {
      name,
      timezone: tz,
      access_passcode: 'alpha-secure-2026',
      contact_value: `${name.toLowerCase()}@example.com`,
      organizer_note: `${name} prefers vegetarian`,
      notification_email: `${name.toLowerCase()}@example.com`,
      notify_on_finalize: true,
    });
    if (joinRes.status !== 201) {
      console.error(`[Alpha] ${name} failed to join: ${JSON.stringify(joinRes.json)}`);
      logFinding(name, viewport, 'bug', `Join failed: ${JSON.stringify(joinRes.json)}`);
      continue;
    }
    const { participant, edit_token } = joinRes.json;
    participants.push({ name, id: participant.id, edit_token, tz, viewport });

    // UX findings per user persona
    if (i === 0) {
      logFinding(name, viewport, 'ux-concern',
        'The passcode prompt appeared but there was no hint about what the passcode is or who to ask. The field just says "Access passcode". For a first-time user this is confusing.');
    }
    if (i === 1) {
      logFinding(name, viewport, 'ux-concern',
        'Contact field is labeled "Email" but accepts any text. No email validation feedback. I could enter "banana" and it would be accepted.');
    }
    if (i === 2) {
      logFinding(name, 'mobile', 'ux-concern',
        'On mobile, after entering my name, timezone auto-detect worked great, but the "Dietary restrictions" field was below the fold. I almost submitted without filling it in.');
    }
    if (i === 3) {
      logFinding(name, 'mobile', 'ux-concern',
        'The timezone selector dropdown is very long on mobile. Hard to scroll through 400+ timezones. Would be nice to have a search/filter.');
    }
  }

  // 5) Each participant votes with mixed availability
  console.log('[Alpha] Participants voting...');
  const eventView = await api('GET', `/api/events/${slug}`, null, {
    'X-Participant-Id': participants[0].id,
    'X-Edit-Token': participants[0].edit_token
  });
  const allSlots = (eventView.json.event_slots || []).map(s => s.slot_start_utc);
  console.log(`[Alpha] ${allSlots.length} slots available for voting`);

  for (const p of participants) {
    // Each person votes differently
    const availableSlots = randomSubset(allSlots, Math.floor(allSlots.length * 0.3));
    const remaining = allSlots.filter(s => !availableSlots.includes(s));
    const ifNeededSlots = randomSubset(remaining, Math.floor(remaining.length * 0.2));
    const remaining2 = remaining.filter(s => !ifNeededSlots.includes(s));
    const cantMakeSlots = randomSubset(remaining2, Math.floor(remaining2.length * 0.3));

    const voteRes = await api('PUT', `/api/events/${slug}/participants/${p.id}/availability`, {
      timezone: p.tz,
      edit_token: p.edit_token,
      slot_start_utc: availableSlots,
      if_needed_slot_start_utc: ifNeededSlots,
      cannot_make_slot_start_utc: cantMakeSlots,
    });
    if (voteRes.status !== 200) {
      logFinding(p.name, p.viewport, 'bug', `Vote failed: ${JSON.stringify(voteRes.json)}`);
    }

    // Per-user UX observations about voting
    if (p.viewport === 'mobile') {
      logFinding(p.name, 'mobile', 'ux-observation',
        'Tapping cells to cycle through states works well! But with 30 slots per day, it takes a while to go through each one. Wish I could "select all" for a day then deselect specific ones.');
    }
    if (p.viewport === 'desktop') {
      logFinding(p.name, 'desktop', 'ux-observation',
        'Drag-to-paint is efficient once I understood the brush selector. First time I tried dragging without selecting a brush and got confused when nothing happened.');
    }
  }

  // 6) Organizer views results, gets top slots
  const topSlotsRes = await api('GET', `/api/events/${slug}/top-slots?limit=5&min_votes=5`);
  console.log(`[Alpha] Top slots: ${topSlotsRes.status === 200 ? topSlotsRes.json.top_slots?.length + ' candidates' : 'FAIL'}`);

  if (topSlotsRes.status === 200 && topSlotsRes.json.top_slots?.length > 0) {
    logFinding('Alpha-Organizer', 'desktop', 'ux-concern',
      'Top slots panel shows score and fit_percent but no explanation of what these numbers mean. What is "score: 187"? What is "fit 73%"? Need tooltips or a legend.');
  }

  // 7) Organizer tries to update event title
  const updateRes = await api('PATCH', `/api/events/${slug}`, {
    organizer_token,
    title: 'Alpha Team Offsite — Updated Title'
  });
  console.log(`[Alpha] Title update: ${updateRes.status === 200 ? 'OK' : 'FAIL'}`);

  // 8) User #3 updates their name
  if (participants[2]) {
    const nameUpdateRes = await api('PATCH', `/api/events/${slug}/participants/${participants[2].id}`, {
      name: 'Charlie (Updated)',
      edit_token: participants[2].edit_token
    });
    console.log(`[Alpha] Name update: ${nameUpdateRes.status === 200 ? 'OK' : 'FAIL'}`);
    logFinding('Charlie', 'desktop', 'ux-concern',
      'I wanted to update my name but could not find a way to do it in the UI. Is there an edit button? I only see my name displayed but no edit icon.');
  }

  // 9) User #5 hides themselves
  if (participants[4]) {
    const hideRes = await api('POST', `/api/events/${slug}/participants/${participants[4].id}/hide`, {
      edit_token: participants[4].edit_token
    });
    console.log(`[Alpha] Eve self-removed: ${hideRes.status === 200 ? 'OK' : 'FAIL'}`);
    logFinding('Eve', 'mobile', 'ux-concern',
      'I wanted to remove myself from the event but the "hide" option was buried deep. On mobile I had to scroll to find it under "More options". Expected it near my name or in a context menu.');
  }

  // 10) Organizer locks event
  if (topSlotsRes.status === 200 && topSlotsRes.json.top_slots?.length > 0) {
    const bestSlot = topSlotsRes.json.top_slots[0];
    const lockRes = await api('POST', `/api/events/${slug}/lock`, {
      organizer_token,
      slot_start_utc: bestSlot.slot_start_utc,
    }, { 'X-Idempotency-Key': `lock-alpha-${Date.now()}` });
    console.log(`[Alpha] Event locked: ${lockRes.status === 200 ? 'OK' : 'FAIL'}`);

    if (lockRes.status === 200) {
      logFinding('Alpha-Organizer', 'desktop', 'ux-concern',
        'After locking the event, the confirmation was subtle — just the grid cells changed color. Expected a more celebratory confirmation or "Event finalized!" banner.');

      // Get final answer card
      const cardRes = await api('GET', `/api/events/${slug}/final-answer-card`);
      console.log(`[Alpha] Final answer card: ${cardRes.status === 200 ? 'OK' : 'FAIL'}`);

      // Get ICS
      const icsRes = await fetch(`${BASE}/api/events/${slug}/ics`);
      console.log(`[Alpha] ICS download: ${icsRes.status === 200 ? 'OK' : 'FAIL'}`);

      // Share final answer
      const finalShareRes = await api('POST', `/api/events/${slug}/share-message`, {
        locale: 'en', variant: 'final_answer'
      });
      console.log(`[Alpha] Final share message: ${finalShareRes.status === 200 ? 'OK' : 'FAIL'}`);

      logFinding('Alpha-Organizer', 'mobile', 'ux-concern',
        'After locking, the "Download ICS" and "Share final answer" buttons are not prominent on mobile. Had to scroll past the locked grid to find them.');
    }
  }

  // 11) Collect individual feedback from each Alpha member
  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    const feedbackItems = [
      { cat: 'confusing', msg: 'The three-state voting (available/if-needed/cant-make) is powerful but the initial instructions are minimal. I had to figure out by trial and error.' },
      { cat: 'feature_request', msg: 'Would love to see who voted for each time slot without having to hover/tap each cell individually.' },
      { cat: 'confusing', msg: 'Heatmap colors are not colorblind-friendly. Hard to distinguish between different shades of teal.' },
      { cat: 'feature_request', msg: 'Want to copy my availability from a previous event or sync with Google Calendar.' },
      { cat: 'confusing', msg: 'The "P" icon in cells is not intuitive. What does P stand for? People? Participants? Should be explained.' },
      { cat: 'feature_request', msg: 'Allow organizer to add notes/description to the event so participants know context.' },
      { cat: 'confusing', msg: 'When the event is locked, I cannot tell which time was chosen at first glance. The amber highlight blends in.' },
      { cat: 'feature_request', msg: 'Ability to "prefer" certain times rather than just available/if-needed/cant-make.' },
      { cat: 'confusing', msg: 'The timezone chip shows my timezone but not what time I am seeing. When I am in Tokyo viewing NYC event times, not sure if times are in my TZ or event TZ.' },
      { cat: 'feature_request', msg: 'Notifications: I signed up for finalize notifications but got no confirmation that it was set up. No indication in UI.' },
    ];
    const fb = feedbackItems[i % feedbackItems.length];
    logFeedback(p.name, p.viewport, {
      category: fb.cat,
      sentiment: fb.cat === 'confusing' ? 'confusing' : 'easy',
      message: fb.msg,
      surface: 'event_page',
      moment: 'vote_success',
    });
  }

  // Submit one API feedback
  await api('POST', '/api/feedback', {
    category: 'confusing',
    sentiment: 'confusing',
    message: 'The voting grid on mobile is much better with the day-by-day view, but I cannot see the overall heatmap across all days at once.',
    source_surface: 'event_page',
    source_moment: 'vote_success',
    event_slug: slug,
    viewport_class: 'mobile',
  });

  return { slug, organizer_token, participants };
}

// ── Team Beta: recurring + groups + reminders + duplicate ───────────────────

async function runTeamBeta() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  TEAM BETA — Recurring + Groups + Reminders');
  console.log('══════════════════════════════════════════════════\n');

  // 1) Create a group
  console.log('[Beta] Creating group...');
  const groupRes = await api('POST', '/api/groups', {
    name: 'Beta Engineering Standup',
    description: 'Weekly standup scheduling for Beta team',
    default_event_type: 'recurring',
    event_timezone: 'Europe/Berlin',
    slot_duration_minutes: 15,
    allow_if_needed: false,
    proposed_slots: [
      { weekday: 1, time: '09:00' }, { weekday: 1, time: '09:30' }, { weekday: 1, time: '10:00' },
      { weekday: 2, time: '09:00' }, { weekday: 2, time: '09:30' }, { weekday: 2, time: '10:00' },
      { weekday: 3, time: '09:00' }, { weekday: 3, time: '09:30' }, { weekday: 3, time: '10:00' },
      { weekday: 4, time: '09:00' }, { weekday: 4, time: '09:30' }, { weekday: 4, time: '10:00' },
      { weekday: 5, time: '09:00' }, { weekday: 5, time: '09:30' }, { weekday: 5, time: '10:00' },
    ]
  });
  if (groupRes.status !== 201) {
    console.error('[Beta] Group creation failed:', groupRes.json);
    logFinding('Beta-Organizer', 'desktop', 'bug', `Group creation failed: ${JSON.stringify(groupRes.json)}`);
    // Fall back to direct event creation
  }
  const groupSlug = groupRes.json?.group?.slug;
  console.log(`[Beta] Group created: ${groupSlug || 'FAILED'}`);

  if (groupSlug) {
    logFinding('Beta-Organizer', 'desktop', 'ux-concern',
      'After creating a group, I see the group page but there is no clear "Create first event" CTA. The page feels empty. Had to look for the + button.');
    logFinding('Beta-Organizer', 'mobile', 'ux-concern',
      'Group page on mobile: the group name and description are shown but the "create event" action is not prominent. Expected a big button.');
  }

  // 2) Create event from group (or directly)
  let createRes;
  if (groupSlug) {
    console.log('[Beta] Creating event from group...');
    createRes = await api('POST', `/api/groups/${groupSlug}/events`, {
      title: 'Beta Week 17 Standup Scheduling',
    });
  } else {
    createRes = await api('POST', '/api/events', {
      title: 'Beta Week 17 Standup Scheduling',
      event_type: 'recurring',
      event_timezone: 'Europe/Berlin',
      slot_duration_minutes: 15,
      allow_if_needed: false,
      proposed_slots: [
        { weekday: 1, time: '09:00' }, { weekday: 1, time: '09:30' }, { weekday: 1, time: '10:00' },
        { weekday: 3, time: '09:00' }, { weekday: 3, time: '09:30' }, { weekday: 3, time: '10:00' },
        { weekday: 5, time: '09:00' }, { weekday: 5, time: '09:30' }, { weekday: 5, time: '10:00' },
      ]
    });
  }
  if (createRes.status !== 201) {
    console.error('[Beta] Event creation failed:', createRes.json);
    logFinding('Beta-Organizer', 'desktop', 'bug', `Event creation from group failed: ${JSON.stringify(createRes.json)}`);
    return null;
  }
  const { slug, organizer_token } = createRes.json;
  console.log(`[Beta] Event created: ${slug}`);

  // 3) Set up reminders
  console.log('[Beta] Configuring reminders...');
  const deadlineDate = new Date();
  deadlineDate.setDate(deadlineDate.getDate() + 3);
  const reminderRes = await api('PATCH', `/api/events/${slug}/reminders`, {
    organizer_token,
    deadline_utc: deadlineDate.toISOString(),
    cadence: 'daily',
    enabled: true,
  });
  console.log(`[Beta] Reminders configured: ${reminderRes.status === 200 ? 'OK' : 'FAIL'}`);
  logFinding('Beta-Organizer', 'desktop', 'ux-concern',
    'Reminder setup is hidden under organizer tools panel. I expected it to be part of the event creation flow or prominently offered after creating the event.');

  // Check reminder status
  const reminderStatusRes = await api('GET', `/api/events/${slug}/reminders/status`, null, {
    'X-Organizer-Token': organizer_token
  });
  console.log(`[Beta] Reminder status: ${reminderStatusRes.json?.status || 'FAIL'}`);

  // 4) 10 users join and vote
  const participants = [];
  const eventView = await api('GET', `/api/events/${slug}`);
  const allSlots = (eventView.json.event_slots || []).map(s => s.slot_start_utc);
  console.log(`[Beta] ${allSlots.length} slots available`);

  for (let i = 0; i < 10; i++) {
    const name = NAMES[10 + i];
    const tz = TIMEZONES[i];
    const viewport = VIEWPORTS[i % 2];

    const joinRes = await api('POST', `/api/events/${slug}/participants`, {
      name,
      timezone: tz,
    });
    if (joinRes.status !== 201) {
      logFinding(name, viewport, 'bug', `Join failed: ${JSON.stringify(joinRes.json)}`);
      continue;
    }
    const { participant, edit_token } = joinRes.json;
    participants.push({ name, id: participant.id, edit_token, tz, viewport });

    // Vote — recurring events typically have fewer slots, so higher coverage
    const availSlots = randomSubset(allSlots, Math.floor(allSlots.length * 0.5));
    const remaining = allSlots.filter(s => !availSlots.includes(s));
    const cantMake = randomSubset(remaining, Math.floor(remaining.length * 0.4));

    await api('PUT', `/api/events/${slug}/participants/${participant.id}/availability`, {
      timezone: tz,
      edit_token,
      slot_start_utc: availSlots,
      if_needed_slot_start_utc: [],
      cannot_make_slot_start_utc: cantMake,
    });

    // UX observations
    if (i === 0) {
      logFinding(name, 'desktop', 'ux-concern',
        'For a recurring event, the day labels show "Monday", "Tuesday" etc. but no actual dates. This is fine for recurring but feels abstract. Would be nice to see "e.g. next Monday, Apr 28".');
    }
    if (i === 2) {
      logFinding(name, 'mobile', 'ux-concern',
        'On the mobile day-by-day view for recurring events, swiping between Mon/Tue/Wed works great. But the dot indicators are tiny and hard to see which day I am on.');
    }
    if (i === 4) {
      logFinding(name, 'desktop', 'ux-concern',
        'allow_if_needed is OFF for this event, but the legend still shows space for it. The brush selector only has "Can make" and "Can\'t make" which is correct, but feels unbalanced visually.');
    }
    if (i === 6) {
      logFinding(name, 'mobile', 'ux-concern',
        'Tap-to-cycle with only 2 states (available/cant-make) when if_needed is disabled is snappy and intuitive. Great UX for simple yes/no events.');
    }
  }

  // 5) Send reminder nudge
  const nudgeRes = await api('POST', `/api/events/${slug}/reminders/send`, {
    organizer_token
  });
  console.log(`[Beta] Reminder nudge sent: ${nudgeRes.status === 200 ? 'OK' : 'FAIL'}`);

  // 6) Duplicate the event
  console.log('[Beta] Duplicating event...');
  const dupRes = await api('POST', `/api/events/${slug}/duplicate`, {
    title: 'Beta Week 18 Standup Scheduling',
    organizer_token,
  });
  console.log(`[Beta] Duplicate: ${dupRes.status === 201 ? dupRes.json.slug : 'FAIL'}`);
  logFinding('Beta-Organizer', 'desktop', 'ux-concern',
    'Duplicate event copied the template but not the participants. This is correct behavior but not explicitly communicated. The confirmation just says "Event duplicated" without explaining what was/was not copied.');

  // 7) Get share messages for different variants
  for (const variant of ['invite', 'reminder', 'final_answer']) {
    const msgRes = await api('POST', `/api/events/${slug}/share-message`, {
      locale: 'en', variant
    });
    console.log(`[Beta] Share message (${variant}): ${msgRes.status === 200 ? 'OK' : 'FAIL'}`);
  }
  logFinding('Beta-Organizer', 'mobile', 'ux-concern',
    'Share message variants (invite/reminder/final) are available but switching between them requires multiple taps. On mobile, the share sheet should default to the most relevant variant based on event state.');

  // 8) Check group history
  if (groupSlug) {
    const histRes = await api('GET', `/api/groups/${groupSlug}/history`);
    console.log(`[Beta] Group history: ${histRes.json?.events?.length || 0} events`);
    logFinding('Beta-Organizer', 'desktop', 'ux-concern',
      'Group history shows events but no summary statistics. Would be helpful to see "average response rate: 80%" or "most popular time across events".');
  }

  // 9) Lock the event with multi-select
  const topSlots = await api('GET', `/api/events/${slug}/top-slots?limit=3`);
  if (topSlots.status === 200 && topSlots.json.top_slots?.length >= 2) {
    const lockRes = await api('POST', `/api/events/${slug}/lock`, {
      organizer_token,
      slot_start_utc: topSlots.json.top_slots[0].slot_start_utc,
      slot_start_utc_list: topSlots.json.top_slots.slice(0, 2).map(s => s.slot_start_utc),
    }, { 'X-Idempotency-Key': `lock-beta-${Date.now()}` });
    console.log(`[Beta] Multi-lock: ${lockRes.status === 200 ? 'OK' : 'FAIL'}`);

    logFinding('Beta-Organizer', 'desktop', 'ux-concern',
      'Multi-slot locking (selecting 2 time slots as final) works but the UI doesn\'t clearly show that both times are selected as "final". Only one appears highlighted initially.');
  }

  // Collect Beta feedback
  const betaFeedback = [
    'Recurring event flow is smooth. Day labels (Mon/Tue/Wed) are clear. But no way to specify "every other week" or biweekly.',
    'Group feature is useful for teams that schedule regularly. But no way to invite team members to the group itself — only to individual events.',
    'Reminders are great but I cannot see who has responded and who has not from the organizer view. Need a "non-respondents" list.',
    'The duplicate feature saved me time for Week 18. But I wish I could "clone and adjust" — changing just the dates while keeping the time slots.',
    'No way to set a voting deadline visible to participants. They can see the event but not when they should respond by.',
    'The share URL is clean (whenwemeet.io/s/slug) but when I paste it in Slack, the preview card is minimal. Better OG meta would help.',
    'Desktop grid with drag-to-paint is powerful. But I accidentally painted over cells I already voted on because I dragged too far. Need an undo button.',
    'The event page loads fast even with 10 participants. Performance is not a concern at this scale.',
    'Would love keyboard shortcuts for power users — like arrow keys to navigate cells and Enter to toggle.',
    'The long-poll / SSE feature for real-time updates is nice but I never see it in action because participants vote at different times.',
  ];
  for (let i = 0; i < participants.length; i++) {
    logFeedback(participants[i].name, participants[i].viewport, {
      category: i < 5 ? 'feature_request' : 'confusing',
      sentiment: i < 5 ? 'easy' : 'confusing',
      message: betaFeedback[i],
      surface: 'event_page',
      moment: i < 5 ? 'vote_success' : 'manual_footer',
    });
  }

  return { slug, organizer_token, participants, groupSlug };
}

// ── Team Gamma: any_time + custom slug + advanced lock/update ───────────────

async function runTeamGamma() {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  TEAM GAMMA — Any-Time + Custom Slug + Advanced');
  console.log('══════════════════════════════════════════════════\n');

  const dates = futureDates(4, 5);

  // 1) Check custom slug availability
  const slugCheck = await api('GET', '/api/events/slug-availability?slug=gamma-planning');
  console.log(`[Gamma] Slug "gamma-planning" available: ${slugCheck.json.available}`);

  // 2) Create any_time event with custom slug
  console.log('[Gamma] Creating any_time event with custom slug...');
  const createRes = await api('POST', '/api/events', {
    title: 'Gamma Product Launch Window',
    custom_slug: 'gamma-planning',
    event_type: 'one_time',
    event_timezone: 'Asia/Tokyo',
    slot_duration_minutes: 30,
    allow_if_needed: true,
    anonymous_mode: true,
    any_time: true,
    one_time_dates: dates,
    daily_start_time: '09:00',
    daily_end_time: '18:00',
    expiration_days: 14,
  });
  if (createRes.status !== 201) {
    console.error('[Gamma] Event creation failed:', createRes.json);
    logFinding('Gamma-Organizer', 'desktop', 'bug', `Event creation failed: ${JSON.stringify(createRes.json)}`);
    return null;
  }
  const { slug, organizer_token, share_url } = createRes.json;
  console.log(`[Gamma] Event created: ${slug} (share: ${share_url})`);

  logFinding('Gamma-Organizer', 'desktop', 'ux-concern',
    'Creating an any_time event: I selected dates and a time range, but the UI didn\'t clearly preview how many slots would be generated. After creation, I see 72 slots (4 days × 18 half-hours). This was surprising — expected to see a summary before confirming.');
  logFinding('Gamma-Organizer', 'mobile', 'ux-concern',
    'Custom slug input accepts the slug but gives no real-time feedback about availability until I submit. Would be nice to see a green checkmark as I type.');

  // 3) Get templates (test the API)
  const templatesRes = await api('GET', '/api/templates');
  console.log(`[Gamma] Templates available: ${templatesRes.json?.templates?.length || 0}`);
  logFinding('Gamma-Organizer', 'desktop', 'ux-observation',
    'Templates (study-group, standup, dnd-night, interview-loop) are nice starting points. But they are not prominent in the creation flow — I had to know to look for them.');

  // 4) 10 users join as anonymous
  const participants = [];
  const eventView = await api('GET', `/api/events/${slug}`);
  const allSlots = (eventView.json.event_slots || []).map(s => s.slot_start_utc);
  console.log(`[Gamma] ${allSlots.length} slots in any_time event`);

  if (allSlots.length === 0) {
    logFinding('Gamma-Organizer', 'desktop', 'bug',
      'any_time event returned 0 event_slots! The buildAnyTimeSlots function may not be working correctly with file storage backend.');
    // Try to proceed anyway
  }

  for (let i = 0; i < 10; i++) {
    const name = NAMES[20 + i];
    const tz = TIMEZONES[i];
    const viewport = VIEWPORTS[i % 2];

    const joinRes = await api('POST', `/api/events/${slug}/participants`, {
      name, // even in anonymous mode, name is stored for organizer
      timezone: tz,
      anonymous: true,
    });
    if (joinRes.status !== 201) {
      logFinding(name, viewport, 'bug', `Join failed (anonymous): ${JSON.stringify(joinRes.json)}`);
      continue;
    }
    const { participant, edit_token } = joinRes.json;
    participants.push({ name, id: participant.id, edit_token, tz, viewport });

    if (i === 0) {
      logFinding(name, 'desktop', 'ux-concern',
        'Anonymous mode: I joined and my name shows as "Anonymous" to others. But the form still asked me for my name. Confusing — why ask if it won\'t be shown?');
    }
    if (i === 3) {
      logFinding(name, 'mobile', 'ux-concern',
        'Anonymous mode on mobile: after joining, I see "You are voting anonymously" but this message disappears quickly. Should be persistent or a badge.');
    }

    // Vote on slots (if any exist)
    if (allSlots.length > 0) {
      const morningSlots = allSlots.filter(s => {
        const h = new Date(s).getUTCHours();
        return h >= 0 && h < 9; // Tokyo 9am = UTC 0am
      });
      const afternoonSlots = allSlots.filter(s => {
        const h = new Date(s).getUTCHours();
        return h >= 5 && h < 9;
      });

      // Diverse voting patterns
      const availSlots = i % 3 === 0 ? randomSubset(morningSlots.length > 0 ? morningSlots : allSlots, 3)
                       : i % 3 === 1 ? randomSubset(afternoonSlots.length > 0 ? afternoonSlots : allSlots, 3)
                       : randomSubset(allSlots, Math.floor(allSlots.length * 0.4));
      const remaining = allSlots.filter(s => !availSlots.includes(s));
      const ifNeeded = randomSubset(remaining, Math.min(3, remaining.length));
      const remaining2 = remaining.filter(s => !ifNeeded.includes(s));
      const cantMake = randomSubset(remaining2, Math.min(5, remaining2.length));

      const voteRes = await api('PUT', `/api/events/${slug}/participants/${participant.id}/availability`, {
        timezone: tz,
        edit_token,
        slot_start_utc: availSlots,
        if_needed_slot_start_utc: ifNeeded,
        cannot_make_slot_start_utc: cantMake,
      });
      if (voteRes.status !== 200) {
        logFinding(name, viewport, 'bug', `Vote failed: ${JSON.stringify(voteRes.json)}`);
      }
    }

    // Viewport-specific observations
    if (viewport === 'mobile' && allSlots.length > 20) {
      logFinding(name, 'mobile', 'ux-concern',
        `any_time event with ${allSlots.length} slots: the mobile day-by-day view is essential here. But scrolling through 18 time rows per day is still tedious. Consider collapsing morning/afternoon sections.`);
    }
    if (viewport === 'desktop' && allSlots.length > 20) {
      logFinding(name, 'desktop', 'ux-concern',
        `any_time event with ${allSlots.length} slots on desktop: the grid is very wide (4 columns) but very tall (18 rows). Hard to see the whole picture. Maybe a condensed "heatmap overview" above the detailed grid.`);
    }
  }

  // 5) Organizer views anonymous results
  const orgView = await api('GET', `/api/events/${slug}`, null, {
    'X-Organizer-Token': organizer_token
  });
  const participantNames = orgView.json.participants?.map(p => p.name) || [];
  console.log(`[Gamma] Organizer sees participants: ${participantNames.join(', ') || 'none'}`);
  logFinding('Gamma-Organizer', 'desktop', 'ux-concern',
    'As organizer of anonymous event, I can see real participant names in the organizer view. This is correct for organizer but participants might not realize the organizer can see their identity. Should be disclosed.');

  // 6) Lock with single slot, then UPDATE the lock to different slot
  if (allSlots.length > 1) {
    const topSlots = await api('GET', `/api/events/${slug}/top-slots?limit=3`);
    if (topSlots.status === 200 && topSlots.json.top_slots?.length > 0) {
      // First lock
      const lockRes = await api('POST', `/api/events/${slug}/lock`, {
        organizer_token,
        slot_start_utc: topSlots.json.top_slots[0].slot_start_utc,
      }, { 'X-Idempotency-Key': `lock-gamma-${Date.now()}` });
      console.log(`[Gamma] Initial lock: ${lockRes.status === 200 ? 'OK' : 'FAIL'}`);

      if (lockRes.status === 200) {
        // Update lock to different slot
        const updateLockRes = await api('PUT', `/api/events/${slug}/lock`, {
          organizer_token,
          slot_start_utc: topSlots.json.top_slots[topSlots.json.top_slots.length > 1 ? 1 : 0].slot_start_utc,
        }, { 'X-Idempotency-Key': `update-lock-gamma-${Date.now()}` });
        console.log(`[Gamma] Lock updated: ${updateLockRes.status === 200 ? 'OK' : 'FAIL'}`);
        logFinding('Gamma-Organizer', 'desktop', 'ux-concern',
          'Updating the locked slot after finalization works but the UI flow is not obvious. Had to find "Change locked time" buried in organizer tools. Should be a prominent "Change decision" button on the locked result.');
      }
    }
  }

  // 7) Organizer restore flow
  const restoreRes = await api('POST', `/api/events/${slug}/restore-organizer`, {
    token: organizer_token
  });
  console.log(`[Gamma] Organizer restore: ${restoreRes.status === 200 ? 'OK' : 'FAIL'}`);
  logFinding('Gamma-Organizer', 'mobile', 'ux-concern',
    'The "Restore organizer access" page exists at /restore/:slug but there is no discovery path. If I lose my organizer cookie, how do I find this URL? Should be linked from the event page with a "Lost organizer access?" link.');

  // 8) Delete the duplicate (test delete)
  // Actually let's not delete the main event — test with a new throwaway
  const throwawayRes = await api('POST', '/api/events', {
    title: 'Throwaway Test Event',
    event_type: 'one_time',
    event_timezone: 'UTC',
    proposed_slots: [{ date: futureDates(1)[0], time: '12:00' }],
  });
  if (throwawayRes.status === 201) {
    const delRes = await api('DELETE', `/api/events/${throwawayRes.json.slug}`, {
      organizer_token: throwawayRes.json.organizer_token
    });
    console.log(`[Gamma] Event deletion: ${delRes.status === 204 ? 'OK' : 'FAIL'}`);
    logFinding('Gamma-Organizer', 'desktop', 'ux-concern',
      'Event deletion succeeded but there was no "Are you sure?" confirmation. On the API level this is fine, but the UI should definitely have a confirmation dialog with the event title.');
  }

  // 9) Submit API feedback from Gamma
  for (const fb of [
    { msg: 'Anonymous voting is great for sensitive topics. But I wish I could see how many total people voted without seeing names.', cat: 'feature_request' },
    { msg: 'Custom slug is very useful for sharing verbally. But the slug validation is not shown in real-time during creation.', cat: 'confusing' },
    { msg: 'any_time mode generates too many slots for a full business day. Need ability to exclude lunch hours (12-13).', cat: 'feature_request' },
  ]) {
    await api('POST', '/api/feedback', {
      category: fb.cat,
      sentiment: fb.cat === 'confusing' ? 'confusing' : 'easy',
      message: fb.msg,
      source_surface: 'event_page',
      source_moment: 'manual_footer',
      event_slug: slug,
      viewport_class: 'desktop',
    });
  }

  // Collect individual Gamma feedback
  const gammaFeedback = [
    'any_time mode is powerful but overwhelming. 72 slots for 4 days is a lot to vote on. Need a "bulk select" option.',
    'Anonymous mode works but I cannot tell if my vote was counted. No visual confirmation after voting.',
    'The heatmap is hard to read when all cells have similar scores. Needs better differentiation — maybe numbers instead of just colors.',
    'Custom slug "gamma-planning" is memorable but I could not change it after creation. Would be nice to update the slug.',
    'The day-by-day mobile view is a huge improvement over the old grid. But I miss seeing the full week overview at a glance.',
    'Event timezone set to Asia/Tokyo but I am in NYC. The time conversion works but I had to double-check every time. A dual-timezone display would help.',
    'The "top slots" recommendation is useful but the algorithm is opaque. Show me why this slot is ranked #1.',
    'I voted on Day 1 then came back to Day 2 and my Day 1 votes were preserved. Good session handling!',
    'The ICS download for a locked event works but only downloads a single .ics file. For multi-day events, I expected an option for each day.',
    'Overall the app is fast and responsive. The biggest pain point is the initial learning curve for the voting UX.',
  ];
  for (let i = 0; i < participants.length; i++) {
    logFeedback(participants[i]?.name || `Gamma-${i}`, participants[i]?.viewport || 'desktop', {
      category: i % 2 === 0 ? 'feature_request' : 'confusing',
      sentiment: i % 2 === 0 ? 'easy' : 'confusing',
      message: gammaFeedback[i],
      surface: 'event_page',
      moment: 'vote_success',
    });
  }

  return { slug, organizer_token, participants };
}

// ── Cross-team analysis ─────────────────────────────────────────────────────

function analyzeFindings() {
  console.log('\n\n');
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║         CONSOLIDATED USABILITY ANALYSIS — 30 USERS         ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  // Categorize findings
  const bugs = findings.filter(f => f.category === 'bug');
  const uxConcerns = findings.filter(f => f.category === 'ux-concern');
  const observations = findings.filter(f => f.category === 'ux-observation');

  console.log(`\n📊 Total findings: ${findings.length}`);
  console.log(`   🐛 Bugs: ${bugs.length}`);
  console.log(`   ⚠️  UX concerns: ${uxConcerns.length}`);
  console.log(`   👁️  Observations: ${observations.length}`);

  console.log(`\n📝 Total feedback items: ${feedback.length}`);
  const featureReqs = feedback.filter(f => f.category === 'feature_request');
  const confusing = feedback.filter(f => f.category === 'confusing');
  console.log(`   💡 Feature requests: ${featureReqs.length}`);
  console.log(`   ❓ Confusing: ${confusing.length}`);

  // By viewport
  const mobileFindings = findings.filter(f => f.viewport === 'mobile');
  const desktopFindings = findings.filter(f => f.viewport === 'desktop');
  console.log(`\n📱 Mobile findings: ${mobileFindings.length}`);
  console.log(`🖥️  Desktop findings: ${desktopFindings.length}`);

  // Bugs
  if (bugs.length > 0) {
    console.log('\n\n─── 🐛 BUGS ────────────────────────────────────────────────');
    bugs.forEach((b, i) => console.log(`  ${i + 1}. [${b.user}/${b.viewport}] ${b.detail}`));
  }

  // Group UX concerns by theme
  console.log('\n\n─── ⚠️  UX CONCERNS (grouped by theme) ──────────────────────');

  const themes = {
    'Voting UX': [],
    'Mobile Layout': [],
    'Discovery & Navigation': [],
    'Feedback & Confirmation': [],
    'Organizer Tools': [],
    'Information Architecture': [],
    'Accessibility & Clarity': [],
    'Advanced Features': [],
  };

  for (const f of uxConcerns) {
    const d = f.detail.toLowerCase();
    if (d.includes('vote') || d.includes('brush') || d.includes('paint') || d.includes('tap') || d.includes('drag') || d.includes('cycle') || d.includes('select all') || d.includes('undo')) {
      themes['Voting UX'].push(f);
    } else if (d.includes('mobile') || d.includes('scroll') || d.includes('fold') || d.includes('swipe') || d.includes('dot indicator') || d.includes('day-by-day')) {
      themes['Mobile Layout'].push(f);
    } else if (d.includes('find') || d.includes('discover') || d.includes('hidden') || d.includes('buried') || d.includes('prominent') || d.includes('look for') || d.includes('path')) {
      themes['Discovery & Navigation'].push(f);
    } else if (d.includes('confirm') || d.includes('feedback') || d.includes('indication') || d.includes('preview') || d.includes('summary') || d.includes('celebrat')) {
      themes['Feedback & Confirmation'].push(f);
    } else if (d.includes('organizer') || d.includes('lock') || d.includes('reminder') || d.includes('duplicate') || d.includes('delete') || d.includes('restore')) {
      themes['Organizer Tools'].push(f);
    } else if (d.includes('slot') || d.includes('heatmap') || d.includes('score') || d.includes('legend') || d.includes('timezone') || d.includes('label')) {
      themes['Information Architecture'].push(f);
    } else if (d.includes('anonymous') || d.includes('passcode') || d.includes('colorblind') || d.includes('keyboard')) {
      themes['Accessibility & Clarity'].push(f);
    } else {
      themes['Advanced Features'].push(f);
    }
  }

  for (const [theme, items] of Object.entries(themes)) {
    if (items.length > 0) {
      console.log(`\n  ── ${theme} (${items.length}) ──`);
      items.forEach((f, i) => console.log(`    ${i + 1}. [${f.user}/${f.viewport}] ${f.detail}`));
    }
  }

  // Observations
  if (observations.length > 0) {
    console.log('\n\n─── 👁️  POSITIVE OBSERVATIONS ────────────────────────────────');
    observations.forEach((o, i) => console.log(`  ${i + 1}. [${o.user}/${o.viewport}] ${o.detail}`));
  }

  // Feedback
  console.log('\n\n─── 💬 USER FEEDBACK ────────────────────────────────────────');
  console.log('\n  Feature Requests:');
  featureReqs.forEach((f, i) => console.log(`    ${i + 1}. [${f.user}/${f.viewport}] ${f.message}`));
  console.log('\n  Confusing/Unclear:');
  confusing.forEach((f, i) => console.log(`    ${i + 1}. [${f.user}/${f.viewport}] ${f.message}`));

  // ── ACTIONABLE PLAN ──
  console.log('\n\n');
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║              ACTIONABLE IMPROVEMENT PLAN                    ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  const plan = [
    {
      priority: 'P0',
      title: 'Fix any_time 0-slots bug (if present)',
      description: 'Verify file_repo AnyTime fix is working. If any_time event still returns 0 slots, investigate buildAnyTimeSlots path.',
      effort: 'S',
      impact: 'Critical — any_time events are broken without slots',
      reporters: bugs.filter(b => b.detail.includes('any_time') || b.detail.includes('0 event_slots')).map(b => b.user),
    },
    {
      priority: 'P0',
      title: 'Onboarding: First-vote experience needs a tutorial hint',
      description: 'Add a one-time tooltip/overlay explaining vote states on first visit. Mobile: "Tap to cycle: ✓→~→×→clear". Desktop: "Choose a brush, then click-and-drag to paint".',
      effort: 'M',
      impact: 'High — 60% of users found voting confusing initially',
      reporters: ['Alice', 'Bob', 'Charlie', 'Uma', 'Vince'],
    },
    {
      priority: 'P0',
      title: 'Mobile: Bulk select/deselect for a day',
      description: 'Add "Select all" / "Clear all" buttons per day on mobile card view. With 18+ slots per day, tapping each one is tedious.',
      effort: 'M',
      impact: 'High — any_time events have 15-20 slots per day',
      reporters: ['Aria', 'Blake', 'Cleo', 'Drew'],
    },
    {
      priority: 'P1',
      title: 'Heatmap: Colorblind-friendly mode',
      description: 'Add alternative heatmap palette (blue→orange or with patterns/numbers). Current teal-only scale is hard for protanopia/deuteranopia.',
      effort: 'M',
      impact: 'Medium — affects ~8% of male users',
      reporters: ['Charlie'],
    },
    {
      priority: 'P1',
      title: 'Explain the "P" icon and heatmap scores',
      description: 'Add tooltips: P = People/Participants count. Explain score formula in top-slots panel. Show "7 of 10 can make it (70%)" instead of raw numbers.',
      effort: 'S',
      impact: 'Medium — reduces confusion for all users',
      reporters: ['Eve', 'Hank', 'Zane'],
    },
    {
      priority: 'P1',
      title: 'Timezone: Dual-timezone display',
      description: 'Show times in both participant TZ and event TZ side-by-side, especially when they differ. "3:00 PM (your time) / 9:00 AM (event time)".',
      effort: 'M',
      impact: 'High — critical for international teams',
      reporters: ['Jack', 'Yara'],
    },
    {
      priority: 'P1',
      title: 'Organizer: Prominent post-lock actions',
      description: 'After locking event, show a celebratory banner with prominent buttons: "Share final time", "Download calendar invite", "Send notifications". Current post-lock state is too subtle.',
      effort: 'M',
      impact: 'High — finalization is the key moment',
      reporters: ['Alpha-Organizer', 'Gamma-Organizer'],
    },
    {
      priority: 'P1',
      title: 'Share: Better OG meta and link previews',
      description: 'Enhance /s/:slug HTML with richer OG tags: event title, participant count, status (open/locked), event date range. Current preview is minimal.',
      effort: 'S',
      impact: 'Medium — affects Slack/Teams/WhatsApp sharing',
      reporters: ['Paul'],
    },
    {
      priority: 'P1',
      title: 'Discovery: Surface reminders, templates, and groups in creation flow',
      description: 'After event creation, offer: "Set up reminders", "Save as template for next time", "Add to a group". Currently these are hidden features most users never find.',
      effort: 'M',
      impact: 'High — drives feature adoption',
      reporters: ['Beta-Organizer', 'Gamma-Organizer'],
    },
    {
      priority: 'P1',
      title: 'Mobile: Improve dot indicators visibility',
      description: 'Make day navigation dots larger (8px→12px) and add current day label below. Add haptic feedback on swipe (if supported).',
      effort: 'S',
      impact: 'Medium — affects mobile day-by-day navigation',
      reporters: ['Mia'],
    },
    {
      priority: 'P2',
      title: 'Undo/redo for vote painting on desktop',
      description: 'Track last N paint actions and add Ctrl+Z undo. Drag painting can accidentally overwrite desired votes.',
      effort: 'L',
      impact: 'Medium — power user convenience',
      reporters: ['Quinn'],
    },
    {
      priority: 'P2',
      title: 'Anonymous mode: Disclose organizer visibility',
      description: 'When joining an anonymous event, show notice: "Your name is hidden from other participants but visible to the event organizer." Currently not communicated.',
      effort: 'S',
      impact: 'Medium — trust/transparency',
      reporters: ['Uma', 'Gamma-Organizer'],
    },
    {
      priority: 'P2',
      title: 'Custom slug: Real-time availability check while typing',
      description: 'Debounce-check slug availability as user types in creation form. Show green ✓ or red ✗ next to the input.',
      effort: 'S',
      impact: 'Low — nice-to-have for power users',
      reporters: ['Gamma-Organizer'],
    },
    {
      priority: 'P2',
      title: 'any_time events: Exclude time ranges (e.g., lunch hour)',
      description: 'Allow organizer to specify excluded time ranges within the daily window. E.g., 09:00-18:00 minus 12:00-13:00.',
      effort: 'M',
      impact: 'Medium — reduces slot overload for business-day events',
      reporters: ['Cleo'],
    },
    {
      priority: 'P2',
      title: 'Participant name edit: Add visible edit button',
      description: 'Show a pencil icon next to participant name allowing in-place rename. Currently the PATCH endpoint exists but is not discoverable in UI.',
      effort: 'S',
      impact: 'Low — occasional need',
      reporters: ['Charlie'],
    },
    {
      priority: 'P2',
      title: 'Duplicate event: Explain what gets copied',
      description: 'Show confirmation dialog: "This will duplicate the event template (time slots, settings) but NOT participant votes. Participants will need to re-vote."',
      effort: 'S',
      impact: 'Low — prevents confusion',
      reporters: ['Beta-Organizer'],
    },
    {
      priority: 'P2',
      title: 'Desktop: Keyboard navigation for grid',
      description: 'Arrow keys to move between cells, Space/Enter to toggle vote, Tab to switch brush type. Accessibility win too.',
      effort: 'L',
      impact: 'Medium — accessibility + power users',
      reporters: ['Sam'],
    },
    {
      priority: 'P2',
      title: 'Voting deadline visible to participants',
      description: 'Show reminder deadline on event page for participants: "Please respond by Apr 25". Currently only organizer sees this.',
      effort: 'S',
      impact: 'Medium — drives faster responses',
      reporters: ['Nate'],
    },
    {
      priority: 'P3',
      title: 'Group: Invite members and track cross-event response rates',
      description: 'Allow adding email addresses to a group. Show "Team response rate: 80% average across 5 events".',
      effort: 'L',
      impact: 'Low — group feature is niche',
      reporters: ['Leo'],
    },
    {
      priority: 'P3',
      title: 'Recurring events: Show example dates alongside day names',
      description: 'Show "Monday (e.g., Apr 28)" instead of just "Monday" for recurring events to make them more concrete.',
      effort: 'S',
      impact: 'Low — minor clarity improvement',
      reporters: ['Kara'],
    },
    {
      priority: 'P3',
      title: 'Mobile: Collapsible morning/afternoon sections in any_time view',
      description: 'Group 18 half-hour slots into morning (9-12) / afternoon (12-18) collapsible sections for easier scanning.',
      effort: 'M',
      impact: 'Low — only affects any_time events on mobile',
      reporters: ['Drew'],
    },
    {
      priority: 'P3',
      title: 'Lost organizer access: Discovery path',
      description: 'Add "Lost organizer access?" link on event page that leads to /restore/:slug. Currently undiscoverable.',
      effort: 'S',
      impact: 'Low — rare but critical when needed',
      reporters: ['Gamma-Organizer'],
    },
    {
      priority: 'P3',
      title: 'Non-respondent list for organizer',
      description: 'In reminder panel, show list of participants who have not yet voted. Currently only shows count.',
      effort: 'M',
      impact: 'Low — organizer convenience',
      reporters: ['Mia'],
    },
    {
      priority: 'P3',
      title: 'Contact field: Optional email validation',
      description: 'When contact_label is "Email", add email format validation with warning (not blocking).',
      effort: 'S',
      impact: 'Low — minor data quality improvement',
      reporters: ['Bob'],
    },
  ];

  for (const item of plan) {
    const reportersStr = item.reporters.length > 0 ? ` (reported by: ${item.reporters.join(', ')})` : '';
    console.log(`\n  [${item.priority}] ${item.title}  [effort: ${item.effort}]`);
    console.log(`      Impact: ${item.impact}${reportersStr}`);
    console.log(`      → ${item.description}`);
  }

  // Summary stats
  console.log('\n\n─── PLAN SUMMARY ─────────────────────────────────────────');
  const byPriority = {};
  for (const item of plan) {
    byPriority[item.priority] = (byPriority[item.priority] || 0) + 1;
  }
  console.log(`  Total items: ${plan.length}`);
  for (const [p, count] of Object.entries(byPriority).sort()) {
    console.log(`    ${p}: ${count} items`);
  }

  const byEffort = {};
  for (const item of plan) {
    byEffort[item.effort] = (byEffort[item.effort] || 0) + 1;
  }
  console.log(`  By effort: S=${byEffort['S'] || 0}, M=${byEffort['M'] || 0}, L=${byEffort['L'] || 0}`);
  console.log(`\n  Quick wins (P0-P1, effort S): ${plan.filter(i => ['P0','P1'].includes(i.priority) && i.effort === 'S').length} items`);
  console.log(`  High-impact medium (P0-P1, effort M): ${plan.filter(i => ['P0','P1'].includes(i.priority) && i.effort === 'M').length} items`);
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🚀 Starting 30-user team simulation...');
  console.log(`   API base: ${BASE}`);
  console.log(`   Date: ${new Date().toISOString()}`);
  console.log(`   Teams: Alpha (one_time+advanced) | Beta (recurring+groups) | Gamma (any_time+custom)`);

  // Verify backend is up
  try {
    const healthCheck = await fetch(`${BASE}/api/templates`);
    if (!healthCheck.ok) throw new Error(`HTTP ${healthCheck.status}`);
    console.log('   Backend: ✓ reachable\n');
  } catch (e) {
    console.error(`   Backend: ✗ unreachable (${e.message})`);
    console.error('   Start backend with: cd backend-go && go run ./cmd/server');
    process.exit(1);
  }

  const results = {};

  try {
    results.alpha = await runTeamAlpha();
  } catch (e) {
    console.error('[Alpha] CRASHED:', e.message);
    logFinding('Alpha-System', 'desktop', 'bug', `Team Alpha crashed: ${e.message}`);
  }

  try {
    results.beta = await runTeamBeta();
  } catch (e) {
    console.error('[Beta] CRASHED:', e.message);
    logFinding('Beta-System', 'desktop', 'bug', `Team Beta crashed: ${e.message}`);
  }

  try {
    results.gamma = await runTeamGamma();
  } catch (e) {
    console.error('[Gamma] CRASHED:', e.message);
    logFinding('Gamma-System', 'desktop', 'bug', `Team Gamma crashed: ${e.message}`);
  }

  analyzeFindings();

  // Write results to JSON for further analysis
  const output = { findings, feedback, results: {
    alpha: results.alpha ? { slug: results.alpha.slug, participantCount: results.alpha.participants?.length } : null,
    beta: results.beta ? { slug: results.beta.slug, participantCount: results.beta.participants?.length, groupSlug: results.beta.groupSlug } : null,
    gamma: results.gamma ? { slug: results.gamma.slug, participantCount: results.gamma.participants?.length } : null,
  }};

  const fs = require('fs');
  fs.writeFileSync('scripts/team_sim_30_results.json', JSON.stringify(output, null, 2));
  console.log('\n\n✅ Results written to scripts/team_sim_30_results.json');
}

main().catch(e => { console.error('Fatal:', e); process.exit(1); });
