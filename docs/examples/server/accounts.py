"""What the server keeps for each signed-in user, under their user id: their conversations, their dashboards and
their schedules (FileSystemConversationStore and FileSystemArtifactStore of bi_components, a folder each), their
personal skills (FileSystemSkillStore), and their
destinations (« Destinations » in the account menu: their Slack, Teams and Google Chat webhooks, encrypted). The recorded
conversations and their dashboards stay shared, and nobody writes to them.

    STORE_DIR/users/<hash of the uid>/account.json        their verified address, kept for their schedules
    STORE_DIR/users/<hash of the uid>/conversations/      FileSystemConversationStore
    STORE_DIR/users/<hash of the uid>/artifacts/          FileSystemArtifactStore, the schedules in the metadata
    STORE_DIR/users/<hash of the uid>/skills/             FileSystemSkillStore: their personal skills (save_skill)
    STORE_DIR/users/<hash of the uid>/destinations.json   the webhooks, each address encrypted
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

from bi_components import FileSystemArtifactStore, FileSystemConversationStore, FileSystemSkillStore
from bi_components.channels import WEBHOOKS, ChatWebhook
from bi_components.errors import ChannelError

from auth import User

CHANNELS = {kind: cls.label for kind, cls in WEBHOOKS.items()}
NAME = re.compile(r"^[\w .,'&()+-]{1,60}$", re.UNICODE)


class DestinationError(ValueError):
    """A destination refused: its message never holds the address."""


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


def masked(url: str) -> str:
    """What the page shows of an address: its host and its last four characters."""
    from urllib.parse import urlsplit

    return f"{urlsplit(url).hostname}/…{url[-4:]}"


class Vault:
    """Encrypts and decrypts the addresses, with the key of BIC_DESTINATIONS_KEY (a Fernet key). `None` without it."""

    def __init__(self, key: str | bytes):
        from cryptography.fernet import Fernet

        self._fernet = Fernet(key)

    @classmethod
    def from_env(cls, environ: Any = os.environ) -> Vault | None:
        key = (environ.get("BIC_DESTINATIONS_KEY") or "").strip()
        return cls(key) if key else None

    def seal(self, text: str) -> str:
        return self._fernet.encrypt(text.encode()).decode("ascii")

    def open(self, token: str) -> str:
        return self._fernet.decrypt(token.encode("ascii")).decode()


class FileDocuments:
    """The small JSON documents of one user (account, destinations), a file each in their folder: <name>.json."""

    def __init__(self, root: Path):
        self.root = root

    def read(self, name: str, default: Any) -> Any:
        return _read(self.root / f"{name}.json", default)

    def write(self, name: str, data: Any) -> None:
        _write(self.root / f"{name}.json", data)


class Space:
    """What one user keeps: their stores, their address, their destinations. In their folder (`root`), or, given
    `key`, `documents`, `artifacts` and `conversations`, wherever those are (cloud_store.py)."""

    def __init__(self, root: Path | None, vault: Vault | None, *, limit: int = 100, max_destinations: int = 10, key: str | None = None,
                 documents: Any = None, artifacts: Any = None, conversations: Any = None, skills: Any = None):
        self.root = root
        self.key = key or (root.name if root is not None else "")
        self.vault = vault
        self.max_destinations = max_destinations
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
        """Keeps their verified address (for their schedules, which run without them), when it changed."""
        account = {"email": user.verified_email, "name": user.name}
        if self.account != account:
            self.documents.write("account", account)

    # --- the example each of their conversations started from (« from Sales overview ») ---

    def sources(self) -> dict:
        """{conversation id: the title of the recorded example it went on from}."""
        return self.documents.read("sources", {})

    def set_source(self, conversation_id: str, source: str | None) -> None:
        with self.lock:
            sources = self.sources()
            if source and sources.get(conversation_id) != source:
                self.documents.write("sources", {**sources, conversation_id: source})
            elif not source and conversation_id in sources:
                self.documents.write("sources", {key: value for key, value in sources.items() if key != conversation_id})

    # --- their destinations ---

    def _entries(self) -> list[dict]:
        return self.documents.read("destinations", [])

    def destinations(self) -> list[dict]:
        """What the page sees: id, name, kind, channel, the address masked. Never the address."""
        return [{"id": entry["id"], "name": entry["name"], "kind": entry["kind"], "channel": CHANNELS.get(entry["kind"], entry["kind"]),
                 "address": entry.get("masked", "")} for entry in self._entries()]

    def add_destination(self, name: Any, kind: Any, url: Any) -> dict:
        if self.vault is None:
            raise DestinationError("Destinations are off on this server: BIC_DESTINATIONS_KEY is not set")
        if not isinstance(name, str) or not NAME.match(name.strip()):
            raise DestinationError("A name of 1 to 60 letters, digits and spaces")
        if kind not in WEBHOOKS:
            raise DestinationError(f"A destination is one of {', '.join(CHANNELS.values())}")
        try:
            ChatWebhook.of(kind, url)  # checks the address: https, a host of the channel
            url = url.strip()
        except ChannelError as error:
            raise DestinationError(str(error)) from None
        with self.lock:
            entries = self._entries()
            if len(entries) >= self.max_destinations:
                raise DestinationError(f"{self.max_destinations} destinations at most: delete one first")
            if any(entry["name"].lower() == name.strip().lower() for entry in entries):
                raise DestinationError("You already have a destination of that name")
            entry = {"id": secrets.token_hex(8), "name": name.strip(), "kind": kind, "url": self.vault.seal(url), "masked": masked(url)}
            self.documents.write("destinations", [*entries, entry])
        return next(item for item in self.destinations() if item["id"] == entry["id"])

    def delete_destination(self, destination_id: Any) -> bool:
        with self.lock:
            entries = self._entries()
            kept = [entry for entry in entries if entry["id"] != destination_id]
            if len(kept) == len(entries):
                return False
            self.documents.write("destinations", kept)
            return True

    def channel(self, destination_id: Any) -> Any:
        """The channel of a destination, its address decrypted for this send only."""
        entry = next((entry for entry in self._entries() if entry["id"] == destination_id), None)
        if entry is None:
            raise DestinationError("No such destination")
        if self.vault is None:
            raise DestinationError("Destinations are off on this server: BIC_DESTINATIONS_KEY is not set")
        try:
            url = self.vault.open(entry["url"])
        except Exception:  # noqa: BLE001 - another key: the address cannot be read
            raise DestinationError("This destination cannot be read with the key of the server: add it again") from None
        return ChatWebhook.of(entry["kind"], url, name=entry["name"])


class Spaces:
    """The folders of the users, under `root` (STORE_DIR/users); or, with `db` (cloud_store.Datastore), their
    entities in that database."""

    def __init__(self, root: Path | None = None, vault: Vault | None = None, *, db: Any = None, **options: Any):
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
