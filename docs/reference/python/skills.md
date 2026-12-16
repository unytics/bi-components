# Skills

`bi_components.skills`: markdown documents that teach the model a kind of analysis, and their certified and personal stores. Guide: [A conversational app](../../guides/chat-kit.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Skills and their stores { #skills }
A skill is a markdown document that teaches the model a specific kind of analysis, as the [Agent Skills](https://agentskills.io) convention writes it: a `SKILL.md` (`SKILL_FILE`) whose YAML front matter gives its `name` (a slug: lowercase letters, digits and single hyphens, 64 characters at most) and its `description` (when to use it, 1024 at most), then its instructions. `bi_components.skills` reads and writes them, and keeps them in stores; the rights on who may read or share a skill stay with your application.

``` python
# bi_components; FileSystemSkillStore(root, *, read_only=False), MemorySkillStore(skills=(), *, read_only=False)
@dataclass(frozen=True)
class Skill:
    name: str; description: str; markdown: str; updated_at: str
    body: str                                          # the markdown after its front matter
    @classmethod
    def parse(cls, markdown, *, updated_at="") -> Skill
    @classmethod
    def write(cls, name, description, body) -> Skill
class SkillStore:
    def get(self, name) -> Skill | None
    def save(self, skill) -> Skill                     # SkillError in a read-only store
    def list(self) -> list[SkillSummary]               # name, description, updated_at, certified
    def delete(self, name) -> bool
    # the extension points: read, write, names, remove; summaries(), read_only, now()
class Skills:
    def __init__(self, *, certified=None, personal=None)   # personal: a store, or a function that gives one
    def list(self) -> list[SkillSummary]
    def get(self, name) -> Skill | None                # the certified one first
    def save(self, skill) -> Skill                     # SkillError: no personal store, or a certified name
    def listing(self) -> str                           # what get_skill gives without a name
    def instructions(self, *, caller=False) -> str     # certified only (the server); caller=True: and the caller's (Agent)
```

```
skills/                          # the certified skills, kept in Git
  churn-analysis/SKILL.md
  margins/SKILL.md
```

```python
from bi_components import FileSystemSkillStore, MemorySkillStore, Skill, Skills

certified = FileSystemSkillStore("skills", read_only=True)          # skills/<name>/SKILL.md
personal = MemorySkillStore()                                        # or FileSystemSkillStore("data/skills/ana")
personal.save(Skill.write("weekly-review", "Review the week: revenue, orders, and what changed.",
                          "1. Read revenue by day for the last two weeks.\n2. Compare the weeks."))
skills = Skills(certified=certified, personal=personal)
[summary.name for summary in skills.list()]      # the certified ones first, then the personal ones
skills.get("weekly-review").markdown              # the whole SKILL.md, front matter included
```

`Skill.parse(markdown)` reads a SKILL.md and `Skill.write(name, description, body)` writes one (`body`: markdown without front matter); both raise [`SkillError`](errors.md) (`bi_components.errors`) with what is wrong: no front matter, a name that is no slug, no description, no instructions. Other keys of the front matter (`license`, `metadata`) stay in the document, unread.

**The MCP server.** [`create_mcp_server`](conversation.md#mcp)`(..., skills=skills)` adds the tools of the skills, and [`create_chat_app`](conversation.md#chat)`(..., skills=skills)` gives them to its server:

<div class="py-api" markdown>

| | |
|---|---|
| `get_skill(name)` | The markdown of the skill. Without a name, the list of the skills of the caller (`name (certified): description`); an unknown name is refused with that list. With a certified skill or a personal store. |
| `save_skill(name, description, markdown)` | Saves one of the caller's skills (it replaces theirs of that name). Only with a personal store. |
| The instructions of the server | The same for every caller (a client such as Claude reads them once): they end with `Skills: ...` and one line per certified skill, `- name: description`, read once when the server is made. With a personal store, a line says that `get_skill` without a name lists them all and that `save_skill` keeps one. |
| The prompt of `Agent` | Without a `system` of yours: the instructions of the server, but its `Skills:` lines are those of whoever calls, read at each turn: every certified skill (a skill added to the folder is in the next turn) and the caller's personal ones, `- name: description`, so the model knows when to call `get_skill`. `caller_instructions(server)` (`bi_components.mcp`) gives that text, for a prompt of yours. |
| No skills | `skills=None`, or no certified skill and no personal store: no tool, and the instructions are those of a server without skills, to the byte. |

</div>

```python
from bi_components.mcp import create_mcp_server

mcp = create_mcp_server(engine, rights=lambda: None, skills=skills)
print(mcp.instructions)          # ends with "Skills: ..." and "- <name>: <description>" per certified skill
```

**Certified and personal.** The certified store is read-only (`read_only=True`: `save` and `delete` raise `SkillError`), the same for everyone; a change goes through your review, in Git. `personal` is a writable store, or a function that gives the store of whoever calls, read at each call and each turn as `rights()` is: `personal=lambda: FileSystemSkillStore(f"data/skills/{user_id()}")`, or `None` for a caller who keeps none. In `create_chat_app`, as its `rights(request)`, the function takes the Starlette request: `personal=lambda request: store_of(request.user)`; the prompt of each question lists the skills of whoever sent it. A certified skill wins its name: `save_skill` refuses it ("choose another name"), and a personal skill of that name, saved before the certified one appeared, is not read or listed. No namespace: a name always says which skill it is. A client that reads only the instructions of the server (Claude, ChatGPT) learns the personal skills with `get_skill`; the `Agent` lists them in its prompt.

**One text per skill.** A store keeps the latest text of each skill, with `updated_at`: the history of a certified skill is that of Git, and a personal one is short enough to be rewritten whole. `list()` gives a `SkillSummary` of each (`name`, `description`, `updated_at`, `certified`), by name, without its body; skills are few, so there is no page.

**A storage of yours** (a database): a subclass of `SkillStore` writes `read(name)`, `write(skill)`, `names()` and `remove(name)`, and may override `summaries()` to read an index; `get`, `save`, `list` and `delete` come with the base class, which checks the names (never a path) and sets `updated_at` (`now()`, to override for fixed times). In a folder, a `SKILL.md` is written to a temporary file then renamed; its `updated_at` is the time of the file. A `SKILL.md` whose name is not that of its folder is refused, with its path: test your certified folder with `FileSystemSkillStore("skills", read_only=True).list()`.
