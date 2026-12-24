"""Where the outputs of a dashboard are sent, by whom, and what was sent: the destinations people add and share
(`DestinationStore`), those the host gives each person (`PersonalDestination`), a send (`send_artifact`), and its log
(`SendLog`). The channels that send are those of `bi_components.channels`.

    def caller(request) -> Caller:
        user = request.user
        return Caller(rights=rights_of(user), user=user.email, artifacts=artifacts, policy=Rules(),
                      destinations=FileSystemDestinationStore("data/destinations", vault=FernetVault(KEY)),
                      personal_destinations=[PersonalDestination("email", "My email", SmtpEmail("smtp.example.com", "bi@example.com", user.email))],
                      sends=FileSystemSendLog("data/sends"))

    send_artifact(person, engine, artifact_id, [{"output": "teams", "destination": destination_id}])

The address of a webhook is a secret: whoever has it posts to the channel. It goes to the store once, sealed by the
vault, and is read back on the server for a send only (`get_secret`): never in a list, an answer, a message or a log.
"""

from __future__ import annotations

import json
import re
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, replace
from email.message import EmailMessage
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Iterable, Protocol

from .channels import WEBHOOKS, CardOutput, Channel, ChatWebhook, EmailOutput, SendResult
from .contract import CONTRACT, _is_contract, _show_contract
from .errors import ChannelError, Forbidden, Invalid, NotFound
from .policy import ArtifactAccess, _Access
from .store import SHARING, Share, Sharing, _check_id, _new_id, _now, _read_sharing, _Shared, _write

if TYPE_CHECKING:
    from .caller import Caller

__all__ = ["Destination", "DestinationAccess", "DestinationStore", "FernetVault", "FileSystemDestinationStore", "FileSystemSendLog",
           "MemoryDestinationStore", "MemorySendLog", "PersonalDestination", "SendLog", "SendRecord", "Vault", "send_artifact"]

# The outputs each kind of destination takes: its own card for a channel, the files too for an email
OUTPUTS_OF = {"teams": ("teams",), "slack": ("slack",), "google_chat": ("google_chat",), "email": ("email", "xlsx", "png")}
LABELS = {**{kind: channel.label for kind, channel in WEBHOOKS.items()}, "email": "Email"}
MAX_NAME = 60
MAX_DELIVERIES = 20
MAX_EMAILS = 50


# --- the destinations people add ---

@dataclass(frozen=True)
class Destination:
    """A place the outputs go to, without its secret: `id`, `name`, `kind` (teams, slack, google_chat: a webhook),
    `address` (masked: its host and its last characters), `owner`, `created_at`, its `shares`, and `actions`: what the
    person who reads it may do, set by `DestinationAccess`. Extension points: none (a value)."""

    id: str
    name: str
    kind: str
    address: str = ""
    owner: str | None = None
    created_at: str = ""
    actions: tuple = ()
    shares: tuple[Share, ...] = ()

    def to_dict(self) -> dict:
        """What a store keeps of it, beside its secret and its sharing."""
        return {"contract": CONTRACT, "id": self.id, "name": self.name, "kind": self.kind, "address": self.address, "owner": self.owner, "created_at": self.created_at}

    @classmethod
    def from_dict(cls, data: dict) -> Destination:
        """From `to_dict`. Raises `Invalid` for another contract."""
        if not _is_contract(data.get("contract")):
            raise Invalid(f"A destination kept with contract {_show_contract(data.get('contract'))[:50]}: this version of BI Components reads contract {CONTRACT}")
        return cls(data["id"], data["name"], data["kind"], data.get("address") or "", data.get("owner"), data.get("created_at") or "")


class Vault(Protocol):
    """What seals the secrets a store keeps: `seal(text) -> text`, `open(sealed) -> text`. Yours calls your key service."""

    def seal(self, text: str) -> str: ...

    def open(self, sealed: str) -> str: ...


