"""Where the server keeps what it must find again: the results of query_data, and the artifacts saved by
save_artifact and the conversations of the playground.

The results are kept in memory (`MemoryResultStore`). The artifacts and the conversations are kept by the classes of
the Python package, `FileSystemArtifactStore` and `FileSystemConversationStore` (bi_components.store), in a folder:
STORE_DIR, or a temporary folder. On Cloud Run that folder is in the memory of the instance: lost when it restarts,
and not shared between two instances. That is why the online server runs one instance at most (Cloud Run
--max-instances 1). In production, keep them in a store that lasts: a subclass of `ArtifactStore` or
`ConversationStore` of bi_components, e.g. the HTML of an artifact in object storage (S3, Cloud Storage) and its
metadata in a database (Firestore, DynamoDB, Postgres), then instantiate it in server.py. Nothing else changes.
"""

from __future__ import annotations

import datetime
import os
import tempfile
from collections import OrderedDict
from pathlib import Path
from typing import Any

from bi_components import FileSystemArtifactStore, FileSystemConversationStore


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


def store_folder(name: str) -> Path:
    """The folder of a store: STORE_DIR/`name`, or a new temporary folder (lost at a restart)."""
    root = os.environ.get("STORE_DIR")
    return Path(root) / name if root else Path(tempfile.mkdtemp(prefix=f"bic-{name}-"))


def artifact_store(name: str, limit: int = 500) -> FileSystemArtifactStore:
    """The versions of each artifact, in a folder: saving under the id of an artifact adds a version, the latest is the
    one shown. The `limit` artifacts saved last are kept."""
    return FileSystemArtifactStore(store_folder(name), limit=limit)


def conversation_store(name: str) -> FileSystemConversationStore:
    return FileSystemConversationStore(store_folder(name))


def find_artifact(store: Any, artifact: str, version: int | None = None) -> Any:
    """A version of an artifact asked by a page: None when there is none, or when `artifact` is not an id."""
    try:
        return store.get(artifact, version)
    except ValueError:
        return None


def artifact_json(saved: Any) -> dict:
    """What the page of an artifact and the API give of a saved version: its id, version, title, HTML, author, date."""
    return {"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html, "author": saved.author, "created_at": saved.created_at}
