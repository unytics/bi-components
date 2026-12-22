# Skills

`bi_components.skills`: markdown documents that teach the model a kind of analysis, and their stores, read by id, in layers. Guide: [A conversational app](../../guides/chat-kit.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Skills and their stores { #skills }
A skill is a markdown document that teaches the model a specific kind of analysis, as the [Agent Skills](https://agentskills.io) convention writes it: a `SKILL.md` (`SKILL_FILE`) whose YAML front matter gives its `name` (a slug: lowercase letters, digits and single hyphens, 64 characters at most) and its `description` (when to use it, 1024 at most), then its instructions. Its store gives it an `id`, an opaque text: two skills of the same name may coexist, and the model reads one by its id. `bi_components.skills` reads and writes them, and keeps them in stores; who may read or write a skill stays with your application, in the store it gives each request ([`Caller`](conversation.md#caller)).

``` python
# bi_components
@dataclass(frozen=True)
class Skill:
    name: str; description: str; markdown: str; updated_at: str = ""
    id: str | None = None; owner: str | None = None; metadata: dict = {}
    body: str                                          # the markdown after its front matter
    @classmethod
    def parse(cls, markdown, *, updated_at="", id=None, owner=None, metadata=None) -> Skill
    @classmethod
    def write(cls, name, description, body, *, id=None) -> Skill
@dataclass(frozen=True)
class SkillSummary:
    id: str; name: str; description: str; updated_at: str = ""
    owner: str | None = None; metadata: dict = {}; actions: tuple = (); shares: tuple = ()
    label: str                                         # metadata["label"], or ""
class SkillStore:
    def get(self, skill_id) -> Skill | None
    def save(self, skill) -> Skill                     # a new id when skill.id is None; Forbidden in a read-only store
    def list(self) -> list[SkillSummary]               # by name, then id
    def delete(self, skill_id) -> bool
    # the extension points: read, write, ids, remove; summaries(), read_only, writable(id),
    # read_sharing, write_sharing, new_id(), now()
MemorySkillStore(skills=(), *, read_only=False)
FileSystemSkillStore(root, *, read_only=False, owner=None, metadata=None, prefix="")
LayeredSkillStore(*layers)                             # read-only layers first, then the writable one
```

```
skills/                          # the reviewed skills, kept in Git: the folder is the id
  churn-analysis/SKILL.md
  margins/SKILL.md
```

```python
from bi_components import Caller, FileSystemSkillStore, LayeredSkillStore, Skill

reviewed = FileSystemSkillStore("skills", read_only=True, metadata={"label": "Certified"})   # skills/<id>/SKILL.md
mine = FileSystemSkillStore("data/skills/ana", owner="ana@example.com")                       # theirs, writable
skills = LayeredSkillStore(reviewed, mine)
saved = skills.save(Skill.write("weekly-review", "Review the week: revenue, orders, and what changed.",
                                "1. Read revenue by day for the last two weeks.\n2. Compare the weeks."))
[(summary.id, summary.name, summary.label) for summary in skills.list()]
# [("churn-analysis", "churn-analysis", "Certified", ()), ..., (saved.id, "weekly-review", "", ("edit", "delete"))]
skills.get(saved.id).markdown      # the whole SKILL.md, front matter included
Caller(rights=None, user="ana@example.com", skills=skills)    # what this person reads, for one request
```

`Skill.parse(markdown)` reads a SKILL.md and `Skill.write(name, description, body)` writes one (`body`: markdown without front matter; `id`, to replace the skill of that id when saved); both raise [`Invalid`](errors.md) (a `SkillError` of `bi_components.errors`) with what is wrong: no front matter, a name that is no slug, no description, no instructions. Other keys of the front matter (`license`, `metadata`) stay in the document, unread.

**The MCP server.** [`create_mcp_server`](conversation.md#mcp) and [`create_chat_app`](conversation.md#chat) have the tools of the skills when `tools` names them (`SKILL_TOOLS`; `tools=TOOLS`: the four that read data and the two of the skills). Each reads the store of whoever calls, `caller(request).skills`:

<div class="py-api" markdown>

| | |
|---|---|
| `get_skill(id)` | The markdown of the skill. Without an id, the list of the skills of the caller, one line each: `- name (id: X, Label): description`; an unknown id is refused with that list. A caller without `skills` is told none is kept. |
| `save_skill(name, description, markdown, id=None)` | Without `id`, a new skill of the caller (its `owner` is `caller.user`); with `id`, replaces that skill. A skill they may not write (`Forbidden`, a read-only layer) is refused, and the model is told to save it as a new one. A caller without a writable store is told none can be saved. |
| The instructions of the server | The same for every caller (a client such as Claude reads them once): they end with `Skills: ...`, that `get_skill` without an id lists the skills of the person, and, with `save_skill`, that it keeps one. No skill is listed. |
| The prompt of `Agent` | The instructions of the server, with one line per skill of whoever calls (`- name (id: X, Label): description`), read at each turn, so the model knows when to call `get_skill`. `caller_instructions(server)` (`bi_components.mcp`) gives that text, for a prompt of yours. |
| No skill tool | `tools` without `get_skill`: the instructions are those of a server without skills, to the byte. |

</div>

```python
from bi_components import Caller
from bi_components.mcp import TOOLS, create_mcp_server

mcp = create_mcp_server(engine, caller=lambda request: Caller(rights=None, user="ana@example.com", skills=skills),
                        tools=TOOLS)
print(mcp.instructions)          # ends with "Skills: ..."
```

**Layers.** `LayeredSkillStore(reviewed, demos, mine)` reads several stores as one: a skill is read from the first layer that has its id, `list()` gives the skills of every layer. The last layer, when it is writable, is where `save` writes; a skill whose id a read-only layer holds is not written or deleted (`Forbidden`: save it as a new one, without its id). A read-only store (`read_only=True`) raises `Forbidden` on `save` and `delete`: a folder kept in Git changes through your review. No rights and no notion of certification here: a label (`metadata={"label": "Certified"}`) is yours, shown to the model and in `SkillSummary.label` as it is.

**Ids.** Opaque, as those of [artifacts](artifacts.md#artifactstore): 1 to 128 lowercase letters, digits, `.`, `-` and `_`, starting with a letter or a digit, not ending with `.`, never `/`; another text raises `Invalid`. A new skill gets 16 random hexadecimal digits (`new_id()`). In a folder, the folder of a skill is its id; `prefix="git."` gives its ids a prefix (`git.churn-analysis`), to tell them from those of another layer. In `MemorySkillStore(skills)`, a skill given without an id gets its name.

**One text per skill.** A store keeps the latest text of each skill, with `updated_at`: the history of a skill kept in Git is that of Git, and a personal one is short enough to be rewritten whole. `list()` gives a `SkillSummary` of each (`id`, `name`, `description`, `updated_at`, `owner`, `metadata`, `actions`), by name then id, without its body; skills are few, so there is no page.

**A storage of yours** (a database): a subclass of `SkillStore` writes `read(skill_id)`, `write(skill)`, `ids()` and `remove(skill_id)`, and may override `summaries()` to read an index, and `read_sharing(skill_id)` and `write_sharing(skill_id, sharing)` to share them; `get`, `save`, `list` and `delete` come with the base class, which checks the ids (never a path), gives a new skill its id and owner, and sets `updated_at` (`new_id()` and `now()`, to override for fixed ids and times). What each person may do is not its business: see [Policy](artifacts.md#policy), and `SkillAccess(caller)`, the skills as this person sees them (`list`, `get`, `save`, `delete`, `sharing`, `share`, `unshare`, `transfer`), which the tools and the routes use. In a folder, a `SKILL.md` is written to a temporary file then renamed; its `updated_at` is the time of the file; `owner` and `metadata` of the store are given to each skill read. A `SKILL.md` without its front matter is refused, with its path: test your folder with `FileSystemSkillStore("skills", read_only=True).list()`.
