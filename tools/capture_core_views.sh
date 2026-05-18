#!/usr/bin/env bash
set -euo pipefail

cat <<'OUT'
Capture these views before asking for a broad UI audit:

1. Create event - one-time - desktop
2. Create event - recurring - desktop
3. Create event - one-time - mobile
4. Participant open event - desktop
5. Participant open event - mobile
6. Organizer open event - desktop
7. Organizer open event - mobile
8. Locked/final answer - participant
9. Locked/final answer - organizer
10. Share / reminder / final-answer surfaces if they changed

Rule:
- If the task is a bug fix, capture only the affected surface.
- Do not capture the full catalog unless the task is an audit.
OUT
