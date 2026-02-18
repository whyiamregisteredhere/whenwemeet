from __future__ import annotations

import datetime as dt
import uuid
from dataclasses import dataclass

import pytest

from app.repositories.event_repository import AlreadyLockedError, NotFoundError, UnauthorizedError
from app.schemas.api import CreateParticipantRequest, LockEventRequest, ReplaceAvailabilityRequest
from app.services.event_service import EventService
from app.utils.security import hash_token


@dataclass
class FakeEvent:
    id: uuid.UUID
    slug: str
    title: str
    event_timezone: str
    start_date: dt.date
    end_date: dt.date
    daily_start_time: dt.time
    daily_end_time: dt.time
    slot_duration_minutes: int = 30
    is_locked: bool = False
    locked_slot_start_utc: dt.datetime | None = None
    locked_slot_end_utc: dt.datetime | None = None
    created_at: dt.datetime = dt.datetime.now(dt.timezone.utc)
    expires_at: dt.datetime = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=30)
    last_accessed_at: dt.datetime = dt.datetime.now(dt.timezone.utc)


@dataclass
class FakeParticipant:
    id: str
    event_id: uuid.UUID
    name: str
    timezone: str
    created_at: dt.datetime


@dataclass
class FakeHeatmapSlot:
    slot_start_utc: str
    slot_end_utc: str
    count: int


class FakeRepo:
    def __init__(self, event: FakeEvent, organizer_token: str) -> None:
        self.event = event
        self.organizer_hash = hash_token(organizer_token)
        self.participants: dict[str, FakeParticipant] = {}
        self.tokens: dict[str, str] = {}
        self.availability: dict[str, set[str]] = {}

    def cleanup_expired(self) -> None:
        return None

    def delete_expired_by_slug(self, slug: str) -> None:
        return None

    def touch_event_access(self, event_id: uuid.UUID) -> None:
        if event_id == self.event.id:
            self.event.last_accessed_at = dt.datetime.now(dt.timezone.utc)

    def get_event_by_slug(self, slug: str) -> FakeEvent:
        if slug != self.event.slug:
            raise NotFoundError("event not found")
        return self.event

    def create_participant(self, event_id: uuid.UUID, name: str, timezone: str, edit_token_hash: str) -> FakeParticipant:
        pid = f"p-{len(self.participants) + 1}"
        participant = FakeParticipant(
            id=pid,
            event_id=event_id,
            name=name,
            timezone=timezone,
            created_at=dt.datetime.now(dt.timezone.utc),
        )
        self.participants[pid] = participant
        self.tokens[pid] = edit_token_hash
        self.availability[pid] = set()
        return participant

    def get_participants(self, event_id: uuid.UUID) -> list[FakeParticipant]:
        return [p for p in self.participants.values() if p.event_id == event_id]

    def participant_belongs_to_event(self, participant_id: str, event_id: uuid.UUID) -> bool:
        participant = self.participants.get(participant_id)
        return participant is not None and participant.event_id == event_id

    def verify_participant_token(self, participant_id: str, token_hash: str) -> None:
        if self.tokens.get(participant_id) != token_hash:
            raise UnauthorizedError("invalid")

    def update_participant_timezone(self, participant_id: str, timezone: str) -> None:
        participant = self.participants.get(participant_id)
        if participant is None:
            raise NotFoundError("participant not found")
        participant.timezone = timezone

    def replace_availability(self, participant_id: str, slot_starts: list[dt.datetime], slot_duration_minutes: int) -> None:
        self.availability[participant_id] = {v.isoformat().replace("+00:00", "Z") for v in slot_starts}

    def get_heatmap(self, event_id: uuid.UUID) -> list[FakeHeatmapSlot]:
        counts: dict[str, int] = {}
        for pid, slots in self.availability.items():
            participant = self.participants.get(pid)
            if participant and participant.event_id == event_id:
                for slot in slots:
                    counts[slot] = counts.get(slot, 0) + 1
        out: list[FakeHeatmapSlot] = []
        for slot, count in counts.items():
            start = dt.datetime.fromisoformat(slot.replace("Z", "+00:00"))
            end = (start + dt.timedelta(minutes=self.event.slot_duration_minutes)).isoformat().replace("+00:00", "Z")
            out.append(FakeHeatmapSlot(slot_start_utc=slot, slot_end_utc=end, count=count))
        return out

    def get_participant_availability(self, participant_id: str) -> list[str]:
        return sorted(self.availability.get(participant_id, set()))

    def lock_event(self, slug: str, organizer_token_hash: str, slot_start_utc: dt.datetime, slot_end_utc: dt.datetime) -> FakeEvent:
        if slug != self.event.slug or organizer_token_hash != self.organizer_hash:
            raise UnauthorizedError("invalid")
        if self.event.is_locked:
            raise AlreadyLockedError("locked")
        self.event.is_locked = True
        self.event.locked_slot_start_utc = slot_start_utc
        self.event.locked_slot_end_utc = slot_end_utc
        return self.event


