"""Sending the outputs of a dashboard, from this server: the library renders, the host sends.

The playground page passes `send` to embedDashboard: "Send…" in a tab of the outputs gives the page the card as
rendered, and the page posts it here (POST /api/send) with a destination configured on this server or, in the public
demo, a webhook address the viewer pasted. This file posts it to the webhook: one of three hosts, a timeout, no
redirect, and the address never logged or returned.

A schedule is kept in the metadata of an artifact (`update_metadata` of the store): how often, to which destination,
for which viewer. POST /api/run-schedules (meant for a scheduler: Cloud Scheduler, cron) renders each artifact that is
due with the Python package (`render_with_engine`) and posts its card to its destination.

Destinations are named here, from the environment, never in the browser:

    BIC_DESTINATIONS='{"sales-slack": {"kind": "slack", "url": "https://hooks.slack.com/services/..."}}'

Email, Excel and PNG outputs would need an email destination (SMTP, Microsoft Graph): none in this example.
"""

from __future__ import annotations

import datetime
import json
import os
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import urlsplit

CHANNELS = {"teams": "Teams", "slack": "Slack", "chat": "Google Chat"}
# The hosts a webhook of each channel is at: Slack's incoming webhooks, the workflows of Teams (Azure Logic Apps),
# the webhooks of a Google Chat space. Any other address is refused before anything is sent.
WEBHOOK_HOSTS = {"slack": ("hooks.slack.com",), "teams": (".logic.azure.com",), "chat": ("chat.googleapis.com",)}
TIMEOUT = 10            # seconds, for the whole request
MAX_MESSAGE = 100 * 1024
FREQUENCIES = {"daily": 1, "weekly": 7, "monthly": 30}   # days between two runs


class SendError(ValueError):
    """A send refused before anything left the server: its message never holds the address."""


def check_webhook(kind: str, url: Any) -> str:
    """`url` when it is the address of a webhook of the channel `kind`: https, no port, no user, a host of the
    channel. Raises SendError otherwise, without the address in the message."""
    if kind not in CHANNELS:
        raise SendError(f"No webhook for the output {kind!r}: this example sends the cards of Teams, Slack and Google Chat")
    if not isinstance(url, str) or len(url) > 2048 or any(char.isspace() for char in url.strip()):
        raise SendError(f"Not the address of a {CHANNELS[kind]} webhook")
    parts = urlsplit(url.strip())
    host = (parts.hostname or "").lower()
    allowed = any(host == suffix or (suffix.startswith(".") and host.endswith(suffix)) for suffix in WEBHOOK_HOSTS[kind])
    if parts.scheme != "https" or parts.port not in (None, 443) or parts.username or parts.password or parts.fragment or not allowed:
        hosts = ", ".join(f"*{suffix}" if suffix.startswith(".") else suffix for suffix in WEBHOOK_HOSTS[kind])
        raise SendError(f"Not the address of a {CHANNELS[kind]} webhook (https://{hosts}/...)")
    return url.strip()


