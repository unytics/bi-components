"""What lasts of the signed-in users, in a database: Firestore in Datastore mode (Google Cloud), instead of folders.

On Cloud Run, the folder of STORE_DIR is in the memory of the instance: what the users keep (their conversations,
their dashboards and schedules, their destinations) and the quotas and logs of the Admin view would be lost at each
restart. With DATASTORE_PROJECT set, they go to a database of that project instead (DATASTORE_DATABASE: its id,
`(default)` when unset), through `google-cloud-datastore`; without it, nothing changes: the folders of accounts.py and
usage.py. The interfaces stay the same: `ArtifactStore`, `ConversationStore` and `SkillStore` of bi_components, the
documents of a user, the logs of usage.py. The recorded conversations and dashboards stay files (stores.py): nobody writes them.

    User/<key>                                         {"account", "destinations", "schedules", "runs"} (JSON texts)
    User/<key>/Claim/<schedule>                        the last occurrence taken by a run, so that it is sent once
    User/<key>/Store/artifacts/Artifact/<id>           the summary of an artifact, and `seq` (its order)
    User/<key>/Store/artifacts/Artifact/<id>/Version/<n>   one version: title, html, author, created_at, metadata
    User/<key>/Store/conversations/Conversation/<id>   a conversation: its summary, `seq`, and its body (JSON)
    User/<key>/Store/skills/Skill/<name>               a personal skill: name, description, updated_at, markdown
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

from bi_components import Artifact, ArtifactStore, Conversation, ConversationStore, Skill, SkillStore
from bi_components.skills import SkillSummary
from bi_components.store import ArtifactSummary, ConversationSummary


class Datastore:
    """The few operations the stores need, on a client of `google.cloud.datastore` (or a fake with the same methods:
    key, get, put, delete, delete_multi, transaction, query(kind=, ancestor=).fetch(), keys_only). A path is a tuple of kinds and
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

    def advance(self, path: tuple, name: str, value: str) -> bool:
        """Writes `value` in `name` when it is greater than the one there, in one transaction: whether it did. Two at
        once: the second reads what the first wrote, or is refused by the database (`Conflict`), and did not."""
        from google.api_core.exceptions import Aborted, Conflict

        try:
            with self.client.transaction():
                if ((self.get(path) or {}).get(name) or "") >= value:
                    return False
                self.put(path, {name: value})
            return True
        except (Aborted, Conflict):
            return False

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

# The fields of an ArtifactSummary kept as JSON (Datastore holds no dict of any shape, nor a list of lists), and their
# empty value
JSON_SUMMARY = {"metadata": "{}", "outline": "[]", "outputs": "[]"}

class DatastoreArtifactStore(ArtifactStore):
    """The artifacts of one user, with their versions: same behaviour as FileSystemArtifactStore. The base class of
    the package does the work (new ids, version numbers, dates, the order of `list`, its pages, `limit`); this one
    reads and writes its primitives, with the ids already checked."""

    def __init__(self, db: Datastore, parent: tuple, *, limit: int | None = None):
        self.db = db
        self.parent = tuple(parent)
        self.limit = limit
        self._lock = threading.Lock()

    def _artifact(self, artifact_id: str) -> tuple:
        return (*self.parent, "Artifact", artifact_id)

    def _version_path(self, artifact_id: str, version: int) -> tuple:
        return (*self._artifact(artifact_id), "Version", str(version))

    def read_version(self, artifact_id: str, version: int) -> Artifact | None:
        values = self.db.get(self._version_path(artifact_id, version))
        return Artifact.from_dict({**values, "metadata": json.loads(values.get("metadata") or "{}")}) if values else None

    def version_numbers(self, artifact_id: str) -> list[int]:
        return sorted(int(name) for name, _ in self.db.children(self._artifact(artifact_id), "Version"))

    def write_version(self, artifact: Artifact, *, replace: bool = False) -> bool:
        path = self._version_path(artifact.id, artifact.version)
        with self._lock:
            if not replace and self.db.get(path) is not None:
                return False
            self.db.put(path, {**artifact.to_dict(), "metadata": json.dumps(dict(artifact.metadata))}, unindexed=("html", "metadata", "title"))
            return True

    def summaries(self) -> list[tuple[int, ArtifactSummary]]:
        found = []
        for name, values in self.db.children(self.parent, "Artifact"):
            if "outline" not in values:
                # Written before the summaries carried the outline and the outputs of the dashboard: computed once
                # from its latest version, and kept
                summary = self._summary(name)
                if summary is not None:
                    self.set_summary(name, summary, keep_order=True)
                    found.append((int(values.get("seq") or 0), summary))
                continue
            found.append((int(values.get("seq") or 0), ArtifactSummary.from_dict({**values, "id": name, **{key: json.loads(values.get(key) or empty)
                                                                                                         for key, empty in JSON_SUMMARY.items()}})))
        return found

    def set_summary(self, artifact_id: str, summary: ArtifactSummary | None, *, keep_order: bool = False) -> None:
        if summary is None:
            self.db.delete(self._artifact(artifact_id))
            return
        current = self.db.get(self._artifact(artifact_id)) if keep_order else None
        seq = int(current.get("seq") or 0) if current else _seq()
        # Datastore holds no list of lists (the outline): what is not a plain value is kept as JSON
        stored = summary.to_dict()
        self.db.put(self._artifact(artifact_id), {**stored, **{key: json.dumps(stored[key]) for key in JSON_SUMMARY}, "seq": seq},
                    unindexed=("metadata", "title", "outline", "outputs"))

    def remove(self, artifact_id: str) -> bool:
        if self.db.get(self._artifact(artifact_id)) is None and not self.version_numbers(artifact_id):
            return False
        self.db.delete_under(self._artifact(artifact_id), "Version")
        return True