class FernetVault:
    """A `Vault` on one key of yours (`cryptography`: AES-128-CBC and HMAC-SHA256), `Fernet.generate_key()`, kept in the
    secrets of the server and never beside the data. Extension points: none."""

    def __init__(self, key: str | bytes):
        from cryptography.fernet import Fernet

        self._fernet = Fernet(key)

    def seal(self, text: str) -> str:
        return self._fernet.encrypt(text.encode()).decode("ascii")

    def open(self, sealed: str) -> str:
        return self._fernet.decrypt(sealed.encode("ascii")).decode()


def _masked(url: str) -> str:
    from urllib.parse import urlsplit

    return f"{urlsplit(url).hostname}/…{url[-4:]}"


def _checked_name(name: Any) -> str:
    text = " ".join(name.split()) if isinstance(name, str) else ""
    if not text or len(text) > MAX_NAME or not text.isprintable():
        raise Invalid(f"A destination has a name of 1 to {MAX_NAME} characters")
    return text


def _checked_url(kind: Any, url: Any) -> str:
    """The address of a webhook of that channel. Raises `Invalid`, never with the address."""
    if kind not in WEBHOOKS:
        raise Invalid(f"A destination is one of {', '.join(WEBHOOKS)}")
    try:
        ChatWebhook.of(kind, url)
    except ChannelError as error:
        raise Invalid(str(error)) from None
    return url.strip()


class DestinationStore(_Shared):
    """Where the destinations are kept, one store for everyone (`Caller.destinations`): it keeps, `Caller.policy`
    decides.

    Extension points, what a subclass writes: `read(id)` (a `Destination`, or None), `ids()`, `write(destination, secret)`
    (`secret` None: the one it has stays), `remove(id)` (whether there was one) and `get_secret(id)`; to share them,
    `read_sharing` and `write_sharing`; and `new_id` and `now`."""

    @abstractmethod
    def read(self, destination_id: str) -> Destination | None:
        """The destination, or None."""

    @abstractmethod
    def ids(self) -> Iterable[str]:
        """The id of each destination."""

    @abstractmethod
    def write(self, destination: Destination, secret: str | None) -> None:
        """Keeps a destination and its secret, sealed: the address of the webhook. None: its secret does not change."""

    @abstractmethod
    def remove(self, destination_id: str) -> bool:
        """Removes a destination, its secret and its sharing; whether there was one."""

    @abstractmethod
    def get_secret(self, destination_id: str) -> str:
        """The address of the webhook, for a send. Raises `NotFound` when there is none, `Invalid` when it cannot be read."""

    def new_id(self) -> str:
        return _new_id()

    def now(self) -> str:
        return _now()

    def get(self, destination_id: str) -> Destination | None:
        """The destination with its owner and its shares, or None. Raises `Invalid` for a text that is no id."""
        found = self.read(_check_id(destination_id))
        sharing = self.read_sharing(destination_id) if found is not None else None
        return replace(found, owner=sharing.owner, shares=sharing.shares) if sharing is not None else found

    def summary(self, destination_id: str) -> Destination | None:
        return self.get(destination_id)

    def list(self) -> list[Destination]:
        """Every destination, by name."""
        return sorted(filter(None, (self.get(one) for one in self.ids())), key=lambda one: (one.name.lower(), one.id))

    def add(self, name: str, kind: str, url: str, *, owner: str | None) -> Destination:
        """Adds a webhook of a channel (teams, slack, google_chat). Raises `Invalid` for a name or an address refused."""
        name, url = _checked_name(name), _checked_url(kind, url)
        added = Destination(self.new_id(), name, kind, _masked(url), owner, self.now())
        self.write(added, url)
        return added

    def update(self, destination_id: str, *, name: str | None = None, url: str | None = None) -> Destination:
        """Changes its name, its address, or both. Raises `NotFound`, `Invalid`."""
        current = self.read(_check_id(destination_id))
        if current is None:
            raise NotFound("No such destination")
        if name is not None:
            current = replace(current, name=_checked_name(name))
        if url is not None:
            url = _checked_url(current.kind, url)
            current = replace(current, address=_masked(url))
        self.write(current, url)
        return self.get(destination_id) or current

    def delete(self, destination_id: str) -> bool:
        """Deletes it: whether there was one."""
        return self.remove(_check_id(destination_id))


