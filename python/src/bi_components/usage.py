"""What the model consumes, and the quota of a person: the page of the kit shows it, and a question over it is refused.

    from bi_components import FileSystemUsageLog, Policy, Quota

    class CompanyPolicy(Policy):
        def chat_quota(self, person):                      # before each question, and to show it; one Quota, or several
            return [Quota(spent_today(person.user), limit=2, resets_at=tomorrow(), label="Today"),
                    Quota(spent_this_month(person.user), limit=20, resets_at=next_month(), label="This month")]

    Caller(rights=..., user=user.email, policy=CompanyPolicy(), usage=FileSystemUsageLog("data/usage"))

The kit writes each call of the model in the log (`Caller.usage`), with the `usage` your model function gave
(`{"text", "tool_calls", "usage": {...}}`, or a `{"usage": {...}}` chunk of `ask.stream`), never read by the library:
tokens, a cost, whatever your quota counts. The quota is yours: its unit, its period, its limit.
"""

from __future__ import annotations

import datetime
import json
import logging
import re
import threading
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Iterable

from .contract import CONTRACT, _is_contract, _show_contract
from .errors import Invalid, QuotaExceeded
from .store import _now

if TYPE_CHECKING:
    from .caller import Caller

__all__ = ["Quota", "check_chat_quota", "ModelUsage", "UsageLog", "MemoryUsageLog", "FileSystemUsageLog"]


@dataclass(frozen=True)
class Quota:
    """A quota of a person (`Policy.chat_quota`): what they `used` and the `limit`, in the unit you count (tokens,
    euros, questions); `resets_at`, when it starts again (a `date`, a `datetime` with its time zone, or its ISO text; None: never);
    `message`, what a person over it reads (a sentence by default); `label`, its name, one each when there are several ("Today", "This month"). The page gets the
    label, the percentage and the date, never the amounts.
    Extension points: none (a value)."""

    used: float
    limit: float
    resets_at: datetime.date | datetime.datetime | str | None = None
    message: str | None = None
    label: str | None = None

    def __post_init__(self) -> None:
        if self.label is not None and (not isinstance(self.label, str) or not self.label.strip()):
            raise TypeError(f"label of a Quota is its name, a text, not {self.label!r:.80}")
        for name in ("used", "limit"):
            value = getattr(self, name)
            if isinstance(value, bool) or not hasattr(value, "__float__") or not 0 <= float(value) < float("inf"):
                raise TypeError(f"{name} of a Quota is a number from 0, not {value!r:.80}")
        at = self.resets_at
        if isinstance(at, str):
            try:
                at = datetime.date.fromisoformat(at) if re.fullmatch(r"\d{4}-\d\d-\d\d", at) else datetime.datetime.fromisoformat(at.replace("Z", "+00:00"))
            except ValueError:
                raise TypeError(f"resets_at of a Quota is a date (2027-01-01) or a time with its time zone, not {at!r:.80}") from None
        if at is not None and (not isinstance(at, datetime.date) or (isinstance(at, datetime.datetime) and at.tzinfo is None)):
            raise TypeError(f"resets_at of a Quota is a date (2027-01-01) or a time with its time zone, not {at!r:.80}")
        object.__setattr__(self, "resets_at", at.isoformat() if at is not None else None)

    @property
    def exceeded(self) -> bool:
        """Whether nothing is left: the next question is refused."""
        return self.used >= self.limit

    @property
    def percent(self) -> int:
        """What is used, from 0 to 100; 100 only when nothing is left."""
        return 100 if self.exceeded else int(float(self.used) / float(self.limit) * 100)

    def to_dict(self) -> dict:
        """What the page gets."""
        return {"label": self.label, "percent": self.percent, "exceeded": self.exceeded, "resets_at": self.resets_at}


@dataclass(frozen=True)
class ModelUsage:
    """One call of the model, as the log keeps it: when (`at`), who asked (`person`), the name of the `model`, the
    `question` it was made for (an id: a question makes several calls) and the `usage` your model function gave, as it is
    ({}: it gave none).
    Extension points: none (a value)."""

    at: str
    person: str | None
    model: str
    question: str
    usage: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {"contract": CONTRACT, **{name: getattr(self, name) for name in self.__dataclass_fields__}}

    @classmethod
    def from_dict(cls, data: dict) -> ModelUsage:
        """From `to_dict`. Raises `Invalid` for another contract."""
        if not _is_contract(data.get("contract")):
            raise Invalid(f"A call of the model logged with contract {_show_contract(data.get('contract'))[:50]}: this version of BI Components reads contract {CONTRACT}")
        return cls(**{name: data[name] for name in cls.__dataclass_fields__})


