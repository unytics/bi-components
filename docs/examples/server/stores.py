"""Where the server keeps what it must find again: the results of query_data, and the artifacts saved by
save_artifact.

IN MEMORY HERE: lost when the process restarts, and not shared between two instances. That is why the online
server runs one instance at most (Cloud Run --max-instances 1). In production, keep them in a store that lasts:
write another class with the same methods, e.g. the HTML of an artifact in object storage (S3, Cloud Storage) and
its metadata (title, version, author, date) in a database (Firestore, DynamoDB, Postgres), then instantiate it in
server.py. Nothing else changes.
"""

from __future__ import annotations

import datetime
import secrets
from collections import OrderedDict
from typing import Any


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _remember(store: OrderedDict, key: str, value: Any, size: int) -> None:
    store[key] = value
    store.move_to_end(key)
    while len(store) > size:
        store.popitem(last=False)


class MemoryResultStore:
    """The results of query_data, by name (q_ and 8 hexadecimal digits): the whole result `{ columns, rows, meta }`,
    and its query, kept longer, to compute it again (see tools.py). The oldest are forgotten first."""

    def __init__(self, size: int = 200):
        self.size = size
        self.results: OrderedDict[str, dict] = OrderedDict()   # name -> { columns, rows, meta }
        self.specs: OrderedDict[str, dict] = OrderedDict()     # name -> the normalized query

    def save(self, name: str, spec: dict, result: dict) -> None:
        _remember(self.specs, name, spec, self.size * 10)
        _remember(self.results, name, result, self.size)

    def get(self, name: str) -> dict | None:
        return self.results.get(name)

    def spec(self, name: str) -> dict | None:
        return self.specs.get(name)

    def forget(self, name: str) -> dict | None:
        """Drops the result (not its query): for the tests, as a restart would."""
        return self.results.pop(name, None)


class MemoryArtifactStore:
    """The versions of each artifact: { id, version, title, html, author, created_at }. Saving under the id of an
    artifact adds a version; the latest is the one shown."""

    def __init__(self, size: int = 500):
        self.size = size
        self.artifacts: OrderedDict[str, list[dict]] = OrderedDict()

    def save(self, *, title: str, html: str, author: str | None, artifact: str | None = None) -> dict:
        """Saves a new artifact, or a new version of `artifact`. Raises KeyError for an artifact it does not hold."""
        if artifact is None:
            artifact = secrets.token_hex(8)
            while artifact in self.artifacts:
                artifact = secrets.token_hex(8)
            versions: list[dict] = []
        elif artifact not in self.artifacts:
            raise KeyError(artifact)
        else:
            versions = self.artifacts[artifact]
        saved = {"id": artifact, "version": len(versions) + 1, "title": title, "html": html, "author": author, "created_at": now()}
        _remember(self.artifacts, artifact, [*versions, saved], self.size)
        return saved

    def get(self, artifact: str, version: int | None = None) -> dict | None:
        """The latest version, or `version` (from 1); None when there is none."""
        versions = self.artifacts.get(artifact) or []
        if version is None:
            return versions[-1] if versions else None
        return versions[version - 1] if 0 < version <= len(versions) else None

    def versions(self, artifact: str) -> list[dict]:
        return list(self.artifacts.get(artifact) or [])
