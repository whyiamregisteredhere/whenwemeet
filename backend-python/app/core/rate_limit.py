from __future__ import annotations

import threading
import time
from collections import defaultdict
from dataclasses import dataclass

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse


@dataclass
class Counter:
    count: int
    window_start: float


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, per_minute: int) -> None:
        super().__init__(app)
        self.per_minute = per_minute
        self._lock = threading.Lock()
        self._counters: dict[str, Counter] = defaultdict(lambda: Counter(count=0, window_start=time.time()))

    async def dispatch(self, request: Request, call_next):
        ip = request.client.host if request.client else "unknown"
        now = time.time()

        with self._lock:
            counter = self._counters[ip]
            if now - counter.window_start >= 60:
                counter.count = 0
                counter.window_start = now
            counter.count += 1
            blocked = counter.count > self.per_minute
            self._cleanup(now)

        if blocked:
            response = JSONResponse(status_code=429, content={"error": "rate limit exceeded"})
            response.headers["Retry-After"] = "1"
            return response

        return await call_next(request)

    def _cleanup(self, now: float) -> None:
        expired = [k for k, c in self._counters.items() if now - c.window_start > 600]
        for key in expired:
            self._counters.pop(key, None)
