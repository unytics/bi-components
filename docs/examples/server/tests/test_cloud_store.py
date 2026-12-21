"""Tests of cloud_store.py: what the signed-in users keep, and the quotas and logs, in Firestore in Datastore mode. No
network: an in-memory client with the methods of `google.cloud.datastore.Client` the stores use, on the real `Key` and
`Entity` of the package (no credentials needed to build them).

    python -m pytest docs/examples/server/tests/test_cloud_store.py
"""

from __future__ import annotations

import datetime
from dataclasses import replace
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from cryptography.fernet import Fernet  # noqa: E402
from google.cloud import datastore  # noqa: E402

import stores  # noqa: E402
from accounts import DestinationError, Spaces, Vault  # noqa: E402
from auth import User  # noqa: E402
from bi_components import Artifact, Conversation  # noqa: E402
from cloud_store import Datastore, DatastoreArtifactStore, DatastoreConversationStore, DatastoreLog, DatastoreSkillStore  # noqa: E402
from bi_components import Skill  # noqa: E402
from bi_components.errors import Forbidden, Invalid, NotFound, SkillError  # noqa: E402
from identity import load_settings  # noqa: E402
from sending import destinations_of, run_schedules, set_schedule  # noqa: E402
from usage import QuotaError, Usage  # noqa: E402

SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
ALICE = User(uid="alice-uid", email="alice@example.com", email_verified=True, name="Alice", provider="google.com")


class FakeQuery:
    def __init__(self, client: FakeClient, kind: str, ancestor):
        self.client, self.kind, self.ancestor = client, kind, ancestor
        self.only_keys = False

    def keys_only(self):
        self.only_keys = True

    def fetch(self):
        prefix = self.ancestor.flat_path if self.ancestor is not None else ()
        for path, entity in list(self.client.entities.items()):
            if path[-2] == self.kind and path[:len(prefix)] == prefix and path != prefix:
                yield entity


class FakeClient:
    """The methods of google.cloud.datastore.Client the stores call, in memory. Each put is checked as the database
    would: an indexed text holds 1500 bytes at most."""

    def __init__(self):
        self.entities: dict[tuple, datastore.Entity] = {}
        self.puts = 0

    def key(self, *path):
        return datastore.Key(*path, project="fake-project")

    def get(self, key):
        found = self.entities.get(key.flat_path)
        if found is None:
            return None
        copy = datastore.Entity(key=found.key, exclude_from_indexes=tuple(found.exclude_from_indexes))
        copy.update(found)
        return copy

    def put(self, entity):
        assert entity.key is not None and not entity.key.is_partial
        for name, value in entity.items():
            if isinstance(value, str) and name not in entity.exclude_from_indexes:
                assert len(value.encode()) <= 1500, f"{name} is indexed and longer than 1500 bytes"
        self.entities[entity.key.flat_path] = entity
        self.puts += 1

    def delete(self, key):
        self.entities.pop(key.flat_path, None)

    def delete_multi(self, keys):
        for key in keys:
            self.delete(key)

    def query(self, kind, ancestor=None):
        return FakeQuery(self, kind, ancestor)


