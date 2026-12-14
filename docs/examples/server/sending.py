"""Sending the outputs of a dashboard, from this server: the library renders, the host sends.

The library never sends: the page shows the outputs, this server renders and sends them. A schedule is kept in the
metadata of an artifact (`update_metadata` of the store): how often, to which destination, for which viewer.
POST /api/run-schedules (meant for a scheduler: Cloud Scheduler, cron) renders each artifact that is due with the
Python package (`render_with_engine`) and posts its card to its destination. "Send now", in the Schedule dialog of the
playground (POST /api/artifacts/{id}/send), goes through the same `deliver` at once: to a destination of the server
or, in the public demo, to a webhook address the viewer pasted (one of three hosts, used for this send only).

The post to the webhook: one of three hosts, a timeout, no redirect, the address never logged or returned.
Destinations are named here, from the environment, never in the browser:

    BIC_DESTINATIONS='{"sales-slack": {"kind": "slack", "url": "https://hooks.slack.com/services/..."}}'

Email, Excel and PNG outputs would need an email destination (SMTP, Microsoft Graph): none in this example.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import urlsplit

CHANNELS = {"teams": "Teams", "slack": "Slack", "chat": "Google Chat"}
# The outputs of a dashboard (the output tags), by their name, and the kind of destination each goes to: a card to a
# webhook of its channel, the email, the Excel file and the PNG images to an email destination
OUTPUTS = {"email": "Email", "teams": "Teams", "slack": "Slack", "chat": "Google Chat", "xlsx": "Excel", "png": "PNG"}
DESTINATION_KIND = {"teams": "teams", "slack": "slack", "chat": "chat", "email": "email", "xlsx": "email", "png": "email"}
# The marker of a delivery to a webhook address pasted in the dialog: "Send now" only, never kept in a schedule
PASTED = "@webhook"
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


def webhook_kind(url: Any) -> str:
    """The channel of a pasted webhook address, from its host, or SendError (without the address)."""
    for kind in CHANNELS:
        try:
            check_webhook(kind, url)
            return kind
        except SendError:
            continue
    raise SendError("Not the address of a Slack, Teams or Google Chat webhook "
                    "(https://hooks.slack.com/..., https://*.logic.azure.com/..., https://chat.googleapis.com/...)")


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
    kind: str      # slack, teams, chat (a webhook) or email
    url: str       # the webhook; for an email destination, the recipients ("to")


class Destinations:
    """The named destinations of this server, from BIC_DESTINATIONS (JSON: {name: {"kind", "url"}}, or {"kind":
    "email", "to"}). Their addresses stay here: the page only gets their names and kinds."""

    def __init__(self, entries: dict[str, dict] | None = None):
        if entries is None:
            entries = json.loads(os.environ.get("BIC_DESTINATIONS") or "{}")
        self.entries: dict[str, Destination] = {}
        for name, entry in entries.items():
            kind = entry.get("kind")
            if kind == "email":
                to = entry.get("to")
                if not isinstance(to, str) or "@" not in to:
                    raise SendError(f"The email destination {name} needs its recipients: \"to\"")
                self.entries[name] = Destination(name=name, kind=kind, url=to)
            else:
                self.entries[name] = Destination(name=name, kind=kind, url=check_webhook(kind, entry.get("url")))

    def public(self) -> list[dict]:
        return [{"name": item.name, "kind": item.kind, "channel": CHANNELS.get(item.kind, "Email")} for item in self.entries.values()]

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


def send_email(destination: Destination, output: str, rendered: Any) -> dict:
    """Where an email destination would send the email, the Excel file or the PNG images (SMTP, Microsoft Graph:
    `rendered.to_mime(...)` of the package for the email). None in this example."""
    return {"ok": False, "message": "No email sender on this server (SMTP, Microsoft Graph): see send_email in sending.py"}


def send_to(destination: Destination, output: str, rendered: Any) -> dict:
    """Sends one rendered output to its destination: a card to its webhook, the rest by email."""
    if destination.kind in CHANNELS:
        return post_webhook(destination.kind, destination.url, rendered.payload)
    return send_email(destination, output, rendered)


# ---------------------------------------------------------------------------------------------------- Schedules

def outputs_of(html: str) -> list[str]:
    """The outputs a dashboard declares (its output tags), in the order of OUTPUTS, once each."""
    found = set(re.findall(r"<output-(email|teams|slack|chat|xlsx|png)\b", re.sub(r"<!--.*?-->", "", html or "", flags=re.S)))
    return [output for output in OUTPUTS if output in found]


def check_deliveries(deliveries: Any, destinations: Destinations, *, pasted: bool = False) -> list[tuple[str, Destination]]:
    """[(output, destination)] of a list of {"output", "destination"} (and "url" for a pasted webhook, `pasted` only:
    "Send now"). Each output once; each destination of the kind its output goes to. SendError otherwise."""
    if not isinstance(deliveries, list) or not deliveries:
        raise SendError("Choose a destination for at least one output")
    checked: list[tuple[str, Destination]] = []
    for item in deliveries:
        output = item.get("output") if isinstance(item, dict) else None
        if output not in OUTPUTS or any(output == done for done, _ in checked):
            raise SendError(f"An output is one of {', '.join(OUTPUTS)}, once each")
        if pasted and item.get("destination") == PASTED:
            kind = webhook_kind(item.get("url"))
            target = Destination(name="the webhook address", kind=kind, url=check_webhook(kind, item.get("url")))
        else:
            target = destinations.get(item.get("destination"))
        if DESTINATION_KIND[output] != target.kind:
            raise SendError(f"The {OUTPUTS[output]} output does not go to {target.name} ({CHANNELS.get(target.kind, 'Email')})")
        checked.append((output, target))
    return checked


def now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)


def set_schedule(store: Any, artifact_id: str, *, frequency: str | None, deliveries: Any, destinations: Destinations,
                 profile: str | None = None, engine: str | None = None) -> dict | None:
    """Keeps the schedule of an artifact in the metadata of its latest version: one frequency, the viewer and engine
    it renders for, and each output to its destination of the server (never a pasted address). `frequency` None
    removes it."""
    saved = store.get(artifact_id)
    if saved is None:
        raise KeyError(artifact_id)
    if frequency is None:
        store.update_metadata(artifact_id, saved.version, {"schedule": None})
        return None
    if frequency not in FREQUENCIES:
        raise SendError(f"A frequency is one of {', '.join(FREQUENCIES)}")
    checked = check_deliveries(deliveries, destinations)
    schedule = {"frequency": frequency, "profile": profile, "engine": engine,
                "deliveries": [{"output": output, "destination": target.name} for output, target in checked]}
    store.update_metadata(artifact_id, saved.version, {"schedule": schedule})
    return schedule


def is_due(schedule: dict, now: datetime.datetime) -> bool:
    """Never run, or run at least `frequency` ago (an hour early is on time: a daily scheduler drifts)."""
    last = schedule.get("last_run")
    if not last:
        return True
    elapsed = now - datetime.datetime.fromisoformat(last.replace("Z", "+00:00"))
    return elapsed >= datetime.timedelta(days=FREQUENCIES.get(schedule.get("frequency"), 1)) - datetime.timedelta(hours=1)


def rendered_output(result: Any, output: str) -> Any:
    """One output of a RenderResult of the package, by its kind: None when the dashboard does not declare it."""
    if output in ("email", "teams", "slack", "chat"):
        return getattr(result, output, None)
    files = {"xlsx": "XlsxOutput", "png": "PngOutput"}[output]
    return next((one for one in getattr(result, "outputs", {}).values() if type(one).__name__ == files), None)


def deliver(html: str, schedule: dict, deliveries: list[tuple[str, Destination]], *, render: Callable[[str, dict], Any],
            send: Callable[[Destination, str, Any], dict] = send_to) -> dict[str, dict]:
    """What a scheduled run and "Send now" both do: render the dashboard ONCE on this server (`render(html,
    schedule)`, every output, with the viewer and engine of `schedule`), then send each output to its destination.
    {output: {"ok", "message"}}: an output the dashboard lacks, or a send that fails, does not stop the others; never
    an address."""
    try:
        result = render(html, schedule)
    except Exception as error:  # noqa: BLE001 - said to the viewer or written in the schedule
        failed = {"ok": False, "message": " ".join(str(error).split())[:200] or "The dashboard could not be rendered"}
        return {output: failed for output, _ in deliveries}
    status: dict[str, dict] = {}
    for output, target in deliveries:
        rendered = rendered_output(result, output)
        if rendered is None:
            status[output] = {"ok": False, "message": f"This dashboard has no {OUTPUTS[output]} output"}
            continue
        try:
            status[output] = send(target, output, rendered)
        except Exception as error:  # noqa: BLE001 - one output that fails does not stop the others
            status[output] = {"ok": False, "message": " ".join(str(error).split())[:200]}
    return status


def send_now(store: Any, artifact_id: str, *, deliveries: Any, profile: str | None, engine: str | None,
             destinations: Destinations, render: Callable[[str, dict], Any], send: Callable[..., dict] = send_to) -> dict[str, dict]:
    """"Send now": the latest version of the artifact, rendered and sent at once as a scheduled run would be (`deliver`),
    to destinations of the server or to webhook addresses pasted by the viewer (checked before anything is rendered,
    used for this send only)."""
    checked = check_deliveries(deliveries, destinations, pasted=True)
    saved = store.get(artifact_id)
    if saved is None:
        raise KeyError(artifact_id)
    return deliver(saved.html, {"profile": profile, "engine": engine}, checked, render=render, send=send)


def run_schedules(store: Any, *, render: Callable[[str, dict], Any], destinations: Destinations,
                  send: Callable[..., dict] = send_to, now: datetime.datetime | None = None) -> list[dict]:
    """Renders each artifact whose schedule is due and sends each of its outputs to its destination (`deliver`). Each
    run is written back in the schedule (`last_run`, `last_status` per output). What was done, per artifact, without
    any address."""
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
                status = deliver(saved.html, schedule, check_deliveries(schedule.get("deliveries"), destinations), render=render, send=send)
            except Exception as error:  # noqa: BLE001 - one artifact that fails does not stop the others
                status = {"schedule": {"ok": False, "message": str(error)[:200]}}
            stamp = now.isoformat().replace("+00:00", "Z")
            store.update_metadata(summary.id, saved.version, {"schedule": {**schedule, "last_run": stamp, "last_status": status}})
            done.append({"id": summary.id, "version": saved.version, "ok": all(one.get("ok") for one in status.values()), "outputs": status})
        cursor = page.next_cursor
        if not cursor:
            return done


def dashboard_renderer(engines: Any, identity: Any) -> Callable[[str, dict], Any]:
    """`render(html, schedule)` for `deliver`: every output of the dashboard, rendered on this server by the Python
    package in one call, its queries answered by the engine of the schedule with the rights of its viewer."""
    from bi_components import render_with_engine

    def render(html: str, schedule: dict) -> Any:
        _, engine = engines.get(schedule.get("engine"))
        rights = identity.rights(schedule.get("profile"))
        return render_with_engine(html, lambda spec: engine.query(spec, rights))

    return render
