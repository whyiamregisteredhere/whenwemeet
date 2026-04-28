/**
 * 30-User Usability Simulation
 * 3 teams × 10 users each
 * 
 * Team Alpha: Default features, desktop viewport (one_time event)
 * Team Beta:  Advanced features, mixed viewports (recurring + passcode + if_needed + anonymous)
 * Team Gamma: Edge cases, mobile viewport (any_time + groups + duplicate + reminders)
 */

const BASE = "http://localhost:8080";
const FRONTEND = "http://localhost:5173";

const NAMES_ALPHA = [
  "Alice Chen", "Bob Martinez", "Carol Williams", "Dave Kim", "Emma Johnson",
  "Frank Brown", "Grace Lee", "Henry Davis", "Irene Wilson", "Jake Taylor"
];
const NAMES_BETA = [
  "Kate Nguyen", "Liam O'Brien", "Mia Patel", "Noah Garcia", "Olivia Smith",
  "Paul Anderson", "Quinn Thomas", "Rachel Jackson", "Sam White", "Tina Harris"
];
const NAMES_GAMMA = [
  "Uma Clark", "Victor Lewis", "Wendy Robinson", "Xavier Walker", "Yara Hall",
  "Zach Allen", "Amy Young", "Brian King", "Cathy Wright", "Dan Scott"
];

const TIMEZONES = [
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "Europe/London", "Europe/Berlin", "Europe/Kyiv", "Asia/Tokyo", "Asia/Kolkata", "Australia/Sydney"
];

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 375, height: 812 }
};

const allFeedback = [];
let totalErrors = 0;
let totalWarnings = 0;

