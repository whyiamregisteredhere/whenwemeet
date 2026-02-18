from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.body_limit import BodyLimitMiddleware
from app.core.config import load_settings
from app.core.rate_limit import RateLimitMiddleware
from app.core.request_log import RequestLogMiddleware
from app.db.migrate import run_migration
from app.db.session import engine

settings = load_settings()
logging.basicConfig(level=logging.INFO)

app = FastAPI(title="CommonTime API (Python)", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Participant-Id", "X-Edit-Token", "X-Organizer-Token"],
)
app.add_middleware(RateLimitMiddleware, per_minute=settings.rate_limit_per_min)
app.add_middleware(BodyLimitMiddleware, max_body_bytes=settings.max_body_bytes)
app.add_middleware(RequestLogMiddleware)
app.include_router(router)


@app.on_event("startup")
def startup() -> None:
    run_migration(engine)
