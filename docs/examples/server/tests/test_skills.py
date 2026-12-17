"""Tests of the skills of the playground: the certified ones (skills/), the demo ones (data/skills), each user's own
(their space, api/me/skills), what the page reads of them (api/config, api/skills/{name}), and the model that reads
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
from bi_components import FileSystemSkillStore, MemorySkillStore, Skill, Skills  # noqa: E402
from bi_components.errors import SkillError  # noqa: E402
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
        self.assertEqual([item.name for item in demos.list()], ["period-over-period", "promotion-impact"])
        self.assertTrue(certified.read_only and demos.read_only)
        with self.assertRaises(SkillError):
            certified.save(Skill.write("pareto-analysis", "Changed.", "Steps."))
        with self.assertRaises(SkillError):
            certified.delete("pareto-analysis")

    def test_they_name_the_measures_and_dimensions_of_the_demo_engine(self):
        # A result asked with compare: the previous value and the change of each measure, written by the engine
        compared = {f"{measure}_{suffix}" for measure in MODEL.measures for suffix in ("prev", "variation")}
        known = set(MODEL.measures) | set(MODEL.dimensions) | QUERY_WORDS | compared
        for store in (stores.certified_skills(), stores.demo_skills()):
            for summary in store.list():
                body = store.get(summary.name).body
                named = {word for word in re.findall(r"`([a-z_]+)`", body)}
                self.assertTrue(named, summary.name)
                self.assertLessEqual(named, known, f"{summary.name} names {named - known}")
                self.assertIn("query_data", body)
                self.assertIn("show_dashboard", body)


class PersonalSkillsTest(unittest.TestCase):
    def test_their_own_then_the_demo_ones(self):
        own = MemorySkillStore()
        personal = stores.PersonalSkills(own, stores.demo_skills())
        self.assertEqual([item.name for item in personal.list()], ["period-over-period", "promotion-impact"])
        # Theirs wins the name of a demo, for them only; they delete theirs, never a demo
        personal.save(Skill.write("period-over-period", "My way.", "1. Mine."))
        self.assertEqual(personal.get("period-over-period").description, "My way.")
        self.assertEqual(stores.demo_skills().get("period-over-period").description[:7], "Explain")
        self.assertEqual([item.description for item in personal.list() if item.name == "period-over-period"], ["My way."])
        self.assertTrue(personal.delete("period-over-period"))
        self.assertFalse(personal.delete("period-over-period"))
        self.assertEqual(personal.get("period-over-period").description[:7], "Explain")
        # The certified name is refused by Skills, as save_skill does
        with self.assertRaises(SkillError):
            Skills(certified=stores.certified_skills(), personal=personal).save(Skill.write("pareto-analysis", "Mine.", "Steps."))

    def test_a_space_keeps_them_in_its_folder_made_at_the_first_use(self):
        with tempfile.TemporaryDirectory() as folder:
            space = Spaces(Path(folder)).by_key("a" * 32)
            self.assertFalse((Path(folder) / ("a" * 32) / "skills").exists())
            self.assertIsInstance(space.skills, FileSystemSkillStore)
            space.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue."))
            self.assertTrue((Path(folder) / ("a" * 32) / "skills" / "weekly-review" / "SKILL.md").is_file())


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

    def test_the_config_lists_the_certified_and_demo_skills_and_artifacts(self):
        config = self.client.get("/api/config").json()
        self.assertEqual([(item["name"], item["kind"], item["certified"]) for item in config["skills"]],
                         [("pareto-analysis", "certified", True), ("period-over-period", "demo", False), ("promotion-impact", "demo", False)])
        self.assertTrue(all(item["description"] and item["updated_at"] for item in config["skills"]))
        self.assertNotIn("markdown", config["skills"][0])
        # A few examples are certified, the others are demos
        certified = sorted(card["conversation"]["id"] for card in config["artifacts"] if card["certified"])
        self.assertEqual(certified, ["category-mix", "executive-report", "outputs-complete", "sales-overview"])
        self.assertGreater(sum(1 for card in config["artifacts"] if not card["certified"]), len(certified))

    def test_a_skill_of_the_page_signed_out_and_signed_in(self):
        opened = self.client.get("/api/skills/pareto-analysis").json()
        self.assertEqual((opened["kind"], opened["certified"]), ("certified", True))
        self.assertTrue(opened["markdown"].startswith("---\nname: pareto-analysis"))
        self.assertFalse(opened["body"].startswith("---"))
        self.assertEqual(self.client.get("/api/skills/period-over-period").json()["kind"], "demo")
        for name in ("nothing-here", "Not_A_Name", "..%2Fx"):
            self.assertEqual(self.client.get(f"/api/skills/{name}").status_code, 404, name)
        # Ana's own: hers to read, signed in only; hers wins the name of a demo, for her only
        self.ana.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue by day."))
        self.ana.skills.save(Skill.write("period-over-period", "My way.", "1. Mine."))
        self.assertEqual(self.client.get("/api/skills/weekly-review").status_code, 404)
        self.assertEqual(self.client.get("/api/skills/weekly-review", headers=BOB).status_code, 404)
        self.assertEqual(self.client.get("/api/skills/weekly-review", headers=ANA).json()["kind"], "mine")
        self.assertEqual(self.client.get("/api/skills/period-over-period", headers=ANA).json()["description"], "My way.")
        self.assertEqual(self.client.get("/api/skills/period-over-period", headers=BOB).json()["kind"], "demo")

    def test_my_skills_are_mine_only(self):
        self.assertEqual(self.client.get("/api/me/skills").status_code, 401)
        self.ana.skills.save(Skill.write("weekly-review", "Review the week.", "1. Read revenue by day."))
        listed = self.client.get("/api/me/skills", headers=ANA).json()["skills"]
        self.assertEqual([(item["name"], item["kind"], item["certified"]) for item in listed], [("weekly-review", "mine", False)])
        self.assertEqual(self.client.get("/api/me/skills", headers=BOB).json(), {"skills": []})
        self.assertEqual(self.client.get("/api/me/skills/weekly-review", headers=ANA).json()["body"], "1. Read revenue by day.")
        self.assertEqual(self.client.get("/api/me/skills/weekly-review", headers=BOB).status_code, 404)
        # Bob deletes nothing of hers, nor a certified or demo skill
        self.assertEqual(self.client.delete("/api/me/skills/weekly-review", headers=BOB).status_code, 404)
        self.assertEqual(self.client.delete("/api/me/skills/pareto-analysis", headers=BOB).status_code, 404)
        self.assertEqual(self.client.delete("/api/me/skills/period-over-period", headers=BOB).status_code, 404)
        self.assertEqual(self.client.delete("/api/me/skills/weekly-review").status_code, 401)
        self.assertEqual(self.client.delete("/api/me/skills/weekly-review", headers=ANA).json(), {"deleted": True})
        self.assertEqual(self.client.get("/api/me/skills", headers=ANA).json(), {"skills": []})
        self.assertTrue(stores.certified_skills().get("pareto-analysis") is not None)
        # One saved before a certified skill took its name (written in her store directly) is neither listed nor read
        self.ana.skills.write(Skill.write("pareto-analysis", "Mine.", "Steps."))
        self.assertEqual(self.client.get("/api/me/skills", headers=ANA).json(), {"skills": []})
        self.assertEqual(self.client.get("/api/me/skills/pareto-analysis", headers=ANA).status_code, 404)
        self.assertTrue(self.client.get("/api/skills/pareto-analysis", headers=ANA).json()["certified"])

    def test_the_model_saves_a_skill_from_a_conversation_and_reads_it_in_the_next(self):
        """save_skill in a conversation of Ana's: her store; a certified name refused; her next question lists it in
        the prompt, Bob's does not."""
        systems = []

        def model(*steps):
            replay = bi_components.testing.recorded_model(list(steps))

            def ask(*, system, messages, tools):
                systems.append((system, [tool["name"] for tool in tools]))
                return replay(system=system, messages=messages, tools=tools)
            return ask

        body = "1. Read revenue and orders by week.\n2. Compare with the week before."
        with mock.patch.object(server.agent, "model", model(
                {"calls": [{"name": "save_skill", "arguments": {"name": "pareto-analysis", "description": "Mine.", "markdown": body}}]},
                {"calls": [{"name": "save_skill", "arguments": {"name": "weekly-review", "description": "Review the week.", "markdown": body}}]},
                {"text": "Saved: weekly-review."})):
            answer = self.client.post("/api/ask", headers=ANA, json={"question": "Keep this as a skill: weekly-review."}).json()
        tools = [part for part in answer["parts"] if part["type"] == "tool"]
        self.assertEqual([(part["name"], part["error"]) for part in tools], [("save_skill", True), ("save_skill", False)])
        self.assertIn("certified skill", tools[0]["output"])
        self.assertEqual(self.ana.skills.get("weekly-review").body, body)
        self.assertEqual(self.client.get("/api/me/skills", headers=ANA).json()["skills"][0]["name"], "weekly-review")
        self.assertIn("get_skill", systems[0][1])
        self.assertIn("save_skill", systems[0][1])
        self.assertIn("- pareto-analysis: Find the few items", systems[0][0])
        self.assertIn("- period-over-period: Explain", systems[0][0])   # a demo, read as one of hers
        # The next question: her skill is in the prompt; Bob's prompt has the certified and demo ones only
        for headers in (ANA, BOB):
            with mock.patch.object(server.agent, "model", model({"text": "Hello."})):
                self.client.post("/api/ask", headers=headers, json={"question": "Hi"})
        self.assertIn("- weekly-review: Review the week.", systems[-2][0])
        self.assertNotIn("weekly-review", systems[-1][0])
        self.assertIn("- pareto-analysis:", systems[-1][0])
        self.assertIsNone(self.spaces.of(user("bob")).skills.get("weekly-review"))


if __name__ == "__main__":
    unittest.main()
