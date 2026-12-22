"""Tests of the skills of the playground: the certified ones (skills/), the demo ones (data/skills), each user's own
(their space), what the page reads of them (api/skills, api/skills/{id} and DELETE api/skills/{id} of the chat kit,
with Playground.caller; api/model-input, what their model is told of them), and the model that reads
and saves them (get_skill, save_skill) from any conversation of a signed-in user. No network, no browser: a fake
verifier of the tokens, a recorded model.

    python -m pytest docs/examples/server/tests/test_skills.py
"""

from __future__ import annotations

import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import bi_components.testing  # noqa: E402
from bi_components import FileSystemSkillStore, MemorySkillStore, Skill  # noqa: E402
from bi_components.errors import Forbidden  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
import stores  # noqa: E402
from accounts import Spaces  # noqa: E402
from auth import Auth, User  # noqa: E402
from engines.duckdb import ORDERS_MEASURES as MODEL  # noqa: E402
from usage import Usage  # noqa: E402

ANA, BOB = {"Authorization": "Bearer ana"}, {"Authorization": "Bearer bob"}
# What a skill may name in `code`, besides the measures and the dimensions: the arguments of query_data, the table
QUERY_WORDS = {"by", "sort", "time", "sql", "period", "filters", "compare", "orders"}


def verify(token: str) -> dict:
    return {"sub": token, "email": f"{token}@example.com", "email_verified": True}


def user(name: str) -> User:
    return User(uid=name, email=f"{name}@example.com", email_verified=True, name="", provider="password")


class SkillFilesTest(unittest.TestCase):
    """The skills of the repository: they parse, the certified ones are read-only, and what they name is in the data."""

    def test_the_certified_and_demo_skills(self):
        certified, demos = stores.certified_skills(), stores.demo_skills()
        self.assertEqual([item.name for item in certified.list()], ["pareto-analysis"])
        self.assertEqual([item.id for item in certified.list()], ["pareto-analysis"])
        self.assertEqual([(item.id, item.name, item.label) for item in demos.list()],
                         [("demo.period-over-period", "period-over-period", "Shared demo"), ("demo.promotion-impact", "promotion-impact", "Shared demo")])
        self.assertTrue(certified.read_only and demos.read_only)
        self.assertEqual(certified.writable(certified.list()[0].id), False)
        with self.assertRaises(Forbidden):
            certified.save(Skill.write("pareto-analysis", "Changed.", "Steps.", id="pareto-analysis"))
        with self.assertRaises(Forbidden):
            certified.delete("pareto-analysis")

    def test_they_name_the_measures_and_dimensions_of_the_demo_engine(self):
        # A result asked with compare: the previous value and the change of each measure, written by the engine
        compared = {f"{measure}_{suffix}" for measure in MODEL.measures for suffix in ("prev", "variation")}
        known = set(MODEL.measures) | set(MODEL.dimensions) | QUERY_WORDS | compared
        for store in (stores.certified_skills(), stores.demo_skills()):
            for summary in store.list():
                body = store.get(summary.id).body
                named = {word for word in re.findall(r"`([a-z_]+)`", body)}
                self.assertTrue(named, summary.name)
                self.assertLessEqual(named, known, f"{summary.name} names {named - known}")
                self.assertIn("query_data", body)
                self.assertIn("show_dashboard", body)


class PersonalSkillsTest(unittest.TestCase):
    def test_the_certified_the_demo_then_their_own(self):
        own = MemorySkillStore()
        layered = stores.skills_of(stores.certified_skills(), stores.demo_skills(), own)
        self.assertEqual([item.id for item in layered.list()], ["pareto-analysis", "demo.period-over-period", "demo.promotion-impact"])
        self.assertEqual([item.id for item in stores.skills_of(stores.certified_skills(), stores.demo_skills(), None).list()], ["pareto-analysis"])
        self.assertIsNone(stores.skills_of(None, None, None))
        # One of the name of a demo is a new skill of theirs, next to the demo; they delete theirs, never a demo
        mine = layered.save(Skill.write("period-over-period", "My way.", "1. Mine."))
        self.assertEqual(layered.get(mine.id).description, "My way.")
        self.assertEqual(layered.get("demo.period-over-period").description[:7], "Explain")
        self.assertEqual(sorted(item.description[:7] for item in layered.list() if item.name == "period-over-period"), ["Explain", "My way."])
        self.assertEqual([layered.writable(item.id) for item in layered.list() if item.id == mine.id], [True])
        self.assertTrue(layered.delete(mine.id))
        self.assertFalse(layered.delete(mine.id))
        # A certified or demo skill is never written nor deleted
        for skill_id in ("pareto-analysis", "demo.period-over-period"):
            with self.assertRaises(Forbidden):
                layered.save(Skill.write("pareto-analysis", "Mine.", "Steps.", id=skill_id))
            with self.assertRaises(Forbidden):
                layered.delete(skill_id)

    def test_a_space_keeps_them_in_its_folder_made_at_the_first_use(self):
        with tempfile.TemporaryDirectory() as folder:
            space = Spaces(Path(folder)).by_key("a" * 32)
            self.assertFalse((Path(folder) / ("a" * 32) / "skills").exists())
            self.assertIsInstance(space.skills, FileSystemSkillStore)
            saved = space.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue."))
            self.assertTrue((Path(folder) / ("a" * 32) / "skills" / saved.id / "SKILL.md").is_file())


