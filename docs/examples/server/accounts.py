"""What the server keeps for each signed-in user, under their user id: their conversations, their dashboards
(FileSystemConversationStore and FileSystemArtifactStore of bi_components, a folder each), their personal skills
(FileSystemSkillStore), their schedules, and their
destinations (« Destinations » in the account menu: their Slack, Teams and Google Chat webhooks, encrypted). The recorded
conversations and their dashboards stay shared, and nobody writes to them.

    STORE_DIR/users/<hash of the uid>/account.json        who they are, kept for their schedules
    STORE_DIR/users/<hash of the uid>/conversations/      FileSystemConversationStore
    STORE_DIR/users/<hash of the uid>/artifacts/          FileSystemArtifactStore
    STORE_DIR/users/<hash of the uid>/skills/             FileSystemSkillStore: their personal skills (save_skill)
    STORE_DIR/users/<hash of the uid>/destinations.json   the webhooks, each address encrypted
    STORE_DIR/users/<hash of the uid>/schedules.json      their schedules, and what the last run of each gave (runs.json)
    STORE_DIR/admin/sends.jsonl, model.jsonl              the logs of the Admin view (usage.py)

A webhook address is a secret: whoever has it posts to the channel. It is encrypted with Fernet (AES-128-CBC and
HMAC-SHA256, from `cryptography`) under BIC_DESTINATIONS_KEY, a key of the environment
(`Fernet.generate_key()`), never written beside the data. It goes back to the browser never: the page sees a name,
a channel and a masked address. Without the key, « Destinations » is off.

With DATASTORE_PROJECT set, the same is kept in a database instead (Firestore in Datastore mode, cloud_store.py): the
folders are lost when a Cloud Run instance restarts, the database is not. `Spaces(db=...)`; nothing else changes.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import threading
from pathlib import Path
from typing import Any

from bi_components import (Destination, DestinationStore, FernetVault, FileSystemArtifactStore, FileSystemConversationStore, FileSystemSkillStore, Schedule,
                           ScheduleStore)
from bi_components.errors import Invalid, NotFound

from auth import User


def _write(path: Path, data: Any) -> None:
    """Replaced at once: a reader never sees half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
    temporary.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, path)


