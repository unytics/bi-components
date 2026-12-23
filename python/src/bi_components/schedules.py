"""Sending the outputs of a dashboard by itself: a `Schedule`, where they are kept (`ScheduleStore`), what a person may
do with them (`ScheduleAccess`), and their run (`run_schedule`, `run_due_schedules`), which a scheduler of the host calls.

    schedules = FileSystemScheduleStore("data/schedules")           # Caller(schedules=schedules)

    def caller_of(schedule) -> Caller:                              # its author, as they are now
        user = users.get(schedule.author)
        if user is None:
            raise NotFound("This person has left")
        return Caller(rights=rights_of(user), user=user.email, ...)  # the same stores and the same policy as a request

    run_due_schedules(engine, schedules, caller_of)                 # every few minutes
    run_schedule(schedule_id, engine, schedules, caller_of)         # or a job of yours for each, at schedule.cron()

A schedule is attached to a version: the one confirmed by its author, whose rights, as they are at that moment, read the
figures. A later version of theirs is followed; a version of someone else waits until somebody who may confirms it, and
becomes the author. Each occurrence is claimed before it is sent: at most once, even when two schedulers run.
"""

from __future__ import annotations

import datetime
import json
import re
import shutil
from abc import ABC, abstractmethod
from dataclasses import dataclass, replace
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Iterable

from .contract import CONTRACT, _is_contract, _show_contract
from .destinations import MAX_DELIVERIES, DestinationAccess, SendRecord, _deliver, _log, _target
from .errors import Forbidden, Invalid, NotFound, QuotaExceeded, ScheduleError
from .policy import ArtifactAccess
from .store import _check_id, _new_id, _now, _write, _write_new

if TYPE_CHECKING:
    from .caller import Caller

__all__ = ["FileSystemScheduleStore", "MemoryScheduleStore", "Schedule", "ScheduleAccess", "ScheduleRun", "ScheduleStore",
           "run_due_schedules", "run_schedule"]

EVERY = ("day", "week", "month")
LATE = datetime.timedelta(hours=24)   # an occurrence missed for longer is not sent any more
UTC = datetime.timezone.utc


def _stamp(at: datetime.datetime) -> str:
    return at.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _moment(text: str) -> datetime.datetime:
    return datetime.datetime.fromisoformat(text.replace("Z", "+00:00"))


def _zone(name: Any) -> datetime.tzinfo:
    from zoneinfo import ZoneInfo

    try:
        return ZoneInfo(name)
    except Exception:  # noqa: BLE001 - not a name, not a zone, or a machine without them
        raise Invalid(f"Unknown time zone {str(name)[:60]!r}: a name such as Europe/Paris (a server without the time zones needs the tzdata package)") from None


