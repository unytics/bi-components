"""Where the server keeps what it must find again: the results of query_data, and the artifacts saved by
save_artifact and the conversations of the playground; and the skills of the playground, certified and demo.

What the signed-in users keep, and the quotas and logs of usage.py, are elsewhere: the folders of accounts.py, or a
database when DATASTORE_PROJECT is set (`user_spaces`, `usage_log` below; cloud_store.py).

The results are kept in memory, by `MemoryResultStore` of the Python package (server.py). The artifacts and the
conversations are kept by `FileSystemArtifactStore` and `FileSystemConversationStore` (bi_components.store), in a folder:
STORE_DIR, or a temporary folder. On Cloud Run that folder is in the memory of the instance: lost when it restarts,
and not shared between two instances. That is why the online server runs one instance at most (Cloud Run
--max-instances 1). In production, keep them in a store that lasts: a subclass of `ArtifactStore` or
`ConversationStore` of bi_components, e.g. the HTML of an artifact in object storage (S3, Cloud Storage) and its
metadata in a database (Firestore, DynamoDB, Postgres), then instantiate it in server.py. Nothing else changes; the
same for the results, with a subclass of `ResultStore`.

The stores of the playground start with the recorded conversations and their artifacts: the files of data/, in the
layout of the same classes (record.py writes them). They are copied into the folder of the store when the server
starts, and replace the files of the same name; what is saved while it runs goes to that folder only. Into an empty
folder (a new instance), their index is copied too: the server reads none of the files to start.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from typing import Any

from bi_components import (Artifact, ArtifactStore, FileSystemArtifactStore, FileSystemConversationStore, FileSystemSkillStore, LayeredSkillStore,
                           Policy, SkillStore)
from bi_components.errors import Forbidden, Invalid, QuotaExceeded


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


SEED = Path(__file__).resolve().parent / "data"
INDEX = ".index.json"   # the index of a folder of FileSystemArtifactStore or FileSystemConversationStore


def _seeded(folder: Path, seed: Path) -> bool:
    """Copies the files of `seed` into `folder` (those of the same name replaced). True when the folder was empty: its
    index is then the one of `seed`, up to date (record.py writes it, the image rebuilds it: Dockerfile), and nothing
    is read again. Otherwise the index of `seed` is left out, and the store must read every file again."""
    fresh = not any(folder.iterdir())
    shutil.copytree(seed, folder, dirs_exist_ok=True, ignore=None if fresh else shutil.ignore_patterns(INDEX))
    return fresh


def seeded_artifact_store(name: str, seed: Path = SEED / "artifacts", limit: int = 500) -> FileSystemArtifactStore:
    """The store of `name`, with the artifacts of `seed` in it: the recorded ones, then those saved while the server runs."""
    store = FileSystemArtifactStore(store_folder(name), limit=limit)
    if not _seeded(store.root, seed):
        store.rebuild_index()
    return store


def seeded_conversation_store(name: str, seed: Path = SEED / "conversations") -> FileSystemConversationStore:
    """The store of `name`, with the conversations of `seed` in it."""
    store = FileSystemConversationStore(store_folder(name))
    if not _seeded(store.root, seed):
        store.rebuild_index()
    return store


def rebuild_seed_indexes(seed: Path = SEED) -> None:
    """Writes the index of each folder of `seed` again from its files: the Dockerfile runs it, so that a server
    starting on an empty folder copies an index that matches the files, and reads none of them."""
    FileSystemArtifactStore(seed / "artifacts").rebuild_index()
    FileSystemConversationStore(seed / "conversations").rebuild_index()


def database() -> Any:
    """The database of the users' data (cloud_store.py) when DATASTORE_PROJECT is set, None otherwise (once)."""
    global _DATABASE
    if _DATABASE is False:
        from cloud_store import Datastore

        _DATABASE = Datastore.from_env()
    return _DATABASE


_DATABASE: Any = False


def user_spaces(vault: Any, **options: Any) -> Any:
    """What the signed-in users keep (accounts.py): in the database when there is one, in STORE_DIR/users otherwise."""
    from accounts import Spaces

    db = database()
    return Spaces(db=db, vault=vault, **options) if db is not None else Spaces(store_folder("users"), vault, **options)


def usage_log(*, limits: dict, prices: dict | None = None) -> Any:
    """The quotas and the logs of the Admin view (usage.py): in the database when there is one, STORE_DIR/admin otherwise."""
    from usage import Usage

    db = database()
    if db is not None:
        from cloud_store import DatastoreLog

        return Usage(limits=limits, prices=prices, log=DatastoreLog(db))
    return Usage(store_folder("admin"), limits=limits, prices=prices)