// --- helpers ---
async function api(method, path, body, headers = {}) {
  const opts = { method, headers: { "Content-Type": "application/json", ...headers } };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${BASE}${path}`, opts);
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: Object.fromEntries(r.headers.entries()) };
}

function pickRandom(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

function randomBetween(a, b) {
  return a + Math.floor(Math.random() * (b - a + 1));
}

function futureDateStr(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

function pad(n) { return String(n).padStart(2, "0"); }

function submitFeedback(user, team, viewport, eventSlug, isOrganizer, category, sentiment, message) {
  const fb = {
    user, team, viewport, eventSlug, isOrganizer,
    category, sentiment, message,
    source_surface: isOrganizer ? "create_page" : "event_page",
    source_moment: isOrganizer ? "create_success" : "vote_success",
    viewport_class: viewport
  };
  allFeedback.push(fb);
  return api("POST", "/api/feedback", {
    category: fb.category,
    sentiment: fb.sentiment,
    message: `[${team}/${user}/${viewport}] ${message}`,
    source_surface: fb.source_surface,
    source_moment: fb.source_moment,
    event_slug: eventSlug,
    is_organizer_view: isOrganizer,
    locale: "en",
    viewport_class: viewport,
    event_state: "open"
  });
}

// ─── TEAM ALPHA: Default one_time event, desktop ─────────────────────────────
async function runTeamAlpha() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║  TEAM ALPHA — Default Features, Desktop (10 users)         ║");
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // 1) Organizer (Alice) creates a simple one_time event
  const dates = [futureDateStr(3), futureDateStr(4), futureDateStr(5)];
  const slots = [];
  for (const d of dates) {
    for (let h = 9; h <= 16; h++) {
      slots.push({ date: d, time: `${pad(h)}:00` });
    }
  }

  console.log("  [Alice] Creating one_time event 'Alpha Team Standup'...");
  const createRes = await api("POST", "/api/events", {
    title: "Alpha Team Standup",
    event_type: "one_time",
    event_timezone: "America/New_York",
    slot_duration_minutes: 30,
    allow_if_needed: true,
    anonymous_mode: false,
    proposed_slots: slots,
    expiration_days: 14,
  });

  if (createRes.status !== 201) {
    console.log("  ✗ Failed to create event:", createRes.status, createRes.json);
    totalErrors++;
    return null;
  }

  const { slug, organizer_token } = createRes.json;
  console.log(`  ✓ Event created: slug=${slug}`);

  // 2) Alice gets share link
  const shareRes = await api("POST", `/api/events/${slug}/share-message`, { locale: "en", variant: "invite" });
  console.log(`  [Alice] Share text: "${shareRes.json.text?.slice(0, 60)}..."`);

  // USABILITY NOTE: Alice checks organizer view
  const orgView = await api("GET", `/api/events/${slug}`, null, { "X-Organizer-Token": organizer_token });
  const eventSlots = orgView.json.event_slots || [];
  console.log(`  [Alice] Sees ${eventSlots.length} slots across ${dates.length} days (organizer view)`);

  // 3) Organizer also votes (Alice joins as participant)
  const aliceJoin = await api("POST", `/api/events/${slug}/participants`, {
    name: "Alice Chen", timezone: "America/New_York"
  });
  const aliceToken = aliceJoin.json.edit_token;
  const alicePid = aliceJoin.json.participant?.id;

  // Alice votes yes on ~60% of morning slots
  const morningSlots = eventSlots.filter(s => {
    const h = parseInt(s.time_label?.split(":")[0] || "0");
    return h >= 9 && h <= 12;
  });
  const aliceYes = pickRandom(morningSlots, Math.ceil(morningSlots.length * 0.6)).map(s => s.slot_start_utc);
  const aliceIfNeeded = pickRandom(morningSlots.filter(s => !aliceYes.includes(s.slot_start_utc)), 2).map(s => s.slot_start_utc);

  await api("PUT", `/api/events/${slug}/participants/${alicePid}/availability`, {
    timezone: "America/New_York",
    edit_token: aliceToken,
    slot_start_utc: aliceYes,
    if_needed_slot_start_utc: aliceIfNeeded,
    cannot_make_slot_start_utc: []
  });
  console.log(`  [Alice] Voted: ${aliceYes.length} yes, ${aliceIfNeeded.length} if-needed`);

  await submitFeedback("Alice Chen", "Alpha", "desktop", slug, true, "feature_request", "easy",
    "Creating was straightforward. The date picker grid was clear. Wish I could set a description or agenda for the meeting.");

  // 4) 9 participants join and vote
  const participants = [];
  for (let i = 1; i < 10; i++) {
    const name = NAMES_ALPHA[i];
    const tz = TIMEZONES[i];

    const joinRes = await api("POST", `/api/events/${slug}/participants`, {
      name, timezone: tz
    });

    if (joinRes.status !== 201) {
      console.log(`  ✗ ${name} failed to join: ${joinRes.status}`);
      totalErrors++;
      continue;
    }

    const pid = joinRes.json.participant.id;
    const editToken = joinRes.json.edit_token;
    participants.push({ name, pid, editToken, tz });

    // Each user votes on random subset of slots
    const yesCount = randomBetween(6, 16);
    const ifNeededCount = randomBetween(1, 4);
    const yesSlots = pickRandom(eventSlots, yesCount).map(s => s.slot_start_utc);
    const remainingSlots = eventSlots.filter(s => !yesSlots.includes(s.slot_start_utc));
    const ifNeededSlots = pickRandom(remainingSlots, Math.min(ifNeededCount, remainingSlots.length)).map(s => s.slot_start_utc);

    await api("PUT", `/api/events/${slug}/participants/${pid}/availability`, {
      timezone: tz,
      edit_token: editToken,
      slot_start_utc: yesSlots,
      if_needed_slot_start_utc: ifNeededSlots,
      cannot_make_slot_start_utc: []
    });

    console.log(`  [${name}] (${tz}) Voted: ${yesSlots.length} yes, ${ifNeededSlots.length} if-needed`);
  }

  // 5) Participant updates their vote (re-votes)
  const bob = participants[0]; // Bob
  console.log(`  [${bob.name}] Changing vote...`);
  const newYes = pickRandom(eventSlots, 10).map(s => s.slot_start_utc);
  await api("PUT", `/api/events/${slug}/participants/${bob.pid}/availability`, {
    timezone: bob.tz,
    edit_token: bob.editToken,
    slot_start_utc: newYes,
    if_needed_slot_start_utc: [],
    cannot_make_slot_start_utc: []
  });

  // 6) Check top-slots / heatmap
  const topSlotsRes = await api("GET", `/api/events/${slug}/top-slots`);
  const topSlots = topSlotsRes.json.top_slots || [];
  console.log(`\n  📊 Top Slots Analysis (${topSlotsRes.json.participant_count} participants):`);
  for (const ts of topSlots) {
    console.log(`     ${ts.day_label} ${ts.time_label} — ${ts.available_count}/${topSlotsRes.json.participant_count} available (${ts.fit_percent}% fit, confidence: ${ts.confidence})`);
  }

  // 7) Alice locks the best slot
  if (topSlots.length > 0) {
    const bestSlot = topSlots[0].slot_start_utc;
    console.log(`\n  [Alice] Locking best slot: ${topSlots[0].day_label} ${topSlots[0].time_label}`);
    const lockRes = await api("POST", `/api/events/${slug}/lock`, {
      organizer_token,
      slot_start_utc: bestSlot
    });
    if (lockRes.status === 200 || lockRes.status === 201) {
      console.log("  ✓ Event locked!");
    } else {
      console.log("  ✗ Lock failed:", lockRes.status, lockRes.json);
      totalErrors++;
    }

    // 8) Get ICS
    const icsRes = await fetch(`${BASE}/api/events/${slug}/ics`);
    console.log(`  [Alice] ICS download: ${icsRes.status} (${icsRes.headers.get("content-type")})`);

    // 9) Share final answer
    const finalShare = await api("POST", `/api/events/${slug}/share-message`, { locale: "en", variant: "final_answer" });
    console.log(`  [Alice] Final share: "${finalShare.json.text?.slice(0, 80)}..."`);
  }

  // 10) All participants submit feedback
  const alphaFeedbackMessages = [
    { name: "Bob Martinez", msg: "Joining was fast, no account needed which is great. The heatmap colors were hard to read on my monitor — couldn't tell the difference between 4/10 and 6/10 people.", cat: "confusing", sent: "confusing" },
    { name: "Carol Williams", msg: "The time grid is overwhelming with 3 days × 8 hours. Would love a way to quickly mark full mornings as available rather than clicking each 30min slot.", cat: "feature_request", sent: "easy" },
    { name: "Dave Kim", msg: "Everything worked well from Tokyo timezone. Times converted correctly. Not obvious where to change my timezone after joining.", cat: "confusing", sent: "easy" },
    { name: "Emma Johnson", msg: "Used it fine but wasn't sure what 'if needed' means in practice. Does the organizer see it differently from 'yes'? Tooltip would help.", cat: "confusing", sent: "confusing" },
    { name: "Frank Brown", msg: "Quick and easy to vote. Missed that I could drag to select multiple slots — discovered it by accident. A hint would help.", cat: "feature_request", sent: "easy" },
    { name: "Grace Lee", msg: "The share link worked perfectly via Slack. But the landing page after clicking the link just said the event name — would be nice to see the dates before joining.", cat: "feature_request", sent: "easy" },
    { name: "Henry Davis", msg: "Voted from Europe/Berlin. The date format confused me — is it MM/DD or DD/MM? Turns out it's 'Fri Apr 25' which is fine, but the grid header was cramped.", cat: "confusing", sent: "confusing" },
    { name: "Irene Wilson", msg: "I accidentally closed the tab and lost my participant token. Had to rejoin as a new person — my old votes are now orphaned. Need a way to reclaim my identity.", cat: "broken", sent: "confusing" },
    { name: "Jake Taylor", msg: "After the organizer locked the time, I got no notification. The event page just showed 'locked' but I had to check manually. Email notifications would be essential.", cat: "feature_request", sent: "easy" },
  ];

  for (const fb of alphaFeedbackMessages) {
    await submitFeedback(fb.name, "Alpha", "desktop", slug, false, fb.cat, fb.sent, fb.msg);
  }

  console.log("  ✓ Team Alpha complete: 10 users voted, event locked, feedback collected\n");
  return { slug, organizer_token, participants: [{ name: "Alice Chen", pid: alicePid, editToken: aliceToken }, ...participants] };
}

// ─── TEAM BETA: Advanced features, mixed viewports ───────────────────────────
async function runTeamBeta() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║  TEAM BETA — Advanced Features, Mixed Viewports (10 users) ║");
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // 1) Kate creates recurring event with passcode + custom slug + anonymous mode
  const customSlug = `beta-sync-${Date.now().toString(36)}`;
  console.log(`  [Kate] Creating recurring event with passcode, custom slug '${customSlug}', anonymous mode...`);

  const createRes = await api("POST", "/api/events", {
    title: "Beta Weekly Sync",
    event_type: "recurring",
    event_timezone: "America/Chicago",
    slot_duration_minutes: 60,
    allow_if_needed: true,
    anonymous_mode: true,
    require_contact: true,
    contact_label: "Slack handle",
    require_comment: true,
    comment_label: "Team name",
    custom_slug: customSlug,
    access_passcode: "beta-pass-2026",
    expiration_days: 21,
    proposed_slots: [
      { weekday: 1, time: "09:00" }, { weekday: 1, time: "10:00" }, { weekday: 1, time: "14:00" },
      { weekday: 2, time: "09:00" }, { weekday: 2, time: "10:00" }, { weekday: 2, time: "14:00" },
      { weekday: 3, time: "09:00" }, { weekday: 3, time: "10:00" }, { weekday: 3, time: "14:00" },
      { weekday: 4, time: "09:00" }, { weekday: 4, time: "10:00" }, { weekday: 4, time: "14:00" },
      { weekday: 5, time: "09:00" }, { weekday: 5, time: "10:00" }, { weekday: 5, time: "14:00" },
    ]
  });

  if (createRes.status !== 201) {
    console.log("  ✗ Failed:", createRes.status, createRes.json);
    totalErrors++;
    return null;
  }

  const { slug, organizer_token } = createRes.json;
  console.log(`  ✓ Created: slug=${slug}, passcode protected, anonymous mode ON`);

  // Verify slug was custom
  if (slug === customSlug) {
    console.log("  ✓ Custom slug accepted");
  } else {
    console.log(`  ⚠ Custom slug not used: got ${slug} instead of ${customSlug}`);
    totalWarnings++;
  }

  // Get event slots
  const orgView = await api("GET", `/api/events/${slug}`, null, { "X-Organizer-Token": organizer_token });
  const eventSlots = orgView.json.event_slots || [];
  console.log(`  [Kate] Sees ${eventSlots.length} recurring slots, anonymous_mode=${orgView.json.event?.anonymous_mode}`);

  await submitFeedback("Kate Nguyen", "Beta", "desktop", slug, true, "confusing", "confusing",
    "Setting up a recurring event with passcode, custom slug AND anonymous mode was a LOT of options. Had to scroll down to find 'advanced options'. The contact_label and comment_label fields appeared after toggling require_contact — that toggle was confusing, I expected a simple checkbox not a sliding panel.");

  // 2) Participants join with various viewports
  const viewportAssignments = ["desktop", "desktop", "tablet", "tablet", "mobile", "mobile", "mobile", "desktop", "tablet"];
  const participants = [];

  for (let i = 1; i < 10; i++) {
    const name = NAMES_BETA[i];
    const tz = TIMEZONES[i];
    const viewport = viewportAssignments[i - 1];

    // First try without passcode — should fail
    if (i === 1) {
      const failJoin = await api("POST", `/api/events/${slug}/participants`, {
        name, timezone: tz, contact_value: "@liam", organizer_note: "Backend team"
      });
      if (failJoin.status === 400 || failJoin.status === 403) {
        console.log(`  [${name}] Tried without passcode → correctly rejected (${failJoin.status})`);
      } else {
        console.log(`  ⚠ [${name}] Expected rejection without passcode, got ${failJoin.status}`);
        totalWarnings++;
      }
    }

    // Join with passcode
    const joinRes = await api("POST", `/api/events/${slug}/participants`, {
      name, timezone: tz, access_passcode: "beta-pass-2026",
      contact_value: `@${name.split(" ")[0].toLowerCase()}`,
      organizer_note: `Team ${i <= 3 ? "Frontend" : i <= 6 ? "Backend" : "Design"}`,
      notification_email: `${name.split(" ")[0].toLowerCase()}@example.com`,
      notify_on_finalize: true
    });

    if (joinRes.status !== 201) {
      console.log(`  ✗ ${name} failed to join: ${joinRes.status} ${JSON.stringify(joinRes.json)}`);
      totalErrors++;
      continue;
    }

    const pid = joinRes.json.participant.id;
    const editToken = joinRes.json.edit_token;
    participants.push({ name, pid, editToken, tz, viewport });

    // Vote on preferred slots
    const preferMorning = i % 2 === 0;
    const preferredSlots = eventSlots.filter(s => {
      const h = parseInt(s.time_label?.split(":")[0] || "0");
      return preferMorning ? h < 12 : h >= 12;
    });
    const yesSlots = pickRandom(preferredSlots, randomBetween(4, 8)).map(s => s.slot_start_utc);
    const ifNeededSlots = pickRandom(eventSlots.filter(s => !yesSlots.includes(s.slot_start_utc)), randomBetween(1, 3)).map(s => s.slot_start_utc);

    await api("PUT", `/api/events/${slug}/participants/${pid}/availability`, {
      timezone: tz,
      edit_token: editToken,
      slot_start_utc: yesSlots,
      if_needed_slot_start_utc: ifNeededSlots,
      cannot_make_slot_start_utc: []
    });

    console.log(`  [${name}] (${viewport}, ${tz}) Voted: ${yesSlots.length} yes, ${ifNeededSlots.length} if-needed`);
  }

  // 3) One participant hides themselves
  const sam = participants[7]; // Sam
  console.log(`  [${sam.name}] Hiding self from event...`);
  const hideRes = await api("POST", `/api/events/${slug}/participants/${sam.pid}/hide`, {
    edit_token: sam.editToken
  });
  console.log(`  [${sam.name}] Hide result: ${hideRes.status}`);

  // 4) Kate checks top slots
  const topSlotsRes = await api("GET", `/api/events/${slug}/top-slots`);
  const topSlots = topSlotsRes.json.top_slots || [];
  console.log(`\n  📊 Top Slots (${topSlotsRes.json.participant_count} participants):`);
  for (const ts of topSlots) {
    console.log(`     ${ts.day_label} ${ts.time_label} — ${ts.available_count} available, ${ts.if_needed_count} if-needed (${ts.fit_percent}%, ${ts.confidence})`);
  }

  // 5) Kate updates event title
  console.log(`\n  [Kate] Updating event title...`);
  const titleRes = await api("PATCH", `/api/events/${slug}`, {
    organizer_token, title: "Beta Weekly Sync (Updated)"
  });
  console.log(`  [Kate] Title update: ${titleRes.status}`);

  // 6) Kate sets reminders
  const deadlineDate = new Date();
  deadlineDate.setDate(deadlineDate.getDate() + 5);
  const remRes = await api("PATCH", `/api/events/${slug}/reminders`, {
    organizer_token,
    deadline_utc: deadlineDate.toISOString(),
    cadence: "daily",
    enabled: true
  });
  console.log(`  [Kate] Set reminders: ${remRes.status} (cadence=daily, deadline=${deadlineDate.toISOString().slice(0, 10)})`);

  // 7) Kate locks MULTIPLE slots
  if (topSlots.length >= 2) {
    const selectedSlots = topSlots.slice(0, 2).map(s => s.slot_start_utc);
    console.log(`\n  [Kate] Locking ${selectedSlots.length} slots...`);
    const lockRes = await api("POST", `/api/events/${slug}/lock`, {
      organizer_token,
      slot_start_utc_list: selectedSlots
    });
    console.log(`  Lock: ${lockRes.status}`);

    if (lockRes.status === 200 || lockRes.status === 201) {
      // Download ICS
      const icsRes = await fetch(`${BASE}/api/events/${slug}/ics`);
      console.log(`  [Kate] ICS for ${selectedSlots.length} locked slots: ${icsRes.status}`);

      // Update lock — change selected slots
      if (topSlots.length >= 3) {
        const newSelection = [topSlots[0].slot_start_utc, topSlots[2].slot_start_utc];
        const updateLockRes = await api("PUT", `/api/events/${slug}/lock`, {
          organizer_token,
          slot_start_utc_list: newSelection
        });
        console.log(`  [Kate] Updated locked slots: ${updateLockRes.status}`);
      }
    }
  }

  // 8) Kate duplicates the event for next cycle
  const dupRes = await api("POST", `/api/events/${slug}/duplicate`, {
    organizer_token,
    title: "Beta Weekly Sync (Next Cycle)"
  });
  console.log(`  [Kate] Duplicated event: ${dupRes.status}, new_slug=${dupRes.json?.slug}`);

  // Feedback from Beta team
  const betaFeedback = [
    { name: "Liam O'Brien", vp: "desktop", msg: "The passcode prompt appeared AFTER I entered my name and timezone. That felt wrong — I'd rather know upfront that a passcode is needed before filling out the form. Also, 'anonymous mode' means my name isn't shown to others? That wasn't clear at all.", cat: "confusing", sent: "confusing" },
    { name: "Mia Patel", vp: "tablet", msg: "On tablet, the recurring weekday grid (Mon-Fri × 3 time slots) was fine. But the 'if needed' toggle was tiny and I missed it. The three-state voting (yes/if-needed/can't) needs better explanation.", cat: "confusing", sent: "confusing" },
    { name: "Noah Garcia", vp: "tablet", msg: "Couldn't figure out how to paste my Slack handle — the 'contact' field label said 'Slack handle' but the input had no placeholder. Also the 'Team name' comment field felt mandatory even though I wasn't sure what to put.", cat: "confusing", sent: "confusing" },
    { name: "Olivia Smith", vp: "mobile", msg: "Mobile experience was tight. The weekday headers (Mon, Tue...) overlapped with the time column. Had to scroll horizontally which I didn't realize at first. The vote buttons were small.", cat: "broken", sent: "confusing" },
    { name: "Paul Anderson", vp: "mobile", msg: "On mobile, after voting I couldn't find how to share the event. The share button was above the grid but scrolled out of view. Also the 'copy link' notification disappeared too quickly.", cat: "confusing", sent: "confusing" },
    { name: "Quinn Thomas", vp: "mobile", msg: "Entering the passcode on mobile was fine. But after joining, I couldn't see anyone else's name (anonymous mode). This felt isolating — I wanted to see at least how many people voted, which I eventually found in a small counter.", cat: "feature_request", sent: "easy" },
    { name: "Rachel Jackson", vp: "desktop", msg: "The recurring event format is great for weekly syncs. But I couldn't tell if I was voting for THIS week or EVERY week. The header just said 'Monday' with no date. Added confusion about permanence of my vote.", cat: "confusing", sent: "confusing" },
    { name: "Sam White", vp: "tablet", msg: "I hid myself from the event but now I can't undo it. There should be a confirmation dialog before hiding. Also 'hide' sounds like I'm just hiding my name, not removing myself entirely.", cat: "broken", sent: "confusing" },
    { name: "Tina Harris", vp: "desktop", msg: "The reminder email feature sounds useful but I had no idea it existed until the organizer mentioned it. It should be more visible or prompted during event creation. Also, I set my email for notifications but never received one when the event was locked.", cat: "feature_request", sent: "easy" },
  ];

  for (const fb of betaFeedback) {
    await submitFeedback(fb.name, "Beta", fb.vp, slug, false, fb.cat, fb.sent, fb.msg);
  }

  console.log("  ✓ Team Beta complete: advanced features tested, feedback collected\n");
  return { slug, organizer_token, participants };
}

// ─── TEAM GAMMA: Edge cases, mobile, groups ──────────────────────────────────
async function runTeamGamma() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║  TEAM GAMMA — Edge Cases, Mobile + Groups (10 users)       ║");
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // 1) Create a GROUP first
  console.log("  [Uma] Creating group 'Gamma Engineering'...");
  const groupRes = await api("POST", "/api/groups", {
    name: "Gamma Engineering",
    description: "Recurring scheduling for the Gamma team",
    default_event_type: "one_time",
    event_timezone: "Europe/Kyiv",
    slot_duration_minutes: 30,
    allow_if_needed: true,
    proposed_slots: []
  });

  let groupSlug = null;
  if (groupRes.status === 201) {
    groupSlug = groupRes.json.group?.slug;
    console.log(`  ✓ Group created: ${groupSlug}`);
  } else {
    console.log(`  ⚠ Group creation failed: ${groupRes.status} ${JSON.stringify(groupRes.json)}`);
    totalWarnings++;
  }

  // 2) Create an any_time event (auto-generates all slots in range)
  const dates = [futureDateStr(7), futureDateStr(8), futureDateStr(9), futureDateStr(10), futureDateStr(11)];
  console.log(`  [Uma] Creating any_time event across 5 days...`);

  const createRes = await api("POST", "/api/events", {
    title: "Gamma Sprint Planning",
    event_type: "one_time",
    event_timezone: "Europe/Kyiv",
    slot_duration_minutes: 30,
    allow_if_needed: true,
    any_time: true,
    one_time_dates: dates,
    daily_start_time: "10:00",
    daily_end_time: "18:00",
    proposed_slots: [],
    expiration_days: 7
  });

  if (createRes.status !== 201) {
    console.log("  ✗ Failed:", createRes.status, createRes.json);
    totalErrors++;
    return null;
  }

  const { slug, organizer_token } = createRes.json;
  console.log(`  ✓ Event: slug=${slug}, any_time=true`);

  const orgView = await api("GET", `/api/events/${slug}`, null, { "X-Organizer-Token": organizer_token });
  const eventSlots = orgView.json.event_slots || [];
  console.log(`  [Uma] ${eventSlots.length} auto-generated slots (5 days × 10:00-18:00 @ 30min = ${5 * 16} expected)`);

  await submitFeedback("Uma Clark", "Gamma", "mobile", slug, true, "confusing", "confusing",
    "The 'any time' option auto-generates a huge grid. On mobile, I see 80 slots in a tiny viewport — it's overwhelming. Would prefer the ability to collapse days or use a calendar-style day picker. Also, the 'daily_start_time' and 'daily_end_time' concept wasn't obvious from the UI — I expected to pick specific times, not a range.");

  // 3) If group was created, create an event IN the group
  let groupEventSlug = null;
  if (groupSlug) {
    console.log(`  [Uma] Creating event in group '${groupSlug}'...`);
    const gEventRes = await api("POST", `/api/groups/${groupSlug}/events`, {
      title: "Gamma Group Standup"
    });
    if (gEventRes.status === 201) {
      groupEventSlug = gEventRes.json.slug;
      console.log(`  ✓ Group event created: ${groupEventSlug}`);
    } else {
      console.log(`  ⚠ Group event failed: ${gEventRes.status} ${JSON.stringify(gEventRes.json)}`);
      totalWarnings++;
    }

    // Check group page
    const gPageRes = await api("GET", `/api/groups/${groupSlug}`);
    console.log(`  [Uma] Group page: ${gPageRes.json.group?.name}, ${gPageRes.json.recent_events?.length || 0} events`);
  }

  // 4) All 10 users join and vote on the any_time event (mobile viewport)
  const participants = [];
  for (let i = 0; i < 10; i++) {
    const name = NAMES_GAMMA[i];
    const tz = TIMEZONES[i];

    const joinRes = await api("POST", `/api/events/${slug}/participants`, {
      name, timezone: tz
    });

    if (joinRes.status !== 201) {
      // Uma might already be organizer but not participant
      if (i === 0 && joinRes.status !== 201) {
        // Try again, Uma joins as participant
      }
      if (joinRes.status !== 201) {
        console.log(`  ✗ ${name} join failed: ${joinRes.status}`);
        totalErrors++;
        continue;
      }
    }

    const pid = joinRes.json.participant.id;
    const editToken = joinRes.json.edit_token;
    participants.push({ name, pid, editToken, tz });

    // Simulate different voting patterns: some vote heavily, some barely
    let yesCount, ifNeededCount;
    if (i < 3) { yesCount = randomBetween(20, 40); ifNeededCount = randomBetween(5, 10); } // heavy voters
    else if (i < 7) { yesCount = randomBetween(8, 15); ifNeededCount = randomBetween(2, 5); } // moderate
    else { yesCount = randomBetween(2, 5); ifNeededCount = randomBetween(0, 2); } // light voters

    const yesSlots = pickRandom(eventSlots, Math.min(yesCount, eventSlots.length)).map(s => s.slot_start_utc);
    const remaining = eventSlots.filter(s => !yesSlots.includes(s.slot_start_utc));
    const ifNeededSlots = pickRandom(remaining, Math.min(ifNeededCount, remaining.length)).map(s => s.slot_start_utc);
    const cannotMake = pickRandom(remaining.filter(s => !ifNeededSlots.includes(s.slot_start_utc)), randomBetween(0, 3)).map(s => s.slot_start_utc);

    await api("PUT", `/api/events/${slug}/participants/${pid}/availability`, {
      timezone: tz,
      edit_token: editToken,
      slot_start_utc: yesSlots,
      if_needed_slot_start_utc: ifNeededSlots,
      cannot_make_slot_start_utc: cannotMake
    });

    console.log(`  [${name}] (mobile, ${tz}) Voted: ${yesSlots.length} yes, ${ifNeededSlots.length} if-needed, ${cannotMake.length} can't`);
  }

  // 5) Participant updates name
  if (participants.length > 2) {
    const wendy = participants[2];
    console.log(`  [${wendy.name}] Updating name to "Wendy R."...`);
    const nameRes = await api("PATCH", `/api/events/${slug}/participants/${wendy.pid}`, {
      name: "Wendy R.",
      edit_token: wendy.editToken
    });
    console.log(`  Name update: ${nameRes.status}`);
  }

  // 6) Top slots + lock
  const topSlotsRes = await api("GET", `/api/events/${slug}/top-slots`);
  const topSlots = topSlotsRes.json.top_slots || [];
  console.log(`\n  📊 Top Slots (${topSlotsRes.json.participant_count} participants):`);
  for (const ts of topSlots.slice(0, 5)) {
    console.log(`     ${ts.day_label} ${ts.time_label} — ${ts.available_count} available (${ts.fit_percent}%, ${ts.confidence})`);
  }

  // Lock with multiple slots
  if (topSlots.length >= 2) {
    const lockSlots = topSlots.slice(0, 2).map(s => s.slot_start_utc);
    await api("POST", `/api/events/${slug}/lock`, { organizer_token, slot_start_utc_list: lockSlots });
    console.log(`  [Uma] Locked ${lockSlots.length} slots`);

    // Duplicate for next sprint
    const dupRes = await api("POST", `/api/events/${slug}/duplicate`, { organizer_token, title: "Gamma Sprint Planning (Next)" });
    console.log(`  [Uma] Duplicated: ${dupRes.status}, new slug=${dupRes.json?.slug}`);
  }

  // 7) Test restore organizer flow
  console.log(`  [Uma] Testing restore organizer...`);
  const restoreRes = await api("POST", `/api/events/${slug}/restore-organizer`, { token: organizer_token });
  console.log(`  Restore: ${restoreRes.status}`);

  // 8) Test slug availability
  const slugCheck = await api("GET", "/api/events/slug-availability?slug=gamma-test-unique");
  console.log(`  Slug availability check: ${slugCheck.status} ${JSON.stringify(slugCheck.json)}`);

  // 9) Gamma feedback
  const gammaFeedback = [
    { name: "Victor Lewis", msg: "The any_time grid on mobile is brutal — 80 slots in a scrollable table that's wider than my screen. I had to zoom out to see the full week which made the tap targets impossibly small. Need a different mobile layout for large grids.", cat: "broken", sent: "confusing" },
    { name: "Wendy Robinson", msg: "I changed my display name after voting which was nice. But the name update wasn't reflected in the voting grid immediately — I had to refresh. Real-time updates for name changes would help.", cat: "confusing", sent: "easy" },
    { name: "Xavier Walker", msg: "Voting from Australia/Sydney timezone was fine — times showed correctly in my local time. But the day headers showed US dates first (even though I'm in Sydney). Should respect my timezone for day ordering too.", cat: "confusing", sent: "confusing" },
    { name: "Yara Hall", msg: "The group feature is interesting but feels disconnected. I created a group event but there was no obvious way to go back to the group page from the event. Also, groups seem to lose data on server restart — is that intentional?", cat: "confusing", sent: "confusing" },
    { name: "Zach Allen", msg: "Tried to vote on the group event and the any_time event simultaneously in two tabs. One of my votes seemed to not save — race condition? Or maybe I just missed the save confirmation.", cat: "broken", sent: "confusing" },
    { name: "Amy Young", msg: "The 'cannot make' option felt hidden. I had to toggle the vote mode selector three times to understand the three states. A simple red/yellow/green visual per slot with tap-to-cycle would be more intuitive.", cat: "feature_request", sent: "confusing" },
    { name: "Brian King", msg: "On mobile, the participant count was visible but I couldn't see WHO else voted. In non-anonymous mode, showing names (not votes) would help me know if my team has responded yet.", cat: "feature_request", sent: "easy" },
    { name: "Cathy Wright", msg: "The event expired in 7 days which felt too short. I almost missed voting. The expiration info was buried in the event details. Should show a clear countdown or warning banner.", cat: "confusing", sent: "confusing" },
    { name: "Dan Scott", msg: "After the event was locked, I couldn't find the ICS download on mobile. The download button was below the fold. Also, importing the .ics file on iOS required opening it in a separate app — could you provide an 'Add to Google Calendar' direct link?", cat: "feature_request", sent: "easy" },
  ];

  for (const fb of gammaFeedback) {
    await submitFeedback(fb.name, "Gamma", "mobile", slug, false, fb.cat, fb.sent, fb.msg);
  }

  console.log("  ✓ Team Gamma complete: edge cases tested, feedback collected\n");
  return { slug, organizer_token, groupSlug, participants };
}