@dataclass(frozen=True)
class Schedule:
    """When the outputs of an artifact are sent, and where:

    - `every`: "day", "week" (on `weekdays`, 1 Monday to 7 Sunday) or "month" (on `day`, 1 to 28), at `time` ("08:00") in
      `timezone` ("Europe/Paris");
    - `deliveries`: `{"output", "destination", "name", "personal"}`, or `{"output", "emails"}`;
    - `author`: who confirmed it, whose rights read the figures; `version`: the version they confirmed;
    - `on`, `since` (its occurrences before it are not sent), `created_at`, and `last`, what its last run gave:
      `{"occurrence", "at", "ok", "message"}`.
    Extension points: none (a value)."""

    id: str
    artifact: str
    version: int
    author: str
    deliveries: tuple[dict, ...]
    every: str = "day"
    weekdays: tuple[int, ...] = ()
    day: int | None = None
    time: str = "08:00"
    timezone: str = "UTC"
    on: bool = True
    since: str = ""
    created_at: str = ""
    last: dict | None = None

    def cron(self) -> tuple[str, str]:
        """For a scheduler of yours: its cron expression (minute, hour, day, month, weekday, 0 Sunday) and its time zone."""
        hour, minute = self.time.split(":")
        days = ",".join(str(day % 7) for day in self.weekdays) if self.every == "week" else "*"
        return f"{int(minute)} {int(hour)} {self.day if self.every == 'month' else '*'} * {days}", self.timezone

    def _at(self, day: datetime.date) -> datetime.datetime | None:
        if (self.every == "week" and day.isoweekday() not in self.weekdays) or (self.every == "month" and day.day != self.day):
            return None
        return datetime.datetime.combine(day, datetime.time.fromisoformat(self.time), _zone(self.timezone)).astimezone(UTC)

    def _near(self, now: datetime.datetime, step: int, wanted: Callable[[datetime.datetime], bool]) -> datetime.datetime | None:
        today = now.astimezone(_zone(self.timezone)).date()
        return next((at for at in (self._at(today + datetime.timedelta(days=step * days)) for days in range(63)) if at is not None and wanted(at)), None)

    def next(self, now: datetime.datetime | None = None) -> str | None:
        """Its next occurrence, in UTC (`2026-12-22T07:00:00Z`); None when it is off."""
        now = now or datetime.datetime.now(UTC)
        found = self._near(now, 1, lambda at: at > now) if self.on else None
        return _stamp(found) if found is not None else None

    def due(self, now: datetime.datetime | None = None) -> str | None:
        """The occurrence to send at `now`: the last one, when it is on, since it was confirmed, less than 24 hours ago,
        and not run yet. None: nothing to send."""
        now = now or datetime.datetime.now(UTC)
        found = self._near(now, -1, lambda at: at <= now) if self.on else None
        if found is None or now - found > LATE or (self.since and found < _moment(self.since)):
            return None
        return _stamp(found) if (self.last or {}).get("occurrence") != _stamp(found) else None

    def to_dict(self) -> dict:
        """What a store keeps of it, beside what its last run gave."""
        kept = {name: getattr(self, name) for name in self.__dataclass_fields__ if name != "last"}
        return {"contract": CONTRACT, **kept, "deliveries": list(self.deliveries), "weekdays": list(self.weekdays)}

    @classmethod
    def from_dict(cls, data: dict, last: dict | None = None) -> Schedule:
        """From `to_dict`. Raises `Invalid` for another contract."""
        if not _is_contract(data.get("contract")):
            raise Invalid(f"A schedule kept with contract {_show_contract(data.get('contract'))[:50]}: this version of BI Components reads contract {CONTRACT}")
        fields = {name: data[name] for name in cls.__dataclass_fields__ if name != "last"}
        return cls(**{**fields, "deliveries": tuple(data["deliveries"]), "weekdays": tuple(data["weekdays"])}, last=last)