# ==================================================================================================== Conversations

class DatastoreConversationStore(ConversationStore):
    """The conversations of one user: same behaviour as FileSystemConversationStore (the base class of the package
    checks the ids, dates and pages them)."""

    def __init__(self, db: Datastore, parent: tuple):
        self.db = db
        self.parent = tuple(parent)

    def _path(self, conversation_id: str) -> tuple:
        return (*self.parent, "Conversation", conversation_id)

    def read(self, conversation_id: str) -> Conversation | None:
        values = self.db.get(self._path(conversation_id))
        return Conversation.from_dict(json.loads(values["body"])) if values else None

    def write(self, conversation: Conversation) -> None:
        summary = ConversationSummary.of(conversation).to_dict()
        self.db.put(self._path(conversation.id), {**summary, "artifacts": json.dumps(summary["artifacts"]), "metadata": json.dumps(summary["metadata"], ensure_ascii=False),
                                                  "seq": _seq(), "body": json.dumps(conversation.to_dict(), ensure_ascii=False)},
                    unindexed=("body", "artifacts", "metadata", "title"))

    def summaries(self) -> list[tuple[int, ConversationSummary]]:
        return [(int(values.get("seq") or 0), ConversationSummary.from_dict({key: value for key, value in values.items() if key != "body"}
                                                                             | {"id": name, "artifacts": json.loads(values.get("artifacts") or "[]"),
                                                                                "metadata": json.loads(values.get("metadata") or "{}")}))
                for name, values in self.db.children(self.parent, "Conversation")]

    def remove(self, conversation_id: str) -> bool:
        path = self._path(conversation_id)
        if self.db.get(path) is None:
            return False
        self.db.delete(path)
        return True


# ==================================================================================================== Skills

class DatastoreSkillStore(SkillStore):
    """The personal skills of one user: one entity per skill, under their user, named as the id of the skill (a skill
    kept before ids were opaque has its name as id). The base class of the package checks the ids, gives a new one
    and sets `updated_at`; `summaries` reads every skill of the user in one ancestor query (no index to declare), the
    markdown left out of the summaries."""

    def __init__(self, db: Datastore, parent: tuple):
        self.db = db
        self.parent = tuple(parent)

    def _path(self, skill_id: str) -> tuple:
        return (*self.parent, "Skill", skill_id)

    def read(self, skill_id: str) -> Skill | None:
        values = self.db.get(self._path(skill_id))
        return Skill.parse(values["markdown"], updated_at=values.get("updated_at") or "", id=skill_id,
                           owner=values.get("owner")) if values else None

    def write(self, skill: Skill) -> None:
        self.db.put(self._path(skill.id), {"name": skill.name, "description": skill.description, "updated_at": skill.updated_at,
                                           "owner": skill.owner, "markdown": skill.markdown}, unindexed=("description", "markdown"))

    def ids(self) -> list[str]:
        return [skill_id for skill_id, _ in self.db.children(self.parent, "Skill")]

    def remove(self, skill_id: str) -> bool:
        path = self._path(skill_id)
        if self.db.get(path) is None:
            return False
        self.db.delete(path)
        return True

    def summaries(self) -> list[SkillSummary]:
        return [SkillSummary(skill_id, values.get("name") or skill_id, values.get("description") or "", values.get("updated_at") or "",
                             values.get("owner"))
                for skill_id, values in self.db.children(self.parent, "Skill")]


# ==================================================================================================== Documents of a user

class DatastoreDocuments:
    """The small JSON documents of one user (their account, destinations, schedules), as properties of their entity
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

    def claim(self, name: str, occurrence: str) -> bool:
        """Takes an occurrence, once: the dates are written so that a later one is greater."""
        return self.db.advance((*self.path, "Claim", name), "occurrence", occurrence)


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
