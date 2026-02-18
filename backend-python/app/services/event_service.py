from __future__ import annotations

import datetime as dt
from typing import Any

from app.repositories.event_repository import (
    AlreadyLockedError,
    EventRepository,
    NotFoundError,
    UnauthorizedError,
)
from app.schemas.api import (
    CreateEventRequest,
    CreateParticipantRequest,
    LockEventRequest,
    ReplaceAvailabilityRequest,
    UpdateParticipantRequest,
)
from app.utils.ics import build_ics
from app.utils.security import hash_token, new_slug, new_token
from app.utils.timezone import generate_slots, validate_timezone


class EventService:
    def __init__(self, repo: EventRepository):
        self.repo = repo

    def create_event(self, req: CreateEventRequest) -> dict[str, Any]:
        if not req.title.strip():
            raise ValueError("title is required")

        timezone = req.event_timezone.strip() or "UTC"
        validate_timezone(timezone)
        generate_slots(req.start_date, req.end_date, req.daily_start_time, req.daily_end_time, timezone)

        slug = new_slug()
        organizer_token = new_token()

        event = self.repo.create_event(
            slug=slug,
            title=req.title.strip(),
            event_timezone=timezone,
            start_date=req.start_date,
            end_date=req.end_date,
            daily_start_time=req.daily_start_time,
            daily_end_time=req.daily_end_time,
            organizer_token_hash=hash_token(organizer_token),
            # Keep events long-lived; access recency is tracked via last_accessed_at.
            expires_at=dt.datetime(9999, 12, 31, 23, 59, 59, tzinfo=dt.timezone.utc),
        )

        return {
            "slug": slug,
            "organizer_token": organizer_token,
            "event": serialize_event(event),
        }

    def get_event(self, slug: str, participant_id: str | None, edit_token: str | None) -> dict[str, Any]:
        event = self.repo.get_event_by_slug(slug)
        self.repo.touch_event_access(event.id)
        participants = self.repo.get_participants(event.id)
        heatmap = self.repo.get_heatmap(event.id)

        my_availability: list[str] = []
        if participant_id and edit_token:
            try:
                self.repo.verify_participant_token(participant_id, hash_token(edit_token))
                my_availability = self.repo.get_participant_availability(participant_id)
            except UnauthorizedError:
                my_availability = []

        return {
            "event": serialize_event(event),
            "participants": [serialize_participant(p) for p in participants],
            "heatmap": [slot.__dict__ for slot in heatmap],
            "my_availability": my_availability,
        }

    def create_participant(self, slug: str, req: CreateParticipantRequest) -> dict[str, Any]:
        if not req.name.strip():
            raise ValueError("name is required")
        validate_timezone(req.timezone)

        event = self.repo.get_event_by_slug(slug)
        self.repo.touch_event_access(event.id)
        edit_token = new_token()
        participant = self.repo.create_participant(event.id, req.name.strip(), req.timezone, hash_token(edit_token))

        return {"participant": serialize_participant(participant), "edit_token": edit_token}

    def replace_availability(self, slug: str, participant_id: str, req: ReplaceAvailabilityRequest) -> dict[str, Any]:
        if not req.edit_token:
            raise ValueError("edit_token is required")
        validate_timezone(req.timezone)

        event = self.repo.get_event_by_slug(slug)
        self.repo.touch_event_access(event.id)
        if not self.repo.participant_belongs_to_event(participant_id, event.id):
            raise NotFoundError("participant not found")

        self.repo.verify_participant_token(participant_id, hash_token(req.edit_token))
        self.repo.update_participant_timezone(participant_id, req.timezone)

        allowed_slots = generate_slots(
            event.start_date.isoformat(),
            event.end_date.isoformat(),
            event.daily_start_time.isoformat(),
            event.daily_end_time.isoformat(),
            event.event_timezone,
        )
        allowed = {slot.start_utc.isoformat().replace("+00:00", "Z") for slot in allowed_slots}

        parsed: list[dt.datetime] = []
        seen: set[str] = set()
        for raw in req.slot_start_utc:
            value = dt.datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(dt.timezone.utc)
            key = value.isoformat().replace("+00:00", "Z")
            if key not in allowed:
                raise ValueError("slot out of event range")
            if key in seen:
                continue
            seen.add(key)
            parsed.append(value)

        self.repo.replace_availability(participant_id, parsed, event.slot_duration_minutes)
        heatmap = self.repo.get_heatmap(event.id)
        return {
            "updated_slots": len(parsed),
            "heatmap": [slot.__dict__ for slot in heatmap],
        }

    def update_participant(self, slug: str, participant_id: str, req: UpdateParticipantRequest) -> dict[str, Any]:
        if not req.name.strip():
            raise ValueError("name is required")
        if not req.edit_token:
            raise ValueError("edit_token is required")

        event = self.repo.get_event_by_slug(slug)
        self.repo.touch_event_access(event.id)
        if not self.repo.participant_belongs_to_event(participant_id, event.id):
            raise NotFoundError("participant not found")

        self.repo.verify_participant_token(participant_id, hash_token(req.edit_token))
        participant = self.repo.update_participant_name(participant_id, req.name.strip())
        return {"participant": serialize_participant(participant)}

    def lock_event(self, slug: str, req: LockEventRequest) -> dict[str, Any]:
        if not req.organizer_token:
            raise ValueError("organizer_token is required")

        event = self.repo.get_event_by_slug(slug)
        self.repo.touch_event_access(event.id)
        slot_start = dt.datetime.fromisoformat(req.slot_start_utc.replace("Z", "+00:00")).astimezone(dt.timezone.utc)
        slot_end = slot_start + dt.timedelta(minutes=30)

        allowed_slots = generate_slots(
            event.start_date.isoformat(),
            event.end_date.isoformat(),
            event.daily_start_time.isoformat(),
            event.daily_end_time.isoformat(),
            event.event_timezone,
        )
        allowed = {slot.start_utc.isoformat().replace("+00:00", "Z") for slot in allowed_slots}
        if slot_start.isoformat().replace("+00:00", "Z") not in allowed:
            raise ValueError("slot out of event range")

        locked = self.repo.lock_event(slug, hash_token(req.organizer_token), slot_start, slot_end)
        return {"event": serialize_event(locked)}

    def build_ics(self, slug: str) -> tuple[str, str]:
        event = self.repo.get_event_by_slug(slug)
        if not event.is_locked or event.locked_slot_start_utc is None or event.locked_slot_end_utc is None:
            raise ValueError("event is not locked")

        payload = build_ics(event.title, event.locked_slot_start_utc, event.locked_slot_end_utc)
        return f"{event.slug}.ics", payload


def serialize_event(event) -> dict[str, Any]:
    return {
        "id": str(event.id),
        "slug": event.slug,
        "title": event.title,
        "event_timezone": event.event_timezone,
        "start_date": event.start_date.isoformat(),
        "end_date": event.end_date.isoformat(),
        "daily_start_time": event.daily_start_time.strftime("%H:%M"),
        "daily_end_time": event.daily_end_time.strftime("%H:%M"),
        "is_locked": event.is_locked,
        "locked_slot_start_utc": to_utc_str(event.locked_slot_start_utc),
        "locked_slot_end_utc": to_utc_str(event.locked_slot_end_utc),
        "created_at": event.created_at,
        "expires_at": event.expires_at,
        "last_accessed_at": event.last_accessed_at,
    }


def serialize_participant(participant) -> dict[str, Any]:
    return {
        "id": str(participant.id),
        "event_id": str(participant.event_id),
        "name": participant.name,
        "timezone": participant.timezone,
        "created_at": participant.created_at,
    }


def to_utc_str(value: dt.datetime | None) -> str | None:
    if value is None:
        return None
    return value.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


__all__ = [
    "AlreadyLockedError",
    "EventService",
    "NotFoundError",
    "UnauthorizedError",
]
