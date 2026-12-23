"""What the signed-in users spend and send: a quota of questions per user and day, a cap on what the model costs in
a day for everyone, and the logs the Admin view reads (who sent what, when, to which destination, with which
result; the questions to the model and their cost). Kept in files, STORE_DIR/admin/, one JSON line per event; or,
given `log` (cloud_store.DatastoreLog, when DATASTORE_PROJECT is set), in a database, one entity per event.

The limits are in settings.yaml (`quotas`), the environment wins: BIC_QUESTIONS_PER_DAY, BIC_SENDS_PER_DAY,
BIC_DAILY_SPEND_USD. The cost of a question is what the model function says it cost (`usage` in its reply:
`cost_usd`, or `input_tokens` and `output_tokens`, at the prices of settings.yaml), or `cost_per_call` of
settings.yaml for each call of the model.
"""

from __future__ import annotations

import datetime
import inspect
import json
import threading
from collections import Counter
from pathlib import Path
from typing import Any, Callable

from bi_components import Quota, SendLog, SendRecord
from bi_components.errors import QuotaExceeded


class QuotaError(QuotaExceeded):
    """A question or a send over a limit: its message says which, and until when."""


def today() -> str:
    return datetime.datetime.now(datetime.timezone.utc).date().isoformat()


def stamp() -> str:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def without_uid(entry: dict) -> dict:
    return {key: value for key, value in entry.items() if key != "uid"}