def _checked_when(every: Any, weekdays: Any, day: Any, time: Any, timezone: Any) -> dict:
    """The recurrence, checked. Raises `Invalid`."""
    if every not in EVERY:
        raise Invalid(f"every is one of {', '.join(EVERY)}")
    if not isinstance(time, str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", time):
        raise Invalid("time is an hour and its minutes, such as 08:00")
    if every == "week":
        if not isinstance(weekdays, (list, tuple)) or not weekdays or any(type(one) is not int or not 1 <= one <= 7 for one in weekdays):
            raise Invalid("Choose at least one day of the week (1 Monday to 7 Sunday)")
    if every == "month" and (type(day) is not int or not 1 <= day <= 28):
        raise Invalid("The day of the month is 1 to 28, which every month has")
    _zone(timezone)
    return {"every": every, "weekdays": tuple(sorted(set(weekdays))) if every == "week" else (), "day": day if every == "month" else None, "time": time, "timezone": timezone}


# --- where they are kept ---

class ScheduleStore(ABC):
    """Where the schedules are kept, one store for everyone (`Caller.schedules`): it keeps, the policy decides.

    Extension points, what a subclass writes: `read(id)` (a `Schedule` with its `last`, or None), `ids()`,
    `write(schedule)` (all but its `last`), `remove(id)` (whether there was one), `record(id, last)` (what a run gave) and
    `claim(id, occurrence)`; and `list` and `due` for an index of yours, `new_id` and `now`."""

    @abstractmethod
    def read(self, schedule_id: str) -> Schedule | None:
        """The schedule, or None."""

    @abstractmethod
    def ids(self) -> Iterable[str]:
        """The id of each schedule."""

    @abstractmethod
    def write(self, schedule: Schedule) -> None:
        """Keeps a schedule, new or in place of the same id."""

    @abstractmethod
    def remove(self, schedule_id: str) -> bool:
        """Removes it; whether there was one."""

    @abstractmethod
    def record(self, schedule_id: str, last: dict) -> None:
        """Keeps what its last run gave (`Schedule.last`), and changes nothing else of it."""

    @abstractmethod
    def claim(self, schedule_id: str, occurrence: str) -> bool:
        """Takes an occurrence (`2026-12-22T07:00:00Z`) before it is sent: True for the first who asks, False for every
        other. A conditional write, in one step: two runs at once, on two machines, never both read True."""

    def new_id(self) -> str:
        return _new_id()

    def now(self) -> str:
        return _now()

    def get(self, schedule_id: str) -> Schedule | None:
        return self.read(_check_id(schedule_id))

    def list(self, artifact_id: str | None = None) -> list[Schedule]:
        """Every schedule, or those of an artifact, the first made first."""
        found = (self.read(one) for one in self.ids())
        return sorted((one for one in found if one is not None and artifact_id in (None, one.artifact)), key=lambda one: (one.created_at, one.id))

    def save(self, schedule: Schedule) -> Schedule:
        """Keeps a schedule; a new one (its `id` empty) gets its id."""
        kept = replace(schedule, id=schedule.id or self.new_id(), created_at=schedule.created_at or self.now())
        self.write(kept)
        return kept

    def delete(self, schedule_id: str) -> bool:
        return self.remove(_check_id(schedule_id))

    def due(self, now: datetime.datetime | None = None) -> list[Schedule]:
        """Those with an occurrence to send at `now`."""
        return [one for one in self.list() if one.due(now) is not None]


class MemoryScheduleStore(ScheduleStore):
    """The schedules in memory: tests, demos. Extension points: those of `ScheduleStore`."""

    def __init__(self) -> None:
        self._kept: dict[str, Schedule] = {}
        self._last: dict[str, dict] = {}
        self._claims: dict[tuple[str, str], bool] = {}

    def read(self, schedule_id: str) -> Schedule | None:
        found = self._kept.get(schedule_id)
        return replace(found, last=self._last.get(schedule_id)) if found is not None else None

    def ids(self) -> list[str]:
        return list(self._kept)

    def write(self, schedule: Schedule) -> None:
        self._kept[schedule.id] = schedule

    def remove(self, schedule_id: str) -> bool:
        self._last.pop(schedule_id, None)
        return self._kept.pop(schedule_id, None) is not None

    def record(self, schedule_id: str, last: dict) -> None:
        self._last[schedule_id] = last

    def claim(self, schedule_id: str, occurrence: str) -> bool:
        mine = object()
        return self._claims.setdefault((schedule_id, occurrence), mine) is mine


class FileSystemScheduleStore(ScheduleStore):
    """The schedules in a folder, shared by the machines that run them:

        <root>/<id>/schedule.json          the schedule
        <root>/<id>/last.json              what its last run gave
        <root>/<id>/claims/<occurrence>    the occurrence taken, created once

    Extension points: those of `ScheduleStore`."""

    def __init__(self, root: str | Path):
        self.root = Path(root)

    def _folder(self, schedule_id: str) -> Path:
        return self.root / _check_id(schedule_id)

    @staticmethod
    def _json(path: Path) -> dict | None:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, NotADirectoryError):
            return None

    def read(self, schedule_id: str) -> Schedule | None:
        data = self._json(self._folder(schedule_id) / "schedule.json")
        if data is None:
            return None
        last = self._json(self._folder(schedule_id) / "last.json")
        return Schedule.from_dict(data, {name: value for name, value in last.items() if name != "contract"} if last is not None else None)

    def ids(self) -> list[str]:
        return sorted(path.parent.name for path in self.root.glob("*/schedule.json"))

    def write(self, schedule: Schedule) -> None:
        folder = self._folder(schedule.id)
        folder.mkdir(parents=True, exist_ok=True)
        _write(folder / "schedule.json", schedule.to_dict())

    def remove(self, schedule_id: str) -> bool:
        folder = self._folder(schedule_id)
        try:
            (folder / "schedule.json").unlink()
        except FileNotFoundError:
            return False
        shutil.rmtree(folder, ignore_errors=True)
        return True

    def record(self, schedule_id: str, last: dict) -> None:
        folder = self._folder(schedule_id)
        if (folder / "schedule.json").exists():   # deleted while it ran: nothing is written
            _write(folder / "last.json", {"contract": CONTRACT, **last})

    def claim(self, schedule_id: str, occurrence: str) -> bool:
        claims = self._folder(schedule_id) / "claims"
        claims.mkdir(parents=True, exist_ok=True)
        name = re.sub(r"[^0-9TZ]", "", occurrence)
        if not _write_new(claims / name, {"contract": CONTRACT, "at": self.now()}):
            return False
        for old in claims.iterdir():   # an occurrence before this one is never asked again
            if re.fullmatch(r"[0-9TZ]+", old.name) and old.name < name:
                old.unlink(missing_ok=True)
        return True


