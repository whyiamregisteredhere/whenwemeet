from __future__ import annotations

from app.utils.timezone import generate_slots


def test_generate_slots_count_and_utc_conversion() -> None:
    slots = generate_slots("2026-03-29", "2026-03-29", "09:00", "10:00", "Europe/Berlin")
    assert len(slots) == 2
    assert slots[0].start_utc.isoformat().replace("+00:00", "Z") == "2026-03-29T07:00:00Z"


def test_generate_slots_dst_shift() -> None:
    before = generate_slots("2026-03-28", "2026-03-28", "09:00", "09:30", "Europe/Berlin")
    after = generate_slots("2026-03-29", "2026-03-29", "09:00", "09:30", "Europe/Berlin")
    assert len(before) == 1
    assert len(after) == 1
    assert before[0].start_utc != after[0].start_utc
