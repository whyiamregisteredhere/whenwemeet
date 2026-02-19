from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    server_port: int
    database_url: str
    cors_origins: list[str]
    rate_limit_per_min: int
    max_body_bytes: int
    admin_username: str
    admin_password: str


def load_settings() -> Settings:
    database_url = os.getenv("DATABASE_URL", "")
    if not database_url:
        raise ValueError("DATABASE_URL is required")

    origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]

    return Settings(
        server_port=int(os.getenv("SERVER_PORT", "8081")),
        database_url=database_url,
        cors_origins=origins,
        rate_limit_per_min=int(os.getenv("RATE_LIMIT_PER_MIN", "300")),
        max_body_bytes=int(os.getenv("MAX_BODY_BYTES", "131072")),
        admin_username=os.getenv("ADMIN_USERNAME", os.getenv("PY_ADMIN_USERNAME", "")).strip(),
        admin_password=os.getenv("ADMIN_PASSWORD", os.getenv("PY_ADMIN_PASSWORD", "")).strip(),
    )
