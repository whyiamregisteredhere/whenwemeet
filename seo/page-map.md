# SEO Page Map

This file maps thread intent to the current SEO pages in `frontend/src/lib/seoPages.ts` and flags what is still missing.

## Current page coverage

### Alternatives

- thread tag: `when2meet-alternative`
  - current page: `/alternatives/when2meet`
  - status: covered

- thread tag: `doodle-alternative`
  - current page: `/alternatives/doodle`
  - status: covered

### Guides

- thread tag: `availability-poll`
  - current page: `/guides/availability-poll`
  - status: covered

- thread tag: `timezone-scheduling`
  - current pages:
    - `/guides/timezone`
    - `/guides/find-time-across-time-zones`
  - status: covered

- thread tag: `study-group-scheduling`
  - current page: `/guides/schedule-study-group`
  - status: covered

- thread tag: `team-meeting-poll`
  - best current pages:
    - `/guides/availability-poll`
    - `/alternatives/doodle`
  - status: partially covered
  - note: worth a dedicated future page if workplace demand becomes meaningful

- thread tag: `friend-group-plans`
  - current page: `/guides/friend-group-plans`
  - status: covered

- related existing page:
  - `/guides/club-meeting-poll`
  - status: covered even though there is no dedicated thread-tag file for it yet

## Recommended next pages to add to `frontend/src/lib/seoPages.ts`

Only add these if the existing pages convert and you want more long-tail coverage.

1. `/guides/schedule-lab-meeting`
- intent: research groups, TAs, labs, project teams

2. `/guides/schedule-volunteer-group`
- intent: campus clubs, volunteer orgs, church / community coordinators

3. `/guides/schedule-game-night`
- intent: friend groups and hobby communities

4. `/guides/recurring-team-sync`
- intent: small remote teams that need lightweight recurring coordination

## Rule

Do not create new pages only because a keyword exists.
Add a page only if:

- the intent is meaningfully different
- the page can show different product proof
- the CTA can stay clear and honest
