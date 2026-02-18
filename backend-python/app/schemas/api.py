from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, Field


class CreateEventRequest(BaseModel):
    title: str
    start_date: str
    end_date: str
    daily_start_time: str
    daily_end_time: str
    event_timezone: str = "UTC"


class EventResponse(BaseModel):
    id: str
    slug: str
    title: str
    event_timezone: str
    start_date: str
    end_date: str
    daily_start_time: str
    daily_end_time: str
    is_locked: bool
    locked_slot_start_utc: str | None
    locked_slot_end_utc: str | None
    created_at: datetime
    expires_at: datetime
    last_accessed_at: datetime


class CreateEventResponse(BaseModel):
    slug: str
    organizer_token: str
    share_url: str
    event: EventResponse


class ParticipantResponse(BaseModel):
    id: str
    event_id: str
    name: str
    timezone: str
    created_at: datetime


class HeatmapSlot(BaseModel):
    slot_start_utc: str
    slot_end_utc: str
    count: int


class EventViewResponse(BaseModel):
    event: EventResponse
    participants: list[ParticipantResponse]
    heatmap: list[HeatmapSlot]
    my_availability: list[str] = Field(default_factory=list)


class CreateParticipantRequest(BaseModel):
    name: str
    timezone: str


class CreateParticipantResponse(BaseModel):
    participant: ParticipantResponse
    edit_token: str


class UpdateParticipantRequest(BaseModel):
    name: str
    edit_token: str


class UpdateParticipantResponse(BaseModel):
    participant: ParticipantResponse


class ReplaceAvailabilityRequest(BaseModel):
    timezone: str
    edit_token: str
    slot_start_utc: list[str] = Field(default_factory=list)


class ReplaceAvailabilityResponse(BaseModel):
    updated_slots: int
    heatmap: list[HeatmapSlot]


class LockEventRequest(BaseModel):
    organizer_token: str
    slot_start_utc: str


class LockEventResponse(BaseModel):
    event: EventResponse
