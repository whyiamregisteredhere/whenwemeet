export type SeoSection = 'alternatives' | 'guides';

export type SeoPage = {
  section: SeoSection;
  slug: string;
  path: string;
  seoTitle: string;
  seoDescription: string;
  eyebrow: string;
  headline: string;
  intro: string;
  bullets: string[];
  links: Array<{ href: string; label: string }>;
};

export const SEO_PAGES: readonly SeoPage[] = [
  {
    section: 'alternatives',
    slug: 'when2meet',
    path: '/alternatives/when2meet',
    seoTitle: 'Best When2meet Alternative for Visual Group Scheduling',
    seoDescription:
      'Compare whenwemeet.io vs When2meet with timezone-safe voting, recurring polls, final answer sharing, and cleaner mobile scheduling.',
    eyebrow: 'Alternatives',
    headline: 'When2meet Alternative: whenwemeet.io',
    intro: 'whenwemeet.io keeps the fast visual grid workflow and adds a cleaner share loop, stronger final answers, and a simpler mobile voting experience.',
    bullets: [
      'Fast visual availability grid without account friction.',
      'Cleaner mobile vote flow and clearer organizer finalization.',
      'Local-time-first participant experience with optional timezone override.',
      'Share-ready open and locked states built for chat apps.'
    ],
    links: [
      { href: '/alternatives/doodle', label: 'See Doodle alternative' },
      { href: '/guides/availability-poll', label: 'Read availability poll guide' },
      { href: '/guides/find-time-across-time-zones', label: 'See cross-timezone scheduling guide' }
    ]
  },
  {
    section: 'alternatives',
    slug: 'doodle',
    path: '/alternatives/doodle',
    seoTitle: 'Doodle Alternative for Fast Team Scheduling',
    seoDescription:
      'See why organizers use whenwemeet.io as a Doodle alternative for quick poll creation, timezone-safe voting, and a clearer no-account flow.',
    eyebrow: 'Alternatives',
    headline: 'Doodle Alternative: whenwemeet.io',
    intro: 'If you need fast group scheduling without sign-up friction, whenwemeet.io focuses on one-link sharing, one-screen voting, and clearer results.',
    bullets: [
      'One-link poll sharing with a low-friction participant join flow.',
      'Visual overlap board that makes the best times obvious.',
      'Simple mode for fast creation, advanced mode only when you need more control.',
      'Stronger locked-state answer surfaces for sharing the final decision.'
    ],
    links: [
      { href: '/alternatives/when2meet', label: 'Compare with When2meet' },
      { href: '/guides/schedule-study-group', label: 'See study-group scheduling flow' },
      { href: '/guides/availability-poll', label: 'How to run an availability poll' }
    ]
  },
  {
    section: 'guides',
    slug: 'timezone',
    path: '/guides/timezone',
    seoTitle: 'Timezone Scheduling Guide for Distributed Teams',
    seoDescription:
      'Practical timezone scheduling guide: reduce back-and-forth, avoid DST mistakes, and choose fair meeting windows across regions.',
    eyebrow: 'Guides',
    headline: 'Timezone Scheduling Guide',
    intro: 'Distributed teams lose momentum when scheduling is ambiguous. Use a shared grid and UTC-backed slots to keep decisions clear.',
    bullets: [
      'Pick a neutral event timezone and show participant-local views.',
      'Capture availability in UTC to avoid daylight saving drift.',
      'Use overlapping windows first, then optimize for fairness.',
      'Lock a final slot only after enough responses are collected.'
    ],
    links: [
      { href: '/guides/find-time-across-time-zones', label: 'Find time across time zones' },
      { href: '/guides/availability-poll', label: 'Availability poll playbook' },
      { href: '/alternatives/when2meet', label: 'Tool comparison: When2meet alternative' }
    ]
  },
  {
    section: 'guides',
    slug: 'availability-poll',
    path: '/guides/availability-poll',
    seoTitle: 'Availability Poll Guide: From Creation to Final Slot',
    seoDescription:
      'End-to-end availability poll guide for organizers: setup, participant reminders, choosing best slots, and locking final times.',
    eyebrow: 'Guides',
    headline: 'Availability Poll Guide',
    intro: 'A clear poll flow shortens coordination time. These steps keep response rates high and finalization faster.',
    bullets: [
      'Keep the title optional when speed matters and context already exists in chat.',
      'Share immediately after creation while context is still fresh.',
      'Use reminders and a clear close decision once enough people have voted.',
      'Distribute the final answer as a clean artifact, not just raw poll state.'
    ],
    links: [
      { href: '/guides/timezone', label: 'Timezone best practices' },
      { href: '/guides/club-meeting-poll', label: 'Run a club meeting poll' },
      { href: '/alternatives/doodle', label: 'Doodle alternative overview' }
    ]
  },
  {
    section: 'guides',
    slug: 'schedule-study-group',
    path: '/guides/schedule-study-group',
    seoTitle: 'How to Schedule a Study Group Without Endless Chat Messages',
    seoDescription:
      'Use a simple availability poll to schedule a study group, lab group, or class project meeting without back-and-forth in chat.',
    eyebrow: 'Guides',
    headline: 'Schedule a Study Group',
    intro: 'Study groups usually already know the rough week and timezone. The fastest flow is to share one link, let everyone vote once, and lock the best overlap.',
    bullets: [
      'Keep the title simple or leave it blank if the chat context is already clear.',
      'Use a short date window so the poll feels quick to answer.',
      'Pick a duration that matches the real work session, not the entire evening.',
      'Share the final answer back into the class or project chat immediately.'
    ],
    links: [
      { href: '/guides/availability-poll', label: 'Availability poll guide' },
      { href: '/guides/friend-group-plans', label: 'Casual friend planning flow' },
      { href: '/alternatives/when2meet', label: 'Why people switch from When2meet' }
    ]
  },
  {
    section: 'guides',
    slug: 'club-meeting-poll',
    path: '/guides/club-meeting-poll',
    seoTitle: 'Club Meeting Poll Guide for Student Organizations and Committees',
    seoDescription:
      'Run a club meeting poll that is easy to answer on mobile, easy to share in chat, and easy to finalize once enough members respond.',
    eyebrow: 'Guides',
    headline: 'Club Meeting Poll Guide',
    intro: 'Clubs and committees need a process that works in group chats, not a heavy scheduling system. A fast poll with a clear close moment keeps momentum high.',
    bullets: [
      'Use a short list of realistic slots instead of overloading members with too many choices.',
      'Set an expiration so the poll does not stay open after the decision should be made.',
      'Make the final answer visible above the fold once the poll is locked.',
      'Reuse the same flow for recurring club syncs without turning it into a full calendar.'
    ],
    links: [
      { href: '/guides/availability-poll', label: 'Availability poll guide' },
      { href: '/guides/find-time-across-time-zones', label: 'Cross-timezone planning guide' },
      { href: '/alternatives/doodle', label: 'See the Doodle alternative' }
    ]
  },
  {
    section: 'guides',
    slug: 'find-time-across-time-zones',
    path: '/guides/find-time-across-time-zones',
    seoTitle: 'Find a Time Across Time Zones Without Spreadsheet Confusion',
    seoDescription:
      'A simple guide to finding meeting times across time zones using local-time voting, shared availability grids, and a clean final answer.',
    eyebrow: 'Guides',
    headline: 'Find a Time Across Time Zones',
    intro: 'The easiest way to schedule across time zones is to let each participant vote in local time while the organizer keeps one shared event timezone in the background.',
    bullets: [
      'Show people the poll in their local time first to reduce mistakes.',
      'Keep timezone override available, but make it optional.',
      'Avoid manually translating every slot in chat or spreadsheets.',
      'Use a final answer card so everyone sees the same locked decision.'
    ],
    links: [
      { href: '/guides/timezone', label: 'Timezone scheduling guide' },
      { href: '/guides/schedule-study-group', label: 'Study-group scheduling' },
      { href: '/alternatives/when2meet', label: 'When2meet alternative' }
    ]
  },
  {
    section: 'guides',
    slug: 'friend-group-plans',
    path: '/guides/friend-group-plans',
    seoTitle: 'Plan a Group Hangout Without a 100-Message Group Chat',
    seoDescription:
      'Use a lightweight availability poll to plan dinners, trips, or hangouts with friends without endless back-and-forth.',
    eyebrow: 'Guides',
    headline: 'Plan Group Hangouts Faster',
    intro: 'Friend-group planning usually fails because nobody wants a heavy setup. One quick poll link is often enough to get the answer without killing the mood.',
    bullets: [
      'Keep the setup lightweight so people actually respond on mobile.',
      'Use shorter duration and date windows for casual plans.',
      'Share the locked answer back into chat as a clean final decision.',
      'Let the organizer keep control without forcing accounts on everyone.'
    ],
    links: [
      { href: '/guides/schedule-study-group', label: 'Study-group version of the same flow' },
      { href: '/guides/availability-poll', label: 'Availability poll basics' },
      { href: '/alternatives/doodle', label: 'Why this feels lighter than Doodle' }
    ]
  },
  {
    section: 'guides',
    slug: 'schedule-lab-meeting',
    path: '/guides/schedule-lab-meeting',
    seoTitle: 'Schedule a Lab Meeting Without Endless Availability Messages',
    seoDescription:
      'Use a simple availability poll to schedule lab meetings, TA sessions, and research group check-ins without spreadsheet churn.',
    eyebrow: 'Guides',
    headline: 'Schedule a Lab Meeting',
    intro: 'Labs and research groups usually need a fast way to find overlap, not a heavyweight scheduling system. A clear poll and a clear close moment are enough.',
    bullets: [
      'Keep the date window narrow so the poll is fast to answer.',
      'Use local-time voting if the group spans campuses or time zones.',
      'Avoid giant option sets that make graduate students and TAs ignore the poll.',
      'Share the locked answer back into the lab chat or email thread immediately.'
    ],
    links: [
      { href: '/guides/availability-poll', label: 'Availability poll guide' },
      { href: '/guides/find-time-across-time-zones', label: 'Cross-timezone guide' },
      { href: '/alternatives/when2meet', label: 'Why people switch from When2meet' }
    ]
  },
  {
    section: 'guides',
    slug: 'schedule-volunteer-group',
    path: '/guides/schedule-volunteer-group',
    seoTitle: 'How to Schedule a Volunteer Group Without Back-and-Forth',
    seoDescription:
      'Coordinate volunteer groups, committees, and community teams with a simple scheduling poll that works well in chat and on mobile.',
    eyebrow: 'Guides',
    headline: 'Schedule a Volunteer Group',
    intro: 'Volunteer groups lose momentum when coordination starts feeling like admin. Keep the setup light, share one link, and close the poll decisively.',
    bullets: [
      'Offer only realistic slots so people can answer quickly.',
      'Make mobile response the default assumption.',
      'Close the poll once enough signal exists instead of waiting forever.',
      'Share the final answer in the same channel where the group already communicates.'
    ],
    links: [
      { href: '/guides/club-meeting-poll', label: 'Club meeting poll guide' },
      { href: '/guides/availability-poll', label: 'Availability poll basics' },
      { href: '/alternatives/doodle', label: 'Lighter than Doodle for simple groups' }
    ]
  },
  {
    section: 'guides',
    slug: 'schedule-game-night',
    path: '/guides/schedule-game-night',
    seoTitle: 'Schedule a Game Night Without a Chaotic Group Chat',
    seoDescription:
      'Use a lightweight availability poll to schedule board game nights, online sessions, and friend meetups without endless message threads.',
    eyebrow: 'Guides',
    headline: 'Schedule a Game Night',
    intro: 'Game night planning should feel casual. The fastest path is one link, quick mobile replies, and a final answer that everyone can see.',
    bullets: [
      'Keep the options short so people actually vote.',
      'Use the same chat where the group already hangs out.',
      'Lock the winning time once enough friends have responded.',
      'Use the final answer page as the shareable decision, not more follow-up messages.'
    ],
    links: [
      { href: '/guides/friend-group-plans', label: 'Friend-group planning guide' },
      { href: '/guides/availability-poll', label: 'Availability poll basics' },
      { href: '/alternatives/when2meet', label: 'Simple grid alternative to When2meet' }
    ]
  },
  {
    section: 'guides',
    slug: 'recurring-team-sync',
    path: '/guides/recurring-team-sync',
    seoTitle: 'Recurring Team Sync Without Heavy Scheduling Software',
    seoDescription:
      'Use a lightweight scheduling poll to find a recurring sync time for small teams without turning the process into a full scheduling system.',
    eyebrow: 'Guides',
    headline: 'Find a Recurring Team Sync Time',
    intro: 'Small teams often need a recurring overlap, not a full calendar product. Use a short poll to find the best rhythm, then finalize clearly.',
    bullets: [
      'Start with realistic recurring windows instead of every possible slot.',
      'Keep timezone handling explicit if the team is distributed.',
      'Use the organizer close moment to avoid endless debate.',
      'Share the final answer back into the team channel as one source of truth.'
    ],
    links: [
      { href: '/guides/timezone', label: 'Timezone scheduling guide' },
      { href: '/guides/availability-poll', label: 'Availability poll guide' },
      { href: '/alternatives/doodle', label: 'Why this can feel lighter than Doodle' }
    ]
  }
];

const SEO_PAGE_INDEX = new Map(SEO_PAGES.map((page) => [`${page.section}/${page.slug}`, page]));

export function getSeoPage(section: string | undefined, slug: string | undefined): SeoPage | null {
  if (!section || !slug) {
    return null;
  }
  return SEO_PAGE_INDEX.get(`${section}/${slug}`) || null;
}
