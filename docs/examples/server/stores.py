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
import re
import shutil
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from bi_components import Artifact, FileSystemArtifactStore, FileSystemConversationStore, FileSystemSkillStore, Skill, SkillStore
from bi_components.skills import SkillSummary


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


def find_artifact(store: Any, artifact: str, version: int | None = None) -> Any:
    """A version of an artifact asked by a page: None when there is none, or when `artifact` is not an id."""
    try:
        return store.get(artifact, version)
    except ValueError:
        return None


def artifact_json(saved: Any) -> dict:
    """What the page of an artifact and the API give of a saved version: its id, version, title, HTML, author, date."""
    return {"id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html, "author": saved.author, "created_at": saved.created_at}


# --- the Artifacts view of the playground: a card per dashboard, the conversation it comes from, its outline and its
# outputs ---

# The components a card draws, by the kind of their glyph; the others (filters, sources, outputs) are not drawn
OUTLINE_KINDS = {
    "score-card": "kpi", "line-chart": "line", "area-chart": "line", "bar-chart": "bar", "bar-chart-grid": "bar",
    "histogram-chart": "bar", "waterfall-chart": "bar", "funnel-chart": "bar", "pie-chart": "pie", "doughnut-chart": "pie",
    "scatter-chart": "scatter", "data-table": "table", "heatmap-chart": "table", "measures-explorer": "table", "bi-markdown": "text",
}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
ARTIFACT_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")


class _Outline(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self.stack: list[dict] = []
        self.run: tuple[int, list] | None = None   # consecutive score-cards share a row (layout.css): (depth, row)

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        parent = self.stack[-1] if self.stack else None
        # A tab group shows its first panel: what the others hold is not drawn
        hidden = bool(parent and parent["hidden"])
        if parent and parent["tag"] == "tab-group":
            parent["panels"] += 1
            hidden = hidden or parent["panels"] > 1
        row = next((entry["row"] for entry in reversed(self.stack) if entry["row"] is not None), None)
        kind = OUTLINE_KINDS.get(tag)
        run = self.run if self.run is not None and self.run[0] == len(self.stack) else None
        self.run = None
        if kind and not hidden:
            if row is not None:
                row.append(kind)
            elif run is not None and kind == "kpi":
                run[1].append(kind)
                self.run = run
            else:
                self.rows.append([kind])
                self.run = (len(self.stack), self.rows[-1]) if kind == "kpi" else None
        if tag in VOID:
            return
        entry = {"tag": tag, "hidden": hidden, "panels": 0, "row": None}
        if tag == "bi-row" and not hidden:
            entry["row"] = []
            self.rows.append(entry["row"])
        self.stack.append(entry)

    def handle_startendtag(self, tag: str, attrs: Any) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in VOID and self.stack and self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_endtag(self, tag: str) -> None:
        if any(entry["tag"] == tag for entry in self.stack):
            while self.stack.pop()["tag"] != tag:
                pass


def outline(html: str, *, rows: int = 4, per_row: int = 4) -> list[list[str]]:
    """The outline of a dashboard, drawn on its card in the Artifacts view: its first `rows` rows, each the kinds of
    its components (kpi, line, bar, pie, scatter, table, text). Read from the HTML: no query, no frame."""
    parser = _Outline()
    try:
        parser.feed(html or "")
        parser.close()
    except Exception:  # noqa: BLE001 - an outline is a nicety: a dashboard it cannot read has none
        return []
    return [row[:per_row] for row in parser.rows if row][:rows]


# The kinds of the outputs, in the order of the filter of the Artifacts view (that of the tabs of the outputs)
OUTPUT_KINDS = ("email", "teams", "slack", "google_chat", "xlsx", "png")


def output_kinds(html: str) -> list[str]:
    """The kinds of the outputs a dashboard declares (`Artifact.outputs`), once each, in the order of OUTPUT_KINDS:
    the filter of the Artifacts view. None: a dashboard for the web only."""
    try:
        declared = {output["kind"] for output in Artifact(html=html or "").outputs}
    except Exception:  # noqa: BLE001 - like the outline: a dashboard it cannot read declares nothing
        return []
    return [kind for kind in OUTPUT_KINDS if kind in declared]


def artifact_links(messages: Any) -> list[dict]:
    """The dashboards of a conversation of the page, from its `artifact` parts: `{"id", "version", "outline", "outputs"}`, the
    latest version of each, in the order they first appear. Kept with the conversation (Conversation.artifacts), so
    that the Artifacts view reads the list of the conversations only."""
    found: dict[str, dict] = {}
    for message in messages if isinstance(messages, list) else []:
        for part in message.get("parts") or [] if isinstance(message, dict) else []:
            if not isinstance(part, dict) or part.get("type") != "artifact" or not isinstance(part.get("id"), str) or not ARTIFACT_ID.fullmatch(part["id"]):
                continue
            version = part.get("version") if isinstance(part.get("version"), int) and not isinstance(part.get("version"), bool) else 1
            if version >= found.get(part["id"], {}).get("version", 0):
                html = str(part.get("html") or "")
                found[part["id"]] = {"id": part["id"], "version": version, "outline": outline(html), "outputs": output_kinds(html)}
    return list(found.values())


def artifact_card(summary: Any, conversation: Any = None, shape: list | None = None, outputs: list | None = None) -> dict:
    """A card of the Artifacts view: an artifact (an ArtifactSummary), the conversation it comes from (a
    ConversationSummary, or None), its outline and the kinds of its outputs (output_kinds)."""
    return {"id": summary.id, "title": summary.title, "version": summary.version, "created_at": summary.created_at,
            "updated_at": summary.updated_at, "conversation": {"id": conversation.id, "title": conversation.title} if conversation is not None else None,
            "outline": shape or [], "outputs": [kind for kind in OUTPUT_KINDS if kind in (outputs or [])]}


def artifact_cards(artifacts: Any, conversations: Any, *, limit: int | None = None, only_linked: bool = False) -> list[dict]:
    """The cards of the artifacts of a store (`ArtifactStore`), the most recent first, each with the most recent
    conversation of `conversations` (`ConversationStore`) that holds it: the list of each store, nothing else read.
    `only_linked`: those of a conversation only. The outline and the outputs are those kept with the conversation."""
    links: dict[str, tuple] = {}
    for summary in conversations.list(limit=limit):
        for link in summary.artifacts:
            if isinstance(link, dict) and isinstance(link.get("id"), str):
                links.setdefault(link["id"], (summary, link))
    cards = []
    for item in artifacts.list(limit=limit):
        conversation, link = links.get(item.id, (None, {}))
        if conversation is not None or not only_linked:
            cards.append(artifact_card(item, conversation, link.get("outline"), link.get("outputs")))
    return cards


# --- the skills of the playground (bi_components.skills): certified, demo, and each user's own ---
#
#   skills/<name>/SKILL.md          certified: reviewed in a pull request, read-only, the same for everyone
#   data/skills/<name>/SKILL.md     the demo skills: not certified, read-only, shown to everyone, as the examples
#                                   that are not certified (« Shared demos »)
#   each user's own                 their personal skills: in their folder (accounts.py), or in the database
#                                   (cloud_store.DatastoreSkillStore); only they read and write them
#
# The model of a signed-in user reads the certified ones and, as personal, theirs and the demo ones (PersonalSkills).

CERTIFIED_SKILLS = Path(__file__).resolve().parent / "skills"
DEMO_SKILLS = SEED / "skills"


def certified_skills(folder: Path = CERTIFIED_SKILLS) -> FileSystemSkillStore:
    return FileSystemSkillStore(folder, read_only=True)


def demo_skills(folder: Path = DEMO_SKILLS) -> FileSystemSkillStore:
    return FileSystemSkillStore(folder, read_only=True)


class PersonalSkills(SkillStore):
    """The personal skills of one user as the model reads them: their own store, then the demo skills (read-only,
    everyone's) for a name they have none of. save_skill writes in their store only, and a skill of theirs of the
    same name as a demo one is theirs to read; they delete theirs only."""

    def __init__(self, own: SkillStore, shared: SkillStore | None = None):
        self.own = own
        self.shared = shared

    def read(self, name: str) -> Skill | None:
        found = self.own.read(name)
        return found if found is not None or self.shared is None else self.shared.read(name)

    def write(self, skill: Skill) -> None:
        self.own.write(skill)

    def names(self) -> list[str]:
        return list(dict.fromkeys([*self.own.names(), *(self.shared.names() if self.shared is not None else [])]))

    def remove(self, name: str) -> bool:
        return self.own.remove(name)

    def summaries(self) -> list[SkillSummary]:
        mine = self.own.summaries()
        taken = {summary.name for summary in mine}
        return [*mine, *(summary for summary in (self.shared.summaries() if self.shared is not None else []) if summary.name not in taken)]


SKILL_KINDS = ("mine", "certified", "demo")


def skill_card(summary: SkillSummary | Skill, kind: str) -> dict:
    """A skill as the Skills view lists it: its name, description, date, and `kind`: "certified", "demo" (shared, not
    certified) or "mine" (the user's own)."""
    return {"name": summary.name, "description": summary.description, "updated_at": summary.updated_at, "kind": kind,
            "certified": kind == "certified"}


def skill_json(skill: Skill, kind: str) -> dict:
    """A skill as the page shows it: its card, its whole markdown and its body (the instructions, without the front
    matter), which the page renders as text, escaped."""
    return {**skill_card(skill, kind), "markdown": skill.markdown, "body": skill.body}
