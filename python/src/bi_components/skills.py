"""Skills: markdown documents that teach the model a specific kind of analysis, and where they are kept.

    from bi_components import FileSystemSkillStore, MemorySkillStore, Skill, Skills

    certified = FileSystemSkillStore("skills", read_only=True)    # skills/<name>/SKILL.md, kept in Git
    personal = MemorySkillStore()                                  # or FileSystemSkillStore("data/skills/ana")
    personal.save(Skill.write("weekly-review", "Review the week: revenue, orders and their changes.", "1. ..."))
    skills = Skills(certified=certified, personal=personal)       # create_mcp_server(..., skills=skills)
    skills.list()              # summaries of both, without their body; a certified one wins a name
    skills.get("weekly-review").markdown

A skill is a `SKILL.md` as the Agent Skills convention writes it: a YAML front matter with its `name` (a slug: lowercase
letters, digits and single hyphens, 64 characters at most) and its `description` (when to use it, 1024 characters
at most), then its instructions in markdown. The model reads the descriptions (listed in the instructions of the MCP
server), and the whole document with the tool `get_skill` when a question calls for it.

Two kinds of stores, and no rights here: a certified store, read-only, a folder kept in Git and read by every user;
a personal store, writable, which the host gives each user (`Skills(personal=lambda: store_of(current_user()))`).
Who may read or share a personal skill is the host's decision, as is who may edit the certified folder (a review).
A personal skill never shadows a certified one: saving one under a certified name is refused (`SkillError`).

A skill keeps its latest text only, with `updated_at`: the history of a certified skill is that of Git; a personal
one is rewritten as a whole. Another storage (a database): a subclass of `SkillStore` writes four primitives
(`read`, `write`, `names`, `remove`); `get`, `save`, `list` and `delete` come with the base class.
Synchronous: call them from a thread in an async server.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import tempfile
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Callable, Union

from .errors import SkillError
from .store import _now

__all__ = ["Skill", "SkillSummary", "SkillStore", "MemorySkillStore", "FileSystemSkillStore", "Skills", "SKILL_FILE"]

SKILL_FILE = "SKILL.md"
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
MAX_NAME = 64
MAX_DESCRIPTION = 1024
MAX_MARKDOWN = 100_000
_FRONT_MATTER = re.compile(r"\A---[ \t]*\n(.*?)\n---[ \t]*(?:\n|\Z)", re.DOTALL)
_KEY = re.compile(r"([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]+(.*)|[ \t]*)\Z")


def _check_name(value: Any) -> str:
    """`value` when it is the name of a skill: 1 to 64 lowercase letters, digits and single hyphens, neither first
    nor last (`churn-analysis`). Raises `SkillError` otherwise."""
    if not isinstance(value, str) or len(value) > MAX_NAME or not NAME.fullmatch(value):
        raise SkillError(f"The name of a skill is 1 to {MAX_NAME} lowercase letters, digits and single hyphens "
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
            raise SkillError(f"The {key} of the front matter is not a closed double-quoted text") from None
        return str(found)
    if value.startswith("'"):
        if len(value) < 2 or not value.endswith("'"):
            raise SkillError(f"The {key} of the front matter is not a closed single-quoted text")
        return value[1:-1].replace("''", "'")
    value = re.sub(r"[ \t]+#.*\Z", "", value)   # a comment
    return " ".join([value, *(line.strip() for line in lines)]).strip()   # a plain scalar may go on indented lines


def _front_matter(text: str) -> tuple[dict[str, str], str]:
    """The top-level scalars of the front matter and the body after it. Nested keys (`metadata:`) are kept in the
    document, not read."""
    found = _FRONT_MATTER.match(text)
    if found is None:
        raise SkillError("A skill starts with its front matter: ---, then name: and description:, then ---")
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
                raise SkillError(f"The front matter has a line that is not key: value: {line[:80]!r}")
            close()
            current, following = (match[1], match[2] or ""), []
    close()
    return fields, text[found.end():]


@dataclass(frozen=True)
class Skill:
    """A skill: its `name`, its `description`, the whole document (`markdown`: the front matter, then the body) and
    when it was saved (`updated_at`, given by its store). `Skill.parse(markdown)` reads a SKILL.md;
    `Skill.write(name, description, body)` writes one. Both check it (`SkillError`), and so does `Skill(...)`: the
    name and the description are those of the front matter.
    Extension points: none (a frozen dataclass)."""

    name: str
    description: str
    markdown: str
    updated_at: str = ""

    def __post_init__(self) -> None:
        if not isinstance(self.markdown, str):
            raise SkillError("The markdown of a skill is a text")
        if len(self.markdown) > MAX_MARKDOWN:
            raise SkillError(f"A skill is at most {MAX_MARKDOWN:,} characters, got {len(self.markdown):,}")
        fields, body = _front_matter(self.markdown.replace("\r\n", "\n").lstrip("﻿"))
        name, description = fields.get("name"), (fields.get("description") or "").strip()
        _check_name(name)
        if not description:
            raise SkillError(f"The skill {name} has no description: say in its front matter when to use it")
        if len(description) > MAX_DESCRIPTION:
            raise SkillError(f"The description of a skill is at most {MAX_DESCRIPTION} characters, got {len(description)}")
        if not body.strip():
            raise SkillError(f"The skill {name} has no instructions after its front matter")
        if (self.name, self.description) != (name, description):
            raise SkillError(f"The skill is named {self.name!r} with the description {self.description[:80]!r}, "
                             f"its front matter says {name!r} and {description[:80]!r}")

    @property
    def body(self) -> str:
        """The instructions: the document after its front matter."""
        return _front_matter(self.markdown.replace("\r\n", "\n").lstrip("﻿"))[1].strip()

    @classmethod
    def parse(cls, markdown: str, *, updated_at: str = "") -> Skill:
        """The skill a SKILL.md holds. Raises `SkillError`: no front matter, a name that is no slug, no description,
        no body."""
        if not isinstance(markdown, str):
            raise SkillError("The markdown of a skill is a text")
        fields, _ = _front_matter(markdown.replace("\r\n", "\n").lstrip("﻿"))
        return cls(name=_check_name(fields.get("name")), description=(fields.get("description") or "").strip(),
                   markdown=markdown, updated_at=updated_at)

    @classmethod
    def write(cls, name: str, description: str, body: str) -> Skill:
        """A new skill: its SKILL.md written from its name, its description (on one line) and its body, markdown
        without front matter. Raises `SkillError`."""
        _check_name(name)
        if not isinstance(description, str) or not isinstance(body, str):
            raise SkillError("The description and the body of a skill are texts")
        description = " ".join(description.split())
        if _FRONT_MATTER.match(body.replace("\r\n", "\n").lstrip()):
            raise SkillError("Give the body of the skill without its front matter: the name and the description are given apart")
        markdown = f"---\nname: {name}\ndescription: {json.dumps(description, ensure_ascii=False)}\n---\n\n{body.strip()}\n"
        return cls(name=name, description=description, markdown=markdown)


@dataclass(frozen=True)
class SkillSummary:
    """What `list()` gives of a skill, without its body: its `name`, `description`, `updated_at`, and `certified`,
    when it comes from the certified store of `Skills` (False from a store alone).
    Extension points: none (a value)."""

    name: str
    description: str
    updated_at: str = ""
    certified: bool = False

    def to_dict(self) -> dict:
        return {"name": self.name, "description": self.description, "updated_at": self.updated_at, "certified": self.certified}

    @classmethod
    def of(cls, skill: Skill, *, certified: bool = False) -> SkillSummary:
        return cls(skill.name, skill.description, skill.updated_at, certified)


class SkillStore(ABC):
    """The skills of a folder, of a person, of a database: the latest text of each, by name. The methods of the store
    (`get`, `save`, `list`, `delete`) are written once, here: they check the names, refuse to write in a read-only
    store, set `updated_at`. Subclass it for another storage with four primitives, never called with an unchecked
    name, and never called by an application.

    Extension points, the primitives a subclass writes: `read`, `write`, `names`, `remove`; `summaries` (every
    summary, read from each skill by default: override it to read an index); `read_only` (True: `save` and `delete`
    refuse); and `now`, the time of a save, to override for fixed times (tests, recordings)."""

    read_only: bool = False

    def now(self) -> str:
        """The time of a save (`updated_at`), in UTC to the second: `2026-12-13T09:30:00Z`."""
        return _now()

    # --- the primitives: what a subclass writes ---

    @abstractmethod
    def read(self, name: str) -> Skill | None:
        """The skill, or None."""

    @abstractmethod
    def write(self, skill: Skill) -> None:
        """Writes the skill (it replaces the one of the same name), with its `updated_at`."""

    @abstractmethod
    def names(self) -> list[str]:
        """The names of the skills, in any order."""

    @abstractmethod
    def remove(self, name: str) -> bool:
        """Deletes the skill. False when there was none."""

    def summaries(self) -> list[SkillSummary]:
        """A summary of each skill, in any order: read from each skill by default."""
        return [SkillSummary.of(skill) for skill in (self.read(name) for name in self.names() if NAME.fullmatch(name)) if skill]

    # --- the methods of the store ---

    def get(self, name: str) -> Skill | None:
        """The skill, or None. Raises `SkillError` for a name that is no slug."""
        return self.read(_check_name(name))

    def save(self, skill: Skill) -> Skill:
        """Saves the skill (it replaces the one of the same name) and returns it with its `updated_at`. Raises
        `SkillError` in a read-only store."""
        if not isinstance(skill, Skill):
            raise TypeError("save takes a Skill: Skill.write(name, description, body), or Skill.parse(markdown)")
        if self.read_only:
            raise SkillError("This store of skills is read-only")
        saved = replace(skill, updated_at=self.now())
        self.write(saved)
        return saved

    def list(self) -> list[SkillSummary]:
        """A summary of each skill (`SkillSummary`: no body), by name. `get()` reads the document."""
        return sorted(self.summaries(), key=lambda summary: summary.name)

    def delete(self, name: str) -> bool:
        """Deletes the skill. False when there was none; `SkillError` in a read-only store."""
        _check_name(name)
        if self.read_only:
            raise SkillError("This store of skills is read-only")
        return self.remove(name)


class MemorySkillStore(SkillStore):
    """Skills in memory, for tests, demos and one person's session: lost at a restart. `skills`: the skills to start
    with; `read_only=True` makes a certified store of them.
    Extension points: those of `SkillStore`."""

    def __init__(self, skills: tuple[Skill, ...] | list[Skill] = (), *, read_only: bool = False):
        self._skills: dict[str, Skill] = {}
        self._lock = threading.Lock()
        for skill in skills:
            self.write(replace(skill, updated_at=skill.updated_at or self.now()))
        self.read_only = read_only

    def read(self, name: str) -> Skill | None:
        return self._skills.get(name)

    def write(self, skill: Skill) -> None:
        with self._lock:
            self._skills[skill.name] = skill

    def names(self) -> list[str]:
        return list(self._skills)

    def remove(self, name: str) -> bool:
        with self._lock:
            return self._skills.pop(name, None) is not None


class FileSystemSkillStore(SkillStore):
    """Skills in a folder, as the Agent Skills convention lays them out: one folder per skill, named as the skill,
    with its `SKILL.md`.

        <root>/<name>/SKILL.md      the front matter (name, description), then the instructions

    Other files of a skill's folder (scripts, references) stay there, unread. A SKILL.md whose name is not that of
    its folder is refused (`SkillError`), as is a document without front matter: a certified folder checked by its
    tests fails there, not in a conversation. `updated_at` is the time the file was last written.
    `read_only=True`: the certified store, a folder kept in Git; `save` and `delete` refuse. Writable, a SKILL.md is
    written to a temporary file, then renamed: a reader never sees half a file; of two writers, the last wins.
    Extension points: those of `SkillStore`."""

    def __init__(self, root: str | os.PathLike, *, read_only: bool = False):
        self.root = Path(root)
        self.read_only = read_only
        if not read_only:
            self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, name: str) -> Path:
        return self.root / _check_name(name) / SKILL_FILE

    def read(self, name: str) -> Skill | None:
        path = self._path(name)
        try:
            text = path.read_text(encoding="utf-8")
            changed = path.stat().st_mtime
        except (FileNotFoundError, NotADirectoryError):
            return None
        try:
            skill = Skill.parse(text, updated_at=datetime.datetime.fromtimestamp(int(changed), datetime.timezone.utc)
                                .isoformat().replace("+00:00", "Z"))
        except SkillError as error:
            raise SkillError(f"{path}: {error}") from None
        if skill.name != name:
            raise SkillError(f"{path}: the skill is named {skill.name!r}, its folder {name!r}: give them the same name")
        return skill

    def write(self, skill: Skill) -> None:
        folder = self.root / _check_name(skill.name)
        folder.mkdir(parents=True, exist_ok=True)
        descriptor, temporary = tempfile.mkstemp(prefix=".tmp-", suffix=".part", dir=folder)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8") as file:
                file.write(skill.markdown)
            if skill.updated_at:   # the time of the file is the updated_at the store gave
                stamp = datetime.datetime.fromisoformat(skill.updated_at.replace("Z", "+00:00")).timestamp()
                os.utime(temporary, (stamp, stamp))
            os.replace(temporary, folder / SKILL_FILE)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise

    def names(self) -> list[str]:
        if not self.root.is_dir():
            return []
        return [folder.name for folder in self.root.iterdir() if NAME.fullmatch(folder.name) and (folder / SKILL_FILE).is_file()]

    def remove(self, name: str) -> bool:
        path = self._path(name)
        try:
            path.unlink()
        except FileNotFoundError:
            return False
        try:
            path.parent.rmdir()   # only when nothing else is left in it
        except OSError:
            pass
        return True


_Personal = Union[SkillStore, Callable[[], Union[SkillStore, None]], None]


class Skills:
    """The skills of a server: a `certified` store, read-only (a folder kept in Git, the same for everyone), and a
    `personal` store, writable: a `SkillStore`, or a function that gives the store of whoever calls (read at each
    call, as `rights()`; None: that caller has none). Either may be None. `create_mcp_server(..., skills=skills)`
    gives the model `get_skill`, and `save_skill` with a personal store.

    A certified skill wins its name: `get` gives it, `list` leaves out a personal one of the same name, and `save`
    refuses that name (`SkillError`). The two never mix under one name, so a model, and a person, always know which
    one they read.
    Extension points: none (a value); the stores are yours."""

    def __init__(self, *, certified: SkillStore | None = None, personal: _Personal = None):
        if certified is not None and not isinstance(certified, SkillStore):
            raise TypeError("certified is a SkillStore: FileSystemSkillStore(folder, read_only=True)")
        if personal is not None and not isinstance(personal, SkillStore) and not callable(personal):
            raise TypeError("personal is a SkillStore, or a function that gives the store of whoever calls")
        if isinstance(personal, SkillStore) and personal.read_only:
            raise TypeError("personal is a writable SkillStore: save_skill writes in it")
        self.certified = certified
        self.personal = personal

    @property
    def writable(self) -> bool:
        """True when skills may be saved: a personal store is given."""
        return self.personal is not None

    def personal_store(self) -> SkillStore | None:
        """The personal store of whoever calls: the store given, or what the function gives now."""
        store = self.personal if self.personal is None or isinstance(self.personal, SkillStore) else self.personal()
        if store is not None and (not isinstance(store, SkillStore) or store.read_only):
            raise TypeError("personal() gives a writable SkillStore, or None")
        return store

    def list(self) -> list[SkillSummary]:
        """The certified skills (`certified=True`), then the personal ones of whoever calls whose name no certified
        skill has, each by name."""
        certified = [replace(summary, certified=True) for summary in self.certified.list()] if self.certified else []
        taken = {summary.name for summary in certified}
        personal = self.personal_store()
        return [*certified, *(summary for summary in (personal.list() if personal else []) if summary.name not in taken)]

    def get(self, name: str) -> Skill | None:
        """The certified skill of that name, else the personal one of whoever calls; None when neither has it."""
        _check_name(name)
        found = self.certified.get(name) if self.certified else None
        if found is None:
            personal = self.personal_store()
            found = personal.get(name) if personal else None
        return found

    def is_certified(self, name: str) -> bool:
        return self.certified is not None and self.certified.get(_check_name(name)) is not None

    def save(self, skill: Skill) -> Skill:
        """Saves a personal skill of whoever calls (it replaces theirs of the same name). Raises `SkillError` when
        there is no personal store, or a certified skill has that name."""
        personal = self.personal_store()
        if personal is None:
            raise SkillError("No skill can be saved here: this server keeps no skill of yours")
        if self.is_certified(skill.name):
            raise SkillError(f"{skill.name} is the name of a certified skill: choose another name")
        return personal.save(skill)

    def listing(self) -> str:
        """The skills of whoever calls, one per line, `- name (certified): description`; "No skill yet." without any:
        what get_skill gives without a name."""
        return "\n".join(_lines(self.list(), marked=True)) or "No skill yet."

    def instructions(self, *, caller: bool = False) -> str:
        """What the model is told of the skills, after the instructions of the server: what a skill is, then one line
        per skill, `- name: description`. Empty when there is no certified skill and no personal store.

        - `caller=False` (the instructions of the MCP server, fixed for every caller): the certified skills only, and,
          with a personal store, that get_skill without a name lists them all and save_skill keeps one.
        - `caller=True` (the prompt of `Agent`, at each turn): the certified skills and the personal ones of whoever
          calls, read now."""
        summaries = self.list() if caller else [replace(summary, certified=True) for summary in self.certified.list()] if self.certified else []
        if not summaries and self.personal is None:
            return ""
        lines = [("Skills: documents that teach a specific kind of analysis. When a question calls for one, read it "
                  "with get_skill first, then follow it."), *_lines(summaries, marked=False)]
        if self.personal is not None and not caller:
            lines.append("The person may have skills of their own: get_skill without a name lists every skill.")
        if self.personal is not None:
            lines.append("When the person asks to keep a way of analysing for later, save it as a skill with save_skill.")
        return "\n".join(lines)


def _lines(summaries: list[SkillSummary], *, marked: bool) -> list[str]:
    """The one rendering of a list of skills: `- name: description`, `(certified)` after the name when `marked`."""
    return [f"- {summary.name}{' (certified)' if marked and summary.certified else ''}: {' '.join(summary.description.split())}"
            for summary in summaries]