# --- what a person may do with them ---

class ScheduleAccess:
    """The schedules as a person sees them: `ScheduleAccess(caller)`. Whoever may `schedule` an artifact reads and changes
    all of its schedules. Each method asks `caller.policy` first, and raises `NotFound`, `Forbidden`, `Invalid` or
    `QuotaExceeded`. Extension points: none (the policy is)."""

    def __init__(self, person: Caller):
        if person.schedules is None:
            raise NotFound("No schedule is kept here for this person")
        self.person, self.store = person, person.schedules
        self.artifacts = ArtifactAccess(person)

    def list(self, artifact_id: str) -> list[Schedule]:
        """The schedules of an artifact (`schedule`)."""
        self.artifacts.summary(artifact_id, "schedule")
        return self.store.list(artifact_id)

    def get(self, schedule_id: str) -> Schedule:
        found = self.store.get(schedule_id)
        if found is None:
            raise NotFound("No such schedule")
        self.artifacts.summary(found.artifact, "schedule")
        return found

    def _deliveries(self, saved: Any, given: Any) -> tuple[dict, ...]:
        """The deliveries of the person, checked: an output of `saved`, a destination they may use now."""
        if not isinstance(given, (list, tuple)) or not 1 <= len(given) <= MAX_DELIVERIES:
            raise Invalid(f"Choose 1 to {MAX_DELIVERIES} destinations")
        access = DestinationAccess(self.person)
        kept: dict[tuple, dict] = {}
        for item in given:
            target = _target(self.person, access, saved, item)
            one = {"output": target.output, "emails": list(target.emails)} if target.emails else {
                "output": target.output, "destination": target.destination, "name": target.name, "personal": access.is_personal(target.destination)}
            kept[(target.output, target.destination)] = one
        return tuple(kept.values())

    def time_step(self) -> int:
        """The step of the time, in minutes (`Policy.schedule_time_step`)."""
        step = self.person.policy.schedule_time_step(self.person)
        if type(step) is not int or not 1 <= step <= 60 or 60 % step:
            raise ValueError(f"Policy.schedule_time_step gives minutes, a divisor of 60 (1, 5, 10, 15, 30...), not {step!r}"[:200])
        return step

    def save(self, artifact_id: str, *, deliveries: Any, every: str = "day", weekdays: Any = (), day: int | None = None, time: str = "08:00",
             timezone: str = "UTC", version: int | None = None, schedule_id: str | None = None) -> Schedule:
        """A new schedule of an artifact, or `schedule_id` changed. The person confirms `version` (the latest by
        default) and becomes its author: it is sent with their rights, to destinations they may use."""
        self.artifacts.summary(artifact_id, "schedule")
        current = self.get(schedule_id) if schedule_id is not None else None
        if current is not None and current.artifact != artifact_id:
            raise NotFound("No such schedule")
        saved = self.artifacts.get(artifact_id, version)
        when = _checked_when(every, weekdays, day, time, timezone)
        step = self.time_step()
        if int(when["time"][3:]) % step:
            raise Invalid(f"The time goes by {step} minutes: {when['time'][:3]}{int(when['time'][3:]) // step * step:02d}, for instance")
        kept = self._deliveries(saved, deliveries)
        if current is None:
            self.person.policy.check_quota(self.person, "schedule", 1)
            current = Schedule("", artifact_id, saved.version, self.person.user, kept)
        return self.store.save(replace(current, version=saved.version, author=self.person.user, deliveries=kept, since=_now(), **when))

    def turn(self, schedule_id: str, on: bool) -> Schedule:
        """Suspends it, or enables it again: its author and its version do not change."""
        return self.store.save(replace(self.get(schedule_id), on=bool(on), since=_now()))

    def confirm(self, schedule_id: str, version: int) -> Schedule:
        """Sends `version` from now on, with the rights of the person: whoever may use every destination of it."""
        current = self.get(schedule_id)
        saved = self.artifacts.get(current.artifact, version)
        self._own(current)
        kept = self._deliveries(saved, current.deliveries)
        return self.store.save(replace(current, version=saved.version, author=self.person.user, deliveries=kept))

    def delete(self, schedule_id: str) -> bool:
        self.get(schedule_id)
        return self.store.delete(schedule_id)

    def _own(self, schedule: Schedule) -> None:
        """A personal destination is that of its author: nobody else confirms for them, nor receives in their place."""
        if schedule.author != self.person.user and any(one.get("personal") for one in schedule.deliveries):
            raise Forbidden(f"This schedule sends to {schedule.author} in person: only they confirm it")

    def may_confirm(self, schedule: Schedule) -> bool:
        """Whether the person may confirm it: every destination is one they may use."""
        try:
            self._own(schedule)
            access = DestinationAccess(self.person)
            mine = self.artifacts.summary(schedule.artifact, "schedule").actions
            for one in schedule.deliveries:
                if "emails" in one:
                    if "email_list" not in mine:
                        return False
                    self.person.policy.validate_recipients(self.person, one["emails"])
                else:
                    access.summary(one["destination"], "use")
        except (Forbidden, NotFound, Invalid):
            return False
        return True


