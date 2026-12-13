"""Where an application keeps its artifacts and its conversations: `ArtifactStore` and `ConversationStore`, two base
classes, and their implementation on the file system; and the results of `query_data` (`bi_components.mcp`):
`ResultStore`, and `MemoryResultStore`.

    from bi_components import Conversation, FileSystemArtifactStore, FileSystemConversationStore

    artifacts = FileSystemArtifactStore("data/artifacts")
    saved = artifacts.save("<h1>Sales</h1>...", title="Sales")           # a new artifact, version 1
    artifacts.save("<h1>Sales</h1>...", title="Sales", artifact_id=saved.id)   # version 2
    artifacts.get(saved.id), artifacts.get(saved.id, 1), artifacts.versions(saved.id)

    conversations = FileSystemConversationStore("data/conversations")
    conversation = Conversation(title="Sales")
    conversation.add_message({"role": "user", "content": "How are sales?"})
    conversation.add_artifact(saved)
    conversations.save(conversation)

An artifact has immutable versions, numbered from 1: its HTML never changes once saved; its `metadata` (a JSON object
of the application: a status, a pull request...) may (`update_metadata`). A conversation is a list of messages, JSON
objects with a `role`, whatever their format (that of your model), and the artifacts saved in it, by id and version.

Another storage (a database, object storage): write a subclass of `ArtifactStore` or `ConversationStore` with the
same methods. Ids are checked by `check_id` before they touch a path: lowercase letters, digits, `-` and `_`.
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
    "ArtifactVersion", "ArtifactStore", "FileSystemArtifactStore",
    "Conversation", "ConversationStore", "FileSystemConversationStore",
    "ResultStore", "MemoryResultStore",
    "check_id", "new_id",
]

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")


def check_id(value: Any) -> str:
    """`value` when it is a valid id: 1 to 64 lowercase letters, digits, `-` and `_`, starting with a letter or a digit
    (never `.`, `/` or `\\`: an id is a file name). Raises ValueError otherwise."""
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError(f"An id is 1 to 64 lowercase letters, digits, '-' and '_', got {str(value)[:80]!r}")
    return value


def new_id() -> str:
    """A new random id: 16 hexadecimal digits."""
    return secrets.token_hex(8)


def now() -> str:
    """The time, in UTC, to the second: `2026-12-13T09:30:00Z`."""
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _json_object(value: Any, name: str) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise TypeError(f"{name} is a JSON object (a dict)")
    json.dumps(value)  # raises TypeError for what JSON cannot hold
    return dict(value)


# ==================================================================================================== Artifacts

@dataclass(frozen=True)
class ArtifactVersion:
    """One version of an artifact: `id` is that of the artifact, `version` its number, from 1."""

    id: str
    version: int
    title: str
    html: str
    author: str | None = None
    created_at: str = field(default_factory=now)
    metadata: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {"id": self.id, "version": self.version, "title": self.title, "html": self.html, "author": self.author,
                "created_at": self.created_at, "metadata": self.metadata}

    @classmethod
    def from_dict(cls, data: dict) -> ArtifactVersion:
        return cls(id=check_id(data["id"]), version=int(data["version"]), title=str(data.get("title") or ""),
                   html=str(data.get("html") or ""), author=data.get("author"), created_at=str(data.get("created_at") or ""),
                   metadata=dict(data.get("metadata") or {}))


def with_library_version(metadata: dict) -> dict:
    """The metadata of a new version, with the version of the library it was written for (the one this package
    carries), unless it has one: a later version of the library can tell what an artifact expects."""
    if "library_version" in metadata:
        return metadata
    from .mcp_app import library_version  # imported late: mcp_app imports much of the package

    return {**metadata, "library_version": library_version()}


class ArtifactStore(ABC):
    """The artifacts of an application and their versions. Subclass it for another storage."""

    @abstractmethod
    def save(self, html: str, *, title: str, artifact_id: str | None = None, author: str | None = None,
             metadata: dict | None = None) -> ArtifactVersion:
        """Saves a new version of `artifact_id` (its first when the store has none), or a new artifact under a new id
        when `artifact_id` is None. Returns what was saved. Its metadata records the version of the library it was
        written for, `library_version` (`library_version()`), unless the caller gives one."""

    @abstractmethod
    def get(self, artifact_id: str, version: int | None = None) -> ArtifactVersion | None:
        """The latest version, or `version`; None when there is none."""

    @abstractmethod
    def versions(self, artifact_id: str) -> list[ArtifactVersion]:
        """Every version, the first first; empty when the store has no such artifact."""

    @abstractmethod
    def list(self) -> list[ArtifactVersion]:
        """The latest version of each artifact, the most recently saved first."""

    @abstractmethod
    def update_metadata(self, artifact_id: str, version: int, changes: dict) -> ArtifactVersion:
        """Merges `changes` into the metadata of a version (a key set to None is removed). Its HTML does not change.
        Raises KeyError when there is no such version."""

    @abstractmethod
    def delete(self, artifact_id: str) -> bool:
        """Deletes the artifact and its versions. False when there was none."""


class FileSystemArtifactStore(ArtifactStore):
    """Artifacts in a folder: one folder per artifact, one JSON file per version.

        <root>/<artifact id>/1.json    {"id", "version", "title", "html", "author", "created_at", "metadata"}
        <root>/<artifact id>/2.json

    A version is written to a temporary file, then linked to its name only if no other writer took that number (the
    next one is tried): two processes that save at once get two versions, and a reader never sees half a file.
    `limit`: the most artifacts kept; saving a new one beyond it deletes those saved least recently."""

    def __init__(self, root: str | os.PathLike, *, limit: int | None = None):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.limit = limit
        self._lock = threading.Lock()

    def _folder(self, artifact_id: str) -> Path:
        return self.root / check_id(artifact_id)

    def _numbers(self, folder: Path) -> list[int]:
        if not folder.is_dir():
            return []
        return sorted(int(path.stem) for path in folder.glob("*.json") if path.stem.isdigit())

    def _read(self, path: Path) -> ArtifactVersion | None:
        try:
            return ArtifactVersion.from_dict(json.loads(path.read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def save(self, html: str, *, title: str, artifact_id: str | None = None, author: str | None = None,
             metadata: dict | None = None) -> ArtifactVersion:
        if not isinstance(html, str) or not isinstance(title, str):
            raise TypeError("html and title are texts")
        metadata = with_library_version(_json_object(metadata, "metadata"))
        new = artifact_id is None
        if new:
            artifact_id = new_id()
            while self._folder(artifact_id).exists():
                artifact_id = new_id()
        folder = self._folder(artifact_id)
        folder.mkdir(exist_ok=True)
        numbers = self._numbers(folder)
        number = (numbers[-1] if numbers else 0) + 1
        while True:
            saved = ArtifactVersion(artifact_id, number, title, html, author, now(), metadata)
            if _write_new(folder / f"{number}.json", saved.to_dict()):
                break
            number += 1
        if new and self.limit is not None:
            self._prune()
        return saved

    def _prune(self) -> None:
        latest = self.list()
        for old in latest[self.limit:]:
            self.delete(old.id)

    def get(self, artifact_id: str, version: int | None = None) -> ArtifactVersion | None:
        folder = self._folder(artifact_id)
        if version is None:
            numbers = self._numbers(folder)
            if not numbers:
                return None
            version = numbers[-1]
        if not isinstance(version, int) or isinstance(version, bool) or version < 1:
            return None
        return self._read(folder / f"{version}.json")

    def versions(self, artifact_id: str) -> list[ArtifactVersion]:
        folder = self._folder(artifact_id)
        return [saved for saved in (self._read(folder / f"{n}.json") for n in self._numbers(folder)) if saved]

    def list(self) -> list[ArtifactVersion]:
        latest = []
        for folder in self.root.iterdir():
            if folder.is_dir() and ID.fullmatch(folder.name):
                saved = self.get(folder.name)
                if saved is not None:
                    latest.append((saved, (folder / f"{saved.version}.json").stat().st_mtime_ns))
        return [saved for saved, _ in sorted(latest, key=lambda item: (item[1], item[0].created_at), reverse=True)]

    def update_metadata(self, artifact_id: str, version: int, changes: dict) -> ArtifactVersion:
        changes = _json_object(changes, "changes")
        with self._lock:  # in this process; between processes, the last writer wins
            current = self.get(artifact_id, version)
            if current is None:
                raise KeyError(f"{artifact_id} has no version {version}")
            metadata = {key: value for key, value in {**current.metadata, **changes}.items() if value is not None}
            updated = replace(current, metadata=metadata)
            _write(self._folder(artifact_id) / f"{version}.json", updated.to_dict())
            return updated

    def delete(self, artifact_id: str) -> bool:
        folder = self._folder(artifact_id)
        if not folder.is_dir():
            return False
        shutil.rmtree(folder, ignore_errors=True)
        return True


# ==================================================================================================== Conversations

@dataclass
class Conversation:
    """A conversation: its messages, JSON objects with a `role` (`user`, `assistant`, `tool`... in the format of your
    model), and the artifacts saved in it, `{"id", "version"}`, in order. `metadata`: what else the application keeps
    (an engine, a profile...)."""

    id: str = field(default_factory=new_id)
    title: str = ""
    messages: list[dict] = field(default_factory=list)
    artifacts: list[dict] = field(default_factory=list)
    metadata: dict = field(default_factory=dict)
    created_at: str = field(default_factory=now)
    updated_at: str = ""

    def __post_init__(self) -> None:
        check_id(self.id)
        self.updated_at = self.updated_at or self.created_at

    def add_message(self, message: dict) -> dict:
        """Appends a message: a JSON object with a `role`."""
        if not isinstance(message, dict) or not isinstance(message.get("role"), str):
            raise ValueError('A message is a JSON object with a "role"')
        message = _json_object(message, "message")
        self.messages.append(message)
        return message

    def add_artifact(self, artifact: ArtifactVersion) -> None:
        """Links a version of an artifact saved in this conversation (once)."""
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
                   created_at=str(data.get("created_at") or now()), updated_at=str(data.get("updated_at") or ""))


class ConversationStore(ABC):
    """The conversations of an application. Subclass it for another storage."""

    @abstractmethod
    def save(self, conversation: Conversation) -> Conversation:
        """Saves the conversation as it is (it replaces the one of the same id), and sets its `updated_at`."""

    @abstractmethod
    def get(self, conversation_id: str) -> Conversation | None:
        """The conversation, or None."""

    @abstractmethod
    def list(self) -> list[Conversation]:
        """Every conversation, the most recently updated first."""

    @abstractmethod
    def delete(self, conversation_id: str) -> bool:
        """Deletes the conversation (not its artifacts). False when there was none."""


class FileSystemConversationStore(ConversationStore):
    """Conversations in a folder, one JSON file each: `<root>/<conversation id>.json`. Written to a temporary file,
    then renamed: a reader never sees half a file; of two writers of one conversation, the last wins."""

    def __init__(self, root: str | os.PathLike):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, conversation_id: str) -> Path:
        return self.root / f"{check_id(conversation_id)}.json"

    def save(self, conversation: Conversation) -> Conversation:
        conversation.updated_at = now()
        _write(self._path(conversation.id), conversation.to_dict())
        return conversation

    def get(self, conversation_id: str) -> Conversation | None:
        try:
            return Conversation.from_dict(json.loads(self._path(conversation_id).read_text(encoding="utf-8")))
        except FileNotFoundError:
            return None

    def list(self) -> list[Conversation]:
        found = [self.get(path.stem) for path in self.root.glob("*.json") if ID.fullmatch(path.stem)]
        return sorted((c for c in found if c is not None), key=lambda c: (c.updated_at, c.id), reverse=True)

    def delete(self, conversation_id: str) -> bool:
        try:
            self._path(conversation_id).unlink()
            return True
        except FileNotFoundError:
            return False


# ==================================================================================================== Results

class ResultStore(ABC):
    """The results of `query_data` (`bi_components.mcp`), by name (`q_` and 8 hexadecimal digits): the whole result
    `{columns, rows, meta}`, and its query, to compute it again when the result is forgotten. Subclass it to share
    them between the instances of a server (Redis, a database)."""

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
    compute them again. Lost at a restart, and not shared between the instances of a server."""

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
