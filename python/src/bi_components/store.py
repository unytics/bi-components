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
objects with a `role`, whatever their format (that of your model), and the artifacts saved in it, by id and version.
`list()` gives summaries (`ArtifactSummary`, `ConversationSummary`), never the HTML or the messages: `get()` reads them.

Another storage (a database, object storage): a subclass of `ArtifactStore` or `ConversationStore` writes the few
methods on stored records their docstrings list (`_read`, `_write`...); the public methods come with the base class.
Ids are checked before they reach those methods: lowercase letters, digits, `-` and `_`.
Synchronous: call them from a thread (`run_in_threadpool`) in an async server.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
from abc import ABC, abstractmethod
from collections import OrderedDict
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

__all__ = [
    "Artifact", "ArtifactSummary", "ArtifactStore", "FileSystemArtifactStore", "MemoryArtifactStore",
    "Conversation", "ConversationSummary", "ConversationStore", "FileSystemConversationStore", "MemoryConversationStore", "Page",
    "ResultStore", "MemoryResultStore",
]

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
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
    """`value` when it is a valid id: 1 to 64 lowercase letters, digits, `-` and `_`, starting with a letter or a digit
    (never `.`, `/` or `\\`: an id is a file name). Raises ValueError otherwise."""
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError(f"An id is 1 to 64 lowercase letters, digits, '-' and '_', got {str(value)[:80]!r}")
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


def _read_index(path: Path, key: str) -> dict | None:
    try:
        index = json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None
    if not isinstance(index, dict) or index.get("format") != 1 or not isinstance(index.get(key), dict):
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
    who wrote it (`author`), when (`created_at`) and the `metadata` of the application.

        artifact = Artifact(html=html, title="Sales")      # no storage needed
        artifact.validate(engine)                          # {"ok", "errors", "warnings"}
        artifact.outputs                                   # the outputs it declares (email, teams, xlsx...)
        artifact.render(engine, rights=rights)             # those outputs, rendered (a RenderResult)

    A version of an artifact never changes once saved: `ArtifactStore.save` of an artifact with an `id` makes the next
    version.
    Extension points: none (a frozen dataclass); `validate`, `outputs`, `plan` and `render` are its methods."""

    html: str
    title: str = ""
    id: str | None = None
    version: int | None = None
    author: str | None = None
    created_at: str = ""
    metadata: dict = field(default_factory=dict)

    def validate(self, engine: Any = None, **options: Any) -> dict:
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
        - Without an engine: `dictionary` (`{"metrics", "dimensions", "attributes", "synonyms"}`), `measures` (a file
          of measures: a `Measures`, its JSON or its path), `capabilities`, `tables` (`{table: [columns]}`),
          `date_columns`, `max_limit`, `views` (a `ViewRegistry`).

        Wrong options raise `TypeError` or `ValueError`, with the message of the JavaScript validator."""
        if engine is not None:
            return engine._validate_dashboard(self.html, **options)
        from .validate import _validate_dashboard

        return _validate_dashboard(self.html, **options)

    @property
    def outputs(self) -> list[dict]:
        """The outputs the dashboard declares, in its order: `[{"name", "kind", "id", "tag", "attrs"}]`, `kind` among
        email, teams, slack, google_chat, xlsx and png, `name` its id or else its kind. Read from the HTML: no render."""
        from .outputs._select import read_outputs
        from .outputs._tree import parse_tree

        return [{key: output[key] for key in ("name", "kind", "id", "tag")} | {"attrs": dict(output["attrs"])}
                for output in read_outputs(parse_tree(self.html))]

    def plan(self, only: Any = None, *, today: Any = None, timezone: str | None = None) -> Any:
        """The plan of its outputs (a `bi_components.outputs.Plan`): the queries they need, once each, with the filters
        frozen at their defaults. `only`: this output, or these (an id, or a kind); all by default. `today` (today
        in `timezone` by default) is the day the periods are computed from. Then `plan.answers(engine, rights=...)` and
        `plan.render(answers)`: `render` does the three."""
        from .outputs._api import _plan

        return _plan(self.html, only, today=today, timezone=timezone)

    def render(self, engine: Any, only: Any = None, *, rights: dict | None, **options: Any) -> Any:
        """Its outputs, rendered statically (an email with its images and attachments, the cards of Teams, Slack and
        Google Chat, Excel, PNG), their queries answered by `engine` (an `Engine`) with `rights` (those of whoever
        the outputs are for: `{dimension: allowed values}`; `rights=None` reads every row, and says so), the filters
        frozen at their defaults. Returns a `bi_components.outputs.RenderResult`. Rendering never touches the
        network; `RenderResult.send` (`bi_components.channels`) is the optional brick that sends.

        - `only`: this output, or these (an id, or a kind: email, teams, slack, google_chat, xlsx, png).
        - `options`: `today`, `timezone`, `frozen_by`, `computed_at`, and those of `Plan.render` (`link`,
          `link_hosts`, `allow_errors`, `lang`, `now`).

        The steps one by one: `plan`, `Plan.answers`, `Plan.render`."""
        today, timezone = options.pop("today", None), options.pop("timezone", None)
        frozen_by, computed_at = options.pop("frozen_by", None), options.pop("computed_at", None)
        plan = self.plan(only, today=today, timezone=timezone)
        answers = plan.answers(engine, rights=rights, frozen_by=frozen_by, computed_at=computed_at)
        return plan.render(answers, only, timezone=timezone, **options)

    def to_dict(self) -> dict:
        """The artifact as JSON: `{"id", "version", "title", "html", "author", "created_at", "metadata"}`."""
        return {"id": self.id, "version": self.version, "title": self.title, "html": self.html, "author": self.author,
                "created_at": self.created_at, "metadata": self.metadata}

    @classmethod
    def from_dict(cls, data: dict) -> Artifact:
        """An artifact saved by a store (with its `id` and `version`), from `to_dict`."""
        return cls(id=_check_id(data["id"]), version=int(data["version"]), title=str(data.get("title") or ""),
                   html=str(data.get("html") or ""), author=data.get("author"), created_at=str(data.get("created_at") or ""),
                   metadata=dict(data.get("metadata") or {}))