class MemoryDestinationStore(DestinationStore):
    """The destinations in memory: tests, demos. Extension points: those of `DestinationStore`."""

    def __init__(self) -> None:
        self._kept: dict[str, Destination] = {}
        self._secrets: dict[str, str] = {}
        self._sharing: dict[str, Sharing] = {}

    def read(self, destination_id: str) -> Destination | None:
        return self._kept.get(destination_id)

    def ids(self) -> list[str]:
        return list(self._kept)

    def write(self, destination: Destination, secret: str | None) -> None:
        self._kept[destination.id] = destination
        if secret is not None:
            self._secrets[destination.id] = secret

    def remove(self, destination_id: str) -> bool:
        self._secrets.pop(destination_id, None)
        self._sharing.pop(destination_id, None)
        return self._kept.pop(destination_id, None) is not None

    def get_secret(self, destination_id: str) -> str:
        if destination_id not in self._secrets:
            raise NotFound("No such destination")
        return self._secrets[destination_id]

    def read_sharing(self, destination_id: str) -> Sharing | None:
        return self._sharing.get(destination_id)

    def write_sharing(self, destination_id: str, sharing: Sharing) -> None:
        self._sharing[destination_id] = sharing


class FileSystemDestinationStore(DestinationStore):
    """The destinations in a folder, their addresses sealed by `vault` (required: `FernetVault(key)`, or yours):

        <root>/<id>/destination.json   its name, its channel, its masked address, and `secret`, sealed
        <root>/<id>/sharing.json       its owner and its shares, once shared or transferred

    Extension points: those of `DestinationStore`."""

    def __init__(self, root: str | Path, *, vault: Vault):
        if not callable(getattr(vault, "seal", None)) or not callable(getattr(vault, "open", None)):
            raise TypeError("vault seals the addresses of the webhooks: FernetVault(key), or an object with seal(text) and open(sealed)")
        self.root = Path(root)
        self.vault = vault

    def _path(self, destination_id: str) -> Path:
        return self.root / _check_id(destination_id) / "destination.json"

    def _data(self, destination_id: str) -> dict | None:
        try:
            return json.loads(self._path(destination_id).read_text(encoding="utf-8"))
        except (FileNotFoundError, NotADirectoryError):
            return None

    def read(self, destination_id: str) -> Destination | None:
        data = self._data(destination_id)
        return Destination.from_dict(data) if data is not None else None

    def ids(self) -> list[str]:
        return sorted(path.parent.name for path in self.root.glob("*/destination.json"))

    def write(self, destination: Destination, secret: str | None) -> None:
        sealed = self.vault.seal(secret) if secret is not None else (self._data(destination.id) or {}).get("secret")
        path = self._path(destination.id)
        path.parent.mkdir(parents=True, exist_ok=True)
        _write(path, {**destination.to_dict(), "secret": sealed})

    def remove(self, destination_id: str) -> bool:
        path = self._path(destination_id)
        try:
            path.unlink()
        except FileNotFoundError:
            return False
        path.with_name(SHARING).unlink(missing_ok=True)
        try:
            path.parent.rmdir()
        except OSError:   # another file of the host in it
            pass
        return True

    def get_secret(self, destination_id: str) -> str:
        data = self._data(destination_id)
        if data is None:
            raise NotFound("No such destination")
        try:
            return self.vault.open(data["secret"])
        except Exception:  # noqa: BLE001 - another key: said without its detail
            raise Invalid("The address of this destination cannot be read with the key of the server: give it again") from None

    def read_sharing(self, destination_id: str) -> Sharing | None:
        return _read_sharing(self._path(destination_id).with_name(SHARING))

    def write_sharing(self, destination_id: str, sharing: Sharing) -> None:
        _write(self._path(destination_id).with_name(SHARING), sharing.to_dict())


# --- those the host gives each person ---