def _read(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def vault_from_env(environ: Any = os.environ) -> FernetVault | None:
    """What seals the addresses, with the key of BIC_DESTINATIONS_KEY (a Fernet key). None without it."""
    key = (environ.get("BIC_DESTINATIONS_KEY") or "").strip()
    return FernetVault(key) if key else None


class FileDocuments:
    """The small JSON documents of one user (account, destinations), a file each in their folder: <name>.json."""

    def __init__(self, root: Path):
        self.root = root

    def read(self, name: str, default: Any) -> Any:
        return _read(self.root / f"{name}.json", default)

    def write(self, name: str, data: Any) -> None:
        _write(self.root / f"{name}.json", data)

    def claim(self, name: str, occurrence: str) -> bool:
        """Takes an occurrence, once: a file created only if it is not there."""
        claims = self.root / "claims"
        claims.mkdir(parents=True, exist_ok=True)
        try:
            (claims / f"{name}-{re.sub(r'[^0-9TZ]', '', occurrence)}").touch(exist_ok=False)
        except FileExistsError:
            return False
        return True


class Space:
    """What one user keeps: their stores, their address, their destinations. In their folder (`root`), or, given
    `key`, `documents`, `artifacts` and `conversations`, wherever those are (cloud_store.py)."""

    def __init__(self, root: Path | None, vault: FernetVault | None, *, limit: int = 100, key: str | None = None,
                 documents: Any = None, artifacts: Any = None, conversations: Any = None, skills: Any = None):
        self.root = root
        self.key = key or (root.name if root is not None else "")
        self.vault = vault
        self.lock = threading.Lock()
        self.documents = documents if documents is not None else FileDocuments(root)
        self.artifacts = artifacts if artifacts is not None else FileSystemArtifactStore(root / "artifacts", limit=limit)
        self.conversations = conversations if conversations is not None else FileSystemConversationStore(root / "conversations")
        self._skills = skills

    @property
    def skills(self) -> Any:
        """Their personal skills (a SkillStore), made at the first use: the folder of a user who never saves one is
        not created."""
        if self._skills is None:
            self._skills = FileSystemSkillStore(self.root / "skills")
        return self._skills

    # --- the account ---

    @property
    def account(self) -> dict:
        return self.documents.read("account", {})

    def remember(self, user: User) -> None:
        """Keeps who they are (for their schedules, which run without them), when it changed."""
        account = {"uid": user.uid, "email": user.email, "email_verified": user.email_verified, "name": user.name}
        if self.account != account:
            self.documents.write("account", account)

    @property
    def user(self) -> User | None:
        """The user of this space, as they were at their last request; None when it was not kept."""
        account = self.account
        return User(**account) if account.get("uid") else None

    def schedules(self, viewing: dict | None = None) -> UserSchedules:
        """Their schedules; those saved from there run with `viewing`, the engine and the viewer of the page."""
        return UserSchedules(self.documents, self.lock, viewing or {})

    @property
    def destinations(self) -> UserWebhooks | None:
        """Their webhooks (« Destinations » in the account menu); None without the key that seals them."""
        return UserWebhooks(self.documents, self.vault, self.lock) if self.vault is not None else None


class UserWebhooks(DestinationStore):
    """The webhooks of one user, a `DestinationStore` of bi_components: one document, « destinations », wherever their
    documents are (a file, the database). Each address is sealed; nothing is shared between two users."""

    def __init__(self, documents: Any, vault: Any, lock: Any):
        self.documents, self.vault, self.lock = documents, vault, lock

    def _entries(self) -> dict[str, dict]:
        return {entry["id"]: entry for entry in self.documents.read("destinations", []) if "contract" in entry}

    def read(self, destination_id: str) -> Destination | None:
        entry = self._entries().get(destination_id)
        return Destination.from_dict(entry) if entry is not None else None

    def ids(self) -> list[str]:
        return list(self._entries())

    def write(self, destination: Destination, secret: str | None) -> None:
        with self.lock:
            entries = self._entries()
            sealed = self.vault.seal(secret) if secret is not None else entries[destination.id]["secret"]
            self.documents.write("destinations", list({**entries, destination.id: {**destination.to_dict(), "secret": sealed}}.values()))

    def remove(self, destination_id: str) -> bool:
        with self.lock:
            entries = self._entries()
            found = entries.pop(destination_id, None)
            if found is not None:
                self.documents.write("destinations", list(entries.values()))
            return found is not None

    def get_secret(self, destination_id: str) -> str:
        entry = self._entries().get(destination_id)
        if entry is None:
            raise NotFound("No such destination")
        try:
            return self.vault.open(entry["secret"])
        except Exception:  # noqa: BLE001 - another key: the address cannot be read
            raise Invalid("This destination cannot be read with the key of the server: add it again") from None


class UserSchedules(ScheduleStore):
    """The schedules of one user, a `ScheduleStore` of bi_components: two documents, « schedules » and « runs » (what the
    last run of each gave). Beside each, `viewing`: the engine and the viewer of the page it was saved from."""

    def __init__(self, documents: Any, lock: Any, viewing: dict):
        self.documents, self.lock, self.viewing = documents, lock, viewing

    def _entries(self) -> dict[str, dict]:
        return self.documents.read("schedules", {})

    def viewing_of(self, schedule_id: str) -> dict:
        return self._entries()[schedule_id]["viewing"]

    def read(self, schedule_id: str) -> Schedule | None:
        entry = self._entries().get(schedule_id)
        return Schedule.from_dict(entry, self.documents.read("runs", {}).get(schedule_id)) if entry is not None else None

    def ids(self) -> list[str]:
        return list(self._entries())

    def write(self, schedule: Schedule) -> None:
        with self.lock:
            entries = self._entries()
            before = entries.get(schedule.id)
            # Suspended or enabled again: it still runs for the viewer it was saved for
            viewing = before["viewing"] if before is not None and before["on"] != schedule.on else self.viewing
            self.documents.write("schedules", {**entries, schedule.id: {**schedule.to_dict(), "viewing": viewing}})

    def remove(self, schedule_id: str) -> bool:
        with self.lock:
            entries = self._entries()
            found = entries.pop(schedule_id, None)
            if found is not None:
                self.documents.write("schedules", entries)
            return found is not None

    def record(self, schedule_id: str, last: dict) -> None:
        with self.lock:
            kept = self._entries()
            self.documents.write("runs", {**{name: run for name, run in self.documents.read("runs", {}).items() if name in kept}, schedule_id: last})

    def claim(self, schedule_id: str, occurrence: str) -> bool:
        return self.documents.claim(schedule_id, occurrence)


class Spaces:
    """The folders of the users, under `root` (STORE_DIR/users); or, with `db` (cloud_store.Datastore), their
    entities in that database."""

    def __init__(self, root: Path | None = None, vault: FernetVault | None = None, *, db: Any = None, **options: Any):
        if root is None and db is None:
            raise ValueError("A folder or a database")
        self.root = Path(root) if root is not None else None
        self.vault = vault
        self.db = db
        self.options = options
        self._spaces: dict[str, Space] = {}
        self._lock = threading.Lock()

    def of(self, user: User) -> Space:
        space = self.by_key(user.key)
        space.remember(user)
        return space

    def by_key(self, key: str) -> Space:
        if not re.fullmatch(r"[0-9a-f]{32}", key):
            raise ValueError("Not the key of a user")
        with self._lock:
            if key not in self._spaces:
                self._spaces[key] = self._space(key)
            return self._spaces[key]

    def _space(self, key: str) -> Space:
        if self.db is None:
            return Space(self.root / key, self.vault, **self.options)
        from cloud_store import DatastoreArtifactStore, DatastoreConversationStore, DatastoreDocuments, DatastoreSkillStore

        options = dict(self.options)
        limit = options.pop("limit", 100)
        return Space(None, self.vault, key=key, documents=DatastoreDocuments(self.db, key),
                     artifacts=DatastoreArtifactStore(self.db, ("User", key, "Store", "artifacts"), limit=limit),
                     conversations=DatastoreConversationStore(self.db, ("User", key, "Store", "conversations")),
                     skills=DatastoreSkillStore(self.db, ("User", key, "Store", "skills")), **options)

    def keys(self) -> list[str]:
        if self.db is not None:
            return sorted(name for name in self.db.names("User") if re.fullmatch(r"[0-9a-f]{32}", name or ""))
        if not self.root.is_dir():
            return []
        return sorted(path.name for path in self.root.iterdir() if path.is_dir() and re.fullmatch(r"[0-9a-f]{32}", path.name))
