"""Where an application keeps its artifacts and its conversations: `ArtifactStore` and `ConversationStore`, two base
classes, and their implementations on the file system and in memory; and the results of `query_data`
(`bi_components.mcp`): `ResultStore`, and `MemoryResultStore`.

    from bi_components import Artifact, Conversation, FileSystemArtifactStore, FileSystemConversationStore

    artifacts = FileSystemArtifactStore("data/artifacts")                 # or MemoryArtifactStore()
    saved = artifacts.save(Artifact(html="<h1>Sales</h1>...", title="Sales"))   # a new artifact, version 1
    artifacts.save(Artifact(html="<h1>Sales</h1>...", title="Sales", id=saved.id))   # version 2
    artifacts.get(saved.id), artifacts.get(saved.id, 1), artifacts.versions(saved.id)
    artifacts.list(limit=20)       # summaries, without their HTML: page.next_cursor gives the next page

    conversations = FileSystemConversationStore("data/conversations")    # or MemoryConversationStore()
    conversation = Conversation(title="Sales")
    conversation.add_message({"role": "user", "content": "How are sales?"})
    conversation.add_artifact(saved)
    conversations.save(conversation)

An artifact has immutable versions, numbered from 1: its HTML never changes once saved; its `metadata` (a JSON object
of the application: a status, a pull request...) may (`update_metadata`). A conversation is a list of messages, JSON
objects with a `role`, whatever their format (that of your model), and the artifacts saved in it, by id and version;
it is saved with `"contract": 2` (`bi_components.contract.CONTRACT`), and a store refuses to read one of another
contract, or of none (`Invalid`, which says what to do).
`list()` gives summaries (`ArtifactSummary`, `ConversationSummary`), never the HTML or the messages: `get()` reads them.

Another storage (a database, object storage): a subclass of `ArtifactStore` or `ConversationStore` writes the few
primitives on stored records their docstrings list (`read_version`, `write_version`... and `read`, `write`...); the
methods of the store (`save`, `get`, `list`...) come with the base class and call them. Ids are opaque texts, checked
before they reach a primitive: lowercase letters, digits, `.`, `-` and `_` (`git.weekly-review`, or 16 random
hexadecimal digits for a new one), never `/`. What a person may see and write is the store's: the host gives each
request the store of whoever sends it (`bi_components.Caller`), whose primitives raise `Forbidden` for what that
person may not write.
Synchronous: call them from a thread (`run_in_threadpool`) in an async server.
"""

from __future__ import annotations

import copy
import datetime
import json
import os
import re
import secrets
import shutil
import tempfile
import logging
import threading
from abc import ABC, abstractmethod
from collections import OrderedDict
from dataclasses import dataclass, field, replace
from pathlib import Path
from types import MappingProxyType
from typing import TYPE_CHECKING, Any, Callable, Iterable, Mapping

from ._outline import outline, output_kinds
from ._rights import Rights
from .contract import CONTRACT, _is_contract, _show_contract
from .errors import Conflict, Invalid, NotFound
from .origin import _serving

log = logging.getLogger("bi_components")

if TYPE_CHECKING:  # imported for the annotations only: the engine and the outputs import this module
    from .engine import Engine
    from .outputs import Plan, RenderResult

__all__ = [
    "Artifact", "ArtifactSummary", "ArtifactStore", "FileSystemArtifactStore", "MemoryArtifactStore",
    "Conversation", "ConversationSummary", "ConversationStore", "FileSystemConversationStore", "MemoryConversationStore", "Page",
    "ResultStore", "MemoryResultStore", "Share", "Sharing",
]

ID = re.compile(r"[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9_-])?")
MAX_ID = 128
# The index of a store on the file system: never an id (an id starts with a letter or a digit)
INDEX = ".index.json"
_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_LOCK = threading.Lock()


def _folder_lock(root: Path) -> threading.Lock:
    """One lock per folder in this process, whatever the number of stores open on it."""
    key = str(root.resolve())
    with _LOCKS_LOCK:
        return _LOCKS.setdefault(key, threading.Lock())


def _check_id(value: Any) -> str:
    """`value` when it is a valid id: 1 to 128 lowercase letters, digits, `.`, `-` and `_`, starting with a letter or
    a digit, not ending with `.` (never `/` nor `\\`: an id is also a file name). Raises `Invalid` otherwise."""
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise Invalid(f"An id is 1 to {MAX_ID} lowercase letters, digits, '.', '-' and '_', starting with a letter or a "
                      f"digit and not ending with '.', got {str(value)[:80]!r}")
    return value


def _new_id() -> str:
    """A new random id: 16 hexadecimal digits."""
    return secrets.token_hex(8)


def _now() -> str:
    """The time, in UTC, to the second: `2026-12-13T09:30:00Z`."""
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class Page(list):
    """A page of `list()`: a list of summaries, the most recent first, and `next_cursor`, to give `list()` for the next
    page (None on the last one).
    Extension points: none (a value)."""

    def __init__(self, items=(), next_cursor: str | None = None):
        super().__init__(items)
        self.next_cursor = next_cursor


def _checked_page(limit: Any, cursor: Any) -> None:
    if limit is not None and (not isinstance(limit, int) or isinstance(limit, bool) or limit < 1):
        raise ValueError("limit is a number of summaries, from 1, or None")
    if cursor is not None and not isinstance(cursor, str):
        raise ValueError("cursor is the next_cursor of a page, or None")


def _paged(entries: list[tuple[int, Any]], limit: int | None, cursor: str | None) -> Page:
    """`entries`, (a sequence number, a summary) the most recent first, after `cursor`, `limit` of them."""
    if cursor is not None:
        if not cursor.isdigit():
            raise ValueError("cursor is the next_cursor of a page, or None")
        entries = [entry for entry in entries if entry[0] < int(cursor)]
    if limit is None or len(entries) <= limit:
        return Page(summary for _, summary in entries)
    return Page((summary for _, summary in entries[:limit]), str(entries[limit - 1][0]))


# The format of the index of a folder (FileSystemArtifactStore, FileSystemConversationStore): an index of another
# format is a cache of another version, rebuilt from the files (2: the summaries carry `outline`, `outputs` and `metadata`)
INDEX_FORMAT = 3


def _read_index(path: Path, key: str) -> dict | None:
    try:
        index = json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None
    if not isinstance(index, dict) or index.get("format") != INDEX_FORMAT or not isinstance(index.get(key), dict):
        return None
    return index


def _json_object(value: Any, name: str) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise TypeError(f"{name} is a JSON object (a dict)")
    json.dumps(value)  # raises TypeError for what JSON cannot hold
    return dict(value)


# ==================================================================================================== Artifacts