class UsageLog(ABC):
    """What the model consumed (`Caller.usage`). Extension points, what a subclass writes: `write(record)`, called in
    a thread; one that raises is logged (`bi_components`), and the answer goes on. The library reads none of it back: your
    `Policy.chat_quota` does."""

    @abstractmethod
    def write(self, record: ModelUsage) -> None:
        """Keeps one call of the model, once done."""


class MemoryUsageLog(UsageLog):
    """The calls in memory (`records`): tests, demos. Extension points: those of `UsageLog`."""

    def __init__(self) -> None:
        self.records: list[ModelUsage] = []

    def write(self, record: ModelUsage) -> None:
        self.records.append(record)

    def list(self, month: str) -> list[ModelUsage]:
        """The calls of a month (`"2026-12"`, UTC), everyone's, the first first."""
        return [one for one in self.records if one.at.startswith(month)]


class FileSystemUsageLog(UsageLog):
    """The calls in a folder, a line of JSON each, a file per month: `<root>/2026-12.jsonl`. Extension points: those of
    `UsageLog`."""

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self._lock = threading.Lock()

    def write(self, record: ModelUsage) -> None:
        line = json.dumps(record.to_dict(), ensure_ascii=False) + "\n"
        with self._lock:
            self.root.mkdir(parents=True, exist_ok=True)
            with (self.root / f"{record.at[:7]}.jsonl").open("a", encoding="utf-8") as file:
                file.write(line)

    def list(self, month: str) -> list[ModelUsage]:
        """The calls of a month (`"2026-12"`, UTC), everyone's, the first first."""
        if not re.fullmatch(r"\d{4}-\d\d", month):
            raise ValueError(f'month is "2026-12", not {month!r:.80}')
        try:
            lines = (self.root / f"{month}.jsonl").read_text(encoding="utf-8").splitlines()
        except FileNotFoundError:
            return []
        return [ModelUsage.from_dict(json.loads(line)) for line in lines]


def _quotas_of(person: Caller) -> list[Quota]:
    """`Policy.chat_quota` of the person, checked: every quota, in their order; [] for none."""
    given = person.policy.chat_quota(person)
    if given is None:
        return []
    quotas = [given] if isinstance(given, Quota) else list(given) if isinstance(given, Iterable) and not isinstance(given, (str, dict)) else [given]
    wrong = next((one for one in quotas if not isinstance(one, Quota)), None)
    if wrong is not None:
        raise TypeError(f"Policy.chat_quota returns a Quota(used, limit, resets_at), a list of them, or None for no quota, not {type(wrong).__name__}")
    if len(quotas) > 1 and len({one.label for one in quotas} - {None}) < len(quotas):
        raise ValueError('Several quotas each have a label of their own: Quota(..., label="Today"), Quota(..., label="This month")')
    return quotas


def _again(quota: Quota) -> float:
    """When it starts again, to compare a date (midnight UTC) with a time; never: after all of them."""
    if quota.resets_at is None:
        return float("inf")
    at = datetime.datetime.fromisoformat(quota.resets_at)
    return (at if at.tzinfo is not None else at.replace(tzinfo=datetime.timezone.utc)).timestamp()


def check_chat_quota(person: Caller) -> None:
    """Raises `QuotaExceeded` when nothing is left of a quota of `person` (`Policy.chat_quota`), with its message; of
    several, that of the last to start again: until then, no question is answered. The kit calls it before a question;
    so does an `api/ask` of yours."""
    over = [quota for quota in _quotas_of(person) if quota.exceeded]
    if over:
        quota = max(over, key=_again)
        named = f" ({quota.label})" if quota.label else ""
        again = f": it starts again on {quota.resets_at[:10]}" if quota.resets_at else ""
        raise QuotaExceeded(quota.message or f"You have used all of your quota{named}{again}")


def _recorder(person: Caller, model: str) -> Callable[[dict], None] | None:
    """What writes the calls of one question in the log of the person (`on_usage` of `Agent.stream`); None without a log."""
    if person.usage is None:
        return None
    question = uuid.uuid4().hex
    return lambda usage: person.usage.write(ModelUsage(at=_now(), person=person.user, model=model, question=question, usage=usage))


def _written(on_usage: Callable[[dict], Any], usage: dict) -> None:
    """The log fails: the answer goes on, and the error is in the logs of the server."""
    try:
        on_usage(usage)
    except Exception:  # noqa: BLE001 - whatever the log of the host raises
        logging.getLogger("bi_components").exception("The usage of the model could not be kept: %s", usage)


def _usage_in(given: Any) -> dict:
    """The `usage` of a reply or of a chunk of the model function, checked."""
    usage = given.get("usage")
    if usage is None:
        return {}
    if not isinstance(usage, dict):
        raise TypeError(f"usage is a dict of what the call consumed ({{'input_tokens': 1200, 'output_tokens': 80}}), not {type(usage).__name__}: "
                        "with the object of a provider, usage.model_dump()")
    return usage
