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
      'Compare whenwemeet.io vs When2meet with timezone-safe voting, recurring polls, reminders, and share-first scheduling.',
    eyebrow: 'Alternatives',
    headline: 'When2meet Alternative: whenwemeet.io',
    intro: 'whenwemeet.io keeps the fast grid workflow and adds modern organizer tools for recurring planning and growth loops.',
    bullets: [
      'Share-first links with OG previews for social and chat apps.',
      'Recurring event mode plus one-time event mode in one flow.',
      'In-app reminder nudges for participants who have not voted.',
      'Template library for study groups, standups, and interview loops.'
    ],
    links: [
      { href: '/alternatives/doodle', label: 'See Doodle alternative' },
      { href: '/guides/availability-poll', label: 'Read availability poll guide' },
      { href: '/guides/timezone', label: 'Read timezone scheduling guide' }
    ]
  },
  {
    section: 'alternatives',
    slug: 'doodle',
    path: '/alternatives/doodle',
    seoTitle: 'Doodle Alternative for Fast Team Scheduling',
    seoDescription:
      'See why teams use whenwemeet.io as a Doodle alternative for quick poll creation, timezone-safe voting, and cleaner mobile UX.',
    eyebrow: 'Alternatives',
    headline: 'Doodle Alternative: whenwemeet.io',
    intro: 'If you need fast scheduling without signup friction, whenwemeet.io focuses on one-screen voting and clear organizer controls.',
    bullets: [
      'One-link poll sharing with participant-friendly join flow.',
      'Live heatmap and overlap visibility for quick decision making.',
      'Duplicate an existing poll to reuse the same schedule shape.',
      'Result image export for easy async updates in chats.'
    ],
    links: [
      { href: '/alternatives/when2meet', label: 'Compare with When2meet' },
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
      'Start from a template that matches your meeting type.',
      'Share immediately after creation while context is fresh.',
      'Set a reminder deadline and nudge non-respondents in-app.',
      'Finalize and share the locked result with one link.'
    ],
    links: [
      { href: '/guides/timezone', label: 'Timezone best practices' },
      { href: '/alternatives/doodle', label: 'Doodle alternative overview' }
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

