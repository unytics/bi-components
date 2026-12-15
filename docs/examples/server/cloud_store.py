"""What lasts of the signed-in users, in a database: Firestore in Datastore mode (Google Cloud), instead of folders.

On Cloud Run, the folder of STORE_DIR is in the memory of the instance: what the users keep (their conversations,
their dashboards and schedules, their destinations) and the quotas and logs of the Admin view would be lost at each
restart. With DATASTORE_PROJECT set, they go to a database of that project instead (DATASTORE_DATABASE: its id,
`(default)` when unset), through `google-cloud-datastore`; without it, nothing changes: the folders of accounts.py and
usage.py. The interfaces stay the same: `ArtifactStore` and `ConversationStore` of bi_components, the documents of
a user, the logs of usage.py. The recorded conversations and dashboards stay files (stores.py): nobody writes them.

    User/<key>                                         {"account": {email, name}, "destinations": [...]} (JSON texts)
    User/<key>/Store/artifacts/Artifact/<id>           the summary of an artifact, and `seq` (its order)
    User/<key>/Store/artifacts/Artifact/<id>/Version/<n>   one version: title, html, author, created_at, metadata
    User/<key>/Store/conversations/Conversation/<id>   a conversation: its summary, `seq`, and its body (JSON)
    UsageLog/<sends.jsonl|model.jsonl>/Day/<day>/Event/<at>-<random>   one event of usage.py

Every query is an ancestor query on one kind, with no filter and no order (sorted here): the built-in indexes answer
them, no index to declare. Datastore mode is strongly consistent: a user reads what they just wrote. The webhooks
stay encrypted with BIC_DESTINATIONS_KEY (accounts.py): the database never holds an address in clear. An entity holds
1 MiB at most: a conversation longer than that is refused by the database.

The server reaches it as the runtime account of Cloud Run (Application Default Credentials), which needs
roles/datastore.user on that database. The tests give a fake client (tests/test_cloud_store.py): no network.
"""

from __future__ import annotations

import json
import os
import secrets
import threading
import time
from typing import Any, Callable

from bi_components import ArtifactStore, ConversationStore
from bi_components.store import ArtifactSummary, ArtifactVersion, Conversation, ConversationSummary, Page, _checked_page, _json_object, _paged, check_id, new_id, now, with_library_version


class Datastore:
    """The few operations the stores need, on a client of `google.cloud.datastore` (or a fake with the same methods:
    key, get, put, delete, delete_multi, query(kind=, ancestor=).fetch(), keys_only). A path is a tuple of kinds and
    names: ("User", key, "Store", "artifacts")."""

    def __init__(self, client: Any, entity: Callable[..., Any] | None = None):
        self.client = client
        if entity is None:
            from google.cloud import datastore

            entity = datastore.Entity
        self._entity = entity

    @classmethod
    def from_env(cls, environ: Any = os.environ) -> Datastore | None:
        """The database of DATASTORE_PROJECT (and DATASTORE_DATABASE), or None: the folders of STORE_DIR."""
        project = (environ.get("DATASTORE_PROJECT") or "").strip()
        if not project:
            return None
        from google.cloud import datastore

        database = (environ.get("DATASTORE_DATABASE") or "").strip() or None
        return cls(datastore.Client(project=project, database=database))

    def key(self, path: tuple) -> Any:
        return self.client.key(*path)

    def get(self, path: tuple) -> dict | None:
        found = self.client.get(self.key(path))
        return dict(found) if found is not None else None

    def put(self, path: tuple, values: dict, *, unindexed: tuple = ()) -> None:
        entity = self._entity(key=self.key(path), exclude_from_indexes=tuple(unindexed))
        entity.update(values)
        self.client.put(entity)

    def delete(self, path: tuple) -> None:
        self.client.delete(self.key(path))

    def children(self, parent: tuple, kind: str) -> list[tuple[str, dict]]:
        """(name, values) of each entity of `kind` under `parent`, at any depth: give the kind of one level."""
        return [(entity.key.name, dict(entity)) for entity in self.client.query(kind=kind, ancestor=self.key(parent)).fetch()]

    def names(self, kind: str) -> list[str]:
        """The names of the entities of a root kind."""
        query = self.client.query(kind=kind)
        query.keys_only()
        return [entity.key.name for entity in query.fetch()]

    def delete_under(self, parent: tuple, kind: str) -> None:
        query = self.client.query(kind=kind, ancestor=self.key(parent))
        query.keys_only()
        keys = [entity.key for entity in query.fetch()]
        if keys:
            self.client.delete_multi(keys)


