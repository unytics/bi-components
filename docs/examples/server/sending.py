"""Sending the outputs of a dashboard, from this server: the library renders, the host sends.

Rendering never touches the network: the page shows the outputs, this server renders them again with the Python package
(`Artifact.render`) and sends them with the channels of the package (bi_components.channels). Sending needs an
account (auth.py), and a user sends only to themselves: to their verified address (SendGridEmail), and to the
webhooks of their own Slack, Teams and Google Chat (« Destinations » in the account menu, accounts.py, kept encrypted).

- **Send**, in the frame of a dashboard, is the chat kit's (POST /api/artifacts/{id}/send), with what
  `Playground.caller` gives it: their webhooks, « My email » (`personal_destinations`), their quota and their log.
- **A schedule** is kept in the metadata of the user's copy of the artifact (`update_metadata` of their store): how
  often, for which viewer and engine, each output to one of their destinations (by id). POST /api/run-schedules
  (meant for a scheduler: Cloud Scheduler, cron) goes through every user's schedules and runs those that are due
  (`deliver`).

Every send is logged for the Admin view (usage.py): who, what, when, to which destination (its name), ok or not.
Never an address.

The email goes through SendGrid when the environment has SENDGRID_API_KEY and SENDGRID_FROM (a verified sender of
the account); without them, « My email » says that email is off.
"""

from __future__ import annotations

import datetime
import os
import re
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Any, Callable

from bi_components import Artifact, PersonalDestination
from bi_components.channels import ChatWebhook, SendGridEmail

from usage import QuotaError

# The outputs of a dashboard (the output tags), by their name, and the kind of destination each goes to: a card to a
# webhook of its channel, the email, the Excel file and the PNG images to an email
OUTPUTS = {"email": "Email", "teams": "Teams", "slack": "Slack", "google_chat": "Google Chat", "xlsx": "Excel", "png": "PNG"}
DESTINATION_KIND = {"teams": "teams", "slack": "slack", "google_chat": "google_chat", "email": "email", "xlsx": "email", "png": "email"}
FREQUENCIES = {"daily": 1, "weekly": 7, "monthly": 30}   # days between two runs
MY_EMAIL = "email"   # the id of the user's own address among their destinations


class SendError(ValueError):
    """A send refused before anything left the server: its message never holds an address."""


@dataclass(frozen=True)
class Destination:
    """A destination of a user: its id, the name they gave it, its kind (slack, teams, google_chat, email), and how to make
    its channel (`channel()`, the address decrypted for this send only), or why it is off."""
    id: str
    name: str
    kind: str
    channel: Callable[[], Any] | None = None
    off: str | None = None


class UserDestinations:
    """Where one user may send: their address, then their webhooks."""

    def __init__(self, entries: list[Destination]):
        self.entries = {entry.id: entry for entry in entries}

    def get(self, destination_id: Any) -> Destination:
        entry = self.entries.get(destination_id) if isinstance(destination_id, str) else None
        if entry is None:
            raise SendError("No such destination among yours: add it in Destinations, in the account menu")
        if entry.off:
            raise SendError(entry.off)
        return entry


def email_sender(environ: Any = os.environ) -> Callable[[str], Any] | None:
    """`make(to)`: the SendGrid channel of this server to one address, or None when email is off."""
    key, sender = (environ.get("SENDGRID_API_KEY") or "").strip(), (environ.get("SENDGRID_FROM") or "").strip()
    if not key or not sender:
        return None
    name = (environ.get("SENDGRID_FROM_NAME") or "BI Components playground").strip()
    return lambda to: SendGridEmail(key, sender, [to], sender_name=name, name="My email")


EMAIL_OFF = "Email is off on this server: SENDGRID_API_KEY and SENDGRID_FROM are not set"
UNVERIFIED = "Your sign-in address is not verified: sign in with an email link to receive emails"


def personal_destinations(user: Any, make_email: Callable[[str], Any] | None) -> list[PersonalDestination]:
    """« My email », for the routes of the kit: off when the server sends no email, or when their address is not
    verified (some GitHub accounts)."""
    if not user.email:
        return []
    off = EMAIL_OFF if make_email is None else UNVERIFIED if not user.verified_email else None
    return [PersonalDestination(MY_EMAIL, "My email", None if off else (lambda: make_email(user.verified_email)), kind="email", address=user.email, off=off)]


def destinations_of(space: Any, email: str | None, make_email: Callable[[str], Any] | None) -> UserDestinations:
    """The destinations of the user of `space`: their verified address (`email`, None when unverified), then their webhooks."""
    entries = []
    if email:
        entries.append(Destination(MY_EMAIL, "My email", "email", (lambda: make_email(email)) if make_email else None, None if make_email else EMAIL_OFF))
    store = space.destinations
    for item in store.list() if store is not None else []:
        entries.append(Destination(item.id, item.name, item.kind, (lambda item=item: ChatWebhook.of(item.kind, store.get_secret(item.id), name=item.name))))
    return UserDestinations(entries)


def send_to(destination: Destination, output: str, rendered: Any) -> dict:
    """Sends one rendered output with the channel of its destination: {"ok", "message"}, never the address."""
    return destination.channel().send(rendered).to_dict()


class RateLimit:
    """At most `count` sends a minute from this process, whoever asks."""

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
                raise QuotaError("Too many sends: try again in a minute")
            self.times.append(now)


# ---------------------------------------------------------------------------------------------------- Schedules

def outputs_of(html: str) -> list[str]:
    """The outputs a dashboard declares (its output tags), in the order of OUTPUTS, once each."""
    found = {tag.replace("-", "_") for tag in re.findall(r"<output-(email|teams|slack|google-chat|xlsx|png)\b", re.sub(r"<!--.*?-->", "", html or "", flags=re.S))}
    return [output for output in OUTPUTS if output in found]


