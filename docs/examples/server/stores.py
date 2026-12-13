"""Where the server keeps what it must find again: the results of query_data, and the artifacts saved by
save_artifact and the conversations of the playground.

The results are kept in memory, by `MemoryResultStore` of the Python package (server.py). The artifacts and the
conversations are kept by `FileSystemArtifactStore` and `FileSystemConversationStore` (bi_components.store), in a folder:
STORE_DIR, or a temporary folder. On Cloud Run that folder is in the memory of the instance: lost when it restarts,
and not shared between two instances. That is why the online server runs one instance at most (Cloud Run
--max-instances 1). In production, keep them in a store that lasts: a subclass of `ArtifactStore` or
`ConversationStore` of bi_components, e.g. the HTML of an artifact in object storage (S3, Cloud Storage) and its
metadata in a database (Firestore, DynamoDB, Postgres), then instantiate it in server.py. Nothing else changes; the
same for the results, with a subclass of `ResultStore`.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

from bi_components import FileSystemArtifactStore, FileSystemConversationStore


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