def _seq() -> int:
    """The order of the entries of a store: the most recent is the greatest (a cursor of `_paged` is its digits)."""
    return time.time_ns()


# ==================================================================================================== Artifacts

class DatastoreArtifactStore(ArtifactStore):
    """The artifacts of one user, with their versions: same behaviour as FileSystemArtifactStore."""

    def __init__(self, db: Datastore, parent: tuple, *, limit: int | None = None):
        self.db = db
        self.parent = tuple(parent)
        self.limit = limit
        self._lock = threading.Lock()

    def _artifact(self, artifact_id: str) -> tuple:
        return (*self.parent, "Artifact", check_id(artifact_id))

    def _version_path(self, artifact_id: str, version: int) -> tuple:
        return (*self._artifact(artifact_id), "Version", str(version))

    @staticmethod
    def _version(values: dict) -> ArtifactVersion:
        return ArtifactVersion.from_dict({**values, "metadata": json.loads(values.get("metadata") or "{}")})

    def _write_version(self, saved: ArtifactVersion) -> None:
        self.db.put(self._version_path(saved.id, saved.version), {**saved.to_dict(), "metadata": json.dumps(saved.metadata)},
                    unindexed=("html", "metadata", "title"))

    def _write_summary(self, summary: ArtifactSummary, seq: int) -> None:
        self.db.put(self._artifact(summary.id), {**summary.to_dict(), "metadata": json.dumps(summary.metadata), "seq": seq},
                    unindexed=("metadata", "title"))

    def save(self, html: str, *, title: str, artifact_id: str | None = None, author: str | None = None,
             metadata: dict | None = None) -> ArtifactVersion:
        if not isinstance(html, str) or not isinstance(title, str):
            raise TypeError("html and title are texts")
        metadata = with_library_version(_json_object(metadata, "metadata"))
        with self._lock:
            new = artifact_id is None
            if new:
                artifact_id = new_id()
                while self.db.get(self._artifact(artifact_id)) is not None:
                    artifact_id = new_id()
            current = self.db.get(self._artifact(artifact_id))
            number = int(current["version"]) + 1 if current else 1
            saved = ArtifactVersion(check_id(artifact_id), number, title, html, author, now(), metadata)
            self._write_version(saved)
            created = (current or {}).get("created_at") or saved.created_at
            self._write_summary(ArtifactSummary(saved.id, title, number, author, created, saved.created_at, metadata), _seq())
        if new and self.limit is not None:
            for old in self.list()[self.limit:]:
                self.delete(old.id)
        return saved

    def get(self, artifact_id: str, version: int | None = None) -> ArtifactVersion | None:
        if version is None:
            current = self.db.get(self._artifact(artifact_id))
            if current is None:
                return None
            version = int(current["version"])
        if not isinstance(version, int) or isinstance(version, bool) or version < 1:
            return None
        values = self.db.get(self._version_path(artifact_id, version))
        return self._version(values) if values else None

    def versions(self, artifact_id: str) -> list[ArtifactVersion]:
        found = [self._version(values) for _, values in self.db.children(self._artifact(artifact_id), "Version")]
        return sorted(found, key=lambda saved: saved.version)

    def list(self, *, limit: int | None = None, cursor: str | None = None, author: str | None = None) -> Page:
        _checked_page(limit, cursor)
        entries = []
        for name, values in self.db.children(self.parent, "Artifact"):
            summary = ArtifactSummary.from_dict({**values, "id": name, "metadata": json.loads(values.get("metadata") or "{}")})
            if author is None or summary.author == author:
                entries.append((int(values.get("seq") or 0), summary))
        entries.sort(key=lambda item: item[0], reverse=True)
        return _paged(entries, limit, cursor)

    def update_metadata(self, artifact_id: str, version: int, changes: dict) -> ArtifactVersion:
        changes = _json_object(changes, "changes")
        with self._lock:
            current = self.get(artifact_id, version)
            if current is None:
                raise KeyError(f"{artifact_id} has no version {version}")
            metadata = {key: value for key, value in {**current.metadata, **changes}.items() if value is not None}
            updated = ArtifactVersion(current.id, current.version, current.title, current.html, current.author, current.created_at, metadata)
            self._write_version(updated)
            summary = self.db.get(self._artifact(artifact_id))
            if summary is not None and int(summary["version"]) == version:
                self.db.put(self._artifact(artifact_id), {**summary, "metadata": json.dumps(metadata)}, unindexed=("metadata", "title"))
            return updated

    def delete(self, artifact_id: str) -> bool:
        with self._lock:
            if self.db.get(self._artifact(artifact_id)) is None:
                return False
            self.db.delete_under(self._artifact(artifact_id), "Version")
            self.db.delete(self._artifact(artifact_id))
            return True


