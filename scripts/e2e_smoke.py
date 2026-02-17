#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone


def request_json(
    method: str,
    url: str,
    payload: dict | None = None,
    expected_status: int | None = None,
) -> dict:
    body = None
    headers = {"Content-Type": "application/json"}
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            if expected_status is not None and resp.status != expected_status:
                raise RuntimeError(f"Unexpected status {resp.status} for {method} {url}: {raw}")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        error_body = exc.read().decode("utf-8")
        raise RuntimeError(f"HTTP {exc.code} for {method} {url}: {error_body}") from exc


def request_text(method: str, url: str, expected_status: int | None = None) -> str:
    req = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            if expected_status is not None and resp.status != expected_status:
                raise RuntimeError(f"Unexpected status {resp.status} for {method} {url}: {raw}")
            return raw
    except urllib.error.HTTPError as exc:
        error_body = exc.read().decode("utf-8")
        raise RuntimeError(f"HTTP {exc.code} for {method} {url}: {error_body}") from exc


def iso_date_utc(offset_days: int = 1) -> str:
    date = (datetime.now(timezone.utc) + timedelta(days=offset_days)).date()
    return date.isoformat()


def run(base_url: str) -> None:
    base = base_url.rstrip("/")
    start_date = iso_date_utc(1)

    print("1) Health check")
    health = request_json("GET", f"{base}/healthz", expected_status=200)
    if health.get("status") != "ok":
        raise RuntimeError(f"Unexpected health response: {health}")

    print("2) Create event")
    event_title = f"E2E Smoke {int(time.time())}"
    created = request_json(
        "POST",
        f"{base}/api/events",
        payload={
            "title": event_title,
            "event_type": "one_time",
            "event_timezone": "UTC",
            "slot_duration_minutes": 30,
            "allow_if_needed": False,
            "proposed_slots": [
                {"date": start_date, "time": "10:00"},
                {"date": start_date, "time": "10:30"},
            ],
        },
        expected_status=201,
    )
    slug = created["slug"]
    organizer_token = created["organizer_token"]

    print("3) Join participants")
    p1 = request_json(
        "POST",
        f"{base}/api/events/{slug}/participants",
        payload={"name": "Alice", "timezone": "UTC", "anonymous": False},
        expected_status=201,
    )
    p2 = request_json(
        "POST",
        f"{base}/api/events/{slug}/participants",
        payload={"name": "Bob", "timezone": "UTC", "anonymous": False},
        expected_status=201,
    )
    p1_id = p1["participant"]["id"]
    p2_id = p2["participant"]["id"]
    p1_token = p1["edit_token"]
    p2_token = p2["edit_token"]

    print("4) Read event slots")
    event = request_json("GET", f"{base}/api/events/{slug}", expected_status=200)
    slots = event.get("event_slots", [])
    if len(slots) < 2:
        raise RuntimeError(f"Expected at least 2 slots, got {len(slots)}")
    slot1 = slots[0]["slot_start_utc"]
    slot2 = slots[1]["slot_start_utc"]

    print("5) Submit availability")
    request_json(
        "PUT",
        f"{base}/api/events/{slug}/participants/{p1_id}/availability",
        payload={
            "timezone": "UTC",
            "edit_token": p1_token,
            "slot_start_utc": [slot1],
            "if_needed_slot_start_utc": [],
        },
        expected_status=200,
    )
    request_json(
        "PUT",
        f"{base}/api/events/{slug}/participants/{p2_id}/availability",
        payload={
            "timezone": "UTC",
            "edit_token": p2_token,
            "slot_start_utc": [slot1, slot2],
            "if_needed_slot_start_utc": [],
        },
        expected_status=200,
    )

    print("6) Validate heatmap aggregation")
    event_after_votes = request_json("GET", f"{base}/api/events/{slug}", expected_status=200)
    heatmap = {item["slot_start_utc"]: item["count"] for item in event_after_votes.get("heatmap", [])}
    if heatmap.get(slot1) != 2:
        raise RuntimeError(f"Expected slot1 count=2, got {heatmap.get(slot1)}")
    if heatmap.get(slot2) != 1:
        raise RuntimeError(f"Expected slot2 count=1, got {heatmap.get(slot2)}")

    print("7) Lock event and fetch ICS")
    request_json(
        "POST",
        f"{base}/api/events/{slug}/lock",
        payload={"organizer_token": organizer_token, "slot_start_utc": slot1},
        expected_status=200,
    )
    ics = request_text("GET", f"{base}/api/events/{slug}/ics", expected_status=200)
    if "BEGIN:VCALENDAR" not in ics or "END:VCALENDAR" not in ics:
        raise RuntimeError("ICS payload does not look valid")

    print("")
    print(f"PASS: E2E smoke test passed for slug={slug}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run an end-to-end API smoke test for when2plan.")
    parser.add_argument("--base-url", default="http://localhost:8080", help="Backend base URL (default: http://localhost:8080)")
    args = parser.parse_args()
    try:
        run(args.base_url)
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