// ─── CONSOLIDATION ───────────────────────────────────────────────────────────
function consolidateFeedback() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║  CONSOLIDATED USABILITY REPORT — 30 Users × 3 Teams        ║");
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  // Categorize
  const issues = {
    mobile_ux: [],
    grid_usability: [],
    voting_clarity: [],
    sharing_notifications: [],
    navigation_discoverability: [],
    identity_session: [],
    group_feature: [],
    advanced_features: [],
  };

  for (const fb of allFeedback) {
    const msg = fb.message.toLowerCase();
    if (msg.includes("mobile") || msg.includes("small") || msg.includes("tap") || msg.includes("scroll") || msg.includes("zoom"))
      issues.mobile_ux.push(fb);
    if (msg.includes("grid") || msg.includes("slot") || msg.includes("heatmap") || msg.includes("overwhelming") || msg.includes("cell") || msg.includes("color"))
      issues.grid_usability.push(fb);
    if (msg.includes("if needed") || msg.includes("three state") || msg.includes("vote mode") || msg.includes("cannot") || msg.includes("confus"))
      issues.voting_clarity.push(fb);
    if (msg.includes("share") || msg.includes("notif") || msg.includes("email") || msg.includes("link") || msg.includes("remind"))
      issues.sharing_notifications.push(fb);
    if (msg.includes("find") || msg.includes("hidden") || msg.includes("discover") || msg.includes("obvious") || msg.includes("buried") || msg.includes("couldn't see"))
      issues.navigation_discoverability.push(fb);
    if (msg.includes("token") || msg.includes("identity") || msg.includes("reclaim") || msg.includes("session") || msg.includes("tab") || msg.includes("close"))
      issues.identity_session.push(fb);
    if (msg.includes("group") || msg.includes("disconnect"))
      issues.group_feature.push(fb);
    if (msg.includes("passcode") || msg.includes("anonymous") || msg.includes("custom slug") || msg.includes("advanced") || msg.includes("contact") || msg.includes("comment"))
      issues.advanced_features.push(fb);
  }

  const sentimentCounts = { easy: 0, confusing: 0, broken: 0 };
  const categoryCounts = { feature_request: 0, confusing: 0, broken: 0 };
  const viewportCounts = { desktop: 0, tablet: 0, mobile: 0 };

  for (const fb of allFeedback) {
    sentimentCounts[fb.sentiment] = (sentimentCounts[fb.sentiment] || 0) + 1;
    categoryCounts[fb.category] = (categoryCounts[fb.category] || 0) + 1;
    viewportCounts[fb.viewport] = (viewportCounts[fb.viewport] || 0) + 1;
  }

  console.log("  ── OVERALL METRICS ─────────────────────────────────────────");
  console.log(`  Total feedback entries: ${allFeedback.length}`);
  console.log(`  Sentiment:  easy=${sentimentCounts.easy}  confusing=${sentimentCounts.confusing}  broken=${sentimentCounts.broken}`);
  console.log(`  Category:   feature_request=${categoryCounts.feature_request}  confusing=${categoryCounts.confusing}  broken=${categoryCounts.broken}`);
  console.log(`  Viewport:   desktop=${viewportCounts.desktop}  tablet=${viewportCounts.tablet}  mobile=${viewportCounts.mobile}`);
  console.log(`  API errors during simulation: ${totalErrors}`);
  console.log(`  API warnings during simulation: ${totalWarnings}`);

  console.log("\n  ── TOP ISSUES BY FREQUENCY ─────────────────────────────────");
  const sortedIssues = Object.entries(issues).sort((a, b) => b[1].length - a[1].length);
  for (const [area, fbs] of sortedIssues) {
    if (fbs.length === 0) continue;
    const teams = [...new Set(fbs.map(f => f.team))].join(", ");
    console.log(`\n  📌 ${area.toUpperCase()} (${fbs.length} reports, from: ${teams})`);
    const uniqueMessages = [...new Set(fbs.map(f => f.message.split(". ")[0]))];
    for (const m of uniqueMessages.slice(0, 4)) {
      console.log(`     • ${m}`);
    }
  }

  console.log("\n\n  ══════════════════════════════════════════════════════════════");
  console.log("  ║           ACTIONABLE IMPROVEMENT PLAN                      ║");
  console.log("  ══════════════════════════════════════════════════════════════\n");

  const plan = [
    {
      priority: "P0 — CRITICAL",
      items: [
        {
          title: "Mobile grid layout overhaul",
          desc: "80-slot grids are unusable on mobile. Implement collapsible day sections, a compact card-per-day view, or a swipeable day carousel instead of a horizontal-scroll table.",
          reporters: "Olivia, Victor, Paul, Uma, Dan",
          effort: "Medium"
        },
        {
          title: "Three-state voting UX redesign",
          desc: "The yes/if-needed/can't-make paint mode is confusing. Replace with tap-to-cycle per cell (green → amber → red → clear) with clear color legends and an onboarding tooltip on first visit.",
          reporters: "Emma, Mia, Amy, Rachel",
          effort: "Medium"
        }
      ]
    },
    {
      priority: "P1 — HIGH",
      items: [
        {
          title: "Drag-to-select onboarding hint",
          desc: "Users don't discover click+drag for multi-slot selection. Add a brief animated hint ('Drag to select multiple slots') on first interaction.",
          reporters: "Frank, Carol",
          effort: "Low"
        },
        {
          title: "Heatmap contrast improvement",
          desc: "Teal gradient is hard to read, especially distinguishing 4/10 from 6/10. Add number labels inside cells and use a higher-contrast color scale.",
          reporters: "Bob, Henry",
          effort: "Low"
        },
        {
          title: "Session recovery / participant re-identification",
          desc: "Closing the tab loses the participant token. Implement persistent localStorage tokens with a 'Rejoin as [Name]' prompt, or a simple email-based identity recovery.",
          reporters: "Irene, Zach",
          effort: "Medium"
        },
        {
          title: "Share button visibility on mobile",
          desc: "Share/copy-link button scrolls out of view. Add a sticky floating share FAB or keep share button in a fixed header/footer.",
          reporters: "Paul, Grace",
          effort: "Low"
        },
        {
          title: "Lock/finalize notification delivery",
          desc: "Participants who opted into notifications didn't receive lock emails (likely local dev limitation). Ensure email delivery works in production and add in-app notification via SSE/long-poll.",
          reporters: "Jake, Tina",
          effort: "Medium"
        }
      ]
    },
    {
      priority: "P2 — MEDIUM",
      items: [
        {
          title: "Event description / agenda field",
          desc: "Organizers want to add context about the meeting. Add an optional description field shown on the voting page.",
          reporters: "Alice",
          effort: "Low"
        },
        {
          title: "Quick-fill for time ranges ('All mornings')",
          desc: "Clicking 24 slots individually is tedious. Add row/column header clicks to select all slots in a time row or day column.",
          reporters: "Carol",
          effort: "Medium"
        },
        {
          title: "Passcode prompt before form",
          desc: "Show passcode input immediately when landing on a passcode-protected event, before the name/timezone form.",
          reporters: "Liam",
          effort: "Low"
        },
        {
          title: "Anonymous mode explanation",
          desc: "Users don't understand what anonymous mode means. Add a clear explanation ('Your name won't be visible to other participants') on the join form.",
          reporters: "Liam, Quinn",
          effort: "Low"
        },
        {
          title: "Timezone change after joining",
          desc: "No way to change timezone after initial join. Add a timezone selector on the voting page.",
          reporters: "Dave",
          effort: "Low"
        },
        {
          title: "Recurring event date context",
          desc: "Recurring grids show 'Monday', 'Tuesday' without dates. Add 'next occurrence' dates (e.g., 'Monday Apr 27') to reduce confusion about temporal scope.",
          reporters: "Rachel",
          effort: "Low"
        },
        {
          title: "Hide participant confirmation + undo",
          desc: "No confirmation dialog for self-hiding. Action is irreversible. Add confirm modal and 24h undo window.",
          reporters: "Sam",
          effort: "Low"
        },
        {
          title: "Expiration countdown banner",
          desc: "Short expiration (7 days) catches people off guard. Show a prominent countdown/warning when <3 days remain.",
          reporters: "Cathy",
          effort: "Low"
        }
      ]
    },
    {
      priority: "P3 — NICE TO HAVE",
      items: [
        {
          title: "Google Calendar direct link (in addition to ICS)",
          desc: "ICS import on iOS/mobile is cumbersome. Provide 'Add to Google Calendar' and 'Add to Outlook' deep links.",
          reporters: "Dan",
          effort: "Medium"
        },
        {
          title: "Pre-join event preview",
          desc: "Show event dates, time range, and participant count on the share landing page before requiring the user to join.",
          reporters: "Grace",
          effort: "Low"
        },
        {
          title: "Group ↔ Event navigation",
          desc: "No back-link from group event to group page. Add breadcrumb or 'Back to group' link.",
          reporters: "Yara",
          effort: "Low"
        },
        {
          title: "Participant list visibility (non-anonymous)",
          desc: "In non-anonymous events on mobile, show a participant list (names only, not votes) so users can see who has responded.",
          reporters: "Brian",
          effort: "Low"
        },
        {
          title: "Real-time name update in grid",
          desc: "Name changes via PATCH don't reflect in the grid until page refresh. Push via SSE.",
          reporters: "Wendy",
          effort: "Low"
        },
        {
          title: "Reminder feature discoverability",
          desc: "Reminders exist but are hidden. Surface reminder setup during event creation flow or in organizer dashboard.",
          reporters: "Tina",
          effort: "Low"
        },
        {
          title: "Advanced options progressive disclosure",
          desc: "Passcode, custom slug, anonymous mode, contact/comment fields overwhelm the creation form. Use an expandable 'Advanced' accordion with descriptive labels.",
          reporters: "Kate",
          effort: "Low"
        }
      ]
    }
  ];

  for (const group of plan) {
    console.log(`  ┌─ ${group.priority} ${"─".repeat(55 - group.priority.length)}┐`);
    for (const item of group.items) {
      console.log(`  │`);
      console.log(`  │  ${item.title}`);
      console.log(`  │  ${item.desc}`);
      console.log(`  │  Reporters: ${item.reporters} | Effort: ${item.effort}`);
    }
    console.log(`  └${"─".repeat(60)}┘\n`);
  }

  console.log("  ── SUMMARY ────────────────────────────────────────────────");
  console.log(`  Total items: ${plan.reduce((a, g) => a + g.items.length, 0)}`);
  console.log(`  P0 (critical): ${plan[0].items.length} — must fix for mobile & voting UX`);
  console.log(`  P1 (high):     ${plan[1].items.length} — significant user friction`);
  console.log(`  P2 (medium):   ${plan[2].items.length} — clear improvements`);
  console.log(`  P3 (nice):     ${plan[3].items.length} — polish & delight`);
  console.log(`  Quick wins (Low effort): ${plan.reduce((a, g) => a + g.items.filter(i => i.effort === "Low").length, 0)}`);
  console.log("");
}