@dataclass(frozen=True)
class Artifact:
    """A dashboard: its HTML, its title, and once saved by an `ArtifactStore`, its `id` and its `version` (from 1),
    who wrote that version (`author`), whose artifact it is (`owner`: the author of its first version, kept by every
    version), when (`created_at`) and the `metadata` of the application.

        artifact = Artifact(html=html, title="Sales")      # no storage needed
        artifact.validate(engine)                          # {"ok", "errors", "warnings"}
        artifact.outputs                                   # the outputs it declares (email, teams, xlsx...)
        artifact.render(engine, rights=rights)             # those outputs, rendered (a RenderResult)

    A version of an artifact never changes once saved: `ArtifactStore.save` of an artifact with an `id` makes the next
    version. `metadata` is read-only too: a copy of the dict given, behind a read-only mapping
    (`artifact.metadata["status"] = ...` raises `TypeError`). Change it with `ArtifactStore.update_metadata`, or make
    another artifact: `dataclasses.replace(artifact, metadata={**artifact.metadata, "status": "draft"})`.
    Extension points: none (a frozen dataclass); `validate`, `outputs`, `plan` and `render` are its methods."""

    html: str
    title: str = ""
    id: str | None = None
    version: int | None = None
    author: str | None = None
    created_at: str = ""
    metadata: Mapping[str, Any] = field(default_factory=dict)
    owner: str | None = None

    def __post_init__(self) -> None:
        metadata = {} if self.metadata is None else self.metadata
        if not isinstance(metadata, Mapping):
            raise TypeError("metadata is a JSON object (a dict)")
        # A copy: neither the dict given nor what it holds can change the artifact afterwards
        object.__setattr__(self, "metadata", MappingProxyType(copy.deepcopy(dict(metadata))))

    def __reduce__(self):  # a read-only mapping cannot be pickled: an artifact is pickled (and deep-copied) as its fields
        return (type(self), (self.html, self.title, self.id, self.version, self.author, self.created_at, dict(self.metadata), self.owner))

    def validate(self, engine: Engine | None = None, **options: Any) -> dict:
        """The problems of the dashboard: `{"ok", "errors", "warnings"}`, lists of `{"code", "line", "tag",
        "attribute", "message"}`. With `engine` (an `Engine`), against what it accepts: the names of its dictionary,
        its comparisons and params, and each query of the page as the engine would check it. Without, the rules of
        the tags only, or against what the options give.

        - `setup`: "page", "backend" or "sandbox". With "sandbox", what a sandboxed frame refuses is reported.
        - `checks`: "engine" (the default) also checks the queries the dashboard sends as the server would;
          "browser" says exactly what `validateDashboard` of the JavaScript library says.
        - `frozen_only`: every component reads a result of query_data (`table="q_..."`), and no filter of the page:
          a visual of the conversation (`show_dashboard`).
        - `figures`: warns of a figure typed in the text of a <bi-markdown> (`markdown-figure`), for a page a model wrote.
        - Without an engine: `dictionary` (`{"measures", "dimensions", "attributes", "synonyms"}`), `measures` (a file
          of measures: a `Measures`, its JSON or its path), `capabilities`, `tables` (`{table: [columns]}`),
          `date_columns`, `max_limit`, `views` (a `ViewRegistry`).

        Wrong options raise `TypeError` or `ValueError`, with the message of the JavaScript validator."""
        from .validate import _validate_dashboard

        if engine is not None:
            options = {**engine.validation_options(), **options}
        return _validate_dashboard(self.html, **options)

    @property
    def outputs(self) -> list[dict]:
        """The outputs the dashboard declares, in its order: `[{"name", "kind", "id", "tag", "attrs"}]`, `kind` among
        email, teams, slack, google_chat, xlsx and png, `name` its id or else its kind. Read from the HTML: no render."""
        from .outputs._select import read_outputs
        from .outputs._tree import parse_tree

        return [{key: output[key] for key in ("name", "kind", "id", "tag")} | {"attrs": dict(output["attrs"])}
                for output in read_outputs(parse_tree(self.html))]

    def plan(self, *, outputs: str | Iterable[str] | None = None, today: datetime.date | str | None = None,
             timezone: str | None = None, components: Iterable[str | os.PathLike] = ()) -> Plan:
        """The plan of its outputs (a `bi_components.outputs.Plan`): the queries they need, once each, with the filters
        frozen at their defaults. `outputs`: this output, or these (an id, or a kind); all by default. `today` (today
        in `timezone` by default) is the day the periods are computed from. Then `plan.answers(engine, rights=...)` and
        `plan.render(answers)`: `render` does the three. `components`: the modules of the components the dashboard
        defines outside the library (`BIComponents.define`, as `bi-components render --components` loads them), for
        their queries and drawings."""
        from .outputs._api import _plan

        return _plan(self.html, outputs, today=today, timezone=timezone, components=components)

    def render(self, engine: Engine, *, rights: Rights, outputs: str | Iterable[str] | None = None,
               today: datetime.date | str | None = None, timezone: str | None = None, link: str | None = None,
               link_hosts: Iterable[str] | None = None, allow_errors: bool = False, lang: str | None = None,
               now: datetime.datetime | str | None = None, frozen_by: str | None = None,
               computed_at: datetime.datetime | str | None = None, components: Iterable[str | os.PathLike] = (),
               note: str | dict | None = None) -> RenderResult:
        """Its outputs, rendered statically (an email with its images and attachments, the cards of Teams, Slack and
        Google Chat, Excel, PNG), their queries answered by `engine` (an `Engine`) with `rights`, handed to
        `engine.query` as they are (required): those of whoever the outputs are for, the owner of a scheduled send,
        each recipient, or the author of a shared artifact; for the engines of this package `{dimension: allowed
        values}`, `rights=None` reading every row. The filters frozen at their defaults. Returns a
        `bi_components.outputs.RenderResult`. Rendering never touches the network; `RenderResult.send`
        (`bi_components.channels`) is the optional brick that sends.

        - `outputs`: this output, or these (an id, or a kind: email, teams, slack, google_chat, xlsx, png).
        - `today`, `timezone`, `components`: as `plan`; `frozen_by`, `computed_at`: as `Plan.answers`; `link`, `link_hosts`,
          `allow_errors`, `lang`, `now`, `note`: as `Plan.render`.

        A query that fails is "Not available" in the outputs, with a message that says nothing of the failure; the
        exception itself is in `RenderResult.query_errors` (and the log). The steps one by one: `plan`,
        `Plan.answers` (and `Plan.next`, while the plan is not `complete`), `Plan.render`."""
        from .outputs._api import RenderError, _answers_with_errors

        plan = self.plan(outputs=outputs, today=today, timezone=timezone, components=components)
        failures: dict[str, Exception] = {}
        with _serving("render", artifact=self.id, version=self.version):
            while True:
                answers, failed = _answers_with_errors(plan, engine, rights=rights, frozen_by=frozen_by, computed_at=computed_at)
                failures.update(failed)
                if plan.complete:
                    break
                try:
                    plan = plan.next(answers)
                except RenderError as error:
                    # A query the dashboard script asked, refused by the engine: the message says "Query failed", its cause why
                    raise error from next(iter(failures.values()), None)
        result = plan.render(answers, outputs=outputs, timezone=timezone, link=link, link_hosts=link_hosts,
                             allow_errors=allow_errors, lang=lang, now=now, note=note)
        return replace(result, query_errors=failures)

    def to_dict(self) -> dict:
        """The artifact as JSON: `{"id", "version", "title", "html", "author", "owner", "created_at", "metadata"}`."""
        return {"id": self.id, "version": self.version, "title": self.title, "html": self.html, "author": self.author,
                "owner": self.owner, "created_at": self.created_at, "metadata": copy.deepcopy(dict(self.metadata))}

    @classmethod
    def from_dict(cls, data: dict) -> Artifact:
        """An artifact saved by a store (with its `id` and `version`), from `to_dict`."""
        return cls(id=_check_id(data["id"]), version=int(data["version"]), title=str(data.get("title") or ""),
                   html=str(data.get("html") or ""), author=data.get("author"), owner=data.get("owner"),
                   created_at=str(data.get("created_at") or ""), metadata=dict(data.get("metadata") or {}))


