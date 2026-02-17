#!/usr/bin/env python3
"""Build a simple usage report from backend request logs.

Supports:
- backend-go structured JSON lines produced by RequestLog middleware
- backend-python lines containing: http_request {"...json..."}

Examples:
  docker compose logs backend-go backend-python | python3 scripts/usage_report.py
  python3 scripts/usage_report.py /var/log/when2plan/*.log
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable


PYTHON_LOG_RE = re.compile(r"http_request(?:_failed)?\s+(\{.*\})")
SLUG_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-]{6,}$")
UUID_SEGMENT_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    flags=re.IGNORECASE,
)


@dataclass
class RequestRecord:
    method: str
    path: str
    status: int
    latency_ms: float
    client_ip: str
    route: str


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Summarize when2plan backend request logs.")
    parser.add_argument("paths", nargs="*", help="Log file paths. If omitted, read from stdin.")
    parser.add_argument("--top", type=int, default=10, help="Top N rows for route and IP sections.")
    parser.add_argument("--json", action="store_true", help="Output JSON report.")
    return parser.parse_args()


def iter_lines(paths: list[str]) -> Iterable[str]:
    if not paths:
        for line in sys.stdin:
            yield line
        return

    for raw_path in paths:
        for path in sorted(Path().glob(raw_path)) if any(ch in raw_path for ch in "*?[]") else [Path(raw_path)]:
            if not path.exists() or not path.is_file():
                continue
            with path.open("r", encoding="utf-8", errors="ignore") as handle:
                for line in handle:
                    yield line


def parse_json_record(payload: dict) -> RequestRecord | None:
    # Go logs
    if payload.get("msg") in {"http_request", "http_request_failed"} and "method" in payload:
        method = str(payload.get("method", "")).upper()
        path = str(payload.get("path", "")).strip()
        route = str(payload.get("route", "")).strip() or canonical_route(path)
        status = int(payload.get("status", 0) or 0)
        latency = float(payload.get("latency_ms", 0) or 0)
        client_ip = str(payload.get("client_ip", "unknown") or "unknown")
        if method and path:
            return RequestRecord(method=method, path=path, status=status, latency_ms=latency, client_ip=client_ip, route=route)

    # Python extracted records already include method/path
    if "method" in payload and "path" in payload:
        method = str(payload.get("method", "")).upper()
        path = str(payload.get("path", "")).strip()
        route = canonical_route(path)
        status = int(payload.get("status", 0) or 0)
        latency = float(payload.get("latency_ms", 0) or 0)
        client_ip = str(payload.get("client_ip", "unknown") or "unknown")
        if method and path:
            return RequestRecord(method=method, path=path, status=status, latency_ms=latency, client_ip=client_ip, route=route)
    return None


def parse_line(line: str) -> RequestRecord | None:
    stripped = line.strip()
    if not stripped:
        return None

    try:
        payload = json.loads(stripped)
        if isinstance(payload, dict):
            parsed = parse_json_record(payload)
            if parsed is not None:
                return parsed
    except json.JSONDecodeError:
        pass

    match = PYTHON_LOG_RE.search(stripped)
    if not match:
        return None
    try:
        payload = json.loads(match.group(1))
    except json.JSONDecodeError:
        return None
    if not isinstance(payload, dict):
        return None
    return parse_json_record(payload)


def canonical_route(path: str) -> str:
    parts = [segment for segment in path.split("/") if segment]
    if len(parts) < 2 or parts[0] != "api":
        return path
    if len(parts) == 2 and parts[1] == "events":
        return "/api/events"
    if len(parts) == 3 and parts[1] == "events" and is_slug(parts[2]):
        return "/api/events/{slug}"
    if len(parts) == 4 and parts[1] == "events" and is_slug(parts[2]) and parts[3] == "participants":
        return "/api/events/{slug}/participants"
    if len(parts) == 6 and parts[1] == "events" and is_slug(parts[2]) and parts[3] == "participants" and is_uuid_like(parts[4]) and parts[5] == "availability":
        return "/api/events/{slug}/participants/{participant_id}/availability"
    if len(parts) == 4 and parts[1] == "events" and is_slug(parts[2]) and parts[3] == "lock":
        return "/api/events/{slug}/lock"
    if len(parts) == 4 and parts[1] == "events" and is_slug(parts[2]) and parts[3] == "ics":
        return "/api/events/{slug}/ics"
    return path


def classify_action(method: str, route: str) -> str:
    if method == "POST" and route == "/api/events":
        return "create_event"
    if method == "GET" and route == "/api/events/{slug}":
        return "get_event"
    if method == "POST" and route == "/api/events/{slug}/participants":
        return "join_event"
    if method == "PUT" and route == "/api/events/{slug}/participants/{participant_id}/availability":
        return "replace_availability"
    if method == "POST" and route == "/api/events/{slug}/lock":
        return "lock_event"
    if method == "GET" and route == "/api/events/{slug}/ics":
        return "get_ics"
    if method == "GET" and route == "/healthz":
        return "healthz"
    return "other"


def is_slug(value: str) -> bool:
    return bool(SLUG_SEGMENT_RE.match(value))


def is_uuid_like(value: str) -> bool:
    return bool(UUID_SEGMENT_RE.match(value))


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    sorted_values = sorted(values)
    idx = max(0, min(len(sorted_values) - 1, math.ceil((p / 100.0) * len(sorted_values)) - 1))
    return sorted_values[idx]


def build_report(records: list[RequestRecord], top_n: int) -> dict:
    total_requests = len(records)
    status_family = Counter()
    route_counter = Counter()
    action_counter = Counter()
    ip_counter = Counter()
    create_by_ip = Counter()
    latencies = []

    for rec in records:
        status_family[f"{rec.status // 100}xx"] += 1
        route_counter[f"{rec.method} {rec.route}"] += 1
        action = classify_action(rec.method, rec.route)
        action_counter[action] += 1
        ip_counter[rec.client_ip] += 1
        if action == "create_event":
            create_by_ip[rec.client_ip] += 1
        if rec.latency_ms >= 0:
            latencies.append(rec.latency_ms)

    unique_ips = len(ip_counter)
    unique_creator_ips = len(create_by_ip)
    total_events_created = action_counter.get("create_event", 0)
    avg_events_per_creator_ip = (total_events_created / unique_creator_ips) if unique_creator_ips else 0.0
    avg_events_per_active_ip = (total_events_created / unique_ips) if unique_ips else 0.0

    return {
        "summary": {
            "requests_total": total_requests,
            "unique_active_ips": unique_ips,
            "events_created_total": total_events_created,
            "unique_creator_ips": unique_creator_ips,
            "avg_events_per_creator_ip": round(avg_events_per_creator_ip, 3),
            "avg_events_per_active_ip": round(avg_events_per_active_ip, 3),
            "note": "IP is a proxy for users (NAT/shared IP can distort this metric).",
        },
        "actions": dict(action_counter),
        "status_family": dict(status_family),
        "latency_ms": {
            "mean": round(statistics.fmean(latencies), 2) if latencies else 0.0,
            "p50": round(percentile(latencies, 50), 2) if latencies else 0.0,
            "p95": round(percentile(latencies, 95), 2) if latencies else 0.0,
            "max": round(max(latencies), 2) if latencies else 0.0,
        },
        "top_routes": route_counter.most_common(top_n),
        "top_creator_ips": create_by_ip.most_common(top_n),
        "top_active_ips": ip_counter.most_common(top_n),
    }


def print_text_report(report: dict) -> None:
    summary = report["summary"]
    print("when2plan usage report")
    print("=====================")
    print(f"Requests total: {summary['requests_total']}")
    print(f"Unique active IPs: {summary['unique_active_ips']}")
    print(f"Events created total: {summary['events_created_total']}")
    print(f"Unique creator IPs: {summary['unique_creator_ips']}")
    print(f"Average events per creator IP: {summary['avg_events_per_creator_ip']}")
    print(f"Average events per active IP: {summary['avg_events_per_active_ip']}")
    print(f"Note: {summary['note']}")
    print()

    print("Action counts")
    for action, count in sorted(report["actions"].items(), key=lambda item: (-item[1], item[0])):
        print(f"- {action}: {count}")
    print()

    print("Status families")
    for family, count in sorted(report["status_family"].items()):
        print(f"- {family}: {count}")
    print()

    lat = report["latency_ms"]
    print(f"Latency ms: mean={lat['mean']} p50={lat['p50']} p95={lat['p95']} max={lat['max']}")
    print()

    print("Top routes")
    for route, count in report["top_routes"]:
        print(f"- {route}: {count}")
    print()

    print("Top creator IPs")
    if not report["top_creator_ips"]:
        print("- none")
    else:
        for ip, count in report["top_creator_ips"]:
            print(f"- {ip}: {count}")


def main() -> int:
    args = parse_args()
    parsed_records = []
    for line in iter_lines(args.paths):
        record = parse_line(line)
        if record is not None:
            parsed_records.append(record)

    if not parsed_records:
        print("No request log records were parsed. Provide backend logs from RequestLog middleware.", file=sys.stderr)
        return 1

    report = build_report(parsed_records, args.top)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_text_report(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
