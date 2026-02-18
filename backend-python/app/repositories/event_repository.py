from __future__ import annotations

import datetime as dt
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.exc import NoResultFound
from sqlalchemy.orm import Session

from app.models.availability import Availability
from app.models.event import Event
from app.models.participant import Participant


class NotFoundError(Exception):
    pass


class UnauthorizedError(Exception):
    pass


class AlreadyLockedError(Exception):
    pass


@dataclass
class HeatmapSlot:
    slot_start_utc: str
    slot_end_utc: str
    count: int


class EventRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_events(self, query: str | None = None, limit: int = 200) -> list[Event]:
        stmt = select(Event)
        if query:
            like = f"%{query}%"
            stmt = stmt.where(or_(Event.title.ilike(like), Event.slug.ilike(like)))
        stmt = stmt.order_by(Event.created_at.desc()).limit(limit)
        return list(self.db.execute(stmt).scalars().all())

    def delete_event_by_slug(self, slug: str) -> None:
        event = self.db.execute(select(Event).where(Event.slug == slug)).scalar_one_or_none()
        if event is None:
            raise NotFoundError("event not found")
        self.db.delete(event)
        self.db.commit()

    def cleanup_expired(self) -> None:
        self.db.execute(delete(Event).where(Event.expires_at < func.now()))
        self.db.commit()

    def delete_expired_by_slug(self, slug: str) -> None:
        self.db.execute(delete(Event).where(Event.slug == slug, Event.expires_at < func.now()))
        self.db.commit()

    def touch_event_access(self, event_id: uuid.UUID) -> None:
        self.db.execute(
            text(
                """
                UPDATE events
                SET last_accessed_at = NOW()
                WHERE id = :event_id
                  AND last_accessed_at < NOW() - INTERVAL '2 minutes'
                """
            ),
            {"event_id": str(event_id)},
        )
        self.db.commit()

    def create_event(
        self,
        slug: str,
        title: str,
        event_timezone: str,
        start_date: str,
        end_date: str,
        daily_start_time: str,
        daily_end_time: str,
        organizer_token_hash: str,
        expires_at: dt.datetime,
    ) -> Event:
        event = Event(
            id=uuid.uuid4(),
            slug=slug,
            title=title,
            event_timezone=event_timezone,
            start_date=dt.date.fromisoformat(start_date),
            end_date=dt.date.fromisoformat(end_date),
            daily_start_time=dt.time.fromisoformat(daily_start_time),
            daily_end_time=dt.time.fromisoformat(daily_end_time),
            organizer_token_hash=organizer_token_hash,
            expires_at=expires_at,
        )
        self.db.add(event)
        self.db.commit()
        self.db.refresh(event)
        return event

    def get_event_by_slug(self, slug: str) -> Event:
        stmt = select(Event).where(Event.slug == slug)
        event = self.db.execute(stmt).scalar_one_or_none()
        if event is None:
            raise NotFoundError("event not found")
        return event

    def create_participant(self, event_id: uuid.UUID, name: str, timezone: str, edit_token_hash: str) -> Participant:
        participant = Participant(id=uuid.uuid4(), event_id=event_id, name=name, timezone=timezone, edit_token_hash=edit_token_hash)
        self.db.add(participant)
        self.db.commit()
        self.db.refresh(participant)
        return participant

    def participant_belongs_to_event(self, participant_id: str, event_id: uuid.UUID) -> bool:
        stmt = select(func.count()).select_from(Participant).where(Participant.id == participant_id, Participant.event_id == event_id)
        count = self.db.execute(stmt).scalar_one()
        return bool(count)

    def verify_participant_token(self, participant_id: str, token_hash: str) -> None:
        stmt = select(func.count()).select_from(Participant).where(Participant.id == participant_id, Participant.edit_token_hash == token_hash)
        count = self.db.execute(stmt).scalar_one()
        if count == 0:
            raise UnauthorizedError("invalid participant token")

    def update_participant_timezone(self, participant_id: str, timezone: str) -> None:
        participant = self.db.execute(select(Participant).where(Participant.id == participant_id)).scalar_one_or_none()
        if participant is None:
            raise NotFoundError("participant not found")
        participant.timezone = timezone
        self.db.commit()

    def update_participant_name(self, participant_id: str, name: str) -> Participant:
        participant = self.db.execute(select(Participant).where(Participant.id == participant_id)).scalar_one_or_none()
        if participant is None:
            raise NotFoundError("participant not found")
        participant.name = name
        self.db.commit()
        self.db.refresh(participant)
        return participant

    def replace_availability(self, participant_id: str, slot_starts: list[dt.datetime], slot_duration_minutes: int) -> None:
        with self.db.begin():
            self.db.execute(delete(Availability).where(Availability.participant_id == participant_id))
            for slot_start in slot_starts:
                self.db.add(
                    Availability(
                        id=uuid.uuid4(),
                        participant_id=participant_id,
                        slot_start_utc=slot_start,
                        slot_end_utc=slot_start + dt.timedelta(minutes=slot_duration_minutes),
                    )
                )

    def get_heatmap(self, event_id: uuid.UUID) -> list[HeatmapSlot]:
        stmt = (
            select(Availability.slot_start_utc, Availability.slot_end_utc, func.count().label("count"))
            .join(Participant, Participant.id == Availability.participant_id)
            .where(Participant.event_id == event_id)
            .group_by(Availability.slot_start_utc, Availability.slot_end_utc)
            .order_by(Availability.slot_start_utc.asc())
        )
        rows = self.db.execute(stmt).all()
        return [
            HeatmapSlot(
                slot_start_utc=row.slot_start_utc.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
                slot_end_utc=row.slot_end_utc.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
                count=row.count,
            )
            for row in rows
        ]

    def get_participants(self, event_id: uuid.UUID) -> list[Participant]:
        stmt = select(Participant).where(Participant.event_id == event_id).order_by(Participant.created_at.asc())
        return list(self.db.execute(stmt).scalars().all())

    def get_participant_availability(self, participant_id: str) -> list[str]:
        stmt = select(Availability.slot_start_utc).where(Availability.participant_id == participant_id).order_by(Availability.slot_start_utc.asc())
        rows = self.db.execute(stmt).all()
        return [row.slot_start_utc.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z") for row in rows]

    def lock_event(
        self,
        slug: str,
        organizer_token_hash: str,
        slot_start_utc: dt.datetime,
        slot_end_utc: dt.datetime,
    ) -> Event:
        try:
            with self.db.begin():
                stmt = (
                    select(Event)
                    .where(Event.slug == slug, Event.organizer_token_hash == organizer_token_hash)
                    .with_for_update()
                )
                event = self.db.execute(stmt).scalar_one()
                if event.is_locked:
                    raise AlreadyLockedError("event already locked")
                event.is_locked = True
                event.locked_slot_start_utc = slot_start_utc
                event.locked_slot_end_utc = slot_end_utc
            self.db.refresh(event)
            return event
        except NoResultFound as exc:
            raise UnauthorizedError("invalid organizer token") from exc
