# whenwemeet.io Growth Execution Backlog (60 Days)

## Goal
Grow toward 10k+ monthly users with a product loop that is faster than When2meet, clearer on mobile, and more shareable in chat apps.

## North-star and Guardrail Metrics
- North-star: `weekly poll creations`
- Activation: `create -> share` rate
- Collaboration: `share -> first participant vote` rate
- Viral loop proxy: `participant -> creates own poll within 7d`
- Guardrails: page error rate, p95 API latency, failed vote saves

## Release Sequence Overview
- Sprint 1-2 (P0): friction kill + share conversion
- Sprint 3-4 (P1): mobile hot path + trust/privacy clarity
- Sprint 5-6 (P1): SEO scale pages + internal linking
- Sprint 7-8 (P2): calendar edge hardening behind advanced mode

---

## Backlog (Prioritized)

### P0.1 Friction kill: default flow in under 30 seconds
- Owner: Product + Frontend
- Effort: M (4-6 dev days)
- Expected KPI lift:
  - +12-20% `create -> share`
  - -20-30% create form abandonment
- Scope:
  - Keep title optional (already aligned)
  - Keep quick slots + create/share as default
  - Ensure all advanced controls are hidden behind Advanced mode
  - Remove redundant helper text and secondary controls on default path
- Acceptance:
  - First-time user can create + copy share link in <= 30s on mobile and desktop
  - No advanced-only controls shown in Simple mode

### P0.2 Share conversion: preview + share page polish
- Owner: Backend + Frontend
- Effort: M (3-5 dev days)
- Expected KPI lift:
  - +10-18% `share -> first vote`
  - +8-15% participant conversion from chat unfurls
- Scope:
  - Improve `/s/:slug` social copy and CTA
  - Improve OG card text hierarchy and social proof fields
  - Add multi-variant share CTA experiment (`copy-first` vs `share-first`)
  - Instrument events: `poll_shared`, `poll_opened`, `first_response`
- Acceptance:
  - Slack/Telegram/Discord/X preview shows rich title/description/image
  - Variants measurable in analytics

### P1.1 Mobile hot path
- Owner: Frontend
- Effort: M/L (5-8 dev days)
- Expected KPI lift:
  - +15-25% mobile vote completion
  - -20% time-to-first-vote
- Scope:
  - Sticky vote-type controls
  - Ensure first votable slots visible with minimal scrolling
  - Collapse optional sections by default
- Acceptance:
  - On iPhone/Pixel, participant can vote first slot within 2 interactions after entering page

### P1.2 Trust/privacy clarity
- Owner: Product + Frontend + Backend
- Effort: S/M (3-4 dev days)
- Expected KPI lift:
  - +8-12% participant submission on anonymous polls
  - fewer support/privacy complaints
- Scope:
  - Clear copy: anonymous vs named mode behavior
  - Explicit retention/expiration copy and defaults
  - Event expiration shown in creation and event details
- Acceptance:
  - Users can explain data retention behavior from UI copy alone

### P1.3 SEO scale (20-40 pages)
- Owner: Content + Frontend
- Effort: L (ongoing weekly)
- Expected KPI lift:
  - +30-60% organic impressions over 2-3 months
  - +15-25% organic new users
- Scope:
  - Programmatic alternatives/guides/templates pages
  - Strong internal link graph and breadcrumbs
  - Keep sitemap fresh in CI build
- Acceptance:
  - 20+ pages indexed with valid metadata/canonicals

### P2.1 Calendar edge (advanced only)
- Owner: Backend + Frontend
- Effort: M/L
- Expected KPI lift:
  - retention lift for power organizers
- Scope:
  - Keep integrations optional and advanced-only
  - Strong ICS finalize flow first
  - OAuth integrations only after stability budget met
- Acceptance:
  - ICS finalize path reliable; OAuth does not block core path

---

## Experiment Matrix (Start in Sprint 1)
1. Share CTA text
- Variant A: "Share event"
- Variant B: "Send invite link"
- Variant C: "Copy link to invite"

2. Participant viral loop CTA
- Variant A: "Create your own poll"
- Variant B: "Start a new poll in 30 sec"
- Variant C: "Plan your own meeting"

3. Trust copy placement
- Inline near vote submit vs separate privacy note card

Success criterion: statistically meaningful lift in `share -> first vote` and `participant -> creates own poll`.

---

## Week-by-week Execution
- Week 1:
  - Ship P0.1 default-flow cleanup
  - Ship first pass of P0.2 share page + OG polish
- Week 2:
  - Add share/voter CTA experiments + dashboards
  - Iterate top underperforming copy
- Week 3:
  - Mobile hot path pass 1 + screenshot matrix QA
- Week 4:
  - Mobile hot path pass 2 + regression hardening
- Week 5-6:
  - Publish 3-5 SEO pages per week with internal links
- Week 7-8:
  - Calendar edge hardening (advanced only)

---

## Risks and Mitigation
- Risk: adding advanced features bloats default flow
  - Mitigation: strict Simple vs Advanced separation; UI tests for hot path visibility
- Risk: viral features without conversion measurement
  - Mitigation: event instrumentation first, then A/B rollout
- Risk: localization regressions during copy iteration
  - Mitigation: i18n coverage + locale screenshot checks per release
