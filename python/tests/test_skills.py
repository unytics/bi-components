"""bi_components.skills: a skill read and written (its front matter), its stores in a folder and in memory, by id,
and in layers (`LayeredSkillStore`); and with FastMCP, the tools get_skill and save_skill of create_mcp_server on the
store of the caller, the prompt that lists the skills of whoever asks, and a server without them unchanged.

    python3 -m unittest discover python/tests      # the MCP tests are skipped without fastmcp and duckdb
"""

from __future__ import annotations

import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

import bi_components  # noqa: E402
from dataclasses import replace  # noqa: E402

from bi_components import (Caller, FileSystemSkillStore, LayeredSkillStore, MeasuresEngine, MemorySkillStore, Skill,  # noqa: E402
                           SkillStore, SkillSummary)
from bi_components.errors import BIComponentsError, Forbidden, Invalid, SkillError  # noqa: E402
from bi_components.skills import skill_lines, skills_instructions  # noqa: E402

try:
    import duckdb
    from fastmcp import Client

    from bi_components.agent import Agent
    from bi_components.chat import create_chat_app
    from bi_components.mcp import SKILL_TOOLS, TOOLS, create_mcp_server
    DATA_TOOLS = tuple(name for name in TOOLS if name not in SKILL_TOOLS)   # the tools of a server without tools=
    from bi_components.testing import recorded_model
except ImportError:  # pragma: no cover - the MCP tests are skipped
    duckdb = None

DATA = ROOT / "docs" / "examples" / "data"
CHURN = """---
name: churn-analysis
description: Explain churn - who leaves, when, and why.
license: MIT
metadata:
  owner: data-team
---

# Churn analysis

1. Read the customers who left, by month.
2. Compare them with those who stayed.
"""


def certified_folder(root: Path, *documents: str) -> FileSystemSkillStore:
    for document in documents:
        skill = Skill.parse(document)
        (root / skill.name).mkdir(parents=True)
        (root / skill.name / "SKILL.md").write_text(document, encoding="utf-8")
    return FileSystemSkillStore(root, read_only=True, metadata={"label": "Certified"})


class SkillTest(unittest.TestCase):
    def test_a_skill_md_is_read_with_its_front_matter_kept(self):
        skill = Skill.parse(CHURN)
        self.assertEqual((skill.name, skill.description), ("churn-analysis", "Explain churn - who leaves, when, and why."))
        self.assertEqual(skill.markdown, CHURN)   # the whole document: get_skill gives it as written
        self.assertTrue(skill.body.startswith("# Churn analysis"))

    def test_quoted_folded_and_windows_front_matter(self):
        quoted = Skill.parse('---\nname: "margins"\ndescription: \'It\'\'s about margin: per product.\'\n---\nBody')
        self.assertEqual((quoted.name, quoted.description), ("margins", "It's about margin: per product."))
        folded = Skill.parse("---\r\nname: weekly-review # a comment\r\ndescription: >\r\n  Review the week,\r\n  and compare.\r\n---\r\nBody")
        self.assertEqual((folded.name, folded.description), ("weekly-review", "Review the week, and compare."))

    def test_what_is_refused_says_why(self):
        cases = {
            "No front matter": "starts with its front matter",
            "---\nname: Churn\ndescription: x\n---\nBody": "lowercase letters",
            "---\nname: churn--analysis\ndescription: x\n---\nBody": "single hyphens",
            "---\nname: churn-\ndescription: x\n---\nBody": "lowercase letters",
            f"---\nname: {'a' * 65}\ndescription: x\n---\nBody": "1 to 64",
            "---\nname: churn\n---\nBody": "has no description",
            "---\nname: churn\ndescription: x\n---\n\n  \n": "no instructions",
            f"---\nname: churn\ndescription: {'x' * 1025}\n---\nBody": "at most 1024",
            '---\nname: churn\ndescription: "open\n---\nBody': "double-quoted",
            "---\nname: churn\ndescription x\n---\nBody": "not key: value",
        }
        for document, message in cases.items():
            with self.subTest(document[:30]), self.assertRaisesRegex(SkillError, message):
                Skill.parse(document)
        self.assertTrue(issubclass(SkillError, BIComponentsError) and issubclass(SkillError, ValueError))
        with self.assertRaisesRegex(SkillError, "does not|says"):
            Skill(name="other", description="Explain churn - who leaves, when, and why.", markdown=CHURN)

    def test_written_and_read_again(self):
        skill = Skill.write("margins", "Margin per product:\n  \"gross\" and net.", "  ## Steps\n\n1. ...  ")
        self.assertEqual(skill.description, 'Margin per product: "gross" and net.')
        self.assertEqual(Skill.parse(skill.markdown), skill)
        self.assertEqual(skill.body, "## Steps\n\n1. ...")
        with self.assertRaisesRegex(SkillError, "without its front matter"):
            Skill.write("margins", "Margins.", CHURN)
        with self.assertRaisesRegex(SkillError, "lowercase"):
            Skill.write("My skill", "Margins.", "Body")


class StoreTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def check_store(self, store: SkillStore):
        self.assertEqual(store.list(), [])
        self.assertIsNone(store.get("margins"))
        saved = store.save(replace(Skill.write("margins", "Margins per product.", "1. Read the margins."), owner="ana"))
        self.assertRegex(saved.id, r"^[0-9a-f]{16}$")   # an id the store gives
        self.assertRegex(saved.updated_at, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        churn = store.save(Skill.write("churn", "Churn.", "1. Churn."))
        self.assertEqual(store.get(saved.id), saved)
        self.assertEqual(store.list(), [SkillSummary(churn.id, "churn", "Churn.", churn.updated_at, churn.owner, actions=("edit", "delete")),
                                        SkillSummary(saved.id, "margins", "Margins per product.", saved.updated_at, saved.owner,
                                                     actions=("edit", "delete"))])
        self.assertNotIn("body", store.list()[0].to_dict())
        # Two skills of one name coexist; a save with an id replaces that skill, its owner kept
        twin = store.save(Skill.write("margins", "Other margins.", "3. Other."))
        self.assertNotEqual(twin.id, saved.id)
        again = store.save(replace(Skill.write("margins", "Margins, again.", "2. Again.", id=saved.id), owner="bob"))
        self.assertEqual((again.id, store.get(saved.id).body), (saved.id, "2. Again."))
        self.assertEqual(len(store.list()), 3)
        self.assertTrue(store.delete(saved.id))
        self.assertFalse(store.delete(saved.id))
        self.assertEqual(sorted(summary.description for summary in store.list()), ["Churn.", "Other margins."])
        # An id given by the host (a path kept in Git): saved under it
        self.assertEqual(store.save(Skill.write("weekly", "Weekly.", "Body", id="git.weekly")).id, "git.weekly")
        for wrong in ("../etc", "Churn", "a/b", "", "a."):
            with self.subTest(wrong=wrong), self.assertRaises(Invalid):
                store.get(wrong)
        return saved

    def test_in_memory(self):
        saved = self.check_store(MemorySkillStore())
        self.assertEqual(saved.owner, "ana")
        self.assertEqual(MemorySkillStore([Skill.parse(CHURN)]).get("churn-analysis").name, "churn-analysis")   # given: id = name

    def test_in_a_folder_as_agent_skills_lay_them_out(self):
        store = FileSystemSkillStore(self.root / "skills", owner="ana")
        self.check_store(store)
        folders = sorted(path.name for path in store.root.iterdir())
        self.assertEqual(len(folders), 3)
        self.assertIn("git.weekly", folders)
        self.assertTrue(all((store.root / folder / "SKILL.md").is_file() for folder in folders))
        self.assertEqual({summary.owner for summary in store.list()}, {"ana"})   # the owner of the folder

    def test_a_folder_kept_in_git_is_read_only_and_checked(self):
        store = certified_folder(self.root, CHURN)
        (self.root / "churn-analysis" / "scripts.py").write_text("print()")   # other files of a skill: unread
        (self.root / "notes").mkdir()                                         # a folder without SKILL.md: no skill
        self.assertEqual([(summary.id, summary.name, summary.label, summary.actions) for summary in store.list()],
                         [("churn-analysis", "churn-analysis", "Certified", ())])
        self.assertEqual(store.get("churn-analysis").markdown, CHURN)
        with self.assertRaisesRegex(Forbidden, "read-only"):
            store.save(Skill.write("margins", "Margins.", "Body"))
        with self.assertRaisesRegex(Forbidden, "read-only"):
            store.delete("churn-analysis")
        self.assertTrue((self.root / "churn-analysis" / "SKILL.md").exists())
        # A folder is an id: a SKILL.md may name its skill otherwise (a label, not a key)
        (self.root / "margins-v2").mkdir()
        (self.root / "margins-v2" / "SKILL.md").write_text(CHURN)
        self.assertEqual(store.get("margins-v2").name, "churn-analysis")
        # A broken one: refused with its path, not skipped
        (self.root / "margins-v2" / "SKILL.md").write_text("no front matter")
        with self.assertRaisesRegex(Invalid, r"margins-v2[/\\]SKILL.md: A skill starts"):
            store.get("margins-v2")
        # A prefix tells its ids from those of another store
        prefixed = FileSystemSkillStore(self.root, read_only=True, prefix="git.")
        self.assertEqual(prefixed.get("git.churn-analysis").id, "git.churn-analysis")
        self.assertIsNone(prefixed.get("churn-analysis"))
        # A folder that does not exist is a store without skills
        self.assertEqual(FileSystemSkillStore(self.root / "missing", read_only=True).list(), [])
        self.assertFalse((self.root / "missing").exists())

    def test_fixed_times_and_ids(self):
        class Fixed(MemorySkillStore):
            def now(self):
                return "2026-12-13T09:30:00Z"

            def new_id(self):
                return "s1"

        saved = Fixed().save(Skill.write("churn", "Churn.", "Body"))
        self.assertEqual((saved.id, saved.updated_at), ("s1", "2026-12-13T09:30:00Z"))

        class FixedFolder(FileSystemSkillStore):
            def now(self):
                return "2026-12-13T09:30:00Z"

        store = FixedFolder(self.root)
        saved = store.save(Skill.write("churn", "Churn.", "Body"))
        self.assertEqual(store.get(saved.id).updated_at, "2026-12-13T09:30:00Z")   # the time of the file


class LayeredTest(unittest.TestCase):
    def setUp(self):
        self.reviewed = MemorySkillStore([replace(Skill.parse(CHURN), id="git.churn-analysis", metadata={"label": "Certified"})], read_only=True)

    def test_read_only_layers_then_a_writable_one(self):
        mine = MemorySkillStore()
        skills = LayeredSkillStore(self.reviewed, mine)
        self.assertFalse(skills.read_only)
        # A skill of the same name as a reviewed one: both kept, each by its id
        saved = skills.save(replace(Skill.write("churn-analysis", "Mine.", "Body"), owner="ana"))
        self.assertEqual(mine.get(saved.id).description, "Mine.")
        self.assertEqual(sorted((summary.id, summary.label, summary.actions) for summary in skills.list()),
                         sorted([("git.churn-analysis", "Certified", ()), (saved.id, "", ("edit", "delete"))]))
        self.assertEqual(skills.get("git.churn-analysis").markdown, CHURN)
        # The actions of one skill read alone (the page of a skill): those of its layer
        self.assertEqual(skills.actions(SkillSummary.of(skills.get(saved.id))), ("edit", "delete"))
        self.assertEqual(skills.actions(SkillSummary.of(skills.get("git.churn-analysis"))), ())
        # A reviewed skill is not written here: save a copy of it, under a new id
        with self.assertRaisesRegex(Forbidden, "read-only: save it as a new skill"):
            skills.save(Skill.write("churn-analysis", "Changed.", "Body", id="git.churn-analysis"))
        with self.assertRaisesRegex(Forbidden, "read-only"):
            skills.delete("git.churn-analysis")
        self.assertTrue(skills.delete(saved.id))
        self.assertIsNone(skills.get("unknown"))

    def test_every_layer_read_only(self):
        skills = LayeredSkillStore(self.reviewed)
        self.assertTrue(skills.read_only)
        with self.assertRaises(Forbidden):
            skills.save(Skill.write("margins", "Margins.", "Body"))
        with self.assertRaisesRegex(TypeError, "SkillStores"):
            LayeredSkillStore("skills")
        with self.assertRaises(TypeError):
            LayeredSkillStore()

    def test_the_lines_the_model_reads(self):
        summaries = LayeredSkillStore(self.reviewed).list()
        self.assertEqual(skill_lines(summaries), ["- churn-analysis (id: git.churn-analysis, Certified): Explain churn - who leaves, when, and why."])
        text = skills_instructions(summaries, writable=False)
        self.assertIn("get_skill(id)", text)
        self.assertNotIn("save_skill", text)
        self.assertIn("get_skill without an id lists", skills_instructions(None, writable=True))
        self.assertIn("save_skill", skills_instructions(None, writable=True))

    def test_at_the_root(self):
        for name in ("Skill", "SkillSummary", "SkillStore", "FileSystemSkillStore", "MemorySkillStore", "LayeredSkillStore", "Caller"):
            self.assertIn(name, bi_components.__all__)
        self.assertFalse(hasattr(bi_components, "Skills"))


def engine():
    connection = duckdb.connect(":memory:")
    connection.execute("create table orders as select * from read_csv(?)", [str(DATA / "orders.csv")])
    return MeasuresEngine({**json.loads((DATA / "measures.json").read_text()), "table": "orders"}, connection)


def run(mcp, steps):
    async def main():
        async with Client(mcp) as client:
            return await steps(client)
    return asyncio.run(main())


def call(mcp, name, arguments):
    return run(mcp, lambda client: client.call_tool_mcp(name, arguments))


def names(mcp):
    return [tool.name for tool in run(mcp, lambda client: client.list_tools())]


@unittest.skipIf(duckdb is None, "fastmcp and duckdb are not installed")
class McpTest(unittest.TestCase):
    def setUp(self):
        self.engine = engine()
        self.reviewed = MemorySkillStore([replace(Skill.parse(CHURN), metadata={"label": "Certified"})], read_only=True)
        self.who = {"user": "ana", "skills": self.reviewed}

    def server(self, tools=None, **options):
        tools = TOOLS if tools is None else tools
        return create_mcp_server(self.engine, caller=lambda request: Caller(rights=None, user=self.who["user"], skills=self.who["skills"]),
                                 tools=list(tools), **options)

    def instructions(self, **options):
        """The instructions of a server without the tools of the skills."""
        return self.server(tools=DATA_TOOLS, **options).instructions

    def test_no_skill_tool_no_word_of_them(self):
        plain = self.server(tools=DATA_TOOLS)
        self.assertNotIn("Skills", plain.instructions)
        self.assertNotIn("skill", plain.instructions)
        self.assertFalse(set(SKILL_TOOLS) & set(names(plain)))
        self.assertTrue(set(SKILL_TOOLS) <= set(TOOLS))

    def test_get_skill_by_id_and_the_instructions(self):
        mcp = self.server(tools=(*DATA_TOOLS, "get_skill"))
        self.assertEqual(names(mcp)[-2:], ["get_skill", "run_queries"])
        # The instructions of the server are the same for every caller: they list no skill
        self.assertTrue(mcp.instructions.startswith(self.instructions() + "\n\nSkills: "), mcp.instructions)
        self.assertIn("get_skill without an id lists", mcp.instructions)
        self.assertNotIn("churn-analysis", mcp.instructions)
        self.assertNotIn("save_skill", mcp.instructions)
        self.assertEqual(call(mcp, "get_skill", {"id": "churn-analysis"}).content[0].text, CHURN)
        self.assertEqual(call(mcp, "get_skill", {}).content[0].text,
                         "- churn-analysis (id: churn-analysis, Certified): Explain churn - who leaves, when, and why.")
        unknown = call(mcp, "get_skill", {"id": "margins"})
        self.assertTrue(unknown.is_error)
        self.assertIn("There is no skill of id 'margins'.\nThe skills:\n- churn-analysis", unknown.content[0].text)
        wrong = call(mcp, "get_skill", {"id": "../secrets"})
        self.assertTrue(wrong.is_error)
        self.assertIn("An id is", wrong.content[0].text)
        self.who["skills"] = None   # a caller without skills
        self.assertIn("No skill is kept here", call(mcp, "get_skill", {}).content[0].text)
        # Instructions of the host's own, after those of the tools: the skills are told after them
        self.assertTrue(self.server(instructions="Be brief.").instructions.startswith(self.instructions() + "\n\nBe brief.\n\nSkills: "))

    def test_save_skill_in_the_store_of_the_caller(self):
        mine = MemorySkillStore()
        self.who["skills"] = LayeredSkillStore(self.reviewed, mine)
        mcp = self.server()
        self.assertEqual(names(mcp)[-3:], ["get_skill", "save_skill", "run_queries"])
        self.assertIn("save_skill", mcp.instructions)
        tools = {tool.name: tool for tool in run(mcp, lambda client: client.list_tools())}
        self.assertFalse(tools["save_skill"].annotations.read_only_hint)
        self.assertTrue(tools["get_skill"].annotations.read_only_hint)
        # A skill of the same name as a reviewed one: a new skill of theirs
        saved = call(mcp, "save_skill", {"name": "churn-analysis", "description": "Mine.", "markdown": "Body"})
        self.assertFalse(saved.is_error, saved.content[0].text)
        new_id = saved.structured_content["id"]
        self.assertEqual(mine.get(new_id).owner, "ana")
        self.assertEqual(saved.structured_content, {"id": new_id, "name": "churn-analysis", "updated_at": mine.get(new_id).updated_at})
        # The reviewed one, by its id: refused, with what to do
        refused = call(mcp, "save_skill", {"name": "churn-analysis", "description": "Changed.", "markdown": "Body", "id": "churn-analysis"})
        self.assertTrue(refused.is_error)
        self.assertIn("read-only", refused.content[0].text)
        self.assertIn("Leave id out to save it as a new skill of your own", refused.content[0].text)
        # Theirs, by its id: replaced
        replaced = call(mcp, "save_skill", {"name": "churn-analysis", "description": "Mine, again.", "markdown": "Again", "id": new_id})
        self.assertEqual(replaced.structured_content["id"], new_id)
        self.assertEqual(mine.get(new_id).body, "Again")
        unknown = call(mcp, "save_skill", {"name": "margins", "description": "x", "markdown": "y", "id": "f00d"})
        self.assertIn("leave id out", unknown.content[0].text)
        wrong = call(mcp, "save_skill", {"name": "Margins!", "description": "x", "markdown": "y"})
        self.assertIn("The skill was not saved: The name of a skill", wrong.content[0].text)
        self.assertEqual(len(mine.list()), 1)
        # A caller whose skills are all read-only: nothing saved
        self.who["skills"] = self.reviewed
        self.assertIn("No skill can be saved here", call(mcp, "save_skill", {"name": "m", "description": "x", "markdown": "y"}).content[0].text)

    def test_the_agent_tells_the_model_and_calls_get_skill(self):
        mcp = self.server(tools=(*DATA_TOOLS, "get_skill"))
        seen = []
        steps = recorded_model([{"calls": [{"name": "get_skill", "arguments": {"id": "churn-analysis"}}]}, {"text": "Done."}])

        def model(**request):
            seen.append(request)
            return steps(**request)

        turn = Agent(model, mcp).turn_sync([{"role": "user", "content": "Why do customers leave?"}])
        self.assertIn("- churn-analysis (id: churn-analysis, Certified): Explain churn", seen[0]["system"])
        self.assertIn("get_skill", [tool["name"] for tool in seen[0]["tools"]])
        self.assertEqual(turn.history[2]["content"], CHURN)
        self.assertEqual([part["type"] for part in turn.parts], ["tool", "text"])

    def system_of(self, mcp, **options):
        seen = []

        def model(**request):
            seen.append(request["system"])
            return "Done."

        Agent(model, mcp, **options).turn_sync([{"role": "user", "content": "Hello"}])
        return seen[0]

    def test_the_prompt_of_the_agent_lists_the_skills_of_whoever_calls(self):
        stores = {"ana": MemorySkillStore(), "bob": MemorySkillStore()}
        margins = stores["ana"].save(Skill.write("ana-margins", "Ana's margins, per shop.", "Body"))
        self.who["skills"] = LayeredSkillStore(self.reviewed, stores["ana"])
        mcp = self.server()
        ana = self.system_of(mcp)
        self.assertTrue(ana.startswith(self.instructions() + "\n\nSkills: "), ana)
        self.assertIn(f"\n- ana-margins (id: {margins.id}): Ana's margins, per shop.\n"
                      "- churn-analysis (id: churn-analysis, Certified): Explain churn - who leaves, when, and why.\n", ana)
        self.assertIn("save_skill", ana)
        self.who["skills"] = LayeredSkillStore(self.reviewed, stores["bob"])
        bob = self.system_of(mcp)
        self.assertIn("- churn-analysis", bob)
        self.assertNotIn("ana-margins", bob)
        # Read at each turn: a skill bob saves is in his next prompt
        stores["bob"].save(Skill.write("bob-stock", "Bob's stock.", "Body"))
        self.assertIn("- bob-stock (id: ", self.system_of(mcp))
        # Read-only skills: no word of save_skill
        self.who["skills"] = self.reviewed
        self.assertNotIn("save_skill", self.system_of(mcp))
        # No skills for this caller: the instructions without them
        self.who["skills"] = None
        self.assertEqual(self.system_of(mcp), self.instructions())
        # One prompt: the agent reads the instructions of the server, never a system of its own
        with self.assertRaisesRegex(TypeError, "instructions="):
            self.system_of(mcp, system="Be brief.")

    def test_without_skill_tools_the_prompt_is_the_same(self):
        for options in ({}, {"instructions": "Be brief."}):
            with self.subTest(options=options):
                mcp = self.server(tools=DATA_TOOLS, **options)
                self.assertEqual(self.system_of(mcp), mcp.instructions)
                self.assertEqual(self.system_of(mcp), self.instructions() + "".join(f"\n\n{text}" for text in options.values()))

    def test_the_chat_app_lists_the_skills_of_whoever_sent_the_request(self):
        stores = {"ana": MemorySkillStore(), "bob": MemorySkillStore()}
        stores["ana"].save(Skill.write("ana-margins", "Ana's margins.", "Body"))
        seen = []

        def model(**request):
            seen.append(request["system"])
            return "Done."

        app = create_chat_app(self.engine, model, tools=list(TOOLS),
                              caller=lambda request: Caller(rights=None, skills=LayeredSkillStore(self.reviewed, stores[request.headers["x-user"]])))

        async def ask(user, stream):
            headers = [(b"content-type", b"application/json"), (b"x-user", user.encode())]
            if stream:
                headers.append((b"accept", b"text/event-stream"))
            body = json.dumps({"contract": 2, "question": "Hello"}).encode()
            scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
                     "path": "/api/ask", "raw_path": b"/api/ask", "query_string": b"", "root_path": "", "server": ("test", 80),
                     "client": ("test", 1), "headers": headers}
            received = [False]
            statuses = []

            async def receive():
                if received[0]:   # the client stays until the answer ends
                    await asyncio.Event().wait()
                received[0] = True
                return {"type": "http.request", "body": body, "more_body": False}

            async def send(message):
                if message["type"] == "http.response.start":
                    statuses.append(message["status"])

            await app(scope, receive, send)
            return statuses[0]

        for stream in (False, True):
            with self.subTest(stream=stream):
                seen.clear()
                self.assertEqual(asyncio.run(ask("ana", stream)), 200)
                self.assertEqual(asyncio.run(ask("bob", stream)), 200)
                self.assertIn("- ana-margins (id: ", seen[0])
                self.assertNotIn("ana-margins", seen[1])
                self.assertIn("- churn-analysis", seen[1])


if __name__ == "__main__":
    unittest.main()
