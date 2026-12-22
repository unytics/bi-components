"""Who may do what: Policy, ArtifactAccess and SkillAccess, the sharing kept by the stores, the versions."""

import json
import tempfile
import unittest
from pathlib import Path

from bi_components import (Artifact, ArtifactAccess, Caller, FileSystemArtifactStore, FileSystemSkillStore, LayeredSkillStore, Level,
                           MemoryArtifactStore, MemorySkillStore, Policy, Skill, SkillAccess)
from bi_components.errors import Conflict, Forbidden, Invalid, NotFound

HTML = "<score-card measure='revenue'></score-card>"
OWNER = ("view", "edit", "restore", "delete", "share", "transfer")


class Company(Policy):
    """What a host writes: its levels, its admins, its people."""

    artifact_levels = (Level("use", "Utilisateur", ("view",)),)

    def actions(self, person, obj):
        return self.every(obj) if "admins" in person.groups else super().actions(person, obj)

    def validate_share(self, person, obj, principal, level):
        if principal == "out@elsewhere.com":
            raise Invalid("This person cannot open the app")

    def validate_save(self, person, current, draft):
        if "forbidden" in getattr(draft, "html", ""):
            raise Forbidden("Not this")

    def directory(self, person, query):
        people = [{"id": "sales", "label": "Sales team", "kind": "group"}, {"id": "bob@x.com", "label": "Bob", "kind": "user"}]
        return [one for one in people if query.lower() in f"{one['id']} {one['label']}".lower()]


