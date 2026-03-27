# Security Notes

This page is a short operator-focused summary of where the main risks are and what the code already does to reduce them.

## Main bottlenecks

- Long-poll / live-update pressure:
  - repeated waiters can create read load on the event hot path
  - mitigation already exists: live-update auto-disable, stream shedding, rate limits
- File-backed storage writes:
  - writes are serialized and simpler than a database, but a single hot event or burst of writes can still bottleneck on disk I/O and the in-memory mutex
- Slug enumeration:
  - custom event slugs can be guessed if they are short or common
  - mitigation: random default slugs, reserved words, slug validation, rate limiting
- Passcode brute force:
  - event passcodes are not meant to be secret forever
  - mitigation: hashed storage, normalization, minimum length
- Feedback or text abuse:
  - any public text field can be used for spam, oversize payloads, or XSS attempts if rendered unsafely later
  - mitigation: strict body limits, enum validation, plain-text rendering, optional Turnstile on anonymous writes

## What the backend already does

- Rejects unknown JSON fields globally.
- Caps request bodies.
- Rate-limits read, write, and stream paths.
- Uses constant-time comparisons for secrets.
- Escapes share-page HTML through server-side templates.
- Treats user text as text, not HTML.
- Limits anonymous participant storage and event counts.
- Exposes `/healthz` as public liveness only.
- Requires `X-Health-Token` for `/healthz/runtime`.
- Uses `HttpOnly` cookies for organizer and participant edit access.
- Supports Cloudflare Turnstile on event creation, join/vote, and feedback when enabled.

## What to watch in production

- Stream waiter counts and long-poll retries.
- 4xx spikes on slug creation, passcode checks, and feedback.
- Repeated write bursts from the same IP or same event slug.
- Slow disk flushes if file mode is used.
- Very large or repeated custom image uploads.

## Password / passcode guidance

If you enable event protection, use a passcode that is:

- at least 12 characters
- random or phrase-based
- not reused from other services

Short passcodes are more likely to be guessed. The system hashes passcodes before storage, but weak passcodes are still guessable at the edge.

## Malicious input guidance

Do not rely on client-side validation for safety.

The safest pattern is:

- validate on the server
- reject unknown JSON keys
- bound every user-controlled string
- render all text escaped
- keep HTML, markdown, and rich text out of public submission paths unless they are explicitly sanitized and required

## Practical hosting posture

- Put Cloudflare in front of the origin.
- Keep `/api/*` uncached.
- Keep `/healthz/runtime` blocked from the public internet or protect it with Cloudflare Access / IP allowlists.
- Use rate limits and bot/WAF rules for long-poll and write endpoints.
- Use Turnstile on anonymous write flows before widening traffic.
- Prefer file-backed storage for cheap startup, with snapshot sync if you need durability later.