def check_deliveries(deliveries: Any, destinations: UserDestinations) -> list[tuple[str, Destination]]:
    """[(output, destination)] of a list of {"output", "destination"} (the id of a destination of the user). Each
    output once; each destination of the kind its output goes to. SendError otherwise."""
    if not isinstance(deliveries, list) or not deliveries:
        raise SendError("Choose a destination for at least one output")
    checked: list[tuple[str, Destination]] = []
    for item in deliveries:
        output = item.get("output") if isinstance(item, dict) else None
        if output not in OUTPUTS or any(output == done for done, _ in checked):
            raise SendError(f"An output is one of {', '.join(OUTPUTS)}, once each")
        target = destinations.get(item.get("destination"))
        if DESTINATION_KIND[output] != target.kind:
            raise SendError(f"The {OUTPUTS[output]} output does not go to {target.name}")
        checked.append((output, target))
    return checked


def now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)


def set_schedule(store: Any, artifact_id: str, *, frequency: str | None, deliveries: Any, destinations: UserDestinations,
                 profile: str | None = None, engine: str | None = None) -> dict | None:
    """Keeps the schedule of an artifact in the metadata of its latest version, in the store of its user: one
    frequency, the viewer and engine it renders for, each output to one of their destinations (its id and name).
    `frequency` None removes it."""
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
                "deliveries": [{"output": output, "destination": target.id, "name": target.name} for output, target in checked]}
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
    if output in ("email", "teams", "slack", "google_chat"):
        return getattr(result, output, None)
    files = {"xlsx": "XlsxOutput", "png": "PngOutput"}[output]
    return next((one for one in getattr(result, "outputs", {}).values() if type(one).__name__ == files), None)


def deliver(html: str, schedule: dict, deliveries: list[tuple[str, Destination]], *, render: Callable[[str, dict], Any],
            send: Callable[[Destination, str, Any], dict] = send_to, log: Callable[[str, Destination, dict], None] | None = None) -> dict[str, dict]:
    """What a scheduled run does: render the dashboard ONCE on this server (`render(html,
    schedule)`, every output, with the viewer and engine of `schedule`), then send each output to its destination.
    {output: {"ok", "message"}}: an output the dashboard lacks, or a send that fails, does not stop the others; never
    an address. `log(output, destination, status)` is told of each."""
    try:
        result = render(html, schedule)
    except Exception as error:  # noqa: BLE001 - said to the viewer or written in the schedule
        failed = {"ok": False, "message": " ".join(str(error).split())[:200] or "The dashboard could not be rendered"}
        status = {output: failed for output, _ in deliveries}
    else:
        status = {}
        for output, target in deliveries:
            rendered = rendered_output(result, output)
            if rendered is None:
                status[output] = {"ok": False, "message": f"This dashboard has no {OUTPUTS[output]} output"}
                continue
            try:
                status[output] = send(target, output, rendered)
            except Exception as error:  # noqa: BLE001 - one output that fails does not stop the others
                status[output] = {"ok": False, "message": f"Could not send ({type(error).__name__})" if not isinstance(error, (SendError, ValueError)) else " ".join(str(error).split())[:200]}
    for output, target in deliveries:
        if log is not None:
            log(output, target, status[output])
    return status


def run_schedules(spaces: Any, *, render: Callable[[str, dict], Any], destinations: Callable[[Any], UserDestinations],
                  send: Callable[..., dict] = send_to, log: Callable[..., None] | None = None, now: datetime.datetime | None = None) -> list[dict]:
    """Runs the schedules that are due, of every user (`spaces`, accounts.py): each artifact rendered once, each of its
    outputs to its destination (`deliver`), with the destinations of its user (`destinations(space)`). Each run is
    written back in the schedule (`last_run`, `last_status` per output). What was done, without any address.
    `log(space, saved, output, destination, status)` is told of each send."""
    now = now or now_utc()
    done = []
    for key in spaces.keys():
        space = spaces.by_key(key)
        store = space.artifacts
        cursor = None
        while True:
            page = store.list(limit=100, cursor=cursor)
            for summary in page:
                schedule = summary.metadata.get("schedule")
                if not isinstance(schedule, dict) or not is_due(schedule, now):
                    continue
                saved = store.get(summary.id, summary.version)
                told = (lambda output, target, status, saved=saved: log(space, saved, output, target, status)) if log else None
                try:
                    status = deliver(saved.html, schedule, check_deliveries(schedule.get("deliveries"), destinations(space)), render=render, send=send, log=told)
                except Exception as error:  # noqa: BLE001 - one artifact that fails does not stop the others
                    status = {"schedule": {"ok": False, "message": str(error)[:200]}}
                stamp = now.isoformat().replace("+00:00", "Z")
                store.update_metadata(summary.id, saved.version, {"schedule": {**schedule, "last_run": stamp, "last_status": status}})
                done.append({"user": key[:8], "id": summary.id, "version": saved.version, "ok": all(one.get("ok") for one in status.values()), "outputs": status})
            cursor = page.next_cursor
            if not cursor:
                break
    return done


def dashboard_renderer(engines: Any, identity: Any) -> Callable[[str, dict], Any]:
    """`render(html, schedule)` for `deliver`: every output of the dashboard, rendered on this server by the Python
    package in one call, its queries answered by the engine of the schedule with the rights of its viewer."""
    def render(html: str, schedule: dict) -> Any:
        _, engine = engines.get(schedule.get("engine"))
        return Artifact(html=html).render(engine, rights=identity.rights(schedule.get("profile")))

    return render
