# Simple Idea Discovery for whenwemeet.io

## Purpose
Capture a repeatable way to find simple, high-demand, low-abuse product ideas adjacent to whenwemeet.io.

The goal is not to turn the product into a calendar platform or social network. The goal is to identify small coordination jobs that:
- happen often
- already live in chat threads
- can be replaced by one shareable link
- are simple enough to use on mobile in under a minute
- do not expand the abuse/moderation surface too aggressively

## Core Product Thesis
The strongest growth pattern in this category is not “more scheduling features.” It is:

> Replace one messy group-chat coordination thread with one fast, shareable decision link.

That means the product wins when it is:
- faster than manual chat coordination
- clearer than a spreadsheet
- lighter than a full calendar
- easier to share than a traditional scheduling tool

## What Competitors and Adjacent Winners Suggest

### Observed market pattern
Successful adjacent products tend to compress one annoying coordination task into:
- one page
- one action flow
- one shareable artifact
- one clear result

### Examples worth studying
- When2meet: speed, low-friction creation, no-account default
- Doodle Polls: quick poll creation, reminders, final answer distribution
- Rallly: collaborative scheduling with simple poll mechanics
- Partiful: shareability, social polish, invite/distribution loop
- Apple Invites: elegant invite artifact and RSVP follow-through
- Howbout: social planning and friend-group habit formation
- Splitwise: a tiny repeated coordination pain turned into a default utility

### Key takeaways
1. Speed still wins.
2. Viral growth comes from distribution artifacts, not complex setup.
3. The best products own the entire small-group decision lifecycle, not just one form.
4. Repeated group behaviors are more valuable than one-off utility features.

## How to Find Strong Adjacent Ideas

Use this filter before committing to a new feature.

### 1. Look for a messy thread
A promising job usually already exists in:
- WhatsApp
- iMessage
- Discord
- Telegram
- Slack
- Instagram DMs

If people currently solve it with long back-and-forth messages, it is promising.

### 2. Ask whether one link can replace the thread
Strong ideas usually collapse into one shareable object:
- a poll
- an answer card
- an RSVP page
- a reminder card
- a “best option” summary

If the idea needs a dashboard, inbox, social feed, or many permissions, it is probably too heavy.

### 3. Favor repeated group behaviors
The best ideas repeat:
- every week
- every class/project cycle
- every club meeting
- every trip planning cycle
- every gaming session

Repeated use is more valuable than novelty.

### 4. Favor organizer-to-participant loops
The healthiest loop is:
1. one organizer creates
2. many participants open
3. some participants later become organizers

Ideas that strengthen this loop are high-value.

### 5. Penalize abuse-heavy ideas
Avoid features that make the app look like:
- a messaging platform
- a public content platform
- a bulk invite sender
- a generic landing-page host
- an open community platform

These increase moderation and provider-risk surface without improving the core product.

## Idea Evaluation Rubric
Score each idea from 1 to 5.

### Product value
- Frequency: how often does the user need this?
- Pain: how annoying is the current manual workflow?
- Speed gain: does this make the task faster than chat?
- Mobile simplicity: can this be completed comfortably on a phone?
- Reuse: will the same user/group come back?

### Growth value
- Shareability: does it create a naturally shareable artifact?
- Loop strength: can participants become organizers?
- SEO discoverability: can people search for this job?
- Screenshot-worthiness: is the result easy to share visually?

### Risk / cost
- Abuse risk: can it be used for spam, phishing, scraping, or platform abuse?
- Moderation burden: would you need a trust-and-safety operation?
- Implementation weight: can this stay small and reliable?
- UX complexity: does it make the default flow harder to understand?

### Build threshold
Prefer ideas that are:
- high on frequency, speed gain, shareability, and mobile simplicity
- low on abuse risk, moderation burden, and UX complexity

## Best Adjacent Ideas for whenwemeet.io

### 1. Final answer share card
A locked-event artifact that shows the chosen time clearly and is designed to be shared into chats.

Why it is strong:
- screenshot-worthy
- naturally shareable
- useful even to non-voters
- helps convert finished polls into new traffic

### 2. Invite / reminder / final-answer copy pack
One-tap copy variants for:
- initial invite
- reminder to non-voters
- final answer announcement

Why it is strong:
- very cheap to maintain
- directly helps completion
- lives inside existing group-chat behavior
- does not require building messaging infrastructure

### 3. “Who’s free this week?” micro-poll
An even lighter, more casual poll mode:
- very small setup
- short horizon
- ephemeral by default

Why it is strong:
- fits friend groups and students
- more frequent than formal meeting scheduling
- lower setup friction than a fully named event

### 4. Lock-then-RSVP hybrid
After the organizer chooses the final time, the same page can optionally become a simple RSVP surface.

Why it is strong:
- closes the loop after scheduling
- useful for dinners, clubs, trips, study groups
- still simple if it starts only after finalization

### 5. Post-lock lightweight planning helpers
After a time is chosen:
- add to calendar
- copy final answer
- optional location
- optional note or checklist

Why it is strong:
- helps the plan actually happen
- creates repeat use without changing the core simplicity

## Best Niches to Target First

### Student project groups
- repeated scheduling pain
- already coordinate in chat
- high share-to-new-organizer potential

### Clubs and committees
- one organizer, many participants
- recurring use
- strong SEO intent

### D&D / gaming groups
- frequent repeated scheduling
- communities already use web tools
- easy word-of-mouth spread

### Friend hangouts / dinners
- emotionally shareable
- larger total market than formal meetings
- final answer artifact matters a lot

### Small volunteer or team coordination
- practical retention use case
- lower virality than students/social, but strong utility

## What to Avoid for Now
- Full calendar replacement
- Native chat system
- Bulk email or SMS sending
- Public social feed or event discovery
- Heavy identity features that slow the default flow
- Anything that meaningfully increases moderation obligations

## Product Direction Guardrails
Keep these constraints explicit:
- default path must remain fast and simple
- no-auth simplicity is part of the product value
- advanced features must not leak into the default create/vote path
- every new surface should improve either completion, sharing, or repeat use
- features that increase abuse risk need a higher bar than purely local UI improvements

## Proposed Near-Term Idea Backlog

### High-confidence
1. Final answer share card improvements
2. Reminder/final-answer copy pack
3. Better participant-to-organizer loop CTA
4. Student / club use-case landing pages

### Worth prototyping
5. “Who’s free this week?” micro-poll
6. Lock-then-RSVP hybrid
7. Post-lock lightweight planning helpers

### Defer
8. Bot-assisted poll creation for Discord / Telegram
9. Calendar-like multi-event management
10. Any feature that starts to resemble a hosted communications platform

## Decision Rule for Future Features
Before building a new idea, answer:
1. Does it replace a messy group-chat workflow?
2. Can one link represent the solution?
3. Is it still easy on mobile?
4. Will it repeat often enough to matter?
5. Does it strengthen the organizer-to-participant loop?
6. Does it avoid creating a major new abuse surface?

If the answer is not clearly yes to most of these, the idea should probably wait.