def make_service() -> tuple[EventService, FakeRepo]:
    event = FakeEvent(
        id=uuid.uuid4(),
        slug="abc",
        title="Test",
        event_timezone="UTC",
        start_date=dt.date(2026, 1, 10),
        end_date=dt.date(2026, 1, 10),
        daily_start_time=dt.time(9, 0),
        daily_end_time=dt.time(10, 0),
    )
    repo = FakeRepo(event, "org-token")
    return EventService(repo=repo), repo


def test_replace_availability_updates_heatmap() -> None:
    svc, _repo = make_service()
    created = svc.create_participant("abc", CreateParticipantRequest(name="Alice", timezone="UTC"))

    result = svc.replace_availability(
        "abc",
        created["participant"]["id"],
        ReplaceAvailabilityRequest(
            timezone="UTC",
            edit_token=created["edit_token"],
            slot_start_utc=["2026-01-10T09:00:00Z", "2026-01-10T09:30:00Z"],
        ),
    )

    assert result["updated_slots"] == 2
    assert len(result["heatmap"]) == 2


def test_replace_availability_uses_event_slot_duration_for_heatmap() -> None:
    svc, repo = make_service()
    repo.event.slot_duration_minutes = 45
    created = svc.create_participant("abc", CreateParticipantRequest(name="Alice", timezone="UTC"))

    result = svc.replace_availability(
        "abc",
        created["participant"]["id"],
        ReplaceAvailabilityRequest(
            timezone="UTC",
            edit_token=created["edit_token"],
            slot_start_utc=["2026-01-10T09:00:00Z"],
        ),
    )

    assert result["updated_slots"] == 1
    assert result["heatmap"][0]["slot_end_utc"] == "2026-01-10T09:45:00Z"


def test_lock_event_atomic_logic() -> None:
    svc, _repo = make_service()

    svc.lock_event("abc", LockEventRequest(organizer_token="org-token", slot_start_utc="2026-01-10T09:00:00Z"))

    with pytest.raises(AlreadyLockedError):
        svc.lock_event("abc", LockEventRequest(organizer_token="org-token", slot_start_utc="2026-01-10T09:30:00Z"))


def test_many_participants_aggregation_and_overwrite() -> None:
    svc, _repo = make_service()
    _repo.event.daily_end_time = dt.time(11, 0)
    participants: list[tuple[str, str]] = []

    for i in range(24):
        timezone = "UTC" if i % 2 == 0 else "America/New_York"
        created = svc.create_participant("abc", CreateParticipantRequest(name=f"User {i}", timezone=timezone))
        pid = created["participant"]["id"]
        token = created["edit_token"]
        participants.append((pid, token))

        selection = ["2026-01-10T09:00:00Z"]
        if i < 18:
            selection.append("2026-01-10T09:30:00Z")
        if i % 2 == 0:
            selection.append("2026-01-10T10:00:00Z")
        if i % 3 == 0:
            selection.append("2026-01-10T10:30:00Z")

        svc.replace_availability(
            "abc",
            pid,
            ReplaceAvailabilityRequest(
                timezone=timezone,
                edit_token=token,
                slot_start_utc=selection,
            ),
        )

    view = svc.get_event("abc", None, None)
    counts = {slot["slot_start_utc"]: slot["count"] for slot in view["heatmap"]}
    assert counts["2026-01-10T09:00:00Z"] == 24
    assert counts["2026-01-10T09:30:00Z"] == 18
    assert counts["2026-01-10T10:00:00Z"] == 12
    assert counts["2026-01-10T10:30:00Z"] == 8

    first_id, first_token = participants[0]
    overwrite = svc.replace_availability(
        "abc",
        first_id,
        ReplaceAvailabilityRequest(
            timezone="Europe/Berlin",
            edit_token=first_token,
            slot_start_utc=["2026-01-10T09:30:00Z"],
        ),
    )
    assert overwrite["updated_slots"] == 1

    updated = svc.get_event("abc", first_id, first_token)
    updated_counts = {slot["slot_start_utc"]: slot["count"] for slot in updated["heatmap"]}
    assert updated_counts["2026-01-10T09:00:00Z"] == 23
    assert updated_counts["2026-01-10T09:30:00Z"] == 18
    assert updated_counts["2026-01-10T10:00:00Z"] == 11
    assert updated_counts["2026-01-10T10:30:00Z"] == 7
    assert updated["my_availability"] == ["2026-01-10T09:30:00Z"]

    me = next(participant for participant in updated["participants"] if participant["id"] == first_id)
    assert me["timezone"] == "Europe/Berlin"