@dataclass(frozen=True)
class Share:
    """A share: with whom (`principal`: an email, a group, a text of the host), at which `level` (the id of a `Level`
    of the policy), and what the directory of the host said of them (`label`, `kind`: "user" or "group").
    Extension points: none (a value)."""

    principal: str
    level: str
    label: str = ""
    kind: str = ""

    def to_dict(self) -> dict:
        return {"principal": self.principal, "level": self.level, "label": self.label, "kind": self.kind}


@dataclass(frozen=True)
class Sharing:
    """Whose an artifact or a skill is, and with whom it is shared. Extension points: none (a value)."""

    owner: str | None = None
    shares: tuple[Share, ...] = ()

    def without(self, principal: str) -> tuple[Share, ...]:
        return tuple(share for share in self.shares if share.principal != principal)

    def to_dict(self) -> dict:
        """As a store keeps it: `{"contract", "owner", "shares": [{"principal", "level", "label", "kind"}]}`."""
        return {"contract": CONTRACT, "owner": self.owner, "shares": [share.to_dict() for share in self.shares]}

    @classmethod
    def from_dict(cls, data: dict) -> Sharing:
        """From `to_dict`. Raises `Invalid` for another contract."""
        if not isinstance(data, dict) or not _is_contract(data.get("contract")):
            found = data.get("contract") if isinstance(data, dict) else None
            raise Invalid(f"A sharing kept with contract {_show_contract(found)[:50]}: this version of BI Components reads contract {CONTRACT}")
        return cls(data.get("owner"), _shares(data.get("shares")))


def _shares(values: Any) -> tuple[Share, ...]:
    return tuple(Share(str(one["principal"]), str(one["level"]), str(one.get("label") or ""), str(one.get("kind") or "")) for one in values or [])


class _Shared(ABC):
    """What the stores of artifacts and of skills keep of the sharing of an object: two primitives, optional."""

    def __init_subclass__(cls, **options: Any) -> None:
        super().__init_subclass__(**options)
        if "actions" in cls.__dict__:
            raise TypeError(f"{cls.__name__}.actions is not read any more: what a person may do is decided by "
                            "Policy.actions(person, obj) (Caller(policy=...)), and writable(id) says what a store may not write")

    def read_sharing(self, object_id: str) -> Sharing | None:
        """The owner and the shares written by `write_sharing`, or None: never shared nor transferred."""
        return None

    def write_sharing(self, object_id: str, sharing: Sharing) -> None:
        """Keeps the owner and the shares of an object (`Sharing.to_dict` is its JSON). A store without it shares nothing."""
        raise NotImplementedError

    @property
    def shareable(self) -> bool:
        """Whether this store keeps shares: it writes `write_sharing`."""
        return type(self).write_sharing is not _Shared.write_sharing

    def writable(self, object_id: str) -> bool:
        """Whether this store can change that object: False, and a person only views it, whatever the policy says."""
        return True

    @abstractmethod
    def summary(self, object_id: str) -> Any:
        """The summary of an object, with its owner and its shares, or None."""

    def sharing(self, object_id: str) -> Sharing:
        """The owner and the shares of an object. Raises `NotFound` when there is none."""
        summary = self.summary(object_id)
        if summary is None:
            raise NotFound(f"Nothing is kept under {object_id}")
        return Sharing(summary.owner, tuple(summary.shares))

    def change_sharing(self, object_id: str, change: Callable[[Sharing], Sharing]) -> Sharing:
        """Writes what `change` makes of the sharing of an object, and returns it."""
        changed = change(self.sharing(object_id))
        self.write_sharing(object_id, changed)
        return changed


@dataclass(frozen=True)
class ArtifactSummary:
    """What `ArtifactStore.list()` gives of an artifact, without its HTML: its `id`, the `title`, `version`, `author`
    and `metadata` of its latest version, its `owner`, `created_at` (its first version) and `updated_at` (its
    latest), its `shares`, and `actions`: what the person who reads the list may do with it, as their `Policy` gives
    them (set by `ArtifactAccess`, empty from a store). `metadata["label"]`, when the host writes one ("Certified"), is shown as it is.
    The card of a page of artifacts: `outline`, the rows of the components of its latest version, each the kinds of
    their glyphs (`[["kpi", "kpi"], ["line", "bar"]]`, at most 4 rows of 4), and `outputs`, the kinds of the outputs it
    declares (email, teams, slack, google_chat, xlsx, png), both read from its HTML once, when the version is saved.
    Extension points: none (a value)."""

    id: str
    title: str
    version: int
    author: str | None = None
    created_at: str = ""
    updated_at: str = ""
    metadata: dict = field(default_factory=dict)
    owner: str | None = None
    actions: tuple = ()
    outline: list = field(default_factory=list)
    outputs: list = field(default_factory=list)
    shares: tuple[Share, ...] = ()

    def to_dict(self) -> dict:
        return {"id": self.id, "title": self.title, "version": self.version, "shares": [share.to_dict() for share in self.shares], "author": self.author, "owner": self.owner,
                "created_at": self.created_at, "updated_at": self.updated_at, "metadata": self.metadata,
                "actions": list(self.actions), "outline": self.outline, "outputs": self.outputs}

    @classmethod
    def from_dict(cls, data: dict) -> ArtifactSummary:
        return cls(id=_check_id(data["id"]), title=str(data.get("title") or ""), version=int(data["version"]),
                   author=data.get("author"), owner=data.get("owner"), created_at=str(data.get("created_at") or ""),
                   updated_at=str(data.get("updated_at") or ""), metadata=dict(data.get("metadata") or {}),
                   actions=tuple(data.get("actions") or ()), outline=list(data.get("outline") or []), outputs=list(data.get("outputs") or []),
                   shares=_shares(data.get("shares")))