# ==================================================================================================== Conversations

class DatastoreConversationStore(ConversationStore):
    """The conversations of one user: same behaviour as FileSystemConversationStore."""

    def __init__(self, db: Datastore, parent: tuple):
        self.db = db
        self.parent = tuple(parent)

    def _path(self, conversation_id: str) -> tuple:
        return (*self.parent, "Conversation", check_id(conversation_id))

    def save(self, conversation: Conversation) -> Conversation:
        conversation.updated_at = now()
        summary = ConversationSummary.of(conversation).to_dict()
        self.db.put(self._path(conversation.id), {**summary, "artifacts": json.dumps(summary["artifacts"]), "seq": _seq(),
                                                  "body": json.dumps(conversation.to_dict(), ensure_ascii=False)},
                    unindexed=("body", "artifacts", "title"))
        return conversation

    def get(self, conversation_id: str) -> Conversation | None:
        values = self.db.get(self._path(conversation_id))
        return Conversation.from_dict(json.loads(values["body"])) if values else None

    def list(self, *, limit: int | None = None, cursor: str | None = None) -> Page:
        _checked_page(limit, cursor)
        entries = [(int(values.get("seq") or 0), ConversationSummary.from_dict({key: value for key, value in values.items() if key != "body"}
                                                                                  | {"id": name, "artifacts": json.loads(values.get("artifacts") or "[]")}))
                   for name, values in self.db.children(self.parent, "Conversation")]
        entries.sort(key=lambda item: item[0], reverse=True)
        return _paged(entries, limit, cursor)

    def delete(self, conversation_id: str) -> bool:
        path = self._path(conversation_id)
        if self.db.get(path) is None:
            return False
        self.db.delete(path)
        return True


# ==================================================================================================== Documents of a user

class DatastoreDocuments:
    """The small JSON documents of one user (their account, their destinations), as properties of their entity
    User/<key>: `Spaces.keys()` lists those entities."""

    def __init__(self, db: Datastore, key: str):
        self.db = db
        self.path = ("User", key)

    def read(self, name: str, default: Any) -> Any:
        values = self.db.get(self.path) or {}
        try:
            return json.loads(values[name]) if name in values else default
        except (TypeError, ValueError):
            return default

    def write(self, name: str, data: Any) -> None:
        values = self.db.get(self.path) or {}
        values[name] = json.dumps(data, ensure_ascii=False)
        self.db.put(self.path, values, unindexed=tuple(values))


# ==================================================================================================== Logs of usage.py

class DatastoreLog:
    """The logs of usage.py (sends.jsonl, model.jsonl): one entity per event, under its log and its day."""

    def __init__(self, db: Datastore):
        self.db = db

    def append(self, name: str, entry: dict) -> None:
        day = str(entry.get("at", ""))[:10]
        self.db.put(("UsageLog", name, "Day", day, "Event", f"{entry.get('at', '')}-{secrets.token_hex(4)}"),
                    {"entry": json.dumps(entry, ensure_ascii=False)}, unindexed=("entry",))

    def day(self, name: str, day: str) -> list[dict]:
        """The events of a day, the oldest first."""
        events = sorted(self.db.children(("UsageLog", name, "Day", day), "Event"), key=lambda item: item[0])
        entries = []
        for _, values in events:
            try:
                entries.append(json.loads(values["entry"]))
            except (KeyError, TypeError, ValueError):
                continue
        return entries