@dataclass(frozen=True)
class PersonalDestination:
    """A destination the host gives a person, always there, never shared: « My email », « Me on Teams »
    (`Caller.personal_destinations`). `channel` delivers: a channel of `bi_components.channels` made for them
    (`SmtpEmail(..., to=user.email)`, `TeamsBot(...)`), a `Channel` of yours whose `send(output)` answers a `SendResult`,
    or a function that makes it, called for a send only. `kind`: teams, slack, google_chat or email, that of the channel by
    default. `off`: why nothing can be sent to it, shown to the person. Extension points: none (a value)."""

    id: str
    name: str
    channel: Channel | Callable[[], Channel] | None = None
    kind: str = ""
    address: str = ""
    off: str | None = None

    def __post_init__(self) -> None:
        _check_id(self.id)
        if not self.kind:
            object.__setattr__(self, "kind", getattr(self.channel, "kind", ""))
        if self.kind not in OUTPUTS_OF:
            raise TypeError(f"PersonalDestination {self.id}: kind is one of {', '.join(OUTPUTS_OF)}, what it takes")
        if self.off is None and not isinstance(self.channel, Channel) and not callable(self.channel):
            raise TypeError(f"PersonalDestination {self.id}: channel is a Channel (bi_components.channels), or a function that makes it")


class DestinationAccess(_Access):
    """The destinations as a person sees them: `DestinationAccess(caller)`: theirs and those shared with them, then those
    the host gives them. Each method asks `caller.policy` first, and raises `NotFound`, `Forbidden`, `Invalid` or
    `QuotaExceeded`. Extension points: none (the policy is)."""

    what = "destination"
    seen = None   # any action shows it

    def __init__(self, person: Caller):
        self.personal = {one.id: one for one in person.personal_destinations}
        if person.destinations is None and not self.personal and person.email_list is None:
            raise NotFound("No destination is kept here for this person")
        self.person, self.store, self.policy = person, person.destinations, person.policy

    def summary(self, object_id: str, action: str | None = None) -> Destination:
        """The destination with its `actions`; `action` None: whatever they may do with it."""
        if object_id in self.personal:
            if action not in (None, "use"):
                raise Forbidden("This destination is given by the application: it does not change")
            one = self.personal[object_id]
            return Destination(one.id, one.name, one.kind, one.address, self.person.user, actions=("use",))
        if self.store is None:
            raise NotFound("No such destination")
        return super().summary(object_id, action)

    def may_add(self) -> bool:
        """Whether the person may add a destination (`Policy.may_add_destination`), of one channel at least."""
        return self.store is not None and bool(self.policy.may_add_destination(self.person)) and bool(self.kinds())

    def kinds(self) -> tuple[str, ...]:
        """The channels the person may add a destination of (`Policy.destination_kinds`)."""
        given = self.policy.destination_kinds(self.person)
        if isinstance(given, str) or not set(given := tuple(given)) <= set(WEBHOOKS):
            raise ValueError(f"Policy.destination_kinds gives a list of {', '.join(WEBHOOKS)}, not {given!r}"[:200])
        return tuple(kind for kind in WEBHOOKS if kind in given)

    def _validate(self, kind: str, url: str) -> None:
        address = _checked_url(kind, url)
        if kind not in (kinds := self.kinds()):
            raise Invalid(f"{LABELS[kind]} is not one of your channels: {', '.join(LABELS[one] for one in kinds) or 'none'}")
        self.policy.validate_destination(self.person, kind, address)

    def list(self) -> list[Destination]:
        """Those the host gives them, then those of the store they may do something with."""
        return [*(self.summary(one) for one in self.personal), *(self._seen(self.store.list()) if self.store is not None else ())]

    def off(self, destination_id: str) -> str | None:
        """Why nothing can be sent to it, or None."""
        return self.personal[destination_id].off if destination_id in self.personal else None

    def level(self, destination: Destination) -> str | None:
        """The label of the level the person has on it; None for its owner, and for whom the policy alone lets in."""
        if destination.id in self.personal or destination.owner == self.person.user:
            return None
        given = {share.level for share in destination.shares if share.principal in self.person.principals}
        return next((level.label for level in self.policy.levels(destination) if level.id in given), None)

    def is_personal(self, destination_id: str) -> bool:
        return destination_id in self.personal

    def add(self, name: str, kind: str, url: str) -> Destination:
        """Adds a webhook, theirs."""
        if not self.may_add():
            raise Forbidden("You may not add a destination")
        self._validate(kind, url)
        return self.summary(self.store.add(name, kind, url, owner=self.person.user).id)

    def update(self, destination_id: str, *, name: str | None = None, url: str | None = None) -> Destination:
        """Changes its name or its address (`edit`)."""
        current = self.summary(destination_id, "edit")
        if url is not None:
            self._validate(current.kind, url)
        self.store.update(destination_id, name=name, url=url)
        return self.summary(destination_id)

    def channel(self, destination_id: str) -> Channel:
        """What sends to it (`use`), its secret read now. Raises `Invalid` when it is off."""
        found = self.summary(destination_id, "use")
        if destination_id in self.personal:
            one = self.personal[destination_id]
            if one.off is not None:
                raise Invalid(one.off)
            return one.channel if isinstance(one.channel, Channel) else one.channel()
        return ChatWebhook.of(found.kind, self.store.get_secret(destination_id), name=found.name)

    def test(self, destination_id: str) -> SendRecord:
        """Sends it a sample (`use`), counted and logged as a test."""
        found = self.summary(destination_id, "use")
        self.policy.check_quota(self.person, "test", 1)
        record = SendRecord(at=_now(), action="test", person=self.person.user, rights_of=None, artifact=None, version=None, title="",
                            output=found.kind, destination=found.id, destination_name=found.name, kind=found.kind)
        return _sent(self.person, record, lambda: self.channel(found.id), _sample(found.kind))