class SkillsApiTest(unittest.TestCase):
    """The routes of the Skills view, signed out and signed in, and the model that saves a skill from a conversation."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.spaces = Spaces(Path(folder.name) / "users")
        usage = Usage(Path(folder.name) / "admin", limits={})
        for target, name, value in ((server.playground, "auth", Auth("fake-project", "fake-key", verify=verify)),
                                    (server.playground, "spaces", self.spaces), (server.playground, "usage", usage)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts,
                                                   identity=server.identity, playground=server.playground, playground_path=""))
        self.ana = self.spaces.of(user("ana"))

    def test_the_kit_lists_the_certified_and_demo_skills_and_the_config_the_artifacts(self):
        listed = self.client.get("/api/skills").json()["skills"]
        self.assertEqual([(item["id"], item["name"], item["metadata"].get("kind"), item["actions"]) for item in listed],
                         [("pareto-analysis", "pareto-analysis", "certified", ["view"]), ("demo.period-over-period", "period-over-period", "demo", ["view"]),
                          ("demo.promotion-impact", "promotion-impact", "demo", ["view"])])
        self.assertTrue(all(item["description"] and item["updated_at"] for item in listed))
        self.assertNotIn("markdown", listed[0])
        self.assertNotIn("skills", self.client.get("/api/config").json())
        config = self.client.get("/api/config").json()
        # A few examples are certified, the others are demos
        certified = sorted(card["conversation"]["id"] for card in config["artifacts"] if card["certified"])
        self.assertEqual(certified, ["category-mix", "executive-report", "outputs-complete", "sales-overview"])
        self.assertGreater(sum(1 for card in config["artifacts"] if not card["certified"]), len(certified))

    def test_a_skill_of_the_page_signed_out_and_signed_in(self):
        opened = self.client.get("/api/skills/pareto-analysis").json()
        self.assertEqual((opened["metadata"], opened["actions"]), ({"label": "Certified", "kind": "certified"}, ["view"]))
        self.assertTrue(opened["markdown"].startswith("---\nname: pareto-analysis"))
        self.assertFalse(opened["body"].startswith("---"))
        self.assertEqual(self.client.get("/api/skills/demo.period-over-period").json()["metadata"]["kind"], "demo")
        for skill_id in ("nothing-here", "..%2Fx", "period-over-period"):
            self.assertEqual(self.client.get(f"/api/skills/{skill_id}").status_code, 404, skill_id)
        self.assertEqual(self.client.get("/api/skills/Not_A_Name").status_code, 400)   # not an id: the kit says so
        # Ana's own: hers to read, signed in only, by its id; one of the name of a demo is another skill
        weekly = self.ana.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue by day."))
        twin = self.ana.skills.save(Skill.write("period-over-period", "My way.", "1. Mine."))
        self.assertEqual(self.client.get(f"/api/skills/{weekly.id}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/skills/{weekly.id}", headers=BOB).status_code, 404)
        opened = self.client.get(f"/api/skills/{weekly.id}", headers=ANA).json()
        self.assertEqual((opened["id"], opened["metadata"], opened["actions"]), (weekly.id, {}, ["view", "edit", "delete"]))
        self.assertEqual(self.client.get(f"/api/skills/{twin.id}", headers=ANA).json()["description"], "My way.")
        self.assertEqual(self.client.get("/api/skills/demo.period-over-period", headers=ANA).json()["metadata"]["kind"], "demo")

    def test_my_skills_are_mine_only(self):
        def mine(headers=None):
            return [item for item in self.client.get("/api/skills", headers=headers or {}).json()["skills"] if "kind" not in item["metadata"]]

        self.assertEqual(mine(), [])
        weekly = self.ana.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue by day."))
        self.assertEqual([(item["id"], item["name"], item["actions"]) for item in mine(ANA)], [(weekly.id, "weekly-review", ["view", "edit", "delete"])])
        self.assertEqual(mine(BOB), [])
        self.assertEqual(self.client.get(f"/api/skills/{weekly.id}", headers=ANA).json()["body"], "1. Read revenue by day.")
        self.assertEqual(self.client.get(f"/api/skills/{weekly.id}", headers=BOB).status_code, 404)
        # Bob deletes nothing of hers (not his: 404), nor a certified or demo skill (read-only: 403); signed out, hers is not seen
        self.assertEqual(self.client.delete(f"/api/skills/{weekly.id}", headers=BOB).status_code, 404)
        self.assertEqual(self.client.delete("/api/skills/pareto-analysis", headers=BOB).status_code, 403)
        self.assertEqual(self.client.delete("/api/skills/demo.period-over-period", headers=BOB).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/skills/{weekly.id}").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/skills/{weekly.id}", headers=ANA).json(), {"deleted": True})
        self.assertEqual(self.client.delete(f"/api/skills/{weekly.id}", headers=ANA).status_code, 404)
        self.assertEqual(mine(ANA), [])
        self.assertTrue(stores.certified_skills().get("pareto-analysis") is not None)

    def test_the_model_saves_a_skill_from_a_conversation_and_reads_it_in_the_next(self):
        """save_skill in a conversation of Ana's: her store; a certified name refused; her next question lists it in
        the prompt, Bob's does not."""
        systems, given = [], []

        def model(*steps):
            replay = bi_components.testing.recorded_model(list(steps))

            def ask(*, system, messages, tools):
                systems.append((system, [tool["name"] for tool in tools]))
                given.append({"system": system, "tools": tools})
                return replay(system=system, messages=messages, tools=tools)
            return ask

        body = "1. Read revenue and orders by week.\n2. Compare with the week before."
        with mock.patch.object(server.agent, "model", model(
                {"calls": [{"name": "save_skill", "arguments": {"id": "pareto-analysis", "name": "pareto-analysis", "description": "Mine.", "markdown": body}}]},
                {"calls": [{"name": "save_skill", "arguments": {"name": "weekly-review", "description": "Review the week.", "markdown": body}}]},
                {"text": "Saved: weekly-review."})):
            answer = self.client.post("/api/ask", headers=ANA, json={"contract": 2, "question": "Keep this as a skill: weekly-review."}).json()
        tools = [part for part in answer["parts"] if part["type"] == "tool"]
        self.assertEqual([(part["name"], part["error"]) for part in tools], [("save_skill", True), ("save_skill", False)])
        self.assertIn("read-only", tools[0]["output"])
        self.assertEqual([skill.body for skill in map(self.ana.skills.get, self.ana.skills.ids())], [body])
        self.assertIn("weekly-review", [item["name"] for item in self.client.get("/api/skills", headers=ANA).json()["skills"]])
        self.assertIn("get_skill", systems[0][1])
        self.assertIn("save_skill", systems[0][1])
        self.assertIn("- pareto-analysis (id: pareto-analysis, Certified): Find the few items", systems[0][0])
        self.assertIn("- period-over-period (id: demo.period-over-period, Shared demo): Explain", systems[0][0])
        # The next question: her skill is in the prompt; Bob's prompt has the certified and demo ones only
        for headers in (ANA, BOB):
            with mock.patch.object(server.agent, "model", model({"text": "Hello."})):
                self.client.post("/api/ask", headers=headers, json={"contract": 2, "question": "Hi"})
        self.assertRegex(systems[-2][0], r"- weekly-review \(id: [0-9a-f]{16}\): Review the week\.")
        # « How it works »: what her model was given, as api/model-input of the kit gives it to her (the same tools,
        # the same prompt, her skill in it); Bob's, without it
        shown = self.client.get("/api/model-input", headers=ANA).json()
        self.assertEqual({"system": shown["system"], "tools": shown["tools"]}, given[-2])
        self.assertEqual(self.client.get("/api/model-input", headers=BOB).json()["system"], given[-1]["system"])
        self.assertNotIn("weekly-review", systems[-1][0])
        self.assertIn("- pareto-analysis (id: pareto-analysis", systems[-1][0])
        self.assertEqual(self.spaces.of(user("bob")).skills.list(), [])


if __name__ == "__main__":
    unittest.main()