@dataclass(frozen=True)
class ArtifactSummary:
    """What `ArtifactStore.list()` gives of an artifact, without its HTML: its `id`, the `title`, `version`, `author`
    and `metadata` of its latest version, `created_at` (its first version) and `updated_at` (its latest).
    Extension points: none (a value)."""

    id: str
    title: str
    version: int
    author: str | None = None
    created_at: str = ""
    updated_at: str = ""
    metadata: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {"id": self.id, "title": self.title, "version": self.version, "author": self.author,
                "created_at": self.created_at, "updated_at": self.updated_at, "metadata": self.metadata}

    @classmethod
    def from_dict(cls, data: dict) -> ArtifactSummary:
        return cls(id=_check_id(data["id"]), title=str(data.get("title") or ""), version=int(data["version"]),
                   author=data.get("author"), created_at=str(data.get("created_at") or ""),
                   updated_at=str(data.get("updated_at") or ""), metadata=dict(data.get("metadata") or {}))


def _with_library_version(metadata: dict) -> dict:
    """The metadata of a new version, with the version of the library it was written for (the one this package
    carries), unless it has one: a later version of the library can tell what an artifact expects."""
    if "library_version" in metadata:
        return metadata
    from ._mcp_app import _library_version  # imported late: _mcp_app imports much of the package

    return {**metadata, "library_version": _library_version()}