class Usage:
    """The counters of the day and the logs. `limits`: questions_per_day, sends_per_day, daily_spend_usd;
    `prices`: cost_per_call, usd_per_million_input_tokens, usd_per_million_output_tokens."""

    def __init__(self, root: Path | None = None, *, limits: dict, prices: dict | None = None, log: Any = None, report_days: int = 7):
        if root is None and log is None:
            raise ValueError("A folder or a log")
        self.root = Path(root) if root is not None else None
        self.log = log
        self.report_days = report_days
        self.limits = limits
        self.prices = prices or {}
        self.lock = threading.Lock()
        if self.root is not None and log is None:
            self.root.mkdir(parents=True, exist_ok=True)

    # --- the logs ---

    def _append(self, name: str, entry: dict) -> None:
        entry = {"at": stamp(), **entry}
        if self.log is not None:
            self.log.append(name, entry)
            return
        with self.lock, (self.root / name).open("a", encoding="utf-8") as file:
            file.write(json.dumps(entry, ensure_ascii=False) + "\n")

    def _recent(self, name: str) -> list[dict]:
        """The events of a log, the oldest first: all of the file; the last `report_days` days of the database."""
        if self.log is None:
            return self._read(name)
        first = datetime.datetime.now(datetime.timezone.utc).date()
        days = [(first - datetime.timedelta(days=back)).isoformat() for back in reversed(range(self.report_days))]
        return [entry for day in days for entry in self.log.day(name, day)]

    def _read(self, name: str) -> list[dict]:
        try:
            lines = (self.root / name).read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        entries = []
        for line in lines:
            try:
                entries.append(json.loads(line))
            except ValueError:
                continue
        return entries

    def _today(self, name: str) -> list[dict]:
        day = today()
        if self.log is not None:
            return self.log.day(name, day)
        return [entry for entry in self._read(name) if str(entry.get("at", "")).startswith(day)]

    def log_send(self, *, uid: str, user: str | None, artifact: str | None, title: str | None, output: str, destination: str, kind: str,
                 ok: bool, message: str, scheduled: bool = False, version: int | None = None, action: str = "send") -> None:
        """One send: never an address, only the name of the destination (or « My email »)."""
        self._append("sends.jsonl", {"uid": uid, "user": user, "artifact": artifact, "title": title, "output": output, "destination": destination,
                                     "kind": kind, "ok": ok, "message": message, "scheduled": scheduled, "version": version, "action": action})

    def log_question(self, *, uid: str, user: str | None, calls: int, cost: float, ok: bool) -> None:
        self._append("model.jsonl", {"uid": uid, "user": user, "calls": calls, "cost_usd": round(cost, 6), "ok": ok})

    # --- the limits ---

    def spent_today(self) -> float:
        return sum(float(entry.get("cost_usd") or 0) for entry in self._today("model.jsonl"))

    def asked_today(self, uid: str) -> int:
        return sum(1 for entry in self._today("model.jsonl") if entry.get("uid") == uid)

    def quota(self, uid: str) -> Quota | None:
        """The questions of the day, which the page of the kit shows (Policy.chat_quota): it starts again at midnight UTC."""
        limit = int(self.limits.get("questions_per_day") or 0)
        midnight = datetime.datetime.combine(datetime.datetime.now(datetime.timezone.utc).date() + datetime.timedelta(days=1), datetime.time(), datetime.timezone.utc)
        return Quota(self.asked_today(uid), limit, midnight, label="Questions today") if limit else None

    def check_question(self, uid: str) -> None:
        """Raises QuotaError when `uid` asked their questions of the day, or when everyone's spend reached the cap."""
        limit, asked = int(self.limits.get("questions_per_day") or 0), self.asked_today(uid)
        if limit and asked >= limit:
            raise QuotaError(f"You asked your {limit} questions of the day: the quota starts again at midnight UTC")
        cap = float(self.limits.get("daily_spend_usd") or 0)
        if cap and self.spent_today() >= cap:
            raise QuotaError("The playground has spent its budget for the model today: try again tomorrow (midnight UTC)")

    def check_send(self, uid: str, count: int = 1) -> None:
        limit = int(self.limits.get("sends_per_day") or 0)
        sent = sum(1 for entry in self._today("sends.jsonl") if entry.get("uid") == uid and not entry.get("scheduled"))
        if limit and sent + count > limit:
            raise QuotaError(f"You sent {sent} of your {limit} sends of the day: the quota starts again at midnight UTC")

    def remaining(self, uid: str) -> dict:
        model = self._today("model.jsonl")
        sends = self._today("sends.jsonl")
        questions = int(self.limits.get("questions_per_day") or 0)
        send_limit = int(self.limits.get("sends_per_day") or 0)
        return {
            "questions": max(0, questions - sum(1 for entry in model if entry.get("uid") == uid)) if questions else None,
            "sends": max(0, send_limit - sum(1 for entry in sends if entry.get("uid") == uid and not entry.get("scheduled"))) if send_limit else None,
        }

    # --- the cost of a question ---

    def cost_of(self, reply: Any) -> float:
        usage = reply.get("usage") if isinstance(reply, dict) and isinstance(reply.get("usage"), dict) else {}
        if isinstance(usage.get("cost_usd"), (int, float)):
            return float(usage["cost_usd"])
        if isinstance(usage.get("input_tokens"), (int, float)) and self.prices.get("usd_per_million_input_tokens") is not None:
            return (float(usage["input_tokens"]) * float(self.prices.get("usd_per_million_input_tokens") or 0)
                    + float(usage.get("output_tokens") or 0) * float(self.prices.get("usd_per_million_output_tokens") or 0)) / 1_000_000
        return float(self.prices.get("cost_per_call") or 0)

    def metered(self, model: Callable[..., Any]) -> tuple[Callable[..., Any], dict]:
        """The model, counted: (a function that calls it, {"calls", "cost"} that it fills). A model that streams
        (`model.stream`, bi_components.agent) is counted as it streams: its last `usage`, once the call ends or stops."""
        meter = {"calls": 0, "cost": 0.0}

        async def counted(**arguments: Any) -> Any:
            reply = model(**arguments)
            if inspect.isawaitable(reply):
                reply = await reply
            meter["calls"] += 1
            meter["cost"] += self.cost_of(reply)
            return reply

        streamed = getattr(model, "stream", None)
        if callable(streamed):
            async def stream(**arguments: Any) -> Any:
                usage: dict = {}
                try:
                    chunks = streamed(**arguments)
                    if inspect.isawaitable(chunks):
                        chunks = await chunks
                    if hasattr(chunks, "__aiter__"):
                        async for chunk in chunks:
                            usage = chunk["usage"] if isinstance(chunk, dict) and isinstance(chunk.get("usage"), dict) else usage
                            yield chunk
                    else:
                        for chunk in chunks:
                            usage = chunk["usage"] if isinstance(chunk, dict) and isinstance(chunk.get("usage"), dict) else usage
                            yield chunk
                finally:
                    meter["calls"] += 1
                    meter["cost"] += self.cost_of({"usage": usage})
            counted.stream = stream

        return counted, meter

    # --- the Admin view ---

    def report(self, limit: int = 200) -> dict:
        """What the Admin view shows: the last sends and questions, and the totals of the day."""
        sends, model = self._recent("sends.jsonl"), self._recent("model.jsonl")
        day = today()
        todays = [entry for entry in model if str(entry.get("at", "")).startswith(day)]
        return {
            "sends": [without_uid(entry) for entry in reversed(sends[-limit:])],
            "questions": [without_uid(entry) for entry in reversed(model[-limit:])],
            "today": {
                "day": day,
                "questions": len(todays),
                "spent_usd": round(sum(float(entry.get("cost_usd") or 0) for entry in todays), 4),
                "by_user": dict(Counter(entry.get("user") or "?" for entry in todays)),
                "sends": sum(1 for entry in sends if str(entry.get("at", "")).startswith(day)),
            },
            "limits": self.limits,
        }


class UserSends(SendLog):
    """The sends of one user (`Caller.sends`): in the log of the Admin view, theirs only given back."""

    def __init__(self, usage: Usage, uid: str, user: str | None):
        self.usage, self.uid, self.user = usage, uid, user

    def write(self, record: SendRecord) -> None:
        self.usage.log_send(uid=self.uid, user=self.user or self.uid, artifact=record.artifact, title=record.title or "Test", output=record.output,
                            destination=record.destination_name, kind=record.kind, ok=record.ok, message=record.message, version=record.version, action=record.action, scheduled=record.action == "scheduled_send")

    def list(self, artifact_id: str, *, limit: int = 50) -> list[SendRecord]:
        mine = [entry for entry in reversed(self.usage._recent("sends.jsonl")) if entry.get("uid") == self.uid and entry.get("artifact") == artifact_id and entry.get("version")]
        return [SendRecord(at=entry["at"], action=entry["action"], person=self.user, rights_of=self.user, artifact=artifact_id, version=entry["version"], title=entry["title"],
                           output=entry["output"], destination="", destination_name=entry["destination"], kind=entry["kind"], ok=entry["ok"], message=entry["message"])
                for entry in mine[:limit]]