def _sample(kind: str) -> Any:
    text = "This is a test: this destination works."
    if kind == "email":
        message = EmailMessage()
        message["Subject"] = "Test"
        message.set_content(text)
        message.add_alternative(f"<p>{text}</p>", subtype="html")
        return EmailOutput(name="email", subject="Test", preheader=None, html=f"<p>{text}</p>", text=text, images=[], attachments=[], eml=bytes(message))
    payload = {
        "slack": {"text": text},
        "google_chat": {"text": text},
        "teams": {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "content": {
            "$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard", "version": "1.4",
            "body": [{"type": "TextBlock", "text": text, "wrap": True}]}}]},
    }[kind]
    return CardOutput(name=kind, kind=kind, card={}, payload=payload, size=0)


# --- the log ---

@dataclass(frozen=True)
class SendRecord:
    """One send, as the log keeps it: when (`at`), `action` (send, scheduled_send, or test: a sample to a destination), who asked (`person`), with whose rights the
    figures were read (`rights_of`), the artifact, its version and its title, the `output`, the destination (its id, its
    name and its kind, never its address), whether it was sent (`ok`) and the `message`.
    Extension points: none (a value)."""

    at: str
    action: str
    person: str | None
    rights_of: str | None
    artifact: str | None
    version: int | None
    title: str
    output: str
    destination: str
    destination_name: str
    kind: str
    ok: bool = False
    message: str = ""

    def to_dict(self) -> dict:
        return {"contract": CONTRACT, **{name: getattr(self, name) for name in self.__dataclass_fields__}}

    @classmethod
    def from_dict(cls, data: dict) -> SendRecord:
        """From `to_dict`. Raises `Invalid` for another contract."""
        if not _is_contract(data.get("contract")):
            raise Invalid(f"A send logged with contract {_show_contract(data.get('contract'))[:50]}: this version of BI Components reads contract {CONTRACT}")
        return cls(**{name: data[name] for name in cls.__dataclass_fields__})


class SendLog(ABC):
    """What was sent (`Caller.sends`). Extension points, what a subclass writes: `write(record)` and
    `list(artifact_id, *, limit)`."""

    @abstractmethod
    def write(self, record: SendRecord) -> None:
        """Keeps one send, once done."""

    @abstractmethod
    def list(self, artifact_id: str, *, limit: int = 50) -> list[SendRecord]:
        """The sends of an artifact, the most recent first."""