def _is_version(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 1


class ArtifactStore(ABC):
    """The artifacts of an application and their versions. Its public methods are written once, here: they check
    the ids, number the versions, page the summaries. Subclass it for another storage with five small methods on
    stored records, never called with an unchecked id.
    Extension points: `_read`, `_numbers`, `_write`, `_entries`, `_index`, `_remove`; `limit` (the most artifacts kept)."""

    limit: int | None = None

    # --- the storage: what a subclass writes ---

    @abstractmethod
    def _read(self, artifact_id: str, version: int) -> Artifact | None:
        """The version `version` of the artifact, or None."""

    @abstractmethod
    def _numbers(self, artifact_id: str) -> list[int]:
        """The numbers of its versions, the first first; empty when there is no such artifact."""

    @abstractmethod
    def _write(self, artifact: Artifact, *, replace: bool = False) -> bool:
        """Writes a version (its `id` and `version` set). Only if that number is free unless `replace`: False when
        another writer took it (`save` tries the next)."""

    @abstractmethod
    def _entries(self) -> list[tuple[int, ArtifactSummary]]:
        """`(order, summary)` of each artifact, in any order: a greater order is more recent (`list` sorts and pages
        them; the order of the last one of a page is its `next_cursor`)."""

    @abstractmethod
    def _index(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        """Keeps the summary of an artifact for `list` (None: it has no version left), the most recent unless
        `keep_order` (a change of metadata)."""

    @abstractmethod
    def _remove(self, artifact_id: str) -> bool:
        """Deletes the artifact and its versions (not its summary: `delete` drops it). False when there was none."""

    # --- the methods of the store ---

    def save(self, artifact: Artifact) -> Artifact:
        """Saves `artifact`: a new artifact under a new id when its `id` is None, else a new version of `artifact.id`
        (its first when the store has none). Its `html`, `title`, `author` and `metadata` are kept; its `version` and
        `created_at` are the store's. Returns what was saved. Its metadata records the version of the library it was
        written for, `library_version` (the version this package carries), unless it has one."""
        if not isinstance(artifact, Artifact):
            raise TypeError("save takes an Artifact: Artifact(html=..., title=...), with id=... for a new version")
        if not isinstance(artifact.html, str) or not isinstance(artifact.title, str):
            raise TypeError("html and title are texts")
        metadata = _with_library_version(_json_object(artifact.metadata, "metadata"))
        new = artifact.id is None
        artifact_id = _new_id() if new else _check_id(artifact.id)
        while new and self._numbers(artifact_id):
            artifact_id = _new_id()
        numbers = self._numbers(artifact_id)
        number = (numbers[-1] if numbers else 0) + 1
        while True:
            saved = replace(artifact, id=artifact_id, version=number, created_at=_now(), metadata=metadata)
            if self._write(saved):
                break
            number += 1
        self._index(artifact_id, self._summary(artifact_id))
        if new and self.limit is not None:
            for old in self.list()[self.limit:]:
                self.delete(old.id)
        return saved

    def get(self, artifact_id: str, version: int | None = None) -> Artifact | None:
        """The latest version, or `version`; None when there is none."""
        _check_id(artifact_id)
        if version is None:
            numbers = self._numbers(artifact_id)
            if not numbers:
                return None
            version = numbers[-1]
        return self._read(artifact_id, version) if _is_version(version) else None

    def versions(self, artifact_id: str) -> list[Artifact]:
        """Every version, the first first; empty when the store has no such artifact."""
        _check_id(artifact_id)
        return [saved for saved in (self._read(artifact_id, number) for number in self._numbers(artifact_id)) if saved]

    def list(self, *, limit: int | None = None, cursor: str | None = None, author: str | None = None) -> Page:
        """A summary of each artifact (`ArtifactSummary`: no HTML), the most recently saved first: `limit` of them at
        most, after `cursor` (the `next_cursor` of the page before), only those whose latest version is by `author`
        when it is given. `get()` reads the HTML."""
        _checked_page(limit, cursor)
        entries = sorted(self._entries(), key=lambda entry: entry[0], reverse=True)
        if author is not None:
            entries = [entry for entry in entries if entry[1].author == author]
        return _paged(entries, limit, cursor)

    def update_metadata(self, artifact_id: str, version: int, changes: dict) -> Artifact:
        """Merges `changes` into the metadata of a version (a key set to None is removed). Its HTML does not change.
        Raises KeyError when there is no such version."""
        changes = _json_object(changes, "changes")
        current = self.get(artifact_id, version)
        if current is None:
            raise KeyError(f"{artifact_id} has no version {version}")
        metadata = {key: value for key, value in {**current.metadata, **changes}.items() if value is not None}
        updated = replace(current, metadata=metadata)
        self._write(updated, replace=True)
        self._index(artifact_id, self._summary(artifact_id), keep_order=True)
        return updated

    def delete(self, artifact_id: str) -> bool:
        """Deletes the artifact and its versions. False when there was none."""
        found = self._remove(_check_id(artifact_id))
        self._index(artifact_id, None)
        return found

    def _summary(self, artifact_id: str) -> ArtifactSummary | None:
        """The summary of an artifact, read from its first version and its latest."""
        numbers = self._numbers(artifact_id)
        latest = self._read(artifact_id, numbers[-1]) if numbers else None
        if latest is None:
            return None
        first = self._read(artifact_id, numbers[0]) if numbers[0] != latest.version else latest
        return ArtifactSummary(latest.id, latest.title, latest.version, latest.author,
                               (first or latest).created_at, latest.created_at, latest.metadata)


class MemoryArtifactStore(ArtifactStore):
    """Artifacts in memory, for tests and demos: lost at a restart, not shared between processes. `limit`: the most
    artifacts kept.
    Extension points: those of `ArtifactStore`."""

    def __init__(self, *, limit: int | None = None):
        self.limit = limit
        self._versions: dict[str, dict[int, Artifact]] = {}
        self._summaries: dict[str, tuple[int, ArtifactSummary]] = {}
        self._order = 0
        self._lock = threading.Lock()

    def _read(self, artifact_id: str, version: int) -> Artifact | None:
        return self._versions.get(artifact_id, {}).get(version)

    def _numbers(self, artifact_id: str) -> list[int]:
        return sorted(self._versions.get(artifact_id, {}))

    def _write(self, artifact: Artifact, *, replace: bool = False) -> bool:
        with self._lock:
            versions = self._versions.setdefault(artifact.id, {})
            if not replace and artifact.version in versions:
                return False
            versions[artifact.version] = artifact
            return True

    def _entries(self) -> list[tuple[int, ArtifactSummary]]:
        return list(self._summaries.values())

    def _index(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        with self._lock:
            if summary is None:
                self._summaries.pop(artifact_id, None)
            elif keep_order and artifact_id in self._summaries:
                self._summaries[artifact_id] = (self._summaries[artifact_id][0], summary)
            else:
                self._order += 1
                self._summaries[artifact_id] = (self._order, summary)

    def _remove(self, artifact_id: str) -> bool:
        with self._lock:
            return self._versions.pop(artifact_id, None) is not None


class FileSystemArtifactStore(ArtifactStore):
    """Artifacts in a folder: one folder per artifact, one JSON file per version.

        <root>/<artifact id>/1.json    {"id", "version", "title", "html", "author", "created_at", "metadata"}
        <root>/<artifact id>/2.json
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

    def _read(self, artifact_id: str, version: int) -> Artifact | None:
        try:
            return Artifact.from_dict(json.loads((self._folder(artifact_id) / f"{version}.json").read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def _numbers(self, artifact_id: str) -> list[int]:
        folder = self._folder(artifact_id)
        if not folder.is_dir():
            return []
        return sorted(int(path.stem) for path in folder.glob("*.json") if path.stem.isdigit())

    def _write(self, artifact: Artifact, *, replace: bool = False) -> bool:
        folder = self._folder(artifact.id)
        path = folder / f"{artifact.version}.json"
        if replace:
            with self._lock:  # in this process; between processes, the last writer wins
                _write(path, artifact.to_dict())
            return True
        folder.mkdir(exist_ok=True)
        return _write_new(path, artifact.to_dict())

    def _entries(self) -> list[tuple[int, ArtifactSummary]]:
        with self._lock:
            entries = self._load_index()["artifacts"]
        return [(entry["seq"], ArtifactSummary.from_dict({**entry, "id": artifact_id})) for artifact_id, entry in entries.items()]

    def _index(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        with self._lock:
            index = self._load_index()
            entries = index["artifacts"]
            # Read again under the lock: another thread may have saved a version since
            summary = self._summary(artifact_id) if summary is not None else None
            if summary is None:
                entries.pop(artifact_id, None)
            elif keep_order and artifact_id in entries:
                entries[artifact_id] = {**summary.to_dict(), "seq": entries[artifact_id]["seq"]}
            else:
                index["seq"] += 1
                entries[artifact_id] = {**summary.to_dict(), "seq": index["seq"]}
            _write(self.root / INDEX, index)

    def _remove(self, artifact_id: str) -> bool:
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
                summary = self._summary(folder.name)
                if summary is not None:
                    found.append(summary)
        found.sort(key=lambda summary: (summary.updated_at, summary.id))
        index = {"format": 1, "seq": len(found), "artifacts": {summary.id: {**summary.to_dict(), "seq": seq}
                                                                for seq, summary in enumerate(found, start=1)}}
        _write(self.root / INDEX, index)
        return index

    def rebuild_index(self) -> None:
        """Reads every file again to write the index: after files were copied into the folder, or written by another
        process at the same time."""
        with self._lock:
            self._rebuilt()


# ==================================================================================================== Conversations

@dataclass
class Conversation:
    """A conversation: its messages, JSON objects with a `role` (`user`, `assistant`, `tool`... in the format of your
    model), and the artifacts saved in it, `{"id", "version"}`, in order. `metadata`: what else the application keeps
    (an engine, a profile...).
    Extension points: none (a value)."""

    id: str = field(default_factory=_new_id)
    title: str = ""
    messages: list[dict] = field(default_factory=list)
    artifacts: list[dict] = field(default_factory=list)
    metadata: dict = field(default_factory=dict)
    created_at: str = field(default_factory=_now)
    updated_at: str = ""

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
        return {"id": self.id, "title": self.title, "created_at": self.created_at, "updated_at": self.updated_at,
                "metadata": self.metadata, "artifacts": self.artifacts, "messages": self.messages}

    @classmethod
    def from_dict(cls, data: dict) -> Conversation:
        return cls(id=data["id"], title=str(data.get("title") or ""), messages=list(data.get("messages") or []),
                   artifacts=list(data.get("artifacts") or []), metadata=dict(data.get("metadata") or {}),
                   created_at=str(data.get("created_at") or _now()), updated_at=str(data.get("updated_at") or ""))


@dataclass(frozen=True)
class ConversationSummary:
    """What `ConversationStore.list()` gives of a conversation, without its messages: its `id`, `title`, `created_at`,
    `updated_at`, `message_count`, and the artifacts saved in it (`{"id", "version"}`).
    Extension points: none (a value)."""

    id: str
    title: str = ""
    created_at: str = ""
    updated_at: str = ""
    message_count: int = 0
    artifacts: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"id": self.id, "title": self.title, "created_at": self.created_at, "updated_at": self.updated_at,
                "message_count": self.message_count, "artifacts": self.artifacts}

    @classmethod
    def from_dict(cls, data: dict) -> ConversationSummary:
        return cls(id=_check_id(data["id"]), title=str(data.get("title") or ""), created_at=str(data.get("created_at") or ""),
                   updated_at=str(data.get("updated_at") or ""), message_count=int(data.get("message_count") or 0),
                   artifacts=list(data.get("artifacts") or []))

    @classmethod
    def of(cls, conversation: Conversation) -> ConversationSummary:
        return cls(conversation.id, conversation.title, conversation.created_at, conversation.updated_at,
                   len(conversation.messages), [dict(link) for link in conversation.artifacts])


class ConversationStore(ABC):
    """The conversations of an application. Its public methods are written once, here: they check the ids, set
    `updated_at`, page the summaries. Subclass it for another storage with four small methods on stored records,
    never called with an unchecked id.
    Extension points: `_read`, `_write`, `_entries`, `_remove`."""

    # --- the storage: what a subclass writes ---

    @abstractmethod
    def _read(self, conversation_id: str) -> Conversation | None:
        """The conversation, or None."""

    @abstractmethod
    def _write(self, conversation: Conversation) -> None:
        """Writes the conversation (it replaces the one of the same id) and its summary
        (`ConversationSummary.of(conversation)`), the most recent for `list`."""

    @abstractmethod
    def _entries(self) -> list[tuple[int, ConversationSummary]]:
        """`(order, summary)` of each conversation, in any order: a greater order is more recent."""

    @abstractmethod
    def _remove(self, conversation_id: str) -> bool:
        """Deletes the conversation and its summary. False when there was none."""

    # --- the methods of the store ---

    def save(self, conversation: Conversation) -> Conversation:
        """Saves the conversation as it is (it replaces the one of the same id), and sets its `updated_at`."""
        if not isinstance(conversation, Conversation):
            raise TypeError("save takes a Conversation")
        _check_id(conversation.id)
        conversation.updated_at = _now()
        self._write(conversation)
        return conversation

    def get(self, conversation_id: str) -> Conversation | None:
        """The conversation, or None."""
        return self._read(_check_id(conversation_id))

    def list(self, *, limit: int | None = None, cursor: str | None = None) -> Page:
        """A summary of each conversation (`ConversationSummary`: no message), the most recently saved first: `limit`
        of them at most, after `cursor` (the `next_cursor` of the page before). `get()` reads the messages."""
        _checked_page(limit, cursor)
        return _paged(sorted(self._entries(), key=lambda entry: entry[0], reverse=True), limit, cursor)

    def delete(self, conversation_id: str) -> bool:
        """Deletes the conversation (not its artifacts). False when there was none."""
        return self._remove(_check_id(conversation_id))


class MemoryConversationStore(ConversationStore):
    """Conversations in memory, for tests and demos: lost at a restart, not shared between processes. A conversation
    is kept as JSON: changing the object after `save` does not change what is stored.
    Extension points: those of `ConversationStore`."""

    def __init__(self) -> None:
        self._stored: dict[str, tuple[int, dict]] = {}
        self._order = 0
        self._lock = threading.Lock()

    def _read(self, conversation_id: str) -> Conversation | None:
        found = self._stored.get(conversation_id)
        return Conversation.from_dict(json.loads(json.dumps(found[1]))) if found else None

    def _write(self, conversation: Conversation) -> None:
        with self._lock:
            self._order += 1
            self._stored[conversation.id] = (self._order, json.loads(json.dumps(conversation.to_dict())))

    def _entries(self) -> list[tuple[int, ConversationSummary]]:
        return [(order, ConversationSummary.of(Conversation.from_dict(data))) for order, data in list(self._stored.values())]

    def _remove(self, conversation_id: str) -> bool:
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

    def _read(self, conversation_id: str) -> Conversation | None:
        try:
            return Conversation.from_dict(json.loads(self._path(conversation_id).read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def _write(self, conversation: Conversation) -> None:
        _write(self._path(conversation.id), conversation.to_dict())
        with self._lock:
            index = self._load_index()
            index["seq"] += 1
            index["conversations"][conversation.id] = {**ConversationSummary.of(conversation).to_dict(), "seq": index["seq"]}
            _write(self.root / INDEX, index)

    def _entries(self) -> list[tuple[int, ConversationSummary]]:
        with self._lock:
            entries = self._load_index()["conversations"]
        return [(entry["seq"], ConversationSummary.from_dict({**entry, "id": conversation_id})) for conversation_id, entry in entries.items()]

    def _remove(self, conversation_id: str) -> bool:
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
        found = [self._read(path.stem) for path in self.root.glob("*.json") if ID.fullmatch(path.stem)]
        ordered = sorted((ConversationSummary.of(c) for c in found if c is not None), key=lambda c: (c.updated_at, c.id))
        index = {"format": 1, "seq": len(ordered), "conversations": {summary.id: {**summary.to_dict(), "seq": seq}
                                                                     for seq, summary in enumerate(ordered, start=1)}}
        _write(self.root / INDEX, index)
        return index

    def rebuild_index(self) -> None:
        """Reads every file again to write the index: after files were copied into the folder, or written by another
        process at the same time."""
        with self._lock:
            self._rebuilt()


# ==================================================================================================== Results

class ResultStore(ABC):
    """The results of `query_data` (`bi_components.mcp`), by name (`q_` and 8 hexadecimal digits): the whole result
    `{columns, rows, meta}`, and its query, to compute it again when the result is forgotten. Subclass it to share
    them between the instances of a server (Redis, a database).
    Extension points: `save`, `get`, `spec`."""

    @abstractmethod
    def save(self, name: str, spec: dict, result: dict) -> None:
        """Keeps the result `name`, and its query `spec`."""

    @abstractmethod
    def get(self, name: str) -> dict | None:
        """The result, or None when it is not kept (any more)."""

    @abstractmethod
    def spec(self, name: str) -> dict | None:
        """The query of the result, or None when it is not kept."""


class MemoryResultStore(ResultStore):
    """The results in memory, the oldest forgotten first: `size` results, and the queries of ten times more, to
    compute them again. Lost at a restart, and not shared between the instances of a server.
    Extension points: those of `ResultStore`."""

    def __init__(self, size: int = 200):
        self.size = size
        self.results: OrderedDict[str, dict] = OrderedDict()   # name -> { columns, rows, meta }
        self.specs: OrderedDict[str, dict] = OrderedDict()     # name -> the normalized query
        self._lock = threading.Lock()

    @staticmethod
    def _remember(store: OrderedDict, key: str, value: Any, size: int) -> None:
        store[key] = value
        store.move_to_end(key)
        while len(store) > size:
            store.popitem(last=False)

    def save(self, name: str, spec: dict, result: dict) -> None:
        with self._lock:
            self._remember(self.specs, name, spec, self.size * 10)
            self._remember(self.results, name, result, self.size)

    def get(self, name: str) -> dict | None:
        return self.results.get(name)

    def spec(self, name: str) -> dict | None:
        return self.specs.get(name)

    def forget(self, name: str) -> dict | None:
        """Drops the result (not its query), as a restart would: for the tests."""
        with self._lock:
            return self.results.pop(name, None)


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
