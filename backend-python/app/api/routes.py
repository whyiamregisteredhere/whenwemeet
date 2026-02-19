from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from fastapi.responses import HTMLResponse, PlainTextResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
import secrets
from sqlalchemy.orm import Session

from app.core.config import load_settings
from app.db.session import get_db
from app.repositories.event_repository import AlreadyLockedError, EventRepository, NotFoundError, UnauthorizedError
from app.schemas.api import (
    CreateEventRequest,
    CreateEventResponse,
    CreateParticipantRequest,
    CreateParticipantResponse,
    EventViewResponse,
    LockEventRequest,
    LockEventResponse,
    ReplaceAvailabilityRequest,
    ReplaceAvailabilityResponse,
    UpdateParticipantRequest,
    UpdateParticipantResponse,
)
from app.services.event_service import EventService

router = APIRouter()
settings = load_settings()
security = HTTPBasic()


def get_service(db: Session = Depends(get_db)) -> EventService:
    repo = EventRepository(db)
    return EventService(repo=repo)


def require_admin(credentials: HTTPBasicCredentials = Depends(security)) -> None:
    if not settings.admin_username or not settings.admin_password:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="not found")

    is_user_ok = secrets.compare_digest(credentials.username, settings.admin_username)
    is_pass_ok = secrets.compare_digest(credentials.password, settings.admin_password)
    if not (is_user_ok and is_pass_ok):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
            headers={"WWW-Authenticate": "Basic"},
        )


