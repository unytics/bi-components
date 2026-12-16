"""bi_components.skills: a skill read and written (its front matter), its stores in a folder and in memory, the
certified and personal pair (`Skills`); and with FastMCP, the tools get_skill and save_skill of create_mcp_server,
the instructions that list the skills, and a server without skills unchanged.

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
from bi_components import FileSystemSkillStore, MeasuresEngine, MemorySkillStore, Skill, Skills, SkillStore, SkillSummary  # noqa: E402
from bi_components.errors import BIComponentsError, SkillError  # noqa: E402

try:
    import duckdb
    from fastmcp import Client

    from bi_components.agent import Agent
    from bi_components.chat import create_chat_app
    from bi_components.mcp import INSTRUCTIONS, SKILL_TOOLS, TOOLS, create_mcp_server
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
    return FileSystemSkillStore(root, read_only=True)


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
        saved = store.save(Skill.write("margins", "Margins per product.", "1. Read the margins."))
        self.assertRegex(saved.updated_at, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        store.save(Skill.write("churn", "Churn.", "1. Churn."))
        self.assertEqual(store.get("margins"), saved)
        self.assertEqual(store.list(), [SkillSummary("churn", "Churn.", store.get("churn").updated_at),
                                        SkillSummary("margins", "Margins per product.", saved.updated_at)])
        self.assertNotIn("body", store.list()[0].to_dict())
        # The latest only: a save replaces the skill of that name
        store.save(Skill.write("margins", "Margins, again.", "2. Again."))
        self.assertEqual(store.get("margins").body, "2. Again.")
        self.assertEqual(len(store.list()), 2)
        self.assertTrue(store.delete("margins"))
        self.assertFalse(store.delete("margins"))
        self.assertEqual([summary.name for summary in store.list()], ["churn"])
        for name in ("../etc", "Churn", "a/b", ""):
            with self.subTest(name=name), self.assertRaises(SkillError):
                store.get(name)

    def test_in_memory(self):
        self.check_store(MemorySkillStore())

    def test_in_a_folder_as_agent_skills_lay_them_out(self):
        store = FileSystemSkillStore(self.root / "skills")
        self.check_store(store)
        self.assertEqual(sorted(path.relative_to(store.root).as_posix() for path in store.root.rglob("*")), ["churn", "churn/SKILL.md"])

    def test_a_certified_folder_is_read_only_and_checked(self):
        store = certified_folder(self.root, CHURN)
        (self.root / "churn-analysis" / "scripts.py").write_text("print()")   # other files of a skill: unread
        (self.root / "notes").mkdir()                                         # a folder without SKILL.md: no skill
        self.assertEqual([summary.name for summary in store.list()], ["churn-analysis"])
        self.assertEqual(store.get("churn-analysis").markdown, CHURN)
        with self.assertRaisesRegex(SkillError, "read-only"):
            store.save(Skill.write("margins", "Margins.", "Body"))
        with self.assertRaisesRegex(SkillError, "read-only"):
            store.delete("churn-analysis")
        self.assertTrue((self.root / "churn-analysis" / "SKILL.md").exists())
        # A SKILL.md named otherwise than its folder, or broken: refused with its path, not skipped
        (self.root / "margins").mkdir()
        (self.root / "margins" / "SKILL.md").write_text(CHURN)
        with self.assertRaisesRegex(SkillError, "margins.*its folder"):
            store.list()
        (self.root / "margins" / "SKILL.md").write_text("no front matter")
        with self.assertRaisesRegex(SkillError, r"margins[/\\]SKILL.md: A skill starts"):
            store.get("margins")
        # A folder that does not exist is a store without skills
        self.assertEqual(FileSystemSkillStore(self.root / "missing", read_only=True).list(), [])
        self.assertFalse((self.root / "missing").exists())

    def test_fixed_times(self):
        class Fixed(MemorySkillStore):
            def now(self):
                return "2026-12-13T09:30:00Z"

        self.assertEqual(Fixed().save(Skill.write("churn", "Churn.", "Body")).updated_at, "2026-12-13T09:30:00Z")

        class FixedFolder(FileSystemSkillStore):
            def now(self):
                return "2026-12-13T09:30:00Z"

        store = FixedFolder(self.root)
        store.save(Skill.write("churn", "Churn.", "Body"))
        self.assertEqual(store.get("churn").updated_at, "2026-12-13T09:30:00Z")   # the time of the file


class SkillsTest(unittest.TestCase):
    def setUp(self):
        self.certified = MemorySkillStore([Skill.parse(CHURN)], read_only=True)

    def test_a_certified_skill_wins_its_name(self):
        personal = MemorySkillStore()
        skills = Skills(certified=self.certified, personal=personal)
        with self.assertRaisesRegex(SkillError, "churn-analysis is the name of a certified skill"):
            skills.save(Skill.write("churn-analysis", "Mine.", "Body"))
        self.assertEqual(personal.list(), [])
        skills.save(Skill.write("margins", "Margins.", "Body"))
        # A personal skill of that name written before the certified one (or into the store directly) is shadowed
        personal.save(Skill.write("churn-analysis", "Mine.", "Body"))
        self.assertEqual(skills.get("churn-analysis").markdown, CHURN)
        self.assertEqual([(summary.name, summary.certified) for summary in skills.list()], [("churn-analysis", True), ("margins", False)])
        self.assertEqual(skills.get("margins").description, "Margins.")
        self.assertIsNone(skills.get("unknown"))

    def test_the_personal_store_of_whoever_calls(self):
        stores = {"ana": MemorySkillStore(), "bob": MemorySkillStore()}
        caller = {"name": "ana"}
        skills = Skills(certified=self.certified, personal=lambda: stores.get(caller["name"]))
        skills.save(Skill.write("margins", "Ana's margins.", "Body"))
        caller["name"] = "bob"
        self.assertIsNone(skills.get("margins"))
        self.assertEqual([summary.name for summary in skills.list()], ["churn-analysis"])
        caller["name"] = "eve"   # no store: reads the certified ones, saves nothing
        with self.assertRaisesRegex(SkillError, "keeps no skill of yours"):
            skills.save(Skill.write("margins", "Margins.", "Body"))
        self.assertEqual(stores["ana"].get("margins").description, "Ana's margins.")

    def test_what_is_refused(self):
        with self.assertRaisesRegex(TypeError, "writable"):
            Skills(personal=self.certified)
        with self.assertRaisesRegex(TypeError, "certified is a SkillStore"):
            Skills(certified="skills")
        with self.assertRaisesRegex(SkillError, "keeps no skill"):
            Skills(certified=self.certified).save(Skill.write("margins", "Margins.", "Body"))
        with self.assertRaisesRegex(TypeError, "writable SkillStore"):
            Skills(personal=lambda: self.certified).list()

    def test_the_instructions(self):
        self.assertEqual(Skills().instructions(), "")
        self.assertEqual(Skills(certified=MemorySkillStore(read_only=True)).instructions(), "")
        text = Skills(certified=self.certified).instructions()
        self.assertIn("- churn-analysis: Explain churn - who leaves, when, and why.", text)
        self.assertNotIn("save_skill", text)
        personal = Skills(personal=MemorySkillStore()).instructions()
        self.assertIn("get_skill without a name lists every skill", personal)
        self.assertIn("save_skill", personal)

    def test_at_the_root(self):
        for name in ("Skill", "SkillSummary", "SkillStore", "FileSystemSkillStore", "MemorySkillStore", "Skills"):
            self.assertIn(name, bi_components.__all__)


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
        self.certified = MemorySkillStore([Skill.parse(CHURN)], read_only=True)

    def server(self, **options):
        return create_mcp_server(self.engine, rights=lambda: None, **options)

    def test_no_skills_no_tool_and_no_word_of_them(self):
        plain = self.server()
        for skills in (None, Skills(), Skills(certified=MemorySkillStore(read_only=True)), MemorySkillStore(read_only=True)):
            with self.subTest(skills=skills):
                mcp = self.server(skills=skills)
                self.assertEqual(mcp.instructions, INSTRUCTIONS)
                self.assertEqual(mcp.instructions, plain.instructions)
                self.assertEqual(names(mcp), names(plain))
        self.assertFalse(set(SKILL_TOOLS) & set(TOOLS))
        with self.assertRaisesRegex(ValueError, "Unknown tools: get_skill"):
            self.server(tools=["get_skill"])   # registered by skills=, not by tools=
        with self.assertRaisesRegex(TypeError, "skills is a Skills"):
            self.server(skills="skills")

    def test_certified_skills_get_skill_and_the_instructions(self):
        mcp = self.server(skills=self.certified)   # a store alone: the certified skills
        self.assertEqual(names(mcp)[-1], "get_skill")
        self.assertNotIn("save_skill", names(mcp))
        self.assertTrue(mcp.instructions.startswith(INSTRUCTIONS + "\n\nSkills: "), mcp.instructions)
        self.assertIn("\n- churn-analysis: Explain churn - who leaves, when, and why.", mcp.instructions)
        self.assertNotIn("save_skill", mcp.instructions)
        self.assertEqual(call(mcp, "get_skill", {"name": "churn-analysis"}).content[0].text, CHURN)
        self.assertEqual(call(mcp, "get_skill", {}).content[0].text, "- churn-analysis (certified): Explain churn - who leaves, when, and why.")
        unknown = call(mcp, "get_skill", {"name": "margins"})
        self.assertTrue(unknown.is_error)
        self.assertIn("There is no skill named 'margins'. The skills:\n- churn-analysis", unknown.content[0].text)
        wrong = call(mcp, "get_skill", {"name": "../secrets"})
        self.assertTrue(wrong.is_error)
        self.assertIn("lowercase letters", wrong.content[0].text)
        # Instructions of the host's own, or none: the skills are told all the same
        self.assertTrue(self.server(skills=self.certified, instructions="Be brief.").instructions.startswith("Be brief.\n\nSkills: "))
        self.assertTrue(self.server(skills=self.certified, instructions=None).instructions.startswith("Skills: "))

    def test_save_skill_with_a_personal_store_and_the_clash(self):
        personal = MemorySkillStore()
        mcp = self.server(skills=Skills(certified=self.certified, personal=personal))
        self.assertEqual(names(mcp)[-2:], ["get_skill", "save_skill"])
        self.assertIn("save_skill", mcp.instructions)
        tools = {tool.name: tool for tool in run(mcp, lambda client: client.list_tools())}
        self.assertFalse(tools["save_skill"].annotations.read_only_hint)
        self.assertTrue(tools["get_skill"].annotations.read_only_hint)
        clash = call(mcp, "save_skill", {"name": "churn-analysis", "description": "Mine.", "markdown": "Body"})
        self.assertTrue(clash.is_error)
        self.assertIn("churn-analysis is the name of a certified skill: choose another name", clash.content[0].text)
        self.assertEqual(personal.list(), [])
        saved = call(mcp, "save_skill", {"name": "margins", "description": "Margins per product.", "markdown": "1. Read them."})
        self.assertFalse(saved.is_error, saved.content[0].text)
        self.assertEqual(saved.structured_content["name"], "margins")
        self.assertEqual(personal.get("margins").body, "1. Read them.")
        self.assertIn("name: margins", call(mcp, "get_skill", {"name": "margins"}).content[0].text)
        self.assertEqual(call(mcp, "get_skill", {}).content[0].text,
                         "- churn-analysis (certified): Explain churn - who leaves, when, and why.\n- margins: Margins per product.")
        refused = call(mcp, "save_skill", {"name": "Margins!", "description": "x", "markdown": "y"})
        self.assertTrue(refused.is_error)
        self.assertIn("The skill was not saved: The name of a skill", refused.content[0].text)

    def test_a_personal_store_alone_and_one_per_caller(self):
        stores, caller = {"ana": MemorySkillStore()}, {"name": "ana"}
        mcp = self.server(skills=Skills(personal=lambda: stores.get(caller["name"])))
        self.assertEqual(names(mcp)[-2:], ["get_skill", "save_skill"])
        self.assertIn("get_skill without a name lists every skill", mcp.instructions)
        self.assertEqual(call(mcp, "get_skill", {}).content[0].text, "No skill yet.")
        self.assertFalse(call(mcp, "save_skill", {"name": "margins", "description": "Margins.", "markdown": "Body"}).is_error)
        caller["name"] = "bob"   # the host gives bob no store: he reads none of ana's, and saves nothing
        self.assertTrue(call(mcp, "get_skill", {"name": "margins"}).is_error)
        refused = call(mcp, "save_skill", {"name": "margins", "description": "Margins.", "markdown": "Body"})
        self.assertIn("keeps no skill of yours", refused.content[0].text)

    def test_the_agent_tells_the_model_and_calls_get_skill(self):
        mcp = self.server(skills=self.certified)
        seen = []
        steps = recorded_model([{"calls": [{"name": "get_skill", "arguments": {"name": "churn-analysis"}}]}, {"text": "Done."}])

        def model(**request):
            seen.append(request)
            return steps(**request)

        turn = Agent(model, mcp).turn_sync([{"role": "user", "content": "Why do customers leave?"}])
        self.assertIn("- churn-analysis: Explain churn", seen[0]["system"])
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
        stores["ana"].save(Skill.write("ana-margins", "Ana's margins, per shop.", "Body"))
        caller = {"name": "ana"}
        mcp = self.server(skills=Skills(certified=self.certified, personal=lambda: stores[caller["name"]]))
        # The instructions of the server are the same for everyone: the certified skills only
        self.assertNotIn("ana-margins", mcp.instructions)
        ana = self.system_of(mcp)
        self.assertTrue(ana.startswith(INSTRUCTIONS + "\n\nSkills: "), ana)
        self.assertIn("\n- churn-analysis: Explain churn - who leaves, when, and why.\n- ana-margins: Ana's margins, per shop.\n", ana)
        self.assertIn("save_skill", ana)
        caller["name"] = "bob"
        bob = self.system_of(mcp)
        self.assertIn("- churn-analysis:", bob)
        self.assertNotIn("ana-margins", bob)
        # Read at each turn: a skill bob saves, and a certified skill added to the store, are in his next prompt
        stores["bob"].save(Skill.write("bob-stock", "Bob's stock.", "Body"))
        self.certified.write(Skill.write("margins", "Margins.", "Body"))
        self.assertIn("- margins: Margins.\n- bob-stock: Bob's stock.\n", self.system_of(mcp))
        # A system of the host's own is told as it is
        self.assertEqual(self.system_of(mcp, system="Be brief."), "Be brief.")

    def test_without_skills_the_prompt_is_the_same(self):
        for options in ({}, {"skills": Skills()}, {"skills": MemorySkillStore(read_only=True)}, {"instructions": "Be brief."}):
            with self.subTest(options=options):
                mcp = self.server(**options)
                self.assertEqual(self.system_of(mcp), mcp.instructions)
                self.assertEqual(self.system_of(mcp), options.get("instructions", INSTRUCTIONS))

    def test_the_chat_app_lists_the_skills_of_whoever_sent_the_request(self):
        stores = {"ana": MemorySkillStore(), "bob": MemorySkillStore()}
        stores["ana"].save(Skill.write("ana-margins", "Ana's margins.", "Body"))
        seen = []

        def model(**request):
            seen.append(request["system"])
            return "Done."

        app = create_chat_app(self.engine, model, rights=lambda request: None,
                              skills=Skills(certified=self.certified, personal=lambda request: stores[request.headers["x-user"]]))

        async def ask(user, stream):
            headers = [(b"content-type", b"application/json"), (b"x-user", user.encode())]
            if stream:
                headers.append((b"accept", b"text/event-stream"))
            body = json.dumps({"question": "Hello"}).encode()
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
                self.assertIn("- ana-margins: Ana's margins.", seen[0])
                self.assertNotIn("ana-margins", seen[1])
                self.assertIn("- churn-analysis:", seen[1])


if __name__ == "__main__":
    unittest.main()