def _sent_version(schedule: Schedule, history: list[dict]) -> int:
    """The version a run sends: the one confirmed, or a later one of the same author."""
    return max((one["version"] for one in history if one["version"] >= schedule.version and one["author"] == schedule.author), default=schedule.version)


def _waiting(schedule: Schedule, history: list[dict]) -> dict | None:
    """The latest version when it is not the one sent: that of someone else, `{"version", "author", "created_at"}`."""
    return history[-1] if history and history[-1]["version"] > _sent_version(schedule, history) else None


# --- a run ---

@dataclass(frozen=True)
class ScheduleRun:
    """What `run_due_schedules` did with one: the `schedule`, its `sends` (`SendRecord`s) and its `error` (a
    `ScheduleError`, or None). Extension points: none (a value)."""

    schedule: Schedule
    sends: tuple[SendRecord, ...] = ()
    error: ScheduleError | None = None


def run_schedule(schedule_id: str, engine: Any, schedules: ScheduleStore, caller_of: Callable[[Schedule], Caller], *, now: datetime.datetime | None = None,
                 render_options: dict | Callable[[Caller, Any], dict] | None = None) -> list[SendRecord]:
    """Sends the occurrence of a schedule that is due at `now`, once: claimed first, then rendered with the rights of its
    author (`caller_of(schedule)`: them as they are now, or `NotFound`), and sent. `render_options`: as in
    `create_chat_app`.

    The `SendRecord`s, logged too; [] when nothing is due, or when another run took it. Raises `NotFound` (no such
    schedule), and `ScheduleError`, once the rest is sent: its `code` says what failed (author, artifact, output,
    destination, quota, send), its message what to tell a person; it is kept on the schedule (`last`)."""
    schedule = schedules.get(schedule_id)
    if schedule is None:
        raise NotFound("No such schedule")
    occurrence = schedule.due(now)
    if occurrence is None or not schedules.claim(schedule.id, occurrence):
        return []
    try:
        sent, error = _run(schedule, engine, schedules, caller_of, render_options)
    except ScheduleError as failure:
        sent, error = [], failure
    except Exception as failure:  # noqa: BLE001 - its detail is for the log of the server, not for the page
        sent, error = [], ScheduleError("send", f"The schedule could not run ({type(failure).__name__})", schedule_id=schedule.id)
        error.__cause__ = failure
    message = str(error) if error is not None else sent[0].message if len(sent) == 1 else f"{len(sent)} sent"
    schedules.record(schedule.id, {"occurrence": occurrence, "at": _now(), "ok": error is None, "message": message})
    if error is not None:
        error.sends = tuple(sent)
        raise error
    return sent