@router.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/api/events", response_model=CreateEventResponse, status_code=201)
def create_event(req: CreateEventRequest, request: Request, svc: EventService = Depends(get_service)):
    try:
        out = svc.create_event(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    base = f"{request.url.scheme}://{request.headers.get('host', request.url.netloc)}"
    return {
        "slug": out["slug"],
        "organizer_token": out["organizer_token"],
        "share_url": f"{base}/e/{out['slug']}",
        "event": out["event"],
    }


@router.get("/admin", response_class=HTMLResponse, dependencies=[Depends(require_admin)])
def admin_page() -> str:
    return """
<!DOCTYPE html>
<html lang=\"en\">
    <head>
        <meta charset=\"UTF-8\" />
        <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />
        <title>WhenWeMeet Admin</title>
        <style>
            body { font-family: -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif; margin: 32px; color: #1f2937; }
            h1 { margin-bottom: 8px; }
            .toolbar { display: flex; gap: 8px; margin: 16px 0; }
            input { padding: 8px 10px; width: 360px; border: 1px solid #d1d5db; border-radius: 6px; }
            button { padding: 8px 12px; border: 1px solid #d1d5db; border-radius: 6px; background: #111827; color: #fff; cursor: pointer; }
            button.secondary { background: #fff; color: #111827; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; }
            th, td { text-align: left; padding: 10px; border-bottom: 1px solid #e5e7eb; font-size: 14px; }
            .muted { color: #6b7280; }
            .actions button { background: #ef4444; border-color: #ef4444; }
            .actions button.secondary { background: #fff; color: #111827; border-color: #d1d5db; }
            .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #e5e7eb; font-size: 12px; }
            .row-link { color: #2563eb; text-decoration: none; }
        </style>
    </head>
    <body>
        <h1>Event Admin</h1>
        <div class=\"muted\">Search by event title, slug, or share link.</div>
        <div class=\"toolbar\">
            <input id=\"query\" placeholder=\"e.g. whenwemeet.io/e/abcd or Team Sync\" />
            <button onclick=\"loadEvents()\">Search</button>
            <button class=\"secondary\" onclick=\"clearSearch()\">Clear</button>
        </div>
        <table>
            <thead>
                <tr>
                    <th>Title</th>
                    <th>Slug</th>
                    <th>Share Link</th>
                    <th>Created</th>
                    <th>Last Accessed</th>
                    <th>Status</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody id=\"rows\"></tbody>
        </table>
        <script>
            function toLocal(dt) {
                if (!dt) return '-';
                return new Date(dt).toLocaleString();
            }

            function renderRow(e) {
                const tr = document.createElement('tr');

                const title = document.createElement('td');
                title.textContent = e.title || '';
                tr.appendChild(title);

                const slug = document.createElement('td');
                slug.textContent = e.slug || '';
                tr.appendChild(slug);

                const linkCell = document.createElement('td');
                const link = document.createElement('a');
                link.className = 'row-link';
                link.href = e.share_url || '#';
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = e.share_url || '';
                linkCell.appendChild(link);
                tr.appendChild(linkCell);

                const created = document.createElement('td');
                created.textContent = toLocal(e.created_at);
                tr.appendChild(created);

                const lastAccessed = document.createElement('td');
                lastAccessed.textContent = toLocal(e.last_accessed_at);
                tr.appendChild(lastAccessed);

                const statusCell = document.createElement('td');
                const statusBadge = document.createElement('span');
                statusBadge.className = 'badge';
                statusBadge.textContent = e.is_locked ? 'locked' : 'open';
                statusCell.appendChild(statusBadge);
                tr.appendChild(statusCell);

                const actions = document.createElement('td');
                actions.className = 'actions';
                const deleteBtn = document.createElement('button');
                deleteBtn.type = 'button';
                deleteBtn.textContent = 'Delete';
                deleteBtn.addEventListener('click', () => deleteEvent(e.slug));
                actions.appendChild(deleteBtn);
                tr.appendChild(actions);

                return tr;
            }

            async function loadEvents() {
                const q = document.getElementById('query').value.trim();
                const url = q ? `/admin/events?q=${encodeURIComponent(q)}` : '/admin/events';
                const res = await fetch(url, { credentials: 'same-origin' });
                if (!res.ok) {
                    alert(`Failed to load events (${res.status})`);
                    return;
                }
                const data = await res.json();
                const rowsEl = document.getElementById('rows');
                rowsEl.replaceChildren();
                if (!data.events || data.events.length === 0) {
                    const row = document.createElement('tr');
                    const cell = document.createElement('td');
                    cell.colSpan = 7;
                    cell.className = 'muted';
                    cell.textContent = 'No events found';
                    row.appendChild(cell);
                    rowsEl.appendChild(row);
                    return;
                }
                for (const eventItem of data.events) {
                    rowsEl.appendChild(renderRow(eventItem));
                }
            }

            async function deleteEvent(slug) {
                if (!confirm(`Delete event ${slug}? This cannot be undone.`)) return;
                const res = await fetch(`/admin/events/${slug}`, { method: 'DELETE', credentials: 'same-origin' });
                if (!res.ok) {
                    alert(`Delete failed (${res.status})`);
                    return;
                }
                loadEvents();
            }

            function clearSearch() {
                document.getElementById('query').value = '';
                loadEvents();
            }

            loadEvents();
        </script>
    </body>
</html>
"""


def _normalize_query(raw: str) -> str:
    value = raw.strip()
    if not value:
        return value
    if "/e/" in value:
        return value.split("/e/")[-1].split("?")[0].split("#")[0].strip()
    return value


@router.get("/admin/events", dependencies=[Depends(require_admin)])
def admin_list_events(
    request: Request,
    q: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    repo = EventRepository(db)
    query = _normalize_query(q or "") if q else None
    events = repo.list_events(query=query, limit=limit)
    base = f"{request.url.scheme}://{request.headers.get('host', request.url.netloc)}"
    # Optionally, get the current event slug from the query (if present in the admin UI context)
    current_slug = query if query and len(events) == 1 and events[0].slug == query else None
    payload = []
    for event in events:
        if current_slug and event.slug == current_slug:
            continue  # Skip the current event
        payload.append(
            {
                "id": str(event.id),
                "slug": event.slug,
                "title": event.title,
                "share_url": f"{base}/e/{event.slug}",
                "created_at": event.created_at,
                "last_accessed_at": event.last_accessed_at,
                "is_locked": event.is_locked,
            }
        )
    return {"events": payload}


@router.delete("/admin/events/{slug}", dependencies=[Depends(require_admin)])
def admin_delete_event(slug: str, db: Session = Depends(get_db)) -> dict[str, str]:
    repo = EventRepository(db)
    repo.delete_event_by_slug(slug)
    return {"status": "deleted"}


@router.get("/api/events/{slug}", response_model=EventViewResponse)
def get_event(
    slug: str,
    participant_id: str | None = Query(default=None),
    edit_token: str | None = Query(default=None),
    x_participant_id: str | None = Header(default=None, alias="X-Participant-Id"),
    x_edit_token: str | None = Header(default=None, alias="X-Edit-Token"),
    svc: EventService = Depends(get_service),
):
    try:
        resolved_participant_id = x_participant_id or participant_id
        resolved_edit_token = x_edit_token or edit_token
        return svc.get_event(slug, resolved_participant_id, resolved_edit_token)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail="not found") from exc


@router.post("/api/events/{slug}/participants", response_model=CreateParticipantResponse, status_code=201)
def create_participant(slug: str, req: CreateParticipantRequest, svc: EventService = Depends(get_service)):
    try:
        return svc.create_participant(slug, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail="not found") from exc


@router.put(
    "/api/events/{slug}/participants/{participant_id}/availability",
    response_model=ReplaceAvailabilityResponse,
)
def replace_availability(
    slug: str,
    participant_id: str,
    req: ReplaceAvailabilityRequest,
    svc: EventService = Depends(get_service),
):
    try:
        return svc.replace_availability(slug, participant_id, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except UnauthorizedError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail="not found") from exc


@router.patch("/api/events/{slug}/participants/{participant_id}", response_model=UpdateParticipantResponse)
def update_participant(
    slug: str,
    participant_id: str,
    req: UpdateParticipantRequest,
    svc: EventService = Depends(get_service),
):
    try:
        return svc.update_participant(slug, participant_id, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except UnauthorizedError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail="not found") from exc


@router.post("/api/events/{slug}/lock", response_model=LockEventResponse)
def lock_event(slug: str, req: LockEventRequest, svc: EventService = Depends(get_service)):
    try:
        return svc.lock_event(slug, req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except UnauthorizedError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    except AlreadyLockedError as exc:
        raise HTTPException(status_code=409, detail="event already locked") from exc


@router.get("/api/events/{slug}/ics")
def download_ics(slug: str, svc: EventService = Depends(get_service)) -> Response:
    try:
        filename, payload = svc.build_ics(slug)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail="not found") from exc

    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    return PlainTextResponse(payload, media_type="text/calendar", headers=headers)
