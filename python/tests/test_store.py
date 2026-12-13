"""ArtifactStore and ConversationStore on the file system, and MemoryResultStore (`bi_components.store`): no network.

    python3 -m unittest discover python/tests
"""

from __future__ import annotations

import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

import bi_components  # noqa: E402
from bi_components import (  # noqa: E402
    ArtifactStore,
    Conversation,
    ConversationStore,
    FileSystemArtifactStore,
    FileSystemConversationStore,
    MemoryResultStore,
    ResultStore,
)
from bi_components.mcp_app import library_version  # noqa: E402
from bi_components.store import check_id  # noqa: E402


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
        first = store.save("<h1>A</h1>", title="Sales", author="hq")
        self.assertRegex(first.id, r"^[0-9a-f]{16}$")
        self.assertEqual((first.version, first.title, first.html, first.author, first.metadata), (1, "Sales", "<h1>A</h1>", "hq", {"library_version": library_version()}))
        second = store.save("<h1>B</h1>", title="Sales 2", artifact_id=first.id, metadata={"status": "draft"})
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
        saved = store.save("<p>x</p>", title="X")
        self.assertEqual(saved.metadata["library_version"], bi_components.mcp_app.library_version())
        self.assertRegex(saved.metadata["library_version"], r"^\d+\.\d+\.\d+")
        # What the caller gives is kept: an artifact imported from elsewhere, written for another version
        kept = store.save("<p>y</p>", title="Y", artifact_id=saved.id, metadata={"library_version": "1.9.0", "status": "draft"})
        self.assertEqual(kept.metadata, {"library_version": "1.9.0", "status": "draft"})

    def test_a_given_id_starts_an_artifact(self):
        store = FileSystemArtifactStore(self.root)
        saved = store.save("<p>x</p>", title="CO2", artifact_id="co2-emissions-world")
        self.assertEqual((saved.id, saved.version), ("co2-emissions-world", 1))

    def test_list_and_delete(self):
        store = FileSystemArtifactStore(self.root)
        a = store.save("a", title="A", artifact_id="a")
        b = store.save("b", title="B", artifact_id="b")
        a2 = store.save("a2", title="A", artifact_id="a")
        self.assertEqual([saved.id for saved in store.list()][0], "a")
        self.assertEqual({saved.id: saved.version for saved in store.list()}, {"a": 2, "b": 1})
        self.assertTrue(store.delete(b.id))
        self.assertFalse(store.delete(b.id))
        self.assertEqual(store.list(), [a2])
        self.assertEqual(a.version, 1)

    def test_limit(self):
        store = FileSystemArtifactStore(self.root, limit=2)
        ids = [store.save(str(n), title=str(n)).id for n in range(4)]
        self.assertEqual({saved.id for saved in store.list()}, set(ids[2:]))

    def test_update_metadata(self):
        store = FileSystemArtifactStore(self.root)
        saved = store.save("<p>x</p>", title="X", metadata={"status": "draft", "branch": "b"})
        updated = store.update_metadata(saved.id, 1, {"status": "proposed", "branch": None, "pr": "https://example.com/1"})
        self.assertEqual(updated.metadata, {"status": "proposed", "library_version": library_version(), "pr": "https://example.com/1"})
        self.assertEqual(updated.html, saved.html)
        self.assertEqual(store.get(saved.id, 1), updated)
        with self.assertRaises(KeyError):
            store.update_metadata(saved.id, 2, {})
        with self.assertRaises(TypeError):
            store.update_metadata(saved.id, 1, {"date": object()})

    def test_ids_are_never_paths(self):
        store = FileSystemArtifactStore(self.root / "artifacts")
        for bad in ("../x", "..", ".", "a/b", "a\\b", "", "A", "x" * 65, "-a", 3, "a.json", "a\x00"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    store.save("x", title="x", artifact_id=bad)
                with self.assertRaises(ValueError):
                    store.get(bad)
        self.assertEqual(list((self.root).iterdir()), [self.root / "artifacts"])

    def test_two_writers_get_two_versions(self):
        store = FileSystemArtifactStore(self.root)
        store.save("0", title="0", artifact_id="race")
        other = FileSystemArtifactStore(self.root)
        threads = [threading.Thread(target=(store if n % 2 else other).save, args=(str(n),), kwargs={"title": "t", "artifact_id": "race"})
                   for n in range(20)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual([saved.version for saved in store.versions("race")], list(range(1, 22)))
        self.assertEqual(sorted(path.name for path in (self.root / "race").iterdir() if path.name.startswith(".")), [])


class ConversationStoreTest(Folder):
    def test_save_and_get(self):
        artifacts = FileSystemArtifactStore(self.root / "artifacts")
        store = FileSystemConversationStore(self.root / "conversations")
        self.assertIsInstance(store, ConversationStore)
        conversation = Conversation(title="Sales", metadata={"engine": "measures"})
        self.assertRegex(conversation.id, r"^[0-9a-f]{16}$")
        conversation.add_message({"role": "user", "content": "How are sales?"})
        conversation.add_message({"role": "assistant", "content": "", "tool_calls": [{"id": "1", "name": "save_artifact", "arguments": {}}]})
        saved = artifacts.save("<h1>Sales</h1>", title="Sales")
        conversation.add_artifact(saved)
        conversation.add_artifact(saved)
        store.save(conversation)
        again = store.get(conversation.id)
        self.assertEqual(again, conversation)
        self.assertEqual(again.artifacts, [{"id": saved.id, "version": 1}])
        self.assertEqual(json.loads((self.root / "conversations" / f"{conversation.id}.json").read_text()), conversation.to_dict())
        self.assertIsNone(store.get("nothing"))
        with self.assertRaises(ValueError):
            conversation.add_message({"content": "no role"})
        with self.assertRaises(ValueError):
            store.get("../conversations/x")
        with self.assertRaises(ValueError):
            Conversation(id="../x")

    def test_list_and_delete(self):
        store = FileSystemConversationStore(self.root)
        a = store.save(Conversation(id="a", title="A"))
        b = store.save(Conversation(id="b", title="B"))
        b.updated_at = "2000-01-01T00:00:00Z"
        bi_components.store._write(self.root / "b.json", b.to_dict())
        self.assertEqual([c.id for c in store.list()], ["a", "b"])
        self.assertTrue(store.delete("b"))
        self.assertFalse(store.delete("b"))
        self.assertEqual(store.list(), [a])

    def test_check_id(self):
        self.assertEqual(check_id("outputs-commentary"), "outputs-commentary")
        with self.assertRaises(ValueError):
            check_id("Outputs")


class MemoryResultStoreTest(unittest.TestCase):
    def test_a_result_and_its_query_the_oldest_forgotten_first(self):
        store = MemoryResultStore(size=2)
        self.assertIsInstance(store, ResultStore)
        for index in range(25):
            store.save(f"q_{index:08x}", {"metrics": [str(index)]}, {"rows": [index]})
        self.assertIsNone(store.get("q_00000000"))
        self.assertEqual(store.get(f"q_{24:08x}"), {"rows": [24]})
        # The queries are kept ten times longer, to compute a result again
        self.assertEqual(store.spec(f"q_{5:08x}"), {"metrics": ["5"]})
        self.assertIsNone(store.spec("q_00000000"))
        self.assertEqual(store.forget(f"q_{24:08x}"), {"rows": [24]})
        self.assertIsNone(store.get(f"q_{24:08x}"))
        self.assertEqual(store.spec(f"q_{24:08x}"), {"metrics": ["24"]})

    def test_another_storage_is_a_subclass(self):
        with self.assertRaises(TypeError):
            ResultStore()


if __name__ == "__main__":
    unittest.main()
