"""ArtifactStore and ConversationStore on the file system, and MemoryResultStore (`bi_components.store`): no network.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import copy
import json
import pickle
import re
import sys
import tempfile
import threading
import unittest
import unittest.mock
from dataclasses import replace
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "src"))

import bi_components  # noqa: E402
from bi_components import (  # noqa: E402
    Artifact,
    ArtifactStore,
    Conversation,
    ConversationStore,
    FileSystemArtifactStore,
    FileSystemConversationStore,
    MemoryArtifactStore,
    MemoryConversationStore,
    MemoryResultStore,
    ResultStore,
)
from bi_components._mcp_app import _library_version as library_version  # noqa: E402
from bi_components._outline import outline  # noqa: E402
from bi_components.store import ArtifactSummary, ConversationSummary, _check_id as check_id  # noqa: E402
from bi_components.errors import Forbidden, Invalid, NotFound  # noqa: E402


class Folder(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.root = Path(self._dir.name)

    def tearDown(self):
        self._dir.cleanup()


class ArtifactStoreTest(Folder):
    def test_versions(self):
        store = FileSystemArtifactStore(self.root / "artifacts")
        self.assertIsInstance(store, ArtifactStore)
        first = store.save(Artifact(html="<h1>A</h1>", title="Sales", author="hq"))
        self.assertRegex(first.id, r"^[0-9a-f]{16}$")
        self.assertEqual((first.version, first.title, first.html, first.author, first.metadata), (1, "Sales", "<h1>A</h1>", "hq", {"library_version": library_version()}))
        second = store.save(Artifact(html="<h1>B</h1>", title="Sales 2", id=first.id, metadata={"status": "draft"}))
        self.assertEqual(second.version, 2)
        self.assertEqual(store.get(first.id), second)
        self.assertEqual(store.get(first.id, 1), first)
        self.assertIsNone(store.get(first.id, 3))
        self.assertIsNone(store.get(first.id, 0))
        self.assertEqual(store.versions(first.id), [first, second])
        self.assertIsNone(store.get("nothing"))
        self.assertEqual(store.versions("nothing"), [])
        # On disk: one JSON file per version
        saved = json.loads((self.root / "artifacts" / first.id / "2.json").read_text())
        self.assertEqual(saved, second.to_dict())
        # A fresh store on the same folder reads the same
        self.assertEqual(FileSystemArtifactStore(self.root / "artifacts").versions(first.id), [first, second])

    def test_each_version_records_the_version_of_the_library(self):
        store = FileSystemArtifactStore(self.root / "artifacts")
        saved = store.save(Artifact(html="<p>x</p>", title="X"))
        self.assertEqual(saved.metadata["library_version"], bi_components._mcp_app._library_version())
        self.assertRegex(saved.metadata["library_version"], r"^\d+\.\d+\.\d+")
        # What the caller gives is kept: an artifact imported from elsewhere, written for another version
        kept = store.save(Artifact(html="<p>y</p>", title="Y", id=saved.id, metadata={"library_version": "1.9.0", "status": "draft"}))
        self.assertEqual(kept.metadata, {"library_version": "1.9.0", "status": "draft"})

    def test_a_given_id_starts_an_artifact(self):
        store = FileSystemArtifactStore(self.root)
        saved = store.save(Artifact(html="<p>x</p>", title="CO2", id="co2-emissions-world"))
        self.assertEqual((saved.id, saved.version), ("co2-emissions-world", 1))

    def test_list_and_delete(self):
        store = FileSystemArtifactStore(self.root)
        a = store.save(Artifact(html="a", title="A", id="a", author="ana"))
        b = store.save(Artifact(html="b", title="B", id="b", author="bob"))
        a2 = store.save(Artifact(html="a2", title="A2", id="a", author="ana", metadata={"status": "draft"}))
        self.assertEqual([summary.id for summary in store.list()], ["a", "b"])
        summary = store.list()[0]
        # A summary, without the HTML: get() reads it
        self.assertIsInstance(summary, ArtifactSummary)
        self.assertFalse(hasattr(summary, "html"))
        self.assertEqual(summary, ArtifactSummary("a", "A2", 2, "ana", a.created_at, a2.created_at, dict(a2.metadata), owner="ana",
                                                  actions=("edit", "delete")))
        self.assertEqual(summary.to_dict(), {"id": "a", "title": "A2", "version": 2, "author": "ana", "owner": "ana", "created_at": a.created_at,
                                             "updated_at": a2.created_at, "metadata": a2.metadata, "actions": ["edit", "delete"],
                                             "outline": [], "outputs": []})
        self.assertEqual([summary.id for summary in store.list(owner="bob")], ["b"])
        self.assertEqual(store.list(owner="nobody"), [])
        self.assertTrue(store.delete(b.id))
        self.assertFalse(store.delete(b.id))
        self.assertEqual([summary.id for summary in store.list()], ["a"])
        self.assertEqual(a.version, 1)

    def test_a_summary_gives_the_outline_and_the_outputs_of_the_latest_version(self):
        """Read from its HTML once, when it is saved: the list reads the index only. The same outline as artifactOutline
        of bi-components-chat.js, on the same HTML (tests/fixtures/outlines.json, read by both tests)."""
        store = FileSystemArtifactStore(self.root)
        store.save(Artifact(html="<bar-chart></bar-chart>", title="A", id="a"))
        store.save(Artifact(html='<score-card></score-card><score-card></score-card><line-chart></line-chart><output-email></output-email><output-xlsx for="#t"></output-xlsx>',
                            title="A", id="a"))
        summary = store.list()[0]
        self.assertEqual((summary.outline, summary.outputs), ([["kpi", "kpi"], ["line"]], ["email", "xlsx"]))
        self.assertEqual(FileSystemArtifactStore(self.root).list()[0].outline, [["kpi", "kpi"], ["line"]])   # kept in the index
        # An index of another format (an older version, without them) is rebuilt from the files
        index = json.loads((Path(self.root) / ".index.json").read_text())
        (Path(self.root) / ".index.json").write_text(json.dumps({**index, "format": 1, "artifacts": {"a": {**index["artifacts"]["a"], "outline": []}}}))
        self.assertEqual(FileSystemArtifactStore(self.root).list()[0].outline, [["kpi", "kpi"], ["line"]])
        for name, (html, shape) in json.loads((ROOT / "tests" / "fixtures" / "outlines.json").read_text()).items():
            self.assertEqual(outline(html), shape, name)
        self.assertEqual(outline("no tags <"), [])

    def test_list_reads_an_index_not_the_files(self):
        store = FileSystemArtifactStore(self.root)
        for name in "abc":
            store.save(Artifact(html=f"<p>{name}</p>", title=name.upper(), id=name))
        index = json.loads((self.root / ".index.json").read_text())
        self.assertEqual(set(index["artifacts"]), {"a", "b", "c"})
        self.assertNotIn("html", json.dumps(index))
        # list() reads the index only: a version file it would need is never opened
        with unittest.mock.patch.object(FileSystemArtifactStore, "read_version", side_effect=AssertionError("a file was read")):
            self.assertEqual([summary.id for summary in store.list()], ["c", "b", "a"])
        # Updated at once with the metadata of the latest version, in the same order
        store.update_metadata("a", 1, {"status": "proposed"})
        self.assertEqual(store.list()[-1].metadata["status"], "proposed")
        self.assertEqual([summary.id for summary in store.list()], ["c", "b", "a"])
        # Rebuilt from the files when it is missing or unreadable, in the order they were saved
        for broken in (None, "not json", '{"format": 9}'):
            with self.subTest(index=broken):
                if broken is None:
                    (self.root / ".index.json").unlink()
                else:
                    (self.root / ".index.json").write_text(broken)
                self.assertEqual([summary.id for summary in FileSystemArtifactStore(self.root).list()], ["c", "b", "a"])
                self.assertTrue((self.root / ".index.json").exists())
        # Files copied into the folder by hand: rebuild_index() reads them
        (self.root / "d").mkdir()
        (self.root / "d" / "1.json").write_text(json.dumps({"id": "d", "version": 1, "title": "D", "html": "", "created_at": "2026-01-01T00:00:00Z"}))
        self.assertNotIn("d", [summary.id for summary in store.list()])
        store.rebuild_index()
        self.assertEqual([summary.id for summary in store.list()], ["c", "b", "a", "d"])  # in the order of updated_at

    def test_pages(self):
        store = FileSystemArtifactStore(self.root)
        for number in range(5):
            store.save(Artifact(html=str(number), title=str(number), id=f"a{number}", author="even" if number % 2 == 0 else "odd"))
        first = store.list(limit=2)
        self.assertEqual([summary.id for summary in first], ["a4", "a3"])
        second = store.list(limit=2, cursor=first.next_cursor)
        self.assertEqual([summary.id for summary in second], ["a2", "a1"])
        last = store.list(limit=2, cursor=second.next_cursor)
        self.assertEqual([summary.id for summary in last], ["a0"])
        self.assertIsNone(last.next_cursor)
        self.assertIsNone(store.list().next_cursor)
        self.assertEqual([summary.id for summary in store.list(limit=2, owner="even")], ["a4", "a2"])
        for bad in ({"limit": 0}, {"limit": "2"}, {"limit": True}, {"cursor": 3}, {"cursor": "../x"}):
            with self.subTest(arguments=bad), self.assertRaises(ValueError):
                store.list(**bad)

    def test_limit(self):
        store = FileSystemArtifactStore(self.root, limit=2)
        ids = [store.save(Artifact(html=str(n), title=str(n))).id for n in range(4)]
        self.assertEqual({saved.id for saved in store.list()}, set(ids[2:]))

    def test_update_metadata(self):
        store = FileSystemArtifactStore(self.root)
        saved = store.save(Artifact(html="<p>x</p>", title="X", metadata={"status": "draft", "branch": "b"}))
        updated = store.update_metadata(saved.id, 1, {"status": "proposed", "branch": None, "pr": "https://example.com/1"})
        self.assertEqual(updated.metadata, {"status": "proposed", "library_version": library_version(), "pr": "https://example.com/1"})
        self.assertEqual(updated.html, saved.html)
        self.assertEqual(store.get(saved.id, 1), updated)
        with self.assertRaises(NotFound):
            store.update_metadata(saved.id, 2, {})
        with self.assertRaises(TypeError):
            store.update_metadata(saved.id, 1, {"date": object()})

    def test_ids_are_never_paths(self):
        store = FileSystemArtifactStore(self.root / "artifacts")
        for bad in ("../x", "..", ".", "a/b", "a\\b", "", "A", "x" * 129, "-a", ".a", "a.", 3, "git:a", "a\x00"):
            with self.subTest(bad=bad):
                with self.assertRaises(Invalid):
                    store.save(Artifact(html="x", title="x", id=bad))
                with self.assertRaises(ValueError):
                    store.get(bad)
        self.assertEqual(list((self.root).iterdir()), [self.root / "artifacts"])

    def test_ids_are_opaque_texts_and_the_owner_is_kept(self):
        store = FileSystemArtifactStore(self.root)
        for opaque in ("git.weekly-review", "a_b-c.d", "x" * 128, "0123456789abcdef"):
            with self.subTest(opaque=opaque):
                self.assertEqual(store.save(Artifact(html="x", title="x", id=opaque)).id, opaque)
        first = store.save(Artifact(html="1", title="1", author="ana"))
        second = store.save(Artifact(html="2", title="2", id=first.id, author="bob"))
        self.assertEqual((first.owner, second.owner, second.author), ("ana", "ana", "bob"))
        self.assertEqual(FileSystemArtifactStore(self.root).get(first.id).owner, "ana")   # kept in the file
        given = store.save(Artifact(html="3", title="3", author="bob", owner="team"))
        self.assertEqual(given.owner, "team")

    def test_a_primitive_of_the_host_refuses_with_forbidden(self):
        class ReadOnlyForBob(MemoryArtifactStore):
            def write_version(self, artifact, *, replace=False):
                if artifact.author == "bob":
                    raise Forbidden("This artifact is read-only for you")
                return super().write_version(artifact, replace=replace)

            def actions(self, summary):
                return ()

        store = ReadOnlyForBob()
        saved = store.save(Artifact(html="1", title="1", author="ana"))
        with self.assertRaises(Forbidden):
            store.save(Artifact(html="2", title="2", id=saved.id, author="bob"))
        self.assertEqual(store.get(saved.id).version, 1)
        self.assertEqual(store.list()[0].actions, ())

    def test_two_writers_get_two_versions(self):
        store = FileSystemArtifactStore(self.root)
        store.save(Artifact(html="0", title="0", id="race"))
        other = FileSystemArtifactStore(self.root)
        threads = [threading.Thread(target=(store if n % 2 else other).save, args=(Artifact(html=str(n), title="t", id="race"),))
                   for n in range(20)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual([saved.version for saved in store.versions("race")], list(range(1, 22)))
        self.assertEqual(store.list()[0].version, 21)  # the index follows the latest version on disk
        self.assertEqual(sorted(path.name for path in (self.root / "race").iterdir() if path.name.startswith(".")), [])


class MemoryStoresTest(unittest.TestCase):
    """The stores in memory: the public methods of the base classes, on the few methods a subclass writes."""

    def test_artifacts(self):
        store = MemoryArtifactStore(limit=2)
        self.assertIsInstance(store, ArtifactStore)
        first = store.save(Artifact(html="<h1>A</h1>", title="Sales", author="ana"))
        second = store.save(Artifact(html="<h1>B</h1>", title="Sales", id=first.id, author="bob"))
        self.assertEqual((first.version, second.version, second.id), (1, 2, first.id))
        self.assertEqual(first.metadata, {"library_version": library_version()})
        self.assertEqual(store.get(first.id), second)
        self.assertEqual(store.versions(first.id), [first, second])
        self.assertEqual([(summary.author, summary.owner) for summary in store.list()], [("bob", "ana")])
        self.assertEqual(second.owner, "ana")   # the owner is the author of the first version, kept by every version
        self.assertEqual(store.list(owner="bob"), [])
        other = store.save(Artifact(html="x", title="X"))
        self.assertEqual([summary.id for summary in store.list(limit=1)], [other.id])
        self.assertEqual(store.update_metadata(first.id, 1, {"status": "draft"}).metadata["status"], "draft")
        self.assertEqual([summary.id for summary in store.list()], [other.id, first.id])   # a change of metadata keeps the order
        store.save(Artifact(html="y", title="Y"))   # beyond the limit: the least recent goes
        self.assertEqual(len(store.list()), 2)
        self.assertIsNone(store.get(first.id))
        self.assertTrue(store.delete(other.id))
        self.assertFalse(store.delete(other.id))
        with self.assertRaises(TypeError):
            store.save("<p>html alone</p>")
        with self.assertRaises(ValueError):
            store.get("../x")

    def test_conversations(self):
        store = MemoryConversationStore()
        self.assertIsInstance(store, ConversationStore)
        a, b = Conversation(id="a", title="A"), Conversation(id="b", title="B")
        a.add_message({"role": "user", "content": "Sales?"})
        store.save(a)
        store.save(b)
        a.add_message({"role": "assistant", "content": "not saved"})
        self.assertEqual(len(store.get("a").messages), 1)   # kept as it was saved
        self.assertEqual([summary.id for summary in store.list()], ["b", "a"])
        page = store.list(limit=1)
        self.assertEqual([summary.id for summary in store.list(limit=1, cursor=page.next_cursor)], ["a"])
        self.assertTrue(store.delete("b"))
        self.assertIsNone(store.get("b"))
        with self.assertRaises(ValueError):
            store.delete("../b")


class ArtifactTest(Folder):
    """An artifact without storage: what it declares, its problems; saved, the same class with its id and version."""

    PAGE = ('<score-card measure="revenue"></score-card>\n<output-email subject="Sales"></output-email>'
            '<output-slack id="team"></output-slack>')

    def test_an_artifact_without_storage(self):
        artifact = Artifact(html=self.PAGE, title="Sales")
        self.assertEqual((artifact.id, artifact.version), (None, None))
        self.assertEqual([(output["name"], output["kind"]) for output in artifact.outputs], [("email", "email"), ("team", "slack")])
        self.assertEqual(artifact.outputs[0]["attrs"], {"subject": "Sales"})
        self.assertTrue(artifact.validate()["ok"])
        self.assertFalse(Artifact(html="<bar-chart measure=revenue by=nothing-here></bar-chart>").validate(
            setup="sandbox", dictionary={"measures": ["orders"], "dimensions": ["country"]})["ok"])
        with self.assertRaisesRegex(ValueError, "save it first"):
            Conversation().add_artifact(artifact)

    def test_validate_goes_to_the_engine(self):
        asked = []

        class Recorder:
            def validation_options(self):
                asked.append("validation_options")
                return {"dictionary": {"measures": ["revenue"], "dimensions": ["country"]}}

        # What the engine knows (validation_options) checks the page; an option given wins over the engine's
        self.assertTrue(Artifact(html=self.PAGE).validate(Recorder(), setup="sandbox")["ok"])
        self.assertEqual(asked, ["validation_options"])
        self.assertFalse(Artifact(html="<bar-chart measure=revenue by=nothing-here></bar-chart>").validate(Recorder(), setup="sandbox")["ok"])
        # One public way to render: Artifact.render (python/tests/test_outputs.py)
        self.assertFalse(hasattr(bi_components.Engine, "render_outputs"))

    def test_metadata_is_read_only(self):
        given = {"status": "draft", "pr": {"number": 1}}
        artifact = Artifact(html=self.PAGE, metadata=given)
        with self.assertRaises(TypeError):
            artifact.metadata["status"] = "merged"
        # A copy: the dict given, changed afterwards, does not change the artifact
        given["status"], given["pr"]["number"] = "merged", 2
        self.assertEqual(artifact.metadata, {"status": "draft", "pr": {"number": 1}})
        # to_dict gives a dict (JSON), and the artifact is pickled and copied as its fields
        self.assertEqual(json.loads(json.dumps(artifact.to_dict()))["metadata"], {"status": "draft", "pr": {"number": 1}})
        self.assertEqual(pickle.loads(pickle.dumps(artifact)), artifact)
        self.assertEqual(copy.deepcopy(artifact), artifact)
        self.assertEqual(Artifact(html="", metadata=None).metadata, {})
        with self.assertRaisesRegex(TypeError, "metadata is a JSON object"):
            Artifact(html="", metadata=["status"])
        # A change of metadata: the store's update_metadata, or another artifact
        store = MemoryArtifactStore()
        saved = store.save(artifact)
        self.assertEqual(store.update_metadata(saved.id, 1, {"status": "merged"}).metadata["status"], "merged")
        self.assertEqual(replace(artifact, metadata={**artifact.metadata, "status": "merged"}).metadata["status"], "merged")

    def test_fixed_ids_and_times_through_the_store(self):
        # new_id and now, the extension points of the stores for fixed ids and times (tests, recordings)
        class Fixed(MemoryArtifactStore):
            ids = iter(["first", "taken", "second"])

            def new_id(self):
                return next(self.ids)

            def now(self):
                return "2026-01-02T03:04:05Z"

        store = Fixed()
        store.save(Artifact(html="<p>A</p>", id="taken"))
        first, second = store.save(Artifact(html="<p>B</p>")), store.save(Artifact(html="<p>C</p>"))
        self.assertEqual((first.id, second.id), ("first", "second"))  # an id the store has is never taken again
        self.assertEqual(first.created_at, "2026-01-02T03:04:05Z")

        class FixedConversations(MemoryConversationStore):
            def now(self):
                return "2026-01-02T03:04:05Z"

        self.assertEqual(FixedConversations().save(Conversation(id="c")).updated_at, "2026-01-02T03:04:05Z")

    def test_a_store_gives_artifacts(self):
        saved = FileSystemArtifactStore(self.root).save(Artifact(html=self.PAGE, title="Sales"))
        self.assertIsInstance(saved, Artifact)
        self.assertEqual(saved.version, 1)
        self.assertEqual(saved.outputs[1]["name"], "team")


class ConversationStoreTest(Folder):
    def test_save_and_get(self):
        artifacts = FileSystemArtifactStore(self.root / "artifacts")
        store = FileSystemConversationStore(self.root / "conversations")
        self.assertIsInstance(store, ConversationStore)
        conversation = Conversation(title="Sales", metadata={"engine": "measures"}, model="Deep")
        self.assertRegex(conversation.id, r"^[0-9a-f]{16}$")
        conversation.add_message({"role": "user", "content": "How are sales?"})
        conversation.add_message({"role": "assistant", "content": "", "tool_calls": [{"id": "1", "name": "save_artifact", "arguments": {}}]})
        saved = artifacts.save(Artifact(html="<h1>Sales</h1>", title="Sales"))
        conversation.add_artifact(saved)
        conversation.add_artifact(saved)
        store.save(conversation)
        again = store.get(conversation.id)
        self.assertEqual(again, conversation)
        self.assertEqual(again.artifacts, [{"id": saved.id, "version": 1}])
        conversation.history = [{"role": "user", "content": "How are sales?"}]
        store.save(conversation)
        self.assertEqual((store.get(conversation.id).history, store.get(conversation.id).model), (conversation.history, "Deep"))
        self.assertEqual(store.list()[0].metadata, {"engine": "measures"})
        self.assertEqual(json.loads((self.root / "conversations" / f"{conversation.id}.json").read_text()), conversation.to_dict())
        self.assertIsNone(store.get("nothing"))
        with self.assertRaises(ValueError):
            conversation.add_message({"content": "no role"})
        with self.assertRaises(ValueError):
            store.get("../conversations/x")
        with self.assertRaises(ValueError):
            Conversation(id="../x")

    def test_a_saved_conversation_carries_the_contract(self):
        # Saved with contract 2, read again only with it: one of another contract, or of none, is refused with what to do
        store = FileSystemConversationStore(self.root)
        store.save(Conversation(id="a", title="A"))
        self.assertEqual(json.loads((self.root / "a.json").read_text())["contract"], 2)
        self.assertEqual(Conversation(id="a").to_dict()["contract"], 2)
        for contract, shown in ((None, "none"), (1, "1"), ("2", '"2"'), (3, "3")):
            data = {k: v for k, v in Conversation(id="old", title="Old").to_dict().items() if k != "contract"}
            if contract is not None:
                data["contract"] = contract
            bi_components.store._write(self.root / "old.json", data)
            with self.assertRaisesRegex(Invalid, f"The conversation 'old' is saved with contract {re.escape(shown)}: this version of BI Components reads contract 2. "
                                                 'Save it again with this version'):
                store.get("old")
        with self.assertRaisesRegex(Invalid, "reads contract 2"):
            Conversation.from_dict({"id": "x"})
        # Saved before 1.34, the history of the model and the model in its metadata: refused, with what to move
        data = {k: v for k, v in Conversation(id="old", title="Old").to_dict().items() if k not in ("history", "model")}
        data["metadata"] = {"history": [], "model": None}
        bi_components.store._write(self.root / "old.json", data)
        with self.assertRaisesRegex(Invalid, re.escape('saved without "history": saved before BI Components 1.34, whose "metadata" held the '
                                                       'history of the model and the model chosen. Move "metadata"."history"')):
            store.get("old")
        for wrong in ({"history": {}}, {"history": [], "model": 1}):
            with self.assertRaisesRegex(Invalid, "not a list, or a"):
                Conversation.from_dict({**Conversation(id="x").to_dict(), **wrong})
        # An old file never stops the store: the index leaves it out (with the reason in the log), get still refuses it
        with self.assertLogs("bi_components", "WARNING") as logged:
            store.rebuild_index()
        self.assertIn("left out of the index", logged.output[0])
        self.assertEqual([summary.id for summary in store.list()], ["a"])
        with self.assertRaises(Invalid):
            store.get("old")

    def test_list_and_delete(self):
        store = FileSystemConversationStore(self.root)
        a = Conversation(id="a", title="A")
        a.add_message({"role": "user", "content": "Sales?"})
        a.add_message({"role": "assistant", "content": "Up."})
        a.artifacts.append({"id": "x", "version": 2})
        store.save(a)
        store.save(Conversation(id="b", title="B"))
        self.assertEqual([c.id for c in store.list()], ["b", "a"])
        store.save(a)
        summary = store.list()[0]
        # A summary, without the messages: get() reads them
        self.assertIsInstance(summary, ConversationSummary)
        self.assertEqual(summary, ConversationSummary("a", "A", a.created_at, a.updated_at, 2, [{"id": "x", "version": 2}]))
        self.assertFalse(hasattr(summary, "messages"))
        page = store.list(limit=1)
        self.assertEqual(([c.id for c in page], [c.id for c in store.list(limit=1, cursor=page.next_cursor)]), (["a"], ["b"]))
        self.assertTrue(store.delete("b"))
        self.assertFalse(store.delete("b"))
        self.assertEqual([c.id for c in store.list()], ["a"])

    def test_the_index_is_rebuilt_from_the_files(self):
        store = FileSystemConversationStore(self.root)
        for name, updated in (("old", "2000-01-01T00:00:00Z"), ("new", "2001-01-01T00:00:00Z")):
            conversation = Conversation(id=name, title=name, updated_at=updated)
            bi_components.store._write(self.root / f"{name}.json", conversation.to_dict())
        # Files written by hand: the most recently updated first once the index is rebuilt
        self.assertEqual([c.id for c in store.list()], ["new", "old"])  # no index yet: built from the files
        bi_components.store._write(self.root / "older.json", Conversation(id="older", updated_at="1999-01-01T00:00:00Z").to_dict())
        self.assertEqual([c.id for c in store.list()], ["new", "old"])
        store.rebuild_index()
        self.assertEqual([c.id for c in store.list()], ["new", "old", "older"])
        index = json.loads((self.root / ".index.json").read_text())
        self.assertEqual(set(index["conversations"]), {"new", "old", "older"})
        self.assertNotIn(".index", [path.stem for path in store.root.glob("*.json") if bi_components.store.ID.fullmatch(path.stem)])

    def test_check_id(self):
        self.assertEqual(check_id("outputs-commentary"), "outputs-commentary")
        with self.assertRaises(ValueError):
            check_id("Outputs")


class MemoryResultStoreTest(unittest.TestCase):
    def test_a_result_and_its_query_the_oldest_forgotten_first(self):
        store = MemoryResultStore(size=2)
        self.assertIsInstance(store, ResultStore)
        for index in range(25):
            store.save(f"q_{index:08x}", {"measures": [str(index)]}, {"rows": [index]}, rights_key="*")
        self.assertIsNone(store.get("q_00000000", rights_key="*"))
        self.assertEqual(store.get(f"q_{24:08x}", rights_key="*"), {"rows": [24]})
        # The queries are kept ten times longer, to compute a result again
        self.assertEqual(store.spec(f"q_{5:08x}"), {"measures": ["5"]})
        self.assertIsNone(store.spec("q_00000000"))
        self.assertEqual(store.forget(f"q_{24:08x}"), {"rows": [24]})
        self.assertIsNone(store.get(f"q_{24:08x}", rights_key="*"))
        self.assertEqual(store.spec(f"q_{24:08x}"), {"measures": ["24"]})

    def test_a_result_is_given_only_for_the_key_of_the_rights_it_was_computed_with(self):
        # The store gets the key of the rights (engine.rights_key), never the rights: it compares texts
        store = MemoryResultStore()
        store.save("q_0000000a", {"measures": ["revenue"]}, {"rows": [1]}, rights_key="user:alice")
        self.assertEqual(store.get("q_0000000a", rights_key="user:alice"), {"rows": [1]})
        self.assertIsNone(store.get("q_0000000a", rights_key="user:bob"))
        self.assertIsNone(store.get("q_0000000a", rights_key="*"))
        with self.assertRaises(PermissionError):
            store.save("q_0000000a", {"measures": ["revenue"]}, {"rows": [2]}, rights_key="*")
        self.assertEqual(store.get("q_0000000a", rights_key="user:alice"), {"rows": [1]})
        # A key is a text: the rights themselves are refused, never serialized
        for wrong in ({"country": ["France"]}, None, object()):
            with self.subTest(wrong=wrong), self.assertRaisesRegex(TypeError, "rights_key"):
                store.get("q_0000000a", rights_key=wrong)
            with self.subTest(wrong=wrong), self.assertRaisesRegex(TypeError, "rights_key"):
                store.save("q_0000000c", {}, {"rows": []}, rights_key=wrong)
        with self.assertRaises(TypeError):
            store.get("q_0000000a", rights={"country": ["France"]})  # the former argument: gone

    def test_another_storage_is_a_subclass(self):
        with self.assertRaises(TypeError):
            ResultStore()


if __name__ == "__main__":
    unittest.main()
