from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from zoneinfo import ZoneInfo

SLOT_MINUTES = 30


@dataclass(frozen=True)
class Slot:
    start_utc: dt.datetime
    end_utc: dt.datetime


def validate_timezone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except Exception as exc:  # pragma: no cover - zoneinfo raises KeyError
        raise ValueError(f"invalid timezone: {name}") from exc


def parse_hm(value: str) -> tuple[int, int]:
    for fmt in ("%H:%M", "%H:%M:%S"):
        try:
            parsed = dt.datetime.strptime(value, fmt)
            return parsed.hour, parsed.minute
        except ValueError:
            pass
    raise ValueError(f"invalid time format: {value}")


def generate_slots(
    start_date: str,
    end_date: str,
    daily_start_time: str,
    daily_end_time: str,
    event_timezone: str,
) -> list[Slot]:
    tz = validate_timezone(event_timezone)
    start_day = dt.date.fromisoformat(start_date)
    end_day = dt.date.fromisoformat(end_date)
    if end_day < start_day:
        raise ValueError("end_date must be >= start_date")

    start_h, start_m = parse_hm(daily_start_time)
    end_h, end_m = parse_hm(daily_end_time)
    if (end_h, end_m) <= (start_h, start_m):
        raise ValueError("daily_end_time must be after daily_start_time")

    slots: list[Slot] = []
    day = start_day
    while day <= end_day:
        window_start_local = dt.datetime(day.year, day.month, day.day, start_h, start_m, tzinfo=tz)
        window_end_local = dt.datetime(day.year, day.month, day.day, end_h, end_m, tzinfo=tz)
        cursor = window_start_local
        while cursor < window_end_local:
            nxt = cursor + dt.timedelta(minutes=SLOT_MINUTES)
            if nxt > window_end_local:
                break
            slots.append(
                Slot(
                    start_utc=cursor.astimezone(dt.timezone.utc),
                    end_utc=nxt.astimezone(dt.timezone.utc),
                )
            )
            cursor = nxt
        day += dt.timedelta(days=1)

    slots.sort(key=lambda s: s.start_utc)
    return slots
