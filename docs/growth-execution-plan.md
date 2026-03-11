# Growth Execution Plan

## Goal
Turn whenwemeet.io into a link-first scheduling product that is easier to understand, easier to share, and easier to finish than When2meet.

## Product principles
- Simple mode stays minimal and fast.
- Advanced mode carries privacy and control, not clutter.
- Every shared link should act like a landing page.
- The final answer should be easier to resend than the poll itself.
- Mobile first for voters, desktop efficient for organizers.

## Release order

### P0. Marketing surface
1. Replace `/about` with a real promo homepage.
2. Show product proof: create, vote, finalize, local-time clarity.
3. Link homepage to alternatives/guides pages for SEO.
4. Add stronger CTA paths: `Create poll`, `See live example`, `Why it works`.

Expected KPI impact:
- Better visitor-to-create conversion.
- Better SEO landing page conversion.

### P0. Final answer shareability
1. Convert results PNG into a true final-answer share card for locked events.
2. Make the locked share/export surface explicitly say `Final answer`.
3. Optimize final-answer card for chat apps and screenshots.

Expected KPI impact:
- Higher organizer completion.
- More organic resharing after poll close.

### P0. Voter mobile clarity
1. Make local-time voting the default mental model.
2. Keep timezone override optional and hidden until requested.
3. Keep side CTA compact on desktop and small on mobile.
4. Reduce instructional noise before first vote.

Expected KPI impact:
- Higher first-vote completion from shared links.

### P1. Share-page and OG polish
1. Improve `/s/:slug` copy for open and locked events.
2. Align OG preview copy with product positioning.
3. Add stronger `no sign-up` and `local time` messaging.

Expected KPI impact:
- Better open-to-vote conversion from chat apps.

### P1. SEO scale-up
1. Strengthen internal linking between homepage, alternatives, and guides.
2. Add more visual product proof to SEO pages.
3. Expand high-intent pages only after homepage and sharing are polished.

Expected KPI impact:
- More acquisition from search.

## Mode split

### Simple mode
- Title optional
- Fast slot painting
- Share link
- Vote in local time
- Minimal participant flow

### Advanced mode
- Custom URL
- Password
- Expiration
- Anonymous voting toggle
- Granularity
- Organizer restore link

## Test strategy
- Unit tests for homepage copy and CTA rendering.
- Event page unit tests for final-answer labels and local-time-first controls.
- Playwright smoke for homepage, locked final-answer export, and mobile voter path.

## Current implementation order
1. Promo homepage
2. Final-answer share card
3. Voter mobile/local-time cleanup
4. Share-page/OG polish