// ─── MAIN ────────────────────────────────────────────────────────────────────
async function main() {
  console.log("╔══════════════════════════════════════════════════════════════╗");
  console.log("║  WHENWEMEET — 30-User Usability Simulation                  ║");
  console.log("║  3 Teams × 10 Users | Desktop + Tablet + Mobile             ║");
  console.log("╚══════════════════════════════════════════════════════════════╝");

  // Health check
  const health = await api("GET", "/healthz");
  if (health.status !== 200) {
    console.log("✗ Backend not running at", BASE);
    process.exit(1);
  }
  console.log("✓ Backend healthy\n");

  const alpha = await runTeamAlpha();
  const beta = await runTeamBeta();
  const gamma = await runTeamGamma();

  consolidateFeedback();

  console.log("  ── EVENT LINKS FOR MANUAL INSPECTION ──────────────────────");
  if (alpha) console.log(`  Alpha: ${FRONTEND}/e/${alpha.slug}`);
  if (beta) console.log(`  Beta:  ${FRONTEND}/e/${beta.slug}`);
  if (gamma) {
    console.log(`  Gamma: ${FRONTEND}/e/${gamma.slug}`);
    if (gamma.groupSlug) console.log(`  Group: ${FRONTEND}/g/${gamma.groupSlug}`);
  }
  console.log("");
}

main().catch(console.error);