def run_due_schedules(engine: Any, schedules: ScheduleStore, caller_of: Callable[[Schedule], Caller], *, now: datetime.datetime | None = None,
                      render_options: dict | Callable[[Caller, Any], dict] | None = None) -> list[ScheduleRun]:
    """Runs every schedule that is due: call it every few minutes. One that fails does not stop the others: its `error`
    is in its `ScheduleRun`, for your monitoring."""
    now = now or datetime.datetime.now(UTC)
    runs = []
    for schedule in schedules.due(now):
        try:
            sent = run_schedule(schedule.id, engine, schedules, caller_of, now=now, render_options=render_options)
        except ScheduleError as error:
            runs.append(ScheduleRun(schedule, error.sends, error))
        except NotFound:   # deleted meanwhile
            continue
        else:
            if sent:
                runs.append(ScheduleRun(schedule, tuple(sent)))
    return runs


def _run(schedule: Schedule, engine: Any, schedules: ScheduleStore, caller_of: Callable[[Schedule], Caller], render_options: Any) -> tuple[list[SendRecord], ScheduleError | None]:
    def failed(code: str, message: str) -> ScheduleError:
        return ScheduleError(code, message, schedule_id=schedule.id)

    try:
        person = caller_of(schedule)
    except (NotFound, Forbidden, Invalid) as error:
        raise failed("author", f"{schedule.author}, whose rights it is sent with: {error}") from error
    if person is None:
        raise failed("author", f"{schedule.author}, whose rights it is sent with, is unknown")
    if person.user != schedule.author:
        raise TypeError("caller_of(schedule) returns the Caller of schedule.author")
    person = replace(person, schedules=schedules)
    artifacts = ArtifactAccess(person)
    try:
        artifacts.summary(schedule.artifact, "schedule")
        saved = artifacts.get(schedule.artifact, _sent_version(schedule, artifacts.history(schedule.artifact)))
    except NotFound:
        raise failed("artifact", f"The page was deleted, or {schedule.author} does not see it any more") from None
    except Forbidden:
        raise failed("author", f"{schedule.author}, whose rights it is sent with, may not schedule this page any more") from None

    def refused(item: dict, message: str) -> SendRecord:
        return _log(person, SendRecord(
            at=_now(), action="scheduled_send", person=person.user, rights_of=person.user, artifact=saved.id, version=saved.version, title=saved.title, output=item["output"],
            destination=item.get("destination", ""), destination_name=item.get("name") or "Email",
            kind=next((one["kind"] for one in saved.outputs if one["name"] == item["output"]), item["output"]), message=message))

    done, errors, targets = [], [], []
    access = DestinationAccess(person)
    for item in schedule.deliveries:
        name = item.get("name", "")
        try:
            targets.append(_target(person, access, saved, item))
        except (NotFound, Forbidden) as error:
            message = str(error) if "emails" in item else f"The destination {name} was deleted, or {schedule.author} may not use it any more"
            errors.append(failed("destination", message))
            done.append(refused(item, message))
        except Invalid as error:   # the output is not in the page any more, the destination is off, an address is refused
            known = any(output["name"] == item["output"] for output in saved.outputs)
            errors.append(failed("destination" if known else "output", str(error)))
            done.append(refused(item, str(error)))
    if targets:
        try:
            person.policy.check_quota(person, "scheduled_send", len(targets))
        except QuotaExceeded as error:
            raise failed("quota", str(error)) from None
        options = render_options(person, saved) if callable(render_options) else render_options or {}
        sent = _deliver(person, engine, saved, targets, "scheduled_send", options)
        errors.extend(failed("send", f"{one.destination_name}: {one.message}") for one in sent if not one.ok)
        done.extend(sent)
    return done, errors[0] if errors else None