class MemorySendLog(SendLog):
    """The sends in memory (`records`): tests, demos. Extension points: those of `SendLog`."""

    def __init__(self) -> None:
        self.records: list[SendRecord] = []

    def write(self, record: SendRecord) -> None:
        self.records.append(record)

    def list(self, artifact_id: str, *, limit: int = 50) -> list[SendRecord]:
        return [one for one in reversed(self.records) if one.artifact == artifact_id][:limit]


class FileSystemSendLog(SendLog):
    """The sends in a folder, a line of JSON each: `<root>/<artifact id>.jsonl`, and `_tests.jsonl` for the samples sent
    to a destination. Extension points: those of `SendLog`."""

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self._lock = threading.Lock()

    def write(self, record: SendRecord) -> None:
        name = _check_id(record.artifact) if record.artifact is not None else "_tests"
        with self._lock:
            self.root.mkdir(parents=True, exist_ok=True)
            with (self.root / f"{name}.jsonl").open("a", encoding="utf-8") as file:
                file.write(json.dumps(record.to_dict(), ensure_ascii=False) + "\n")

    def list(self, artifact_id: str, *, limit: int = 50) -> list[SendRecord]:
        try:
            lines = (self.root / f"{_check_id(artifact_id)}.jsonl").read_text(encoding="utf-8").splitlines()
        except FileNotFoundError:
            return []
        return [SendRecord.from_dict(json.loads(line)) for line in reversed(lines[-limit:])]


# --- a send ---

@dataclass(frozen=True)
class _Target:
    """An output and where it goes, checked: a destination, or a list of `emails`."""

    output: str
    destination: str
    name: str
    kind: str
    open: Callable[[], Channel]
    emails: tuple[str, ...] = ()


def _checked_emails(given: Any) -> tuple[str, ...]:
    emails = tuple(dict.fromkeys(one.strip() for one in given if isinstance(one, str))) if isinstance(given, (list, tuple)) else ()
    if not emails or len(emails) > MAX_EMAILS:
        raise Invalid(f"Give 1 to {MAX_EMAILS} email addresses")
    wrong = next((one for one in emails if len(one) > 254 or not re.fullmatch(r"[^\s@,;<>\"]+@[^\s@,;<>\"]+\.[^\s@,;<>\"]+", one)), None)
    if wrong is not None:
        raise Invalid(f"{wrong[:80]!r} is not an email address")
    return emails


def _target(person: Caller, access: DestinationAccess, saved: Any, item: Any) -> _Target:
    """A delivery `{"output", "destination"}` or `{"output", "emails"}` of a person, checked now. Raises `Invalid`,
    `NotFound`, `Forbidden`."""
    outputs = {output["name"]: output for output in saved.outputs}
    name = item.get("output") if isinstance(item, dict) else None
    output = outputs.get(name) if isinstance(name, str) else None
    if output is None:
        raise Invalid(f"This page has no such output: it has {', '.join(outputs) or 'none'}")
    if "emails" in item:
        ArtifactAccess(person).summary(saved.id, "email_list")
        emails = _checked_emails(item["emails"])
        if output["kind"] not in OUTPUTS_OF["email"]:
            raise Invalid(f"The {name} output does not go to an email")
        person.policy.validate_recipients(person, list(emails))
        return _Target(name, "", "1 address" if len(emails) == 1 else f"{len(emails)} addresses", "email", lambda: person.email_list(list(emails)), emails)
    destination = access.summary(_check_id(item.get("destination")), "use")
    if output["kind"] not in OUTPUTS_OF[destination.kind]:
        raise Invalid(f"The {name} output does not go to {destination.name}")
    if access.off(destination.id) is not None:
        raise Invalid(str(access.off(destination.id)))
    return _Target(name, destination.id, destination.name, destination.kind, lambda: access.channel(destination.id))


def _log(person: Caller, record: SendRecord) -> SendRecord:
    if person.sends is not None:
        person.sends.write(record)
    return record


