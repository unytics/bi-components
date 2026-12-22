"""Skills: markdown documents that teach the model a specific kind of analysis, and where they are kept.

    from bi_components import FileSystemSkillStore, LayeredSkillStore, MemorySkillStore, Skill

    reviewed = FileSystemSkillStore("skills", read_only=True, metadata={"label": "Certified"})   # kept in Git
    mine = FileSystemSkillStore(f"data/skills/{user_id}", owner=user_email)                     # theirs, writable
    skills = LayeredSkillStore(reviewed, mine)       # Caller(..., skills=skills): what this person reads
    saved = skills.save(Skill.write("weekly-review", "Review the week: revenue, orders and their changes.", "1. ..."))
    skills.list()              # summaries of every layer, without their body: id, name, label, actions
    skills.get(saved.id).markdown

A skill is a `SKILL.md` as the Agent Skills convention writes it: a YAML front matter with its `name` (a slug: lowercase
letters, digits and single hyphens, 64 characters at most) and its `description` (when to use it, 1024 characters
at most), then its instructions in markdown. Its store gives it an `id`, an opaque text (`weekly-review`, the folder
of a skill kept in Git; 16 hexadecimal digits for a new one): two skills of the same name may coexist, and the model
reads one by its id (`get_skill`). The model is told the name, id, label and description of each skill of whoever
asks (`bi_components.agent`), and reads the whole document with `get_skill` when a question calls for it.

No rights here, and no notion of certification: the host gives each request the store of what that person reads
(`bi_components.Caller`); what they may do with each skill is decided by `Caller.policy` (`SkillAccess`). A label
(`metadata["label"]`: "Certified", "Promoted for ...") is the host's, shown as it is. `LayeredSkillStore` reads
several stores as one: read-only layers, then the writable one.

A skill keeps its latest text only, with `updated_at`: the history of a skill kept in Git is that of Git; a personal
one is rewritten as a whole. Another storage (a database): a subclass of `SkillStore` writes four primitives
(`read`, `write`, `ids`, `remove`); `get`, `save`, `list` and `delete` come with the base class.
Synchronous: call them from a thread in an async server.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import tempfile
import threading
from abc import abstractmethod
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

from .errors import Forbidden, Invalid, SkillError
from .store import ID, SHARING, Share, Sharing, _check_id, _new_id, _now, _read_sharing, _Shared, _write

__all__ = ["Skill", "SkillSummary", "SkillStore", "MemorySkillStore", "FileSystemSkillStore", "LayeredSkillStore",
           "SKILL_FILE", "skill_lines", "skills_instructions"]
SKILL_FILE = "SKILL.md"
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
MAX_NAME = 64
MAX_DESCRIPTION = 1024
MAX_MARKDOWN = 100_000
_FRONT_MATTER = re.compile(r"\A---[ \t]*\n(.*?)\n---[ \t]*(?:\n|\Z)", re.DOTALL)
_KEY = re.compile(r"([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]+(.*)|[ \t]*)\Z")


def _check_name(value: Any) -> str:
    """`value` when it is the name of a skill: 1 to 64 lowercase letters, digits and single hyphens, neither first
    nor last (`churn-analysis`). Raises `Invalid` otherwise."""
    if not isinstance(value, str) or len(value) > MAX_NAME or not NAME.fullmatch(value):
        raise Invalid(f"The name of a skill is 1 to {MAX_NAME} lowercase letters, digits and single hyphens "
                         f"(churn-analysis), got {str(value)[:80]!r}")
    return value


def _scalar(value: str, lines: list[str], key: str) -> str:
    """The value of `key: value` in the front matter: plain, quoted, or a block (`>` or `|`) of the indented lines."""
    value = value.strip()
    if value[:1] in (">", "|"):
        block = [line.strip() for line in lines]
        return (" " if value[0] == ">" else "\n").join(line for line in block if line or value[0] == "|").strip()
    if value.startswith('"'):
        try:
            found = json.loads(value)   # a YAML double-quoted scalar, as JSON writes it
        except ValueError:
            raise Invalid(f"The {key} of the front matter is not a closed double-quoted text") from None
        return str(found)
    if value.startswith("'"):
        if len(value) < 2 or not value.endswith("'"):
            raise Invalid(f"The {key} of the front matter is not a closed single-quoted text")
        return value[1:-1].replace("''", "'")
    value = re.sub(r"[ \t]+#.*\Z", "", value)   # a comment
    return " ".join([value, *(line.strip() for line in lines)]).strip()   # a plain scalar may go on indented lines


def _front_matter(text: str) -> tuple[dict[str, str], str]:
    """The top-level scalars of the front matter and the body after it. Nested keys (`metadata:`) are kept in the
    document, not read."""
    found = _FRONT_MATTER.match(text)
    if found is None:
        raise Invalid("A skill starts with its front matter: ---, then name: and description:, then ---")
    fields: dict[str, str] = {}
    current: tuple[str, str] | None = None
    following: list[str] = []

    def close() -> None:
        if current:
            key, value = current
            fields[key] = _scalar(value, following, key) if key in ("name", "description") else value

    for line in found[1].split("\n"):
        if not line.strip():
            following.append("")
        elif line[:1] in (" ", "\t") or line.startswith("- "):
            following.append(line)                       # the rest of a value, or a nested key: not read
        elif not line.startswith("#"):                   # a comment otherwise
            match = _KEY.match(line.rstrip())
            if match is None:
                raise Invalid(f"The front matter has a line that is not key: value: {line[:80]!r}")
            close()
            current, following = (match[1], match[2] or ""), []
    close()
    return fields, text[found.end():]


@dataclass(frozen=True)
class Skill:
    """A skill: its `name`, its `description`, the whole document (`markdown`: the front matter, then the body),
    and, given by its store, its `id` (an opaque text: two skills of the same name may coexist), whose skill it is
    (`owner`), when it was saved (`updated_at`) and the `metadata` of the host (`label`: "Certified", shown as it is).
    `Skill.parse(markdown)` reads a SKILL.md; `Skill.write(name, description, body)` writes one. Both check it
    (`Invalid`, a `SkillError`), and so does `Skill(...)`: the name and the description are those of the front matter.
    Extension points: none (a frozen dataclass)."""

    name: str
    description: str
    markdown: str
    updated_at: str = ""
    id: str | None = None
    owner: str | None = None
    metadata: dict = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.id is not None:
            _check_id(self.id)
        if not isinstance(self.metadata, dict):
            raise TypeError("metadata is a JSON object (a dict)")
        if not isinstance(self.markdown, str):
            raise Invalid("The markdown of a skill is a text")
        if len(self.markdown) > MAX_MARKDOWN:
            raise Invalid(f"A skill is at most {MAX_MARKDOWN:,} characters, got {len(self.markdown):,}")
        fields, body = _front_matter(self.markdown.replace("\r\n", "\n").lstrip("﻿"))
        name, description = fields.get("name"), (fields.get("description") or "").strip()
        _check_name(name)
        if not description:
            raise Invalid(f"The skill {name} has no description: say in its front matter when to use it")
        if len(description) > MAX_DESCRIPTION:
            raise Invalid(f"The description of a skill is at most {MAX_DESCRIPTION} characters, got {len(description)}")
        if not body.strip():
            raise Invalid(f"The skill {name} has no instructions after its front matter")
        if (self.name, self.description) != (name, description):
            raise Invalid(f"The skill is named {self.name!r} with the description {self.description[:80]!r}, "
                             f"its front matter says {name!r} and {description[:80]!r}")

    @property
    def body(self) -> str:
        """The instructions: the document after its front matter."""
        return _front_matter(self.markdown.replace("\r\n", "\n").lstrip("﻿"))[1].strip()

    @classmethod
    def parse(cls, markdown: str, *, updated_at: str = "", id: str | None = None, owner: str | None = None,
              metadata: dict | None = None) -> Skill:
        """The skill a SKILL.md holds. Raises `Invalid`: no front matter, a name that is no slug, no description,
        no body."""
        if not isinstance(markdown, str):
            raise Invalid("The markdown of a skill is a text")
        fields, _ = _front_matter(markdown.replace("\r\n", "\n").lstrip("﻿"))
        return cls(name=_check_name(fields.get("name")), description=(fields.get("description") or "").strip(),
                   markdown=markdown, updated_at=updated_at, id=id, owner=owner, metadata=dict(metadata or {}))

    @classmethod
    def write(cls, name: str, description: str, body: str, *, id: str | None = None) -> Skill:
        """A skill: its SKILL.md written from its name, its description (on one line) and its body, markdown
        without front matter; `id` to replace the skill of that id when saved, None for a new one. Raises `Invalid`."""
        _check_name(name)
        if not isinstance(description, str) or not isinstance(body, str):
            raise Invalid("The description and the body of a skill are texts")
        description = " ".join(description.split())
        if _FRONT_MATTER.match(body.replace("\r\n", "\n").lstrip()):
            raise Invalid("Give the body of the skill without its front matter: the name and the description are given apart")
        markdown = f"---\nname: {name}\ndescription: {json.dumps(description, ensure_ascii=False)}\n---\n\n{body.strip()}\n"
        return cls(name=name, description=description, markdown=markdown, id=id)


@dataclass(frozen=True)
class SkillSummary:
    """What `list()` gives of a skill, without its body: its `id`, `name`, `description`, `updated_at`, `owner`, the
    `metadata` of the host (`label`, shown as it is), its `shares` and `actions`: what the person who reads the list may
    do with it, as their `Policy` gives them (set by `SkillAccess`, empty from a store).
    Extension points: none (a value)."""

    id: str
    name: str
    description: str
    updated_at: str = ""
    owner: str | None = None
    metadata: dict = field(default_factory=dict)
    actions: tuple = ()
    shares: tuple[Share, ...] = ()

    def to_dict(self) -> dict:
        return {"id": self.id, "name": self.name, "shares": [share.to_dict() for share in self.shares], "description": self.description, "updated_at": self.updated_at,
                "owner": self.owner, "metadata": self.metadata, "actions": list(self.actions)}

    @property
    def label(self) -> str:
        """The label the host gives it (`metadata["label"]`, "Certified"), or ""."""
        label = self.metadata.get("label")
        return " ".join(label.split()) if isinstance(label, str) else ""

    @classmethod
    def of(cls, skill: Skill, sharing: Sharing | None = None) -> SkillSummary:
        if skill.id is None:
            raise ValueError("Only a saved skill (with its id) has a summary")
        return cls(skill.id, skill.name, skill.description, skill.updated_at,
                   sharing.owner if sharing is not None else skill.owner, dict(skill.metadata), shares=sharing.shares if sharing is not None else ())


class SkillStore(_Shared):
    """The skills a person reads: those of a folder, of a person, of a database, or several of them in layers
    (`LayeredSkillStore`), the latest text of each, by id. The methods of the store (`get`, `save`, `list`,
    `delete`) are written once, here: they check the ids, give a new skill its id and its owner, refuse to write in
    a read-only store, set `updated_at`. Subclass it for another storage with four primitives, never called with an
    unchecked id, and never called by an application.

    Extension points, the primitives a subclass writes: `read`, `write`, `ids`, `remove`; `summaries` (every
    summary, read from each skill by default: override it to read an index); `read_only` (True: `save` and `delete`
    raise `Forbidden`); `writable(id)`, for one skill; to share them, `read_sharing` and `write_sharing`; `new_id`, the id of a
    new skill; and `now`, the time of a save, to override for fixed ids and times (tests, recordings).

    A store keeps, it decides nothing: what a person sees and does is decided by `Caller.policy` (`SkillAccess`)."""

    read_only: bool = False

    def new_id(self) -> str:
        """The id of a new skill: 16 random hexadecimal digits. `save` takes another while the store has it."""
        return _new_id()

    def now(self) -> str:
        """The time of a save (`updated_at`), in UTC to the second: `2026-12-13T09:30:00Z`."""
        return _now()

    def writable(self, skill_id: str) -> bool:
        return not self.read_only

    # --- the primitives: what a subclass writes ---

    @abstractmethod
    def read(self, skill_id: str) -> Skill | None:
        """The skill (with its `id`), or None."""

    @abstractmethod
    def write(self, skill: Skill) -> None:
        """Writes the skill (it replaces the one of the same id), with its `id`, `owner` and `updated_at`."""

    @abstractmethod
    def ids(self) -> list[str]:
        """The ids of the skills, in any order."""

    @abstractmethod
    def remove(self, skill_id: str) -> bool:
        """Deletes the skill. False when there was none."""

    def summaries(self) -> list[SkillSummary]:
        """A summary of each skill, in any order: read from each skill by default."""
        return [SkillSummary.of(skill, self.read_sharing(skill.id)) for skill in (self.read(skill_id) for skill_id in self.ids() if ID.fullmatch(skill_id)) if skill]

    # --- the methods of the store ---

    def get(self, skill_id: str) -> Skill | None:
        """The skill, or None. Raises `Invalid` for a text that is no id."""
        found = self.read(_check_id(skill_id))
        sharing = self.read_sharing(skill_id) if found is not None else None
        return replace(found, owner=sharing.owner) if sharing is not None else found

    def summary(self, skill_id: str) -> SkillSummary | None:
        """The summary of a skill, with its owner and its shares; None when there is none."""
        found = self.read(_check_id(skill_id))
        return SkillSummary.of(found, self.read_sharing(skill_id)) if found is not None else None

    def save(self, skill: Skill) -> Skill:
        """Saves the skill and returns it with its `id`, `owner` and `updated_at`: a new skill under a new id when its
        `id` is None (its `owner` the one given), else the skill of that id, replaced (its owner kept; created with
        that id when there is none). Returns it as the store reads it back. Raises `Forbidden` in a read-only store,
        or when a primitive refuses."""
        if not isinstance(skill, Skill):
            raise TypeError("save takes a Skill: Skill.write(name, description, body), or Skill.parse(markdown)")
        if self.read_only:
            raise Forbidden("This store of skills is read-only: save the skill as a new one where you may write")
        if skill.id is None:
            skill_id = _check_id(self.new_id())
            while self.read(skill_id) is not None:
                skill_id = _check_id(self.new_id())
            owner = skill.owner
        else:
            skill_id = _check_id(skill.id)
            current = self.get(skill_id)
            owner = current.owner if current is not None else skill.owner
        saved = replace(skill, id=skill_id, owner=owner, updated_at=self.now())
        self.write(saved)
        return self.get(skill_id) or saved   # as the store keeps it (a folder gives its own owner and metadata)

    def list(self) -> list[SkillSummary]:
        """A summary of each skill (`SkillSummary`: no body), by name, then id. `get()` reads the document."""
        return sorted(self.summaries(), key=lambda summary: (summary.name, summary.id))

    def delete(self, skill_id: str) -> bool:
        """Deletes the skill. False when there was none; `Forbidden` in a read-only store."""
        _check_id(skill_id)
        if self.read_only:
            raise Forbidden("This store of skills is read-only")
        return self.remove(skill_id)


class MemorySkillStore(SkillStore):
    """Skills in memory, for tests, demos and one person's session: lost at a restart. `skills`: the skills to start
    with (a skill without an id gets its name as id); `read_only=True` makes a store everyone reads and nobody writes.
    Extension points: those of `SkillStore`."""

    def __init__(self, skills: tuple[Skill, ...] | list[Skill] = (), *, read_only: bool = False):
        self._skills: dict[str, Skill] = {}
        self._sharing: dict[str, Sharing] = {}
        self._lock = threading.Lock()
        for skill in skills:
            self.write(replace(skill, id=skill.id or skill.name, updated_at=skill.updated_at or self.now()))
        self.read_only = read_only

    def read(self, skill_id: str) -> Skill | None:
        return self._skills.get(skill_id)

    def write(self, skill: Skill) -> None:
        with self._lock:
            self._skills[skill.id] = skill

    def ids(self) -> list[str]:
        return list(self._skills)

    def read_sharing(self, skill_id: str) -> Sharing | None:
        return self._sharing.get(skill_id)

    def write_sharing(self, skill_id: str, sharing: Sharing) -> None:
        with self._lock:
            self._sharing[skill_id] = sharing

    def remove(self, skill_id: str) -> bool:
        with self._lock:
            self._sharing.pop(skill_id, None)
            return self._skills.pop(skill_id, None) is not None


class FileSystemSkillStore(SkillStore):
    """Skills in a folder, as the Agent Skills convention lays them out: one folder per skill, named as its id, with
    its `SKILL.md`.

        <root>/<id>/SKILL.md      the front matter (name, description), then the instructions
        <root>/<id>/sharing.json  {"contract", "owner", "shares"}: whose it is when it is not `owner`, once shared

    A folder kept in Git names its skills itself: `skills/weekly-review/SKILL.md` is the skill `weekly-review` (give
    the store a prefix of ids with `prefix="git."`: its id is then `git.weekly-review`); a skill saved without an id
    gets 16 random hexadecimal digits. Other files of a skill's folder (scripts, references) stay there, unread. A
    document without front matter is refused (`Invalid`): a folder checked by its tests fails there, not in a
    conversation. `updated_at` is the time the file was last written.

    - `read_only=True`: a folder everyone reads and nobody writes (kept in Git, reviewed in a pull request);
      `save` and `delete` raise `Forbidden`.
    - `owner`: whose skills these are (a personal folder), given to each skill read; None for a shared folder.
    - `metadata`: given to each skill read, `{"label": "Certified"}` for a reviewed folder.
    - `prefix`: what the id of a skill has before the name of its folder (`git.`), to tell its ids from others'.

    Writable, a SKILL.md is written to a temporary file, then renamed: a reader never sees half a file; of two
    writers, the last wins.
    Extension points: those of `SkillStore`."""

    def __init__(self, root: str | os.PathLike, *, read_only: bool = False, owner: str | None = None,
                 metadata: dict | None = None, prefix: str = ""):
        self.root = Path(root)
        self.read_only = read_only
        self.owner = owner
        self.metadata = dict(metadata or {})
        if prefix and not ID.fullmatch(f"{prefix}x"):
            raise ValueError(f"prefix starts an id: lowercase letters, digits, '.', '-' and '_', got {prefix!r}")
        self.prefix = prefix
        if not read_only:
            self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, skill_id: str) -> Path | None:
        """The SKILL.md of that id; None for an id of another store (without the prefix)."""
        if not _check_id(skill_id).startswith(self.prefix):
            return None
        folder = skill_id[len(self.prefix):]
        return self.root / _check_id(folder) / SKILL_FILE if folder else None

    def read(self, skill_id: str) -> Skill | None:
        path = self._path(skill_id)
        if path is None:
            return None
        try:
            text = path.read_text(encoding="utf-8")
            changed = path.stat().st_mtime
        except (FileNotFoundError, NotADirectoryError):
            return None
        try:
            return Skill.parse(text, updated_at=datetime.datetime.fromtimestamp(int(changed), datetime.timezone.utc)
                               .isoformat().replace("+00:00", "Z"), id=skill_id, owner=self.owner, metadata=self.metadata)
        except SkillError as error:
            raise Invalid(f"{path}: {error}") from None

    def write(self, skill: Skill) -> None:
        path = self._path(skill.id)
        if path is None:
            raise Invalid(f"The ids of this store start with {self.prefix!r}, got {skill.id!r}")
        folder = path.parent
        folder.mkdir(parents=True, exist_ok=True)
        descriptor, temporary = tempfile.mkstemp(prefix=".tmp-", suffix=".part", dir=folder)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8") as file:
                file.write(skill.markdown)
            if skill.updated_at:   # the time of the file is the updated_at the store gave
                stamp = datetime.datetime.fromisoformat(skill.updated_at.replace("Z", "+00:00")).timestamp()
                os.utime(temporary, (stamp, stamp))
            os.replace(temporary, path)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise
        if skill.owner not in (None, self.owner) and self.read_sharing(skill.id) is None:
            self.write_sharing(skill.id, Sharing(skill.owner))   # a folder of several people: SKILL.md has no owner

    def read_sharing(self, skill_id: str) -> Sharing | None:
        path = self._path(skill_id)
        return _read_sharing(path.with_name(SHARING)) if path is not None else None

    def write_sharing(self, skill_id: str, sharing: Sharing) -> None:
        _write(self._path(skill_id).with_name(SHARING), sharing.to_dict())

    def new_id(self) -> str:
        return f"{self.prefix}{_new_id()}"

    def ids(self) -> list[str]:
        if not self.root.is_dir():
            return []
        return [f"{self.prefix}{folder.name}" for folder in self.root.iterdir()
                if ID.fullmatch(folder.name) and (folder / SKILL_FILE).is_file()]

    def remove(self, skill_id: str) -> bool:
        path = self._path(skill_id)
        if path is None:
            return False
        try:
            path.unlink()
        except FileNotFoundError:
            return False
        path.with_name(SHARING).unlink(missing_ok=True)
        try:
            path.parent.rmdir()   # only when nothing else is left in it
        except OSError:
            pass
        return True


class LayeredSkillStore(SkillStore):
    """Several stores read as one: `LayeredSkillStore(reviewed, demos, personal)`. A skill is read from the first
    layer that has its id; `list` gives the skills of every layer (the first one of an id). The last layer, when it is
    writable, is where `save` writes; a skill of an id a read-only layer holds is not written (`Forbidden`: save it
    as a new one). Read-only layers first (a folder kept in Git, demos), then the writable one (the person's own).
    A skill is changed and shared only in the writable layer.
    Extension points: those of `SkillStore`; the layers are yours."""

    def __init__(self, *layers: SkillStore):
        if not layers or not all(isinstance(layer, SkillStore) for layer in layers):
            raise TypeError("LayeredSkillStore takes SkillStores: the read-only ones, then the writable one")
        self.layers = layers
        self.writable_store = None if layers[-1].read_only else layers[-1]
        self.read_only = self.writable_store is None

    def _layer(self, skill_id: str) -> SkillStore | None:
        return next((layer for layer in self.layers if layer.read(skill_id) is not None), None)

    def new_id(self) -> str:
        return self.writable_store.new_id() if self.writable_store is not None else _new_id()

    def read(self, skill_id: str) -> Skill | None:
        for layer in self.layers:
            found = layer.read(skill_id)
            if found is not None:
                return found
        return None

    def write(self, skill: Skill) -> None:
        layer = self._layer(skill.id)
        if self.writable_store is None or (layer is not None and layer is not self.writable_store):
            raise Forbidden(f"The skill {skill.id} is read-only: save it as a new skill (without its id)")
        self.writable_store.write(skill)

    def writable_layer(self, skill_id: str) -> SkillStore | None:
        """The layer where this skill can be changed, or None."""
        layer = self._layer(skill_id)
        return layer if layer is self.writable_store else None

    def ids(self) -> list[str]:
        return list(dict.fromkeys(skill_id for layer in self.layers for skill_id in layer.ids()))

    def remove(self, skill_id: str) -> bool:
        layer = self._layer(skill_id)
        if layer is None:
            return False
        if layer is not self.writable_store:
            raise Forbidden(f"The skill {skill_id} is read-only: it cannot be deleted here")
        return layer.remove(skill_id)

    def summaries(self) -> list[SkillSummary]:
        found: dict[str, SkillSummary] = {}
        for layer in self.layers:
            for summary in layer.summaries():
                found.setdefault(summary.id, summary)
        return list(found.values())

    def writable(self, skill_id: str) -> bool:
        return self.writable_layer(skill_id) is not None

    @property
    def shareable(self) -> bool:
        return self.writable_store is not None and self.writable_store.shareable

    def read_sharing(self, skill_id: str) -> Sharing | None:
        layer = self._layer(skill_id)
        return layer.read_sharing(skill_id) if layer is not None else None

    def write_sharing(self, skill_id: str, sharing: Sharing) -> None:
        layer = self.writable_layer(skill_id)
        if layer is None:
            raise Forbidden(f"The skill {skill_id} is read-only: it cannot be shared here")
        layer.write_sharing(skill_id, sharing)


def skill_lines(summaries: list[SkillSummary]) -> list[str]:
    """The one rendering of a list of skills, for the model: `- name (id: ..., label): description`."""
    lines = []
    for summary in summaries:
        detail = ", ".join(part for part in (f"id: {summary.id}", summary.label) if part)
        lines.append(f"- {summary.name} ({detail}): {' '.join(summary.description.split())}")
    return lines


def skills_instructions(summaries: list[SkillSummary] | None, *, writable: bool) -> str:
    """What the model is told of the skills, after the instructions of the server: what a skill is, then one line per
    skill (`summaries`: those of whoever asks; None: not listed, get_skill without an id lists them), and, when
    `writable`, that save_skill keeps one."""
    lines = ["Skills: documents that teach a specific kind of analysis. When a question calls for one, read it with "
             "get_skill(id) first, then follow it."]
    if summaries is None:
        lines.append("get_skill without an id lists the skills of the person.")
    else:
        lines.extend(skill_lines(summaries) or ["(No skill yet.)"])
    if writable:
        lines.append("When the person asks to keep a way of analysing for later, save it as a skill with save_skill.")
    return "\n".join(lines)
