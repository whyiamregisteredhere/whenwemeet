# Growth Roadmap

## Release order

| Priority | Feature | Surface | Expected KPI impact | Difficulty | Viral / SEO potential | Status |
| --- | --- | --- | --- | --- | --- | --- |
| P0 | Best time spots with vote threshold | Simple organizer view | Higher organizer completion, fewer abandoned polls before lock | Medium | Medium | Done |
| P0 | Final answer summary card + cleaner share surface | Simple organizer + voter final state | Better share-through after lock, stronger repeat usage | Medium | High | In progress |
| P0 | Local-time-first voter UX with optional timezone change | Simple voter view | Higher vote completion on first visit | Medium | Low | In progress |
| P1 | Recommendation rationale on top slots | Simple organizer view | Faster organizer decision making | Low | Medium | Partial |
| P1 | Completion nudges for low-response polls | Simple organizer view | Higher response completion rate | Medium | Medium | Planned |
| P1 | Personal link memory / recovery clarity | Advanced organizer + participant recovery | Higher return usage, fewer support moments | Medium | Low | Planned |
| P1 | Share-ready preview card / OG polish | Share URLs and social preview | Higher viral sharing conversion | Medium | High | Planned |
| P1 | Final answer page polish for closed polls | Simple final state | Better end-state clarity and calendar adoption | Medium | Medium | Planned |
| P2 | Fast templates by intent | Simple create flow | Better activation for first-time organizers | Medium | High | Planned |
| P2 | Soft deadline urgency | Advanced organizer tools | More completed polls, fewer stale events | Medium | Medium | Planned |

## Scope rules

### Simple mode
- Minimal create path
- Minimal vote path
- Best time spots only after enough signal
- Final answer card when locked
- Local-time voting by default
- Share-first organizer flow

### Advanced mode
- Timezone override controls
- Custom URL / passcode / expiration controls
- Recovery and organizer management controls
- Future calendar integrations and heavier automation

## Execution notes
- Keep organizer analysis hidden until the poll has enough signal to be trustworthy.
- Keep timezone overrides available, but never as a blocking first-step for voters.
- Treat the locked state as a shareable result, not an admin-only system state.
- Optimize every release for three loops: create, vote, share.