def _sent(person: Caller, record: SendRecord, channel: Callable[[], Channel], output: Any) -> SendRecord:
    """Sends one output and logs it: what became of it, never an exception, nor the address."""
    try:
        result = channel().send(output)
    except (Invalid, NotFound, Forbidden) as error:
        result = SendResult(False, str(error))
    except Exception as error:  # noqa: BLE001 - a channel that fails does not stop the others
        result = SendResult(False, f"Could not send ({type(error).__name__})")
    return _log(person, replace(record, ok=result.ok, message=result.message))


def send_artifact(person: Caller, engine: Any, artifact_id: str, deliveries: Iterable[dict], *, version: int | None = None,
                  **render_options: Any) -> list[SendRecord]:
    """Sends outputs of an artifact now: rendered once on this server with the rights of `person`, each output to its
    destination: `[{"output", "destination"}]` (the name of an output, its id or its kind, and the id of a destination),
    or `{"output", "emails": [...]}` (`email_list`). `version`: the latest by default. `render_options` go to `Artifact.render`
    (`link`, `lang`, `timezone`, `components`...). Each message says first who sent it (`note`: a text of yours, or "").

    One `SendRecord` per delivery, in order: an output that cannot be rendered or a channel that refuses does not stop
    the others. Raises, before anything is rendered or sent, `Forbidden` (the policy: `send` on the artifact, `use` on
    each destination), `NotFound`, `Invalid` (an output the page has not, or that does not go there) and
    `QuotaExceeded`."""
    if "test" in render_options:
        raise TypeError("send_artifact has no test: it sends, to whoever is chosen")
    artifacts, access = ArtifactAccess(person), DestinationAccess(person)
    artifacts.summary(artifact_id, "send")
    saved = artifacts.get(artifact_id, version)
    given = list(deliveries) if isinstance(deliveries, (list, tuple)) else []
    if not given or len(given) > MAX_DELIVERIES:
        raise Invalid(f"Choose 1 to {MAX_DELIVERIES} destinations")
    targets = [_target(person, access, saved, item) for item in given]
    person.policy.check_quota(person, "send", len(targets))
    return _deliver(person, engine, saved, targets, "send", render_options)


def _deliver(person: Caller, engine: Any, saved: Any, targets: list[_Target], action: str, render_options: dict) -> list[SendRecord]:
    """Renders a version once with the rights of `person`, then sends each output: a record each, logged."""
    failure, rendered = "", None
    whose = person.rights_of or person.user
    note = {"by": person.user, "scheduled": action == "scheduled_send", "rights_of": whose if whose != person.user else None} if person.user is not None else None
    try:
        rendered = saved.render(engine, rights=person.rights, outputs=list(dict.fromkeys(one.output for one in targets)), **{"note": note, **render_options})
    except Exception as error:  # noqa: BLE001 - said in each record; the detail is for the log of the server
        import logging

        logging.getLogger("bi_components.destinations").warning("The outputs of %s could not be rendered", saved.id, exc_info=True)
        failure = f"The page could not be rendered ({type(error).__name__})"
    done = []
    for one in targets:
        record = SendRecord(at=_now(), action=action, person=person.user, rights_of=whose, artifact=saved.id, version=saved.version, title=saved.title,
                            output=one.output, destination=one.destination, destination_name=one.name, kind=one.kind)
        found = rendered.outputs.get(one.output) if rendered is not None else None
        wrong = failure or _errors(rendered, one.output) or ("" if found is not None else f"The {one.output} output was not rendered")
        done.append(_log(person, replace(record, message=wrong)) if wrong else _sent(person, record, one.open, found))
    return done


def _errors(rendered: Any, name: str) -> str:
    """Why an output of a render is not to be sent: the first message of its report when it has an error."""
    for entry in rendered.report.get("outputs", []) or []:
        if name in (entry.get("id"), entry.get("name")) and not entry.get("ok", True):
            words = [one.get("message") for one in entry.get("messages", []) if isinstance(one, dict) and one.get("message")]
            return f"The {name} output was not rendered" + (f": {words[0]}" if words else "")
    return ""