class DatastoreTest(unittest.TestCase):
    def setUp(self):
        self.client = FakeClient()
        self.db = Datastore(self.client)

    def test_off_without_a_project(self):
        self.assertIsNone(Datastore.from_env({}))
        with mock.patch("google.cloud.datastore.Client") as client:
            db = Datastore.from_env({"DATASTORE_PROJECT": "p", "DATASTORE_DATABASE": "bi-components"})
        client.assert_called_once_with(project="p", database="bi-components")
        self.assertIsNotNone(db)
        with mock.patch("google.cloud.datastore.Client") as client:
            Datastore.from_env({"DATASTORE_PROJECT": "p"})
        client.assert_called_once_with(project="p", database=None)

    def test_artifacts(self):
        store = DatastoreArtifactStore(self.db, ("User", "k", "Store", "artifacts"), limit=2)
        first = store.save(Artifact(html="<h1>A</h1>" + "x" * 5000, title="A", author="alice@example.com"))
        self.assertEqual(first.version, 1)
        second = store.save(Artifact(html="<h1>A2</h1>", title="A, again", id=first.id, author="alice@example.com"))
        self.assertEqual((second.id, second.version), (first.id, 2))
        self.assertEqual(store.get(first.id).title, "A, again")
        self.assertEqual(store.get(first.id, 1).html[:10], "<h1>A</h1>")
        self.assertIsNone(store.get(first.id, 3))
        self.assertIsNone(store.get("nope"))
        self.assertEqual([saved.version for saved in store.versions(first.id)], [1, 2])
        other = store.save(Artifact(html="<h1>B</h1>", title="B", author="bob@example.com"))
        page = store.list()
        self.assertEqual([summary.id for summary in page], [other.id, first.id])
        self.assertEqual((page[1].version, page[1].created_at), (2, first.created_at))
        self.assertEqual([summary.id for summary in store.list(owner="bob@example.com")], [other.id])
        one = store.list(limit=1)
        self.assertEqual([summary.id for summary in store.list(limit=1, cursor=one.next_cursor)], [first.id])
        # the metadata of a version (a schedule), shown by list() when it is the latest
        store.update_metadata(first.id, 2, {"schedule": {"frequency": "daily"}})
        self.assertEqual(store.get(first.id).metadata["schedule"], {"frequency": "daily"})
        self.assertEqual(next(s for s in store.list() if s.id == first.id).metadata["schedule"], {"frequency": "daily"})
        store.update_metadata(first.id, 2, {"schedule": None})
        self.assertNotIn("schedule", store.get(first.id).metadata)
        with self.assertRaises(NotFound):
            store.update_metadata(first.id, 9, {"x": 1})
        with self.assertRaises(ValueError):
            store.get("../x")
        # beyond the limit, the least recently saved goes
        third = store.save(Artifact(html="<h1>C</h1>", title="C"))
        self.assertEqual({summary.id for summary in store.list()}, {third.id, other.id})
        self.assertTrue(store.delete(other.id))
        self.assertFalse(store.delete(other.id))
        self.assertEqual(store.versions(other.id), [])
        # the stores of two users never meet
        self.assertEqual(list(DatastoreArtifactStore(self.db, ("User", "j", "Store", "artifacts")).list()), [])

    def test_conversations(self):
        store = DatastoreConversationStore(self.db, ("User", "k", "Store", "conversations"))
        conversation = Conversation(title="Sales")
        conversation.add_message({"role": "user", "content": "How are sales? " + "x" * 5000})
        conversation.artifacts.append({"id": "abc", "version": 1})
        store.save(conversation)
        later = Conversation(title="Later")
        store.save(later)
        self.assertEqual(store.get(conversation.id).messages, conversation.messages)
        summaries = store.list()
        self.assertEqual([summary.id for summary in summaries], [later.id, conversation.id])
        self.assertEqual((summaries[1].message_count, summaries[1].artifacts), (1, [{"id": "abc", "version": 1}]))
        self.assertTrue(store.delete(later.id))
        self.assertFalse(store.delete(later.id))
        self.assertIsNone(store.get(later.id))
        # one kept before 1.34 (the history of the model in its metadata): listed, refused when opened with what to
        # do, deleted
        old = {key: value for key, value in Conversation(id="old", title="Old").to_dict().items() if key not in ("history", "model")}
        old["metadata"] = {"history": [], "engine": "measures"}
        self.db.put(store._path("old"), {"title": "Old", "seq": 0, "artifacts": "[]", "message_count": 0, "body": json.dumps(old)})
        self.assertEqual([(summary.id, summary.metadata) for summary in store.list()], [(conversation.id, {}), ("old", {})])
        with self.assertRaisesRegex(Invalid, "saved before BI Components 1.34"):
            store.get("old")
        self.assertTrue(store.delete("old"))

    def test_skills(self):
        """The personal skills of a user: one entity each under their user, listed by one ancestor query, the markdown
        unindexed (a skill is longer than 1500 bytes); another user's are not theirs."""
        mine = DatastoreSkillStore(self.db, ("User", "a" * 32, "Store", "skills"))
        theirs = DatastoreSkillStore(self.db, ("User", "b" * 32, "Store", "skills"))
        saved = mine.save(replace(Skill.write("weekly-review", "Review the week.", "1. Read revenue by day.\n" + "x" * 3000), owner="alice"))
        self.assertTrue(saved.updated_at)
        self.assertEqual(mine.get(saved.id).markdown, saved.markdown)
        self.assertEqual((mine.get(saved.id).updated_at, mine.get(saved.id).owner), (saved.updated_at, "alice"))
        self.assertEqual([(item.id, item.name, item.description, item.updated_at, item.owner) for item in mine.list()],
                         [(saved.id, "weekly-review", "Review the week.", saved.updated_at, "alice")])
        self.assertEqual(theirs.list(), [])
        self.assertIsNone(theirs.get(saved.id))
        self.assertFalse(theirs.delete(saved.id))
        with self.assertRaises(SkillError):
            mine.get("../x")
        # In layers, as save_skill writes: a certified skill is never written there, one of the same name is theirs
        certified = stores.certified_skills()
        layered = stores.skills_of(certified, None, mine)
        with self.assertRaises(Forbidden):
            layered.save(Skill.write("pareto-analysis", "Mine.", "Steps.", id="pareto-analysis"))
        twin = layered.save(Skill.write("pareto-analysis", "Mine.", "Steps."))
        self.assertEqual(mine.get(twin.id).description, "Mine.")
        self.assertTrue(mine.delete(twin.id))
        self.assertTrue(mine.delete(saved.id))
        self.assertEqual(mine.list(), [])
        # In a space of the database
        space = Spaces(db=self.db, vault=None).of(ALICE)
        self.assertIsInstance(space.skills, DatastoreSkillStore)
        self.assertEqual(space.skills.parent, ("User", ALICE.key, "Store", "skills"))

    def test_spaces_and_destinations(self):
        vault = Vault(Fernet.generate_key())
        spaces = Spaces(db=self.db, vault=vault, max_destinations=2)
        space = spaces.of(ALICE)
        self.assertIsNone(space.root)
        self.assertEqual(space.key, ALICE.key)
        added = space.add_destination("Sales", "slack", SLACK)
        # the database holds the address encrypted only
        stored = json.dumps({str(path): dict(entity) for path, entity in self.client.entities.items()})
        self.assertNotIn("notarealtoken", stored)
        self.assertEqual(space.channel(added["id"])._url, SLACK)
        self.assertEqual(space.account, {"email": "alice@example.com", "name": "Alice"})
        with self.assertRaises(DestinationError):
            space.add_destination("sales", "slack", SLACK)
        # another instance (a restart) finds everything again
        again = Spaces(db=self.db, vault=vault).by_key(ALICE.key)
        self.assertEqual([item["name"] for item in again.destinations()], ["Sales"])
        self.assertEqual(again.account["email"], "alice@example.com")
        self.assertEqual(spaces.keys(), [ALICE.key])
        self.assertTrue(again.delete_destination(added["id"]))
        self.assertEqual(space.destinations(), [])
        with self.assertRaises(ValueError):
            Spaces()

    def test_schedules_run_from_the_database(self):
        spaces = Spaces(db=self.db, vault=Vault(Fernet.generate_key()))
        space = spaces.of(ALICE)
        destination = space.add_destination("Sales", "slack", SLACK)
        saved = space.artifacts.save(Artifact(html="<output-slack></output-slack>", title="Sales"))
        mine = destinations_of(space, ALICE.verified_email, None)
        set_schedule(space.artifacts, saved.id, frequency="daily", deliveries=[{"output": "slack", "destination": destination["id"]}], destinations=mine)
        sent = []
        result = types_namespace(slack="card")
        runs = run_schedules(Spaces(db=self.db, vault=space.vault), render=lambda html, schedule: result,
                             destinations=lambda one: destinations_of(one, one.account.get("email"), None),
                             send=lambda target, output, rendered: sent.append((target.name, output, rendered)) or {"ok": True, "message": "Sent"})
        self.assertEqual([run["ok"] for run in runs], [True])
        self.assertEqual(sent, [("Sales", "slack", "card")])
        self.assertIn("last_run", space.artifacts.get(saved.id).metadata["schedule"])

    def test_usage(self):
        usage = Usage(limits={"questions_per_day": 2, "sends_per_day": 1, "daily_spend_usd": 1}, log=DatastoreLog(self.db))
        usage.check_question("a")
        usage.log_question(uid="a", user="a@example.com", calls=2, cost=0.1, ok=True)
        usage.log_question(uid="a", user="a@example.com", calls=2, cost=0.1, ok=True)
        with self.assertRaises(QuotaError):
            usage.check_question("a")
        usage.log_question(uid="b", user="b@example.com", calls=9, cost=0.9, ok=True)
        with self.assertRaises(QuotaError):
            usage.check_question("c")   # the spend of the day reached the cap
        usage.log_send(uid="a", user="a@example.com", artifact="x", title="Sales", output="slack", destination="Sales", kind="slack", ok=True, message="Sent")
        with self.assertRaises(QuotaError):
            usage.check_send("a")
        self.assertEqual(usage.remaining("a"), {"questions": 0, "sends": 0})
        # the events of another day count for the report, not for the quotas of today
        yesterday = (datetime.datetime.now(datetime.timezone.utc).date() - datetime.timedelta(days=1)).isoformat()
        DatastoreLog(self.db).append("sends.jsonl", {"at": f"{yesterday}T10:00:00Z", "uid": "a", "user": "a@example.com", "ok": True})
        self.assertEqual(usage.remaining("a")["sends"], 0)
        report = usage.report()
        self.assertEqual(len(report["sends"]), 2)
        self.assertEqual(report["today"]["sends"], 1)
        self.assertEqual(report["today"]["questions"], 3)
        self.assertNotIn("uid", report["sends"][0])
        # another instance reads the same counters
        with self.assertRaises(QuotaError):
            Usage(limits={"questions_per_day": 2}, log=DatastoreLog(self.db)).check_question("a")
        with self.assertRaises(ValueError):
            Usage(limits={})

    def test_the_server_chooses_by_the_environment(self):
        with mock.patch.object(stores, "_DATABASE", self.db):
            self.assertIs(stores.user_spaces(None).db, self.db)
            self.assertIsNotNone(stores.usage_log(limits={}).log)
        with mock.patch.object(stores, "_DATABASE", None), mock.patch.dict("os.environ", {"STORE_DIR": ""}):
            self.assertIsNone(stores.user_spaces(None).db)
            self.assertIsNone(stores.usage_log(limits={}).log)


class AdminsTest(unittest.TestCase):
    def test_the_environment_names_the_admins(self):
        self.assertEqual(load_settings(environ={"BIC_ADMINS": " One@Example.com, two@example.com ,"})["admins"], ["one@example.com", "two@example.com"])
        self.assertEqual(load_settings(environ={})["admins"], [])
        settings = load_settings(environ={"BIC_SENDS_PER_DAY": "10", "BIC_QUESTIONS_PER_DAY": "20", "BIC_DAILY_SPEND_USD": "5"})
        self.assertEqual((settings["quotas"]["sends_per_day"], settings["quotas"]["questions_per_day"], settings["quotas"]["daily_spend_usd"]), (10, 20, 5.0))


def types_namespace(**values):
    from types import SimpleNamespace

    return SimpleNamespace(**values)


if __name__ == "__main__":
    unittest.main()