class SharingTest(unittest.TestCase):
    def stores(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        return MemoryArtifactStore(), FileSystemArtifactStore(folder.name)

    def test_an_artifact_shared_transferred_and_no_longer_shared(self):
        for store in self.stores():
            with self.subTest(type(store).__name__):
                ana, bob, eve = (ArtifactAccess(Caller(rights=None, user=f"{name}@x.com", groups=groups, artifacts=store))
                                 for name, groups in (("ana", ()), ("bob", ("sales",)), ("eve", ())))
                saved = ana.save(Artifact(html=HTML, title="Sales", owner="eve@x.com"))
                self.assertEqual((saved.owner, saved.author), ("ana@x.com", "ana@x.com"))   # theirs, whatever the draft says
                self.assertEqual(ana.summary(saved.id).actions, OWNER)
                for access in (bob, eve):   # not shared: it does not exist for them
                    self.assertEqual(list(access.list()), [])
                    for refused in (lambda: access.get(saved.id), lambda: access.save(Artifact(html=HTML, id=saved.id)), lambda: access.delete(saved.id)):
                        self.assertRaises(NotFound, refused)
                ana.share(saved.id, "sales", "read")
                self.assertEqual([(one.id, one.actions) for one in bob.list()], [(saved.id, ("view",))])
                self.assertEqual(bob.get(saved.id).title, "Sales")
                for refused in (lambda: bob.save(Artifact(html=HTML, id=saved.id)), lambda: bob.share(saved.id, "eve@x.com", "edit"),
                                lambda: bob.sharing(saved.id), lambda: bob.transfer(saved.id, "bob@x.com"), lambda: bob.restore(saved.id, 1)):
                    self.assertRaises(Forbidden, refused)
                self.assertEqual(list(eve.list()), [])
                ana.share(saved.id, "sales", "edit")   # one share for each: its level changes
                self.assertEqual([(one.principal, one.level) for one in ana.sharing(saved.id).shares], [("sales", "edit")])
                second = bob.save(Artifact(html=HTML + "2", title="Sales", id=saved.id), expected_version=1)
                self.assertEqual((second.version, second.author, second.owner), (2, "bob@x.com", "ana@x.com"))
                self.assertRaises(Invalid, lambda: ana.share(saved.id, "eve@x.com", "admin"))
                self.assertRaises(Invalid, lambda: ana.share(saved.id, "ana@x.com", "read"))
                self.assertRaises(Invalid, lambda: ana.share(saved.id, " ", "read"))
                # Transferred: the former owner keeps the first level; every version has the new owner
                ana.transfer(saved.id, "eve@x.com")
                self.assertEqual(eve.summary(saved.id).actions, OWNER)
                self.assertEqual(ana.summary(saved.id).actions, ("view", "edit", "restore"))
                self.assertEqual({ana.get(saved.id, version).owner for version in (1, 2)}, {"eve@x.com"})
                self.assertEqual([one.owner for one in store.list(owner="eve@x.com")], ["eve@x.com"])
                third = ana.save(Artifact(html=HTML, title="Sales", id=saved.id), expected_version=2)
                self.assertEqual(third.owner, "eve@x.com")
                eve.unshare(saved.id, "ana@x.com")
                self.assertRaises(NotFound, lambda: ana.get(saved.id))
                eve.delete(saved.id)
                self.assertIsNone(store.read_sharing(saved.id))

    def test_pages_count_what_the_person_sees(self):
        store = MemoryArtifactStore()
        for index in range(6):
            ArtifactAccess(Caller(rights=None, user="ana" if index % 2 else "bob", artifacts=store)).save(Artifact(html=HTML, title=str(index)))
        ana = ArtifactAccess(Caller(rights=None, user="ana", artifacts=store))
        page = ana.list(limit=2)
        self.assertEqual([one.title for one in page], ["5", "3"])
        self.assertEqual([one.title for one in ana.list(limit=2, cursor=page.next_cursor)], ["1"])

    def test_the_file_of_a_sharing_has_its_contract(self):
        _, store = self.stores()
        ana = ArtifactAccess(Caller(rights=None, user="ana", artifacts=store))
        saved = ana.save(Artifact(html=HTML))
        ana.share(saved.id, "bob", "read")
        path = Path(store.root) / saved.id / "sharing.json"
        kept = json.loads(path.read_text())
        self.assertEqual(kept, {"contract": 2, "owner": "ana", "shares": [{"principal": "bob", "level": "read", "label": "", "kind": ""}]})
        store.rebuild_index()
        self.assertEqual(store.summaries()[0][1].shares[0].principal, "bob")
        path.write_text(json.dumps({**kept, "contract": 1}))
        self.assertRaisesRegex(Invalid, "contract 1", lambda: store.read_sharing(saved.id))

    def test_the_policy_of_a_host(self):
        store = MemoryArtifactStore()
        ana, admin = (ArtifactAccess(Caller(rights=None, user=user, groups=groups, artifacts=store, policy=Company()))
                      for user, groups in (("ana@x.com", ()), ("zoe@x.com", ("admins",))))
        saved = ana.save(Artifact(html=HTML))
        self.assertEqual(admin.summary(saved.id).actions, OWNER)   # without a share
        self.assertRaisesRegex(Invalid, "cannot open the app", lambda: ana.share(saved.id, "out@elsewhere.com", "use"))
        self.assertRaisesRegex(Invalid, "cannot open the app", lambda: ana.transfer(saved.id, "out@elsewhere.com"))
        self.assertRaisesRegex(Invalid, "a person, not a group", lambda: ana.transfer(saved.id, "sales"))
        self.assertRaisesRegex(Forbidden, "Not this", lambda: ana.save(Artifact(html="forbidden", id=saved.id), expected_version=1))
        share = ana.share(saved.id, "sales", "use").shares[0]
        self.assertEqual((share.label, share.kind), ("Sales team", "group"))   # said by the directory, not by the page

    def test_a_store_that_shares_nothing_and_an_old_one(self):
        class Plain(MemoryArtifactStore):
            shareable = False

        ana = ArtifactAccess(Caller(rights=None, user="ana", artifacts=Plain()))
        self.assertEqual(ana.summary(ana.save(Artifact(html=HTML)).id).actions, ("view", "edit", "restore", "delete"))
        with self.assertRaisesRegex(TypeError, "Policy.actions"):
            class Old(MemoryArtifactStore):
                def actions(self, summary):
                    return ()
        self.assertRaisesRegex(TypeError, "an instance", lambda: Caller(rights=None, policy=Policy))
        self.assertRaisesRegex(TypeError, "groups", lambda: Caller(rights=None, groups="sales"))

    def test_skills(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        certified = MemorySkillStore([Skill.write("certified", "Reviewed", "Do")], read_only=True)
        shared = LayeredSkillStore(certified, FileSystemSkillStore(folder.name))
        ana, bob = (SkillAccess(Caller(rights=None, user=user, skills=shared)) for user in ("ana", "bob"))
        saved = ana.save(Skill.write("mine", "Mine", "Do"))
        self.assertEqual([(one.name, one.actions) for one in ana.list()], [("certified", ("view",)), ("mine", ("view", "edit", "delete", "share", "transfer"))])
        self.assertEqual([one.name for one in bob.list()], ["certified"])
        self.assertRaises(NotFound, lambda: bob.get(saved.id))
        self.assertRaises(Forbidden, lambda: ana.share("certified", "bob", "read"))
        ana.share(saved.id, "bob", "edit")
        self.assertEqual(bob.save(Skill.write("mine", "Bob's", "Do", id=saved.id)).owner, "ana")
        ana.transfer(saved.id, "bob")
        self.assertEqual((bob.get(saved.id).owner, ana.summary(saved.id).actions), ("bob", ("view", "edit")))
        self.assertTrue(bob.delete(saved.id))
        self.assertEqual(list(Path(folder.name).iterdir()), [])


class VersionsTest(unittest.TestCase):
    def test_history_restore_and_conflict(self):
        store = MemoryArtifactStore()
        ana = ArtifactAccess(Caller(rights=None, user="ana", artifacts=store))
        saved = ana.save(Artifact(html="<p>1</p>", title="One"))
        ana.save(Artifact(html="<p>2</p>", title="Two", id=saved.id), expected_version=1)
        ana.share(saved.id, "bob", "edit")
        bob = ArtifactAccess(Caller(rights=None, user="bob", artifacts=store))
        back = bob.restore(saved.id, 1, expected_version=2)
        self.assertEqual((back.version, back.html, back.title, back.author, back.owner), (3, "<p>1</p>", "One", "bob", "ana"))
        self.assertEqual([(one["version"], one["author"]) for one in ana.history(saved.id)], [(1, "ana"), (2, "ana"), (3, "bob")])
        with self.assertRaises(Conflict) as late:
            ana.save(Artifact(html="<p>4</p>", id=saved.id), expected_version=2)
        self.assertEqual((late.exception.version, late.exception.author, late.exception.status), (3, "bob", 409))
        self.assertRaises(Conflict, lambda: ana.restore(saved.id, 1, expected_version=2))
        self.assertRaises(NotFound, lambda: ana.restore(saved.id, 9, expected_version=3))
        self.assertEqual(len(store.versions(saved.id)), 3)

    def test_two_writers_at_once(self):
        class Raced(MemoryArtifactStore):
            def write_version(self, artifact, *, replace=False):
                if artifact.version == 2 and artifact.author == "ana":   # bob takes the number between the check and the write
                    super().write_version(Artifact(html="bob's", id=artifact.id, version=2, author="bob"))
                return super().write_version(artifact, replace=replace)

        ana = ArtifactAccess(Caller(rights=None, user="ana", artifacts=Raced()))
        saved = ana.save(Artifact(html=HTML))
        self.assertRaises(Conflict, lambda: ana.save(Artifact(html=HTML, id=saved.id), expected_version=1))
        self.assertEqual(ana.get(saved.id).html, "bob's")
