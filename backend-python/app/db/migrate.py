from __future__ import annotations

import argparse
from pathlib import Path

from sqlalchemy import Engine, text

from app.db.session import engine


def migration_path() -> Path:
    candidates = [
        Path("migrations/0001_init.sql"),
        Path("backend-python/migrations/0001_init.sql"),
        Path("/app/migrations/0001_init.sql"),
    ]
    for path in candidates:
        if path.exists():
            return path
    raise FileNotFoundError("migration file not found")


def run_migration(db_engine: Engine) -> None:
    sql = migration_path().read_text(encoding="utf-8")
    with db_engine.begin() as conn:
        conn.execute(text(sql))


def cleanup_expired(db_engine: Engine) -> None:
    with db_engine.begin() as conn:
        conn.execute(text("DELETE FROM events WHERE expires_at < NOW()"))


def main() -> None:
    parser = argparse.ArgumentParser(description="CommonTime migration utility")
    parser.add_argument("action", choices=["up", "cleanup"])
    args = parser.parse_args()

    if args.action == "up":
        run_migration(engine)
    elif args.action == "cleanup":
        cleanup_expired(engine)


if __name__ == "__main__":
    main()
