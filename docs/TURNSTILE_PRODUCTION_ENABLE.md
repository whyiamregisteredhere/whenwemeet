# Turnstile Production Enable

Last updated: 2026-05-23

This document is the exact procedure for enabling Cloudflare Turnstile in production for `whenwemeet.io`.

## Goal

Protect anonymous write actions without adding login friction.

Current target surfaces:

- create event
- join event
- feedback submit

## Current production gap

At the time of writing, real production env values show Turnstile is disabled:

- `TURNSTILE_ENABLED=false`
- `TURNSTILE_REQUIRE_ON_CREATE=false`
- `TURNSTILE_REQUIRE_ON_JOIN=false`
- `TURNSTILE_REQUIRE_ON_FEEDBACK=false`
- `TURNSTILE_SECRET_KEY=` empty
- `VITE_TURNSTILE_SITE_KEY=` empty

## Required Cloudflare setup

1. Create a Turnstile widget in Cloudflare.
2. Set the hostname to:
   - `whenwemeet.io`
3. Copy:
   - site key
   - secret key

## Required production env changes

Update [deploy/.env.prod](/Users/yube/git/when2plan/deploy/.env.prod):

```dotenv
TURNSTILE_ENABLED=true
TURNSTILE_SECRET_KEY=replace-with-cloudflare-turnstile-secret
TURNSTILE_EXPECTED_HOSTNAME=whenwemeet.io
TURNSTILE_REQUIRE_ON_CREATE=true
TURNSTILE_REQUIRE_ON_JOIN=true
TURNSTILE_REQUIRE_ON_FEEDBACK=true
VITE_TURNSTILE_SITE_KEY=replace-with-cloudflare-turnstile-site-key
```

## Deployment sequence

1. Edit `deploy/.env.prod` with the real Turnstile keys.
2. Confirm the site key and secret key match the same widget.
3. Run:

```bash
./tools/tests_release.sh
./tools/tests_full_after_gate.sh
./tools/smoke_live_prod_edge.sh
./tools/publish_prod.sh
```

## Post-deploy checks

Manually verify on production:

1. create page loads normally
2. create event still succeeds
3. participant join still succeeds
4. feedback submit still succeeds if used
5. missing or invalid Turnstile token is rejected on protected write endpoints

## Failure modes to watch for

- challenge widget does not render because `VITE_TURNSTILE_SITE_KEY` is empty or wrong
- all protected writes fail because `TURNSTILE_SECRET_KEY` is empty or wrong
- hostname mismatch because `TURNSTILE_EXPECTED_HOSTNAME` is incorrect
- app appears broken on create/join because the challenge fails silently and the UI error is unclear

## Recommendation

Enable Turnstile before public promotion if reputation matters.
For a side project, this is one of the cheapest high-value protections you can add.