class OwnSpace(Policy):
    """The policy of the playground (`Caller.policy`): each user has stores of their own (accounts.py), so everything
    in them is theirs, whichever viewer the page showed when it was saved. Nothing is shared between two users. Signed
    in (`uid`), their sends are counted: the quota of the day (`usage`), and `rate`, those of the server a minute."""

    def __init__(self, *, uid: str | None = None, usage: Any = None, rate: Any = None, max_destinations: int = 10, max_schedules: int = 10):
        self.uid, self.usage, self.rate = uid, usage, rate
        self.max_destinations, self.max_schedules = max_destinations, max_schedules

    def validate_destination(self, person: Any, kind: str, url: str) -> None:
        if len(person.destinations.list()) >= self.max_destinations:
            raise Invalid(f"{self.max_destinations} destinations at most: delete one first")

    def check_quota(self, person: Any, action: str, count: int) -> None:
        if action == "schedule" and len(person.schedules.list()) >= self.max_schedules:
            raise QuotaExceeded(f"{self.max_schedules} schedules at most: delete one first")
        if action in ("schedule", "scheduled_send"):   # the sends of the schedules are not counted
            return
        self.usage.check_send(self.uid, count)
        self.rate.take()

    def chat_quota(self, person: Any) -> Any:
        return self.usage.quota(self.uid) if self.uid is not None and self.usage is not None else None

    def actions(self, person: Any, obj: Any) -> tuple[str, ...]:
        return tuple(action for action in self.every(obj) if action not in ("share", "transfer"))


class SharedArtifacts(ArtifactStore):
    """The dashboards a person of the playground opens (`Caller.artifacts` of the routes of the chat kit, GET
    api/artifacts/{id}): theirs first when signed in (`own`), then
    the recorded ones, everyone's (`shared`), read-only. `list()` gives theirs, or the recorded ones signed out."""

    def __init__(self, own: ArtifactStore | None, shared: ArtifactStore):
        self.own = own
        self.layers = [store for store in (own, shared) if store is not None]

    def _layer(self, artifact_id: str) -> ArtifactStore | None:
        return next((store for store in self.layers if store.version_numbers(artifact_id)), None)

    def writable(self, artifact_id: str) -> bool:
        return self.own is not None and self._layer(artifact_id) is self.own

    def _writable(self, artifact_id: str) -> ArtifactStore:
        if not self.writable(artifact_id):
            raise Forbidden("The recorded dashboards are read-only")
        return self.own

    def read_version(self, artifact_id: str, version: int) -> Artifact | None:
        layer = self._layer(artifact_id)
        return layer.read_version(artifact_id, version) if layer is not None else None

    def version_numbers(self, artifact_id: str) -> list[int]:
        layer = self._layer(artifact_id)
        return layer.version_numbers(artifact_id) if layer is not None else []

    def summaries(self) -> list:
        return self.layers[0].summaries()

    def write_version(self, artifact: Artifact, *, replace: bool = False) -> bool:
        return self._writable(artifact.id).write_version(artifact, replace=replace)

    def set_summary(self, artifact_id: str, summary: Any, *, keep_order: bool = False) -> None:
        self._writable(artifact_id).set_summary(artifact_id, summary, keep_order=keep_order)

    def remove(self, artifact_id: str) -> bool:
        return self._writable(artifact_id).remove(artifact_id)


def find_artifact(store: Any, artifact: str, version: int | None = None) -> Any:
    """A version of an artifact asked by a page: None when there is none, or when `artifact` is not an id."""
    try:
        return store.get(artifact, version)
    except ValueError:
        return None


def artifact_json(saved: Any) -> dict:
    """What the page of an artifact and the API give of a saved version: its id, version, title, HTML, author, date."""
    return {"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html, "author": saved.author, "created_at": saved.created_at}


# --- the skills of the playground (bi_components.skills): certified, demo, and each user's own ---
#
#   skills/<id>/SKILL.md            certified: reviewed in a pull request, read-only, the same for everyone; the id of
#                                   each is the name of its folder
#   data/skills/<id>/SKILL.md       the demo skills: not certified, read-only, shown to everyone, as the examples
#                                   that are not certified (« Shared demos »); their ids start with demo.
#   each user's own                 their personal skills: in their folder (accounts.py), or in the database
#                                   (cloud_store.DatastoreSkillStore); only they read and write them; random ids
#
# The model of a signed-in user reads the three, in layers (`skills_of`); a skill of theirs may have the name of a
# certified one: each is read by its id.

CERTIFIED_SKILLS = Path(__file__).resolve().parent / "skills"
DEMO_SKILLS = SEED / "skills"


def certified_skills(folder: Path = CERTIFIED_SKILLS) -> FileSystemSkillStore:
    # `label`: what the model reads beside each; `kind`: the section of the Skills view (a user's own have none)
    return FileSystemSkillStore(folder, read_only=True, metadata={"label": "Certified", "kind": "certified"})


def demo_skills(folder: Path = DEMO_SKILLS) -> FileSystemSkillStore:
    return FileSystemSkillStore(folder, read_only=True, metadata={"label": "Shared demo", "kind": "demo"}, prefix="demo.")


def shown_skills(certified: SkillStore | None, demos: SkillStore | None, own: SkillStore | None) -> SkillStore | None:
    """The skills of the Skills view (`Caller.skills` of the routes of the chat kit, api/skills): the certified and
    demo ones, everyone's, and, signed in, the user's own (`own`). None: no skill at all."""
    layers = [store for store in (certified, demos, own) if store is not None]
    return LayeredSkillStore(*layers) if layers else None


def skills_of(certified: SkillStore | None, demos: SkillStore | None, own: SkillStore | None) -> SkillStore | None:
    """The skills the model of one user reads (a `LayeredSkillStore`): the certified ones and, signed in (`own`, their
    store, where save_skill writes), the demo ones and theirs. None: no skill at all."""
    layers = [store for store in (certified, demos if own is not None else None, own) if store is not None]
    return LayeredSkillStore(*layers) if layers else None