def check_message(message: Any) -> dict:
    """The card to post: a JSON object of 100 KB at most."""
    if not isinstance(message, dict) or len(json.dumps(message).encode()) > MAX_MESSAGE:
        raise SendError("The message is a JSON object of 100 KB at most")
    return message


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A webhook answers; it does not send the card elsewhere."""

    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(_NoRedirect)


def post_webhook(kind: str, url: str, message: dict, *, opener: Any = None) -> dict:
    """Posts `message` to the webhook `url` of the channel `kind`: {"ok", "message"}, the channel's own words when it
    refuses, never the address."""
    url = check_webhook(kind, url)
    message = check_message(message)
    channel = CHANNELS[kind]
    request = urllib.request.Request(url, data=json.dumps(message).encode(), method="POST",
                                     headers={"Content-Type": "application/json; charset=UTF-8", "User-Agent": "bi-components-example"})
    try:
        with (opener or OPENER).open(request, timeout=TIMEOUT) as response:
            status, body = response.status, response.read(2000).decode("utf-8", "replace").strip()
    except urllib.error.HTTPError as error:
        status, body = error.code, error.read(2000).decode("utf-8", "replace").strip()
    except (TimeoutError, urllib.error.URLError, OSError) as error:
        late = isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError)
        return {"ok": False, "message": f"No answer from {channel} in {TIMEOUT} s" if late else f"Could not reach {channel}"}
    if 200 <= status < 300 and (kind != "slack" or body in ("", "ok")):
        return {"ok": True, "message": f"Accepted by {channel}" if status == 202 else f"Sent to {channel}"}
    try:
        detail = json.loads(body)
        error = detail.get("error") if isinstance(detail, dict) else None
        error = (error.get("message") if isinstance(error, dict) else error) or (detail.get("message") if isinstance(detail, dict) else None)
    except ValueError:
        error = body
    error = " ".join(str(error or "").replace(url, "").split())[:200] or f"HTTP {status}"
    return {"ok": False, "message": f"{channel} refused the message: {error} (HTTP {status})"}


@dataclass(frozen=True)
class Destination:
    name: str
    kind: str
    url: str


class Destinations:
    """The named destinations of this server, from BIC_DESTINATIONS (JSON: {name: {"kind", "url"}}). Their addresses
    stay here: the page only gets their names and kinds."""

    def __init__(self, entries: dict[str, dict] | None = None):
        if entries is None:
            entries = json.loads(os.environ.get("BIC_DESTINATIONS") or "{}")
        self.entries: dict[str, Destination] = {}
        for name, entry in entries.items():
            kind = entry.get("kind")
            self.entries[name] = Destination(name=name, kind=kind, url=check_webhook(kind, entry.get("url")))

    def public(self) -> list[dict]:
        return [{"name": item.name, "kind": item.kind, "channel": CHANNELS[item.kind]} for item in self.entries.values()]

    def get(self, name: Any) -> Destination:
        if not isinstance(name, str) or name not in self.entries:
            raise SendError("No such destination on this server")
        return self.entries[name]


class RateLimit:
    """At most `count` sends a minute from this process: the page of the public demo cannot be made a relay."""

    def __init__(self, count: int = 10, seconds: float = 60):
        self.count, self.seconds = count, seconds
        self.times: deque[float] = deque()
        self.lock = threading.Lock()

    def take(self) -> None:
        now = time.monotonic()
        with self.lock:
            while self.times and now - self.times[0] > self.seconds:
                self.times.popleft()
            if len(self.times) >= self.count:
                raise SendError("Too many sends: try again in a minute")
            self.times.append(now)


# ---------------------------------------------------------------------------------------------------- Schedules

def now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)


def set_schedule(store: Any, artifact_id: str, *, frequency: str | None, destination: str | None, destinations: Destinations,
                 profile: str | None = None, engine: str | None = None) -> dict | None:
    """Keeps the schedule of an artifact in the metadata of its latest version; `frequency` None removes it."""
    saved = store.get(artifact_id)
    if saved is None:
        raise KeyError(artifact_id)
    if frequency is None:
        store.update_metadata(artifact_id, saved.version, {"schedule": None})
        return None
    if frequency not in FREQUENCIES:
        raise SendError(f"A frequency is one of {', '.join(FREQUENCIES)}")
    target = destinations.get(destination)
    schedule = {"frequency": frequency, "destination": target.name, "output": target.kind, "profile": profile, "engine": engine}
    store.update_metadata(artifact_id, saved.version, {"schedule": schedule})
    return schedule


def is_due(schedule: dict, now: datetime.datetime) -> bool:
    """Never run, or run at least `frequency` ago (an hour early is on time: a daily scheduler drifts)."""
    last = schedule.get("last_run")
    if not last:
        return True
    elapsed = now - datetime.datetime.fromisoformat(last.replace("Z", "+00:00"))
    return elapsed >= datetime.timedelta(days=FREQUENCIES.get(schedule.get("frequency"), 1)) - datetime.timedelta(hours=1)


def run_schedules(store: Any, *, render: Callable[[str, dict], dict], destinations: Destinations,
                  send: Callable[..., dict] = post_webhook, now: datetime.datetime | None = None) -> list[dict]:
    """Renders each artifact whose schedule is due (`render(html, schedule)`: the message of its card) and posts it
    to its destination. Each run is written back in the schedule (`last_run`, `last_status`). What was done, per
    artifact, without any address."""
    now = now or now_utc()
    done = []
    cursor = None
    while True:
        page = store.list(limit=100, cursor=cursor)
        for summary in page:
            schedule = summary.metadata.get("schedule")
            if not isinstance(schedule, dict) or not is_due(schedule, now):
                continue
            saved = store.get(summary.id, summary.version)
            try:
                target = destinations.get(schedule.get("destination"))
                status = send(target.kind, target.url, render(saved.html, schedule))
            except Exception as error:  # noqa: BLE001 - one artifact that fails does not stop the others
                status = {"ok": False, "message": str(error)[:200]}
            stamp = now.isoformat().replace("+00:00", "Z")
            store.update_metadata(summary.id, saved.version, {"schedule": {**schedule, "last_run": stamp, "last_status": status}})
            done.append({"id": summary.id, "version": saved.version, "destination": schedule.get("destination"), **status})
        cursor = page.next_cursor
        if not cursor:
            return done


def card_renderer(engines: Any, identity: Any) -> Callable[[str, dict], dict]:
    """`render(html, schedule)` for run_schedules: the card of the output of the schedule, rendered on this server by
    the Python package, its queries answered by the engine of the schedule with the rights of the viewer who set it."""
    from bi_components import render_with_engine

    def render(html: str, schedule: dict) -> dict:
        _, engine = engines.get(schedule.get("engine"))
        rights = identity.rights(schedule.get("profile"))
        result = render_with_engine(html, lambda spec: engine.query(spec, rights))
        card = getattr(result, schedule.get("output") or "", None) if schedule.get("output") in CHANNELS else None
        if card is None:
            raise ValueError(f"This dashboard has no {CHANNELS.get(schedule.get('output'), 'card')} output to send")
        return card.payload

    return render