def _with_library_version(metadata: dict) -> dict:
    """The metadata of a new version, with the version of the library it was written for (the one this package
    carries), unless it has one: a later version of the library can tell what an artifact expects."""
    if "library_version" in metadata:
        return metadata
    from ._mcp_app import _library_version  # imported late: _mcp_app imports much of the package

    return {**metadata, "library_version": _library_version()}


SHARING = "sharing.json"
_SHARING_LOCK = threading.RLock()


def _read_sharing(path: Path) -> Sharing | None:
    try:
        return Sharing.from_dict(json.loads(path.read_text(encoding="utf-8")))
    except (FileNotFoundError, NotADirectoryError):
        return None


def _is_version(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 1


class ArtifactStore(_Shared):
    """The artifacts of an application and their versions. The methods of the store (`save`, `get`, `versions`,
    `list`, `update_metadata`, `delete`) are written once, here: they check the ids, number the versions, page the
    summaries. Subclass it for another storage with six primitives on stored records, never called with an unchecked
    id, and never called by an application (they skip the checks of the methods of the store).

    Extension points, the primitives a subclass writes: `read_version`, `version_numbers`, `write_version`,
    `summaries`, `set_summary`, `remove`; to share them, `read_sharing` and `write_sharing`; `limit` (the most artifacts
    kept); `writable(id)`; `history(id)`, to read it from an index; and `new_id` and `now`, the id of a new artifact and the time of a save, to
    override for fixed ids and times (tests, recordings).

    A store keeps, it decides nothing: one store may serve everyone, what each person sees and does being decided by
    `Caller.policy` (`ArtifactAccess`). `summaries` may give fewer of them (a query on a database, for one person)."""

    limit: int | None = None

    def new_id(self) -> str:
        """The id of a new artifact: 16 random hexadecimal digits. `save` takes another while the store has it."""
        return _new_id()

    def now(self) -> str:
        """The time of a save (`created_at`), in UTC to the second: `2026-12-13T09:30:00Z`."""
        return _now()

    # --- the primitives: what a subclass writes ---

    @abstractmethod
    def read_version(self, artifact_id: str, version: int) -> Artifact | None:
        """The version `version` of the artifact, or None."""

    @abstractmethod
    def version_numbers(self, artifact_id: str) -> list[int]:
        """The numbers of its versions, the first first; empty when there is no such artifact."""

    @abstractmethod
    def write_version(self, artifact: Artifact, *, replace: bool = False) -> bool:
        """Writes a version (its `id` and `version` set). Only if that number is free unless `replace`: False when
        another writer took it (`save` tries the next)."""

    @abstractmethod
    def summaries(self) -> list[tuple[int, ArtifactSummary]]:
        """`(order, summary)` of each artifact, in any order: a greater order is more recent (`list` sorts and pages
        them; the order of the last one of a page is its `next_cursor`)."""

    @abstractmethod
    def set_summary(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        """Keeps the summary of an artifact for `list` (None: it has no version left), the most recent unless
        `keep_order` (a change of metadata)."""

    @abstractmethod
    def remove(self, artifact_id: str) -> bool:
        """Deletes the artifact and its versions (not its summary: `delete` drops it). False when there was none."""

    # --- the methods of the store ---

    def save(self, artifact: Artifact, *, expected_version: int | None = None) -> Artifact:
        """Saves `artifact`: a new artifact under a new id when its `id` is None, else a new version of `artifact.id`
        (its first when the store has none). Its `html`, `title`, `author` and `metadata` are kept; its `version` and
        `created_at` are the store's; its `owner` is that of the artifact (that of its first version: the `owner`
        given, else the `author`). Returns what was saved. Its metadata records the version of the library it was
        written for, `library_version` (the version this package carries), unless it has one. `expected_version`: the
        version it was written from; when another was saved since, `Conflict`, and nothing is written."""
        if not isinstance(artifact, Artifact):
            raise TypeError("save takes an Artifact: Artifact(html=..., title=...), with id=... for a new version")
        if not isinstance(artifact.html, str) or not isinstance(artifact.title, str):
            raise TypeError("html and title are texts")
        metadata = _with_library_version(_json_object(dict(artifact.metadata), "metadata"))
        new = artifact.id is None
        artifact_id = _check_id(self.new_id()) if new else _check_id(artifact.id)
        while new and self.version_numbers(artifact_id):
            artifact_id = _check_id(self.new_id())
        numbers = self.version_numbers(artifact_id)
        number = (numbers[-1] if numbers else 0) + 1
        if expected_version is not None and expected_version != number - 1:
            raise self._conflict(artifact_id, expected_version)
        first = self.read_version(artifact_id, numbers[0]) if numbers else None
        owner = first.owner if first is not None else artifact.owner if artifact.owner is not None else artifact.author
        while True:
            saved = replace(artifact, id=artifact_id, version=number, created_at=self.now(), metadata=metadata, owner=owner)
            if self.write_version(saved):
                break
            if expected_version is not None:   # another writer took that number in the meantime
                raise self._conflict(artifact_id, expected_version)
            number += 1
        self.set_summary(artifact_id, self.summary(artifact_id))
        if new and self.limit is not None:
            for old in self.list()[self.limit:]:
                self.delete(old.id)
        return self._owned(saved)

    def _conflict(self, artifact_id: str, expected: int) -> Conflict:
        latest = self.get(artifact_id)
        if latest is None:
            raise NotFound(f"No artifact is kept under {artifact_id}")
        return Conflict(f"Version {latest.version} was saved by {latest.author or 'someone'} at {latest.created_at}, after version {expected}",
                        version=latest.version, author=latest.author, created_at=latest.created_at)

    def _owned(self, artifact: Artifact | None) -> Artifact | None:
        """The artifact with its owner of now: a transfer changes no version."""
        sharing = self.read_sharing(artifact.id) if artifact is not None else None
        return replace(artifact, owner=sharing.owner) if sharing is not None else artifact

    def get(self, artifact_id: str, version: int | None = None) -> Artifact | None:
        """The latest version, or `version`; None when there is none."""
        _check_id(artifact_id)
        if version is None:
            numbers = self.version_numbers(artifact_id)
            if not numbers:
                return None
            version = numbers[-1]
        return self._owned(self.read_version(artifact_id, version)) if _is_version(version) else None

    def versions(self, artifact_id: str) -> list[Artifact]:
        """Every version, the first first; empty when the store has no such artifact."""
        _check_id(artifact_id)
        return [saved for saved in (self.read_version(artifact_id, number) for number in self.version_numbers(artifact_id)) if saved]

    def history(self, artifact_id: str) -> list[dict]:
        """Who saved each version and when, the first first: `[{"version", "author", "created_at"}]`. Reads every
        version by default: override it to read an index."""
        return [{"version": saved.version, "author": saved.author, "created_at": saved.created_at} for saved in self.versions(artifact_id)]

    def list(self, *, limit: int | None = None, cursor: str | None = None, owner: str | None = None,
             seen: Callable[[Iterable[ArtifactSummary]], Iterable[ArtifactSummary]] | None = None) -> Page:
        """A summary of each artifact (`ArtifactSummary`: no HTML), the most recently saved first:
        `limit` of them at most, after `cursor` (the `next_cursor` of the page before), only those of `owner` when it
        is given, and only what `seen(summaries)` keeps (`ArtifactAccess.list`). `get()` reads the HTML."""
        _checked_page(limit, cursor)
        entries = sorted(self.summaries(), key=lambda entry: entry[0], reverse=True)
        if owner is not None:
            entries = [entry for entry in entries if entry[1].owner == owner]
        if seen is not None:
            kept = {summary.id: summary for summary in seen(summary for _, summary in entries)}
            entries = [(order, kept[summary.id]) for order, summary in entries if summary.id in kept]
        return _paged(entries, limit, cursor)

    def update_metadata(self, artifact_id: str, version: int, changes: dict) -> Artifact:
        """Merges `changes` into the metadata of a version (a key set to None is removed). Its HTML does not change.
        Raises `NotFound` when there is no such version."""
        changes = _json_object(changes, "changes")
        current = self.get(artifact_id, version)
        if current is None:
            raise NotFound(f"{artifact_id} has no version {version}")
        metadata = {key: value for key, value in {**current.metadata, **changes}.items() if value is not None}
        updated = replace(current, metadata=metadata)
        self.write_version(updated, replace=True)
        self.set_summary(artifact_id, self.summary(artifact_id), keep_order=True)
        return updated

    def delete(self, artifact_id: str) -> bool:
        """Deletes the artifact and its versions. False when there was none."""
        found = self.remove(_check_id(artifact_id))
        self.set_summary(artifact_id, None)
        return found

    def change_sharing(self, artifact_id: str, change: Callable[[Sharing], Sharing]) -> Sharing:
        changed = super().change_sharing(artifact_id, change)
        self.set_summary(artifact_id, self.summary(artifact_id), keep_order=True)
        return changed

    def summary(self, artifact_id: str) -> ArtifactSummary | None:
        """The summary of an artifact, read from its first version, its latest and its sharing; None when there is none."""
        numbers = self.version_numbers(_check_id(artifact_id))
        latest = self.read_version(artifact_id, numbers[-1]) if numbers else None
        if latest is None:
            return None
        first = self.read_version(artifact_id, numbers[0]) if numbers[0] != latest.version else latest
        sharing = self.read_sharing(artifact_id) or Sharing((first or latest).owner)
        return ArtifactSummary(latest.id, latest.title, latest.version, latest.author,
                               (first or latest).created_at, latest.created_at, dict(latest.metadata), owner=sharing.owner, shares=sharing.shares,
                               outline=outline(latest.html), outputs=output_kinds(latest.html))


class MemoryArtifactStore(ArtifactStore):
    """Artifacts in memory, for tests and demos: lost at a restart, not shared between processes. `limit`: the most
    artifacts kept.
    Extension points: those of `ArtifactStore`."""

    def __init__(self, *, limit: int | None = None):
        self.limit = limit
        self._versions: dict[str, dict[int, Artifact]] = {}
        self._sharing: dict[str, Sharing] = {}
        self._summaries: dict[str, tuple[int, ArtifactSummary]] = {}
        self._order = 0
        self._lock = threading.Lock()

    def read_version(self, artifact_id: str, version: int) -> Artifact | None:
        return self._versions.get(artifact_id, {}).get(version)

    def version_numbers(self, artifact_id: str) -> list[int]:
        return sorted(self._versions.get(artifact_id, {}))

    def write_version(self, artifact: Artifact, *, replace: bool = False) -> bool:
        with self._lock:
            versions = self._versions.setdefault(artifact.id, {})
            if not replace and artifact.version in versions:
                return False
            versions[artifact.version] = artifact
            return True

    def summaries(self) -> list[tuple[int, ArtifactSummary]]:
        return list(self._summaries.values())

    def set_summary(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        with self._lock:
            if summary is None:
                self._summaries.pop(artifact_id, None)
            elif keep_order and artifact_id in self._summaries:
                self._summaries[artifact_id] = (self._summaries[artifact_id][0], summary)
            else:
                self._order += 1
                self._summaries[artifact_id] = (self._order, summary)

    def read_sharing(self, artifact_id: str) -> Sharing | None:
        return self._sharing.get(artifact_id)

    def write_sharing(self, artifact_id: str, sharing: Sharing) -> None:
        with self._lock:
            self._sharing[artifact_id] = sharing

    def remove(self, artifact_id: str) -> bool:
        with self._lock:
            self._sharing.pop(artifact_id, None)
            return self._versions.pop(artifact_id, None) is not None


class FileSystemArtifactStore(ArtifactStore):
    """Artifacts in a folder: one folder per artifact, one JSON file per version.

        <root>/<artifact id>/1.json    {"id", "version", "title", "html", "author", "owner", "created_at", "metadata"}
        <root>/<artifact id>/2.json
        <root>/<artifact id>/sharing.json   {"contract", "owner", "shares"}: once shared or transferred
        <root>/.index.json             the summary of each artifact, for list(): rebuilt from the files when missing

    A version is written to a temporary file, then linked to its name only if no other writer took that number (the
    next one is tried): two processes that save at once get two versions, and a reader never sees half a file. The
    index is replaced at once, after each save, update and deletion. Between two processes, the last writer of the
    index wins: `rebuild_index()` reads the files again (as for files copied into the folder by hand).
    `limit`: the most artifacts kept; saving a new one beyond it deletes those saved least recently.
    Extension points: those of `ArtifactStore`; subclass it to keep the folder and change a primitive."""

    def __init__(self, root: str | os.PathLike, *, limit: int | None = None):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.limit = limit
        self._lock = _folder_lock(self.root)

    def _folder(self, artifact_id: str) -> Path:
        return self.root / _check_id(artifact_id)

    def read_version(self, artifact_id: str, version: int) -> Artifact | None:
        try:
            return Artifact.from_dict(json.loads((self._folder(artifact_id) / f"{version}.json").read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def version_numbers(self, artifact_id: str) -> list[int]:
        folder = self._folder(artifact_id)
        if not folder.is_dir():
            return []
        return sorted(int(path.stem) for path in folder.glob("*.json") if path.stem.isdigit())

    def write_version(self, artifact: Artifact, *, replace: bool = False) -> bool:
        folder = self._folder(artifact.id)
        path = folder / f"{artifact.version}.json"
        if replace:
            with self._lock:  # in this process; between processes, the last writer wins
                _write(path, artifact.to_dict())
            return True
        folder.mkdir(exist_ok=True)
        return _write_new(path, artifact.to_dict())

    def summaries(self) -> list[tuple[int, ArtifactSummary]]:
        with self._lock:
            entries = self._load_index()["artifacts"]
        return [(entry["seq"], ArtifactSummary.from_dict({**entry, "id": artifact_id})) for artifact_id, entry in entries.items()]

    def set_summary(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        with self._lock:
            index = self._load_index()
            entries = index["artifacts"]
            # Read again under the lock: another thread may have saved a version since
            summary = self.summary(artifact_id) if summary is not None else None
            if summary is None:
                entries.pop(artifact_id, None)
            elif keep_order and artifact_id in entries:
                entries[artifact_id] = {**summary.to_dict(), "seq": entries[artifact_id]["seq"]}
            else:
                index["seq"] += 1
                entries[artifact_id] = {**summary.to_dict(), "seq": index["seq"]}
            _write(self.root / INDEX, index)

    def read_sharing(self, artifact_id: str) -> Sharing | None:
        return _read_sharing(self._folder(artifact_id) / SHARING)

    def write_sharing(self, artifact_id: str, sharing: Sharing) -> None:
        _write(self._folder(artifact_id) / SHARING, sharing.to_dict())

    def change_sharing(self, artifact_id: str, change: Callable[[Sharing], Sharing]) -> Sharing:
        with _SHARING_LOCK:   # two shares at once in this process: both are kept
            return super().change_sharing(artifact_id, change)

    def remove(self, artifact_id: str) -> bool:
        folder = self._folder(artifact_id)
        if not folder.is_dir():
            return False
        shutil.rmtree(folder, ignore_errors=True)
        return True

    def _load_index(self) -> dict:
        """The index (under the lock), rebuilt from the files when it is missing or unreadable."""
        index = _read_index(self.root / INDEX, "artifacts")
        return index if index is not None else self._rebuilt()

    def _rebuilt(self) -> dict:
        """The index from the files, the artifacts in the order of their latest version (`updated_at`, then id)."""
        found = []
        for folder in self.root.iterdir():
            if folder.is_dir() and ID.fullmatch(folder.name):
                summary = self.summary(folder.name)
                if summary is not None:
                    found.append(summary)
        found.sort(key=lambda summary: (summary.updated_at, summary.id))
        index = {"format": INDEX_FORMAT, "seq": len(found), "artifacts": {summary.id: {**summary.to_dict(), "seq": seq}
                                                                for seq, summary in enumerate(found, start=1)}}
        _write(self.root / INDEX, index)
        return index

    def _readable(self, conversation_id: str) -> Conversation | None:
        """The conversation of a file, for the index; one this version cannot read (another contract) stays out of it,
        with its reason in the log, and is refused when asked for (`get`): one old file never stops the store."""
        try:
            return self.read(conversation_id)
        except Invalid as error:
            log.warning("%s: left out of the index of %s", error, self.root)
            return None

    def rebuild_index(self) -> None:
        """Reads every file again to write the index: after files were copied into the folder, or written by another
        process at the same time. A file of another contract is left out of the index (see `_readable`)."""
        with self._lock:
            self._rebuilt()


# ==================================================================================================== Conversations

@dataclass
class Conversation:
    """A conversation: its messages, JSON objects with a `role` (`user`, `assistant`, `tool`... in the format of your
    model), and the artifacts saved in it, `{"id", "version"}`, in order. `history`: what the model reads to go on
    (the `history` of the last `Turn`), and `model`: the name of the model chosen, or None. `metadata`: a small JSON
    object of the application (the chat kit: the `metadata` of the host, 16 KB at most), saved as it is and given with
    the conversation in the list too (`ConversationSummary.metadata`), what a list shows or restores without opening
    it. Keep it small: every summary of a list carries it.
    Extension points: none (a value)."""

    id: str = field(default_factory=_new_id)
    title: str = ""
    messages: list[dict] = field(default_factory=list)
    artifacts: list[dict] = field(default_factory=list)
    metadata: dict = field(default_factory=dict)
    created_at: str = field(default_factory=_now)
    updated_at: str = ""
    history: list[dict] = field(default_factory=list)
    model: str | None = None

    def __post_init__(self) -> None:
        _check_id(self.id)
        self.updated_at = self.updated_at or self.created_at

    def add_message(self, message: dict) -> dict:
        """Appends a message: a JSON object with a `role`."""
        if not isinstance(message, dict) or not isinstance(message.get("role"), str):
            raise ValueError('A message is a JSON object with a "role"')
        message = _json_object(message, "message")
        self.messages.append(message)
        return message

    def add_artifact(self, artifact: Artifact) -> None:
        """Links a version of an artifact saved in this conversation (once): one an `ArtifactStore` saved."""
        if artifact.id is None or artifact.version is None:
            raise ValueError("Only a saved artifact (with its id and version) is linked to a conversation: save it first")
        link = {"id": artifact.id, "version": artifact.version}
        if link not in self.artifacts:
            self.artifacts.append(link)

    def to_dict(self) -> dict:
        """The conversation as it is saved: with `contract`, read again by `from_dict`."""
        return {"contract": CONTRACT, "id": self.id, "title": self.title, "created_at": self.created_at, "updated_at": self.updated_at,
                "metadata": self.metadata, "history": self.history, "model": self.model, "artifacts": self.artifacts,
                "messages": self.messages}

    @classmethod
    def from_dict(cls, data: dict) -> Conversation:
        """A saved conversation (`to_dict`). Raises `Invalid` for one of another contract, or of none: saved by another
        version of BI Components."""
        if not isinstance(data, dict):
            raise Invalid("A saved conversation is a JSON object")
        if not _is_contract(data.get("contract")):
            raise Invalid(f"The conversation {str(data.get('id'))[:80]!r} is saved with contract {_show_contract(data.get('contract'))[:50]}: this "
                          f"version of BI Components reads contract {CONTRACT}. Save it again with this version (\"contract\": {CONTRACT} "
                          "at the top of the file when nothing else changed), or read it with the version that saved it.")
        if "history" not in data:
            raise Invalid(f"The conversation {str(data.get('id'))[:80]!r} is saved without \"history\": saved before BI Components 1.34, "
                          "whose \"metadata\" held the history of the model and the model chosen. Move \"metadata\".\"history\" and "
                          "\"metadata\".\"model\" to \"history\" and \"model\" at the top of the file (\"history\": [] and \"model\": null "
                          "when it has none), and keep in \"metadata\" only what your application gave it; or delete it.")
        history, model = data["history"], data.get("model")
        if not isinstance(history, list) or not (model is None or isinstance(model, str)):
            raise Invalid(f"The conversation {str(data.get('id'))[:80]!r} has a \"history\" that is not a list, or a \"model\" that is "
                          "neither a name nor null")
        return cls(id=data["id"], title=str(data.get("title") or ""), messages=list(data.get("messages") or []),
                   artifacts=list(data.get("artifacts") or []), metadata=dict(data.get("metadata") or {}), history=list(history),
                   model=model, created_at=str(data.get("created_at") or _now()), updated_at=str(data.get("updated_at") or ""))


@dataclass(frozen=True)
class ConversationSummary:
    """What `ConversationStore.list()` gives of a conversation, without its messages: its `id`, `title`, `created_at`,
    `updated_at`, `message_count`, the artifacts saved in it (`{"id", "version"}`) and its `metadata`.
    Extension points: none (a value)."""

    id: str
    title: str = ""
    created_at: str = ""
    updated_at: str = ""
    message_count: int = 0
    artifacts: list = field(default_factory=list)
    metadata: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {"id": self.id, "title": self.title, "created_at": self.created_at, "updated_at": self.updated_at,
                "message_count": self.message_count, "artifacts": self.artifacts, "metadata": self.metadata}

    @classmethod
    def from_dict(cls, data: dict) -> ConversationSummary:
        return cls(id=_check_id(data["id"]), title=str(data.get("title") or ""), created_at=str(data.get("created_at") or ""),
                   updated_at=str(data.get("updated_at") or ""), message_count=int(data.get("message_count") or 0),
                   artifacts=list(data.get("artifacts") or []), metadata=dict(data.get("metadata") or {}))

    @classmethod
    def of(cls, conversation: Conversation) -> ConversationSummary:
        return cls(conversation.id, conversation.title, conversation.created_at, conversation.updated_at,
                   len(conversation.messages), [dict(link) for link in conversation.artifacts], copy.deepcopy(conversation.metadata))


class ConversationStore(ABC):
    """The conversations of an application. The methods of the store (`save`, `get`, `list`, `delete`) are written
    once, here: they check the ids, set `updated_at`, page the summaries. Subclass it for another storage with four
    primitives on stored records, never called with an unchecked id, and never called by an application.

    Extension points, the primitives a subclass writes: `read`, `write`, `summaries`, `remove`; and `now`, the time
    of a save, to override for fixed times (tests, recordings)."""

    def now(self) -> str:
        """The time of a save (`updated_at`), in UTC to the second: `2026-12-13T09:30:00Z`."""
        return _now()

    # --- the primitives: what a subclass writes ---

    @abstractmethod
    def read(self, conversation_id: str) -> Conversation | None:
        """The conversation, or None."""

    @abstractmethod
    def write(self, conversation: Conversation) -> None:
        """Writes the conversation (it replaces the one of the same id) and its summary
        (`ConversationSummary.of(conversation)`), the most recent for `list`."""

    @abstractmethod
    def summaries(self) -> list[tuple[int, ConversationSummary]]:
        """`(order, summary)` of each conversation, in any order: a greater order is more recent."""

    @abstractmethod
    def remove(self, conversation_id: str) -> bool:
        """Deletes the conversation and its summary. False when there was none."""

    # --- the methods of the store ---

    def save(self, conversation: Conversation) -> Conversation:
        """Saves the conversation as it is (it replaces the one of the same id), and sets its `updated_at`."""
        if not isinstance(conversation, Conversation):
            raise TypeError("save takes a Conversation")
        _check_id(conversation.id)
        conversation.updated_at = self.now()
        self.write(conversation)
        return conversation

    def get(self, conversation_id: str) -> Conversation | None:
        """The conversation, or None."""
        return self.read(_check_id(conversation_id))

    def list(self, *, limit: int | None = None, cursor: str | None = None) -> Page:
        """A summary of each conversation (`ConversationSummary`: no message), the most recently saved first: `limit`
        of them at most, after `cursor` (the `next_cursor` of the page before). `get()` reads the messages."""
        _checked_page(limit, cursor)
        return _paged(sorted(self.summaries(), key=lambda entry: entry[0], reverse=True), limit, cursor)

    def delete(self, conversation_id: str) -> bool:
        """Deletes the conversation (not its artifacts). False when there was none."""
        return self.remove(_check_id(conversation_id))


class MemoryConversationStore(ConversationStore):
    """Conversations in memory, for tests and demos: lost at a restart, not shared between processes. A conversation
    is kept as JSON: changing the object after `save` does not change what is stored.
    Extension points: those of `ConversationStore`."""

    def __init__(self) -> None:
        self._stored: dict[str, tuple[int, dict]] = {}
        self._order = 0
        self._lock = threading.Lock()

    def read(self, conversation_id: str) -> Conversation | None:
        found = self._stored.get(conversation_id)
        return Conversation.from_dict(json.loads(json.dumps(found[1]))) if found else None

    def write(self, conversation: Conversation) -> None:
        with self._lock:
            self._order += 1
            self._stored[conversation.id] = (self._order, json.loads(json.dumps(conversation.to_dict())))

    def summaries(self) -> list[tuple[int, ConversationSummary]]:
        return [(order, ConversationSummary.of(Conversation.from_dict(data))) for order, data in list(self._stored.values())]

    def remove(self, conversation_id: str) -> bool:
        with self._lock:
            return self._stored.pop(conversation_id, None) is not None


class FileSystemConversationStore(ConversationStore):
    """Conversations in a folder, one JSON file each: `<root>/<conversation id>.json`, and `<root>/.index.json`, the
    summary of each, for list() (rebuilt from the files when missing). Written to a temporary file, then renamed: a
    reader never sees half a file; of two writers of one conversation, or of the index, the last wins
    (`rebuild_index()` reads the files again).
    Extension points: those of `ConversationStore`."""

    def __init__(self, root: str | os.PathLike):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = _folder_lock(self.root)

    def _path(self, conversation_id: str) -> Path:
        return self.root / f"{_check_id(conversation_id)}.json"

    def read(self, conversation_id: str) -> Conversation | None:
        try:
            return Conversation.from_dict(json.loads(self._path(conversation_id).read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def write(self, conversation: Conversation) -> None:
        _write(self._path(conversation.id), conversation.to_dict())
        with self._lock:
            index = self._load_index()
            index["seq"] += 1
            index["conversations"][conversation.id] = {**ConversationSummary.of(conversation).to_dict(), "seq": index["seq"]}
            _write(self.root / INDEX, index)

    def summaries(self) -> list[tuple[int, ConversationSummary]]:
        with self._lock:
            entries = self._load_index()["conversations"]
        return [(entry["seq"], ConversationSummary.from_dict({**entry, "id": conversation_id})) for conversation_id, entry in entries.items()]

    def remove(self, conversation_id: str) -> bool:
        path = self._path(conversation_id)
        with self._lock:
            index = self._load_index()
            try:
                path.unlink()
                found = True
            except FileNotFoundError:
                found = False
            if index["conversations"].pop(conversation_id, None) is not None or found:
                _write(self.root / INDEX, index)
        return found

    def _load_index(self) -> dict:
        index = _read_index(self.root / INDEX, "conversations")
        return index if index is not None else self._rebuilt()

    def _rebuilt(self) -> dict:
        found = [self._readable(path.stem) for path in self.root.glob("*.json") if ID.fullmatch(path.stem)]
        ordered = sorted((ConversationSummary.of(c) for c in found if c is not None), key=lambda c: (c.updated_at, c.id))
        index = {"format": INDEX_FORMAT, "seq": len(ordered), "conversations": {summary.id: {**summary.to_dict(), "seq": seq}
                                                                     for seq, summary in enumerate(ordered, start=1)}}
        _write(self.root / INDEX, index)
        return index

    def _readable(self, conversation_id: str) -> Conversation | None:
        """The conversation of a file, for the index; one this version cannot read (another contract) stays out of it,
        with its reason in the log, and is refused when asked for (`get`): one old file never stops the store."""
        try:
            return self.read(conversation_id)
        except Invalid as error:
            log.warning("%s: left out of the index of %s", error, self.root)
            return None

    def rebuild_index(self) -> None:
        """Reads every file again to write the index: after files were copied into the folder, or written by another
        process at the same time. A file of another contract is left out of the index (see `_readable`)."""
        with self._lock:
            self._rebuilt()


# ==================================================================================================== Results

class ResultStore(ABC):
    """The results of `query_data` (`bi_components.mcp`), by name (`q_` and 8 hexadecimal digits): the whole result
    `{columns, rows, meta}`, the key of the rights it was computed with, and its query, to compute it again when the
    result is forgotten. A result is bound to the rights of whoever asked it: `get` gives it only for the same key.
    The key is `engine.rights_key(rights)`, a text (`bi_components.mcp` computes it): a store never receives the
    rights themselves, so it never serializes an identity. Subclass it to share them between the instances of a
    server (Redis, a database): keep the key with the result and compare it as a text (`MemoryResultStore` does).

    Extension points, the methods a subclass writes: `save`, `get`, `spec`."""

    @abstractmethod
    def save(self, name: str, spec: dict, result: dict, *, rights_key: str) -> None:
        """Keeps the result `name`, its query `spec`, and `rights_key`, the key of the rights it was computed with.
        Raises `PermissionError` when `name` is kept for another key: a result is never replaced by another viewer's."""

    @abstractmethod
    def get(self, name: str, *, rights_key: str) -> dict | None:
        """The result, or None when it is not kept (any more), or was computed with rights of another key."""

    @abstractmethod
    def spec(self, name: str) -> dict | None:
        """The query of the result, or None when it is not kept. `bi_components.mcp` computes it again with the
        rights of the caller only when the name is that caller's (it is a signature of the query and the rights)."""


def _checked_key(rights_key: Any) -> str:
    if not isinstance(rights_key, str):
        raise TypeError(f"rights_key is the text engine.rights_key(rights) gives, not {type(rights_key).__name__}")
    return rights_key


class MemoryResultStore(ResultStore):
    """The results in memory, the oldest forgotten first: `size` results, and the queries of ten times more, to
    compute them again. Lost at a restart, and not shared between the instances of a server.
    Extension points: those of `ResultStore`."""

    def __init__(self, size: int = 200):
        self.size = size
        self._results: OrderedDict[str, tuple[str, dict]] = OrderedDict()   # name -> (key of the rights, { columns, rows, meta })
        self._specs: OrderedDict[str, dict] = OrderedDict()                 # name -> the normalized query
        self._lock = threading.Lock()

    @staticmethod
    def _remember(store: OrderedDict, key: str, value: Any, size: int) -> None:
        store[key] = value
        store.move_to_end(key)
        while len(store) > size:
            store.popitem(last=False)

    def save(self, name: str, spec: dict, result: dict, *, rights_key: str) -> None:
        bound = _checked_key(rights_key)
        with self._lock:
            kept = self._results.get(name)
            if kept is not None and kept[0] != bound:
                raise PermissionError(f"{name} is the result of another viewer")
            self._remember(self._specs, name, spec, self.size * 10)
            self._remember(self._results, name, (bound, result), self.size)

    def get(self, name: str, *, rights_key: str) -> dict | None:
        bound = _checked_key(rights_key)
        kept = self._results.get(name)
        return kept[1] if kept is not None and kept[0] == bound else None

    def spec(self, name: str) -> dict | None:
        return self._specs.get(name)

    def forget(self, name: str) -> dict | None:
        """Drops the result (not its query), as a restart would, and gives it (None when it was not kept)."""
        with self._lock:
            kept = self._results.pop(name, None)
        return kept[1] if kept is not None else None


# ==================================================================================================== Files

def _temporary(folder: Path, data: dict) -> Path:
    descriptor, name = tempfile.mkstemp(prefix=".tmp-", suffix=".part", dir=folder)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            json.dump(data, file, ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
    except BaseException:
        os.unlink(name)
        raise
    return Path(name)


def _write(path: Path, data: dict) -> None:
    """Replaces `path` at once."""
    os.replace(_temporary(path.parent, data), path)


def _write_new(path: Path, data: dict) -> bool:
    """Creates `path` at once, only if it does not exist: False when another writer took it."""
    temporary = _temporary(path.parent, data)
    try:
        os.link(temporary, path)
        return True
    except FileExistsError:
        return False
    finally:
        os.unlink(temporary)
