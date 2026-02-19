from __future__ import annotations

import os

from fastapi import HTTPException
from fastapi.security import HTTPBasicCredentials

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://commontime:commontime@localhost:5432/commontime")

from app.api import routes


def _set_admin_credentials(username: str, password: str) -> None:
    object.__setattr__(routes.settings, "admin_username", username)
    object.__setattr__(routes.settings, "admin_password", password)


def test_require_admin_disabled_when_credentials_missing() -> None:
    original_username = routes.settings.admin_username
    original_password = routes.settings.admin_password
    try:
        _set_admin_credentials("", "")
        try:
            routes.require_admin(HTTPBasicCredentials(username="admin", password="anything"))
            assert False, "expected HTTPException when admin auth is disabled"
        except HTTPException as exc:
            assert exc.status_code == 404
    finally:
        _set_admin_credentials(original_username, original_password)


def test_require_admin_checks_env_credentials() -> None:
    original_username = routes.settings.admin_username
    original_password = routes.settings.admin_password
    try:
        _set_admin_credentials("ops-admin", "s3cret")
        try:
            routes.require_admin(HTTPBasicCredentials(username="ops-admin", password="wrong"))
            assert False, "expected HTTPException for invalid credentials"
        except HTTPException as exc:
            assert exc.status_code == 401

        routes.require_admin(HTTPBasicCredentials(username="ops-admin", password="s3cret"))
    finally:
        _set_admin_credentials(original_username, original_password)


def test_admin_page_avoids_innerhtml_in_event_rows() -> None:
    html = routes.admin_page()
    assert "innerHTML = rows" not in html
    assert "replaceChildren()" in html
