from __future__ import annotations

import json
import logging
import time

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware


logger = logging.getLogger("when2plan.http")


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "unknown"


class RequestLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        started = time.perf_counter()
        method = request.method
        path = request.url.path
        query = request.url.query
        client_ip = _client_ip(request)
        user_agent = request.headers.get("user-agent", "")
        referer = request.headers.get("referer", "")
        request_id = request.headers.get("x-request-id", "")
        bytes_in = int(request.headers.get("content-length", "0") or "0")

        try:
            response = await call_next(request)
            status = response.status_code
            bytes_out = int(response.headers.get("content-length", "0") or "0")
        except Exception:
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            logger.exception(
                "http_request_failed %s",
                json.dumps(
                    {
                        "method": method,
                        "path": path,
                        "query": query,
                        "status": 500,
                        "latency_ms": latency_ms,
                        "client_ip": client_ip,
                        "user_agent": user_agent,
                        "referer": referer,
                        "request_id": request_id,
                        "bytes_in": bytes_in,
                    },
                    ensure_ascii=False,
                    separators=(",", ":"),
                ),
            )
            raise

        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        logger.info(
            "http_request %s",
            json.dumps(
                {
                    "method": method,
                    "path": path,
                    "query": query,
                    "status": status,
                    "latency_ms": latency_ms,
                    "client_ip": client_ip,
                    "user_agent": user_agent,
                    "referer": referer,
                    "request_id": request_id,
                    "bytes_in": bytes_in,
                    "bytes_out": bytes_out,
                },
                ensure_ascii=False,
                separators=(",", ":"),
            ),
        )
        return response
