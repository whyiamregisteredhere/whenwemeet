from __future__ import annotations

import datetime as dt
import uuid

from sqlalchemy import Boolean, Date, DateTime, String, Time, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Event(Base):
    __tablename__ = "events"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String, unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String, nullable=False)
    event_timezone: Mapped[str] = mapped_column(String, nullable=False)
    start_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    end_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    daily_start_time: Mapped[dt.time] = mapped_column(Time, nullable=False)
    daily_end_time: Mapped[dt.time] = mapped_column(Time, nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    locked_slot_start_utc: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    locked_slot_end_utc: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    organizer_token_hash: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=text("NOW()"), nullable=False)
    expires_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    last_accessed_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=text("NOW()"), nullable=False, index=True)
