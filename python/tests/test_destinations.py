"""Destinations, a send, its quota and its log: the stores, DestinationAccess, send_artifact and the routes."""

import json
import tempfile
import unittest
from pathlib import Path

from bi_components import (Artifact, Caller, DestinationAccess, FileSystemDestinationStore, FileSystemSendLog, MeasuresEngine, MemoryArtifactStore,
                           MemoryDestinationStore, MemorySendLog, PersonalDestination, Policy, send_artifact)
from bi_components.channels import Channel, SendResult
from bi_components.errors import Forbidden, Invalid, NotFound, QuotaExceeded

try:
    import duckdb
except ImportError:
    duckdb = None

SLACK = "https://hooks.slack.com/services/T0/B0/verysecret"
PAGE = """<source-api url="x"></source-api><output-teams id="card" title="Sales"></output-teams><output-slack></output-slack>
<score-card measure="revenue"></score-card>"""


class Reversed:
    """A vault for the tests: what it writes is not the text."""

    def seal(self, text):
        return text[::-1]

    def open(self, sealed):
        return sealed[::-1]


class Mine(Channel):
    kind = "teams"

    def __init__(self, fails=False):
        super().__init__(name="Me")
        self.sent, self.fails = [], fails

    def send(self, output):
        if self.fails:
            raise RuntimeError(SLACK)
        self.sent.append(output)
        return SendResult(True, "Sent to me")


def engine(asked=None):
    connection = duckdb.connect()
    connection.execute("create table orders as select * from (values ('ana', 12), ('bob', 5)) as t(country, revenue)")
    made = MeasuresEngine({"contract": 2, "table": "orders", "measures": [{"name": "revenue", "sql": "sum(revenue)"}], "dimensions": [{"name": "country"}]}, connection)
    if asked is not None:
        query = made.query
        made.query = lambda spec, *, rights: (asked.append(rights), query(spec, rights=rights))[1]
    return made


class StoreTest(unittest.TestCase):
    def test_an_address_never_leaves_the_store(self):
        with tempfile.TemporaryDirectory() as folder:
            for store in (MemoryDestinationStore(), FileSystemDestinationStore(folder, vault=Reversed())):
                with self.subTest(type(store).__name__):
                    ana, bob = (DestinationAccess(Caller(rights=None, user=user, destinations=store)) for user in ("ana", "bob"))
                    added = ana.add("  Sales   team ", "slack", SLACK)
                    self.assertEqual((added.name, added.address, added.owner), ("Sales team", "hooks.slack.com/…cret", "ana"))
                    self.assertEqual(added.actions, ("use", "edit", "delete", "share", "transfer"))
                    self.assertNotIn("verysecret", repr(ana.list()))
                    self.assertEqual(store.get_secret(added.id), SLACK)
                    self.assertNotIn("verysecret", repr(ana.channel(added.id)))
                    self.assertEqual(bob.list(), [])
                    self.assertRaises(NotFound, lambda: bob.channel(added.id))
                    ana.share(added.id, "bob", "use")
                    self.assertEqual([(one.name, one.actions) for one in bob.list()], [("Sales team", ("use",))])
                    self.assertRaises(Forbidden, lambda: bob.update(added.id, name="Mine"))
                    self.assertRaises(Forbidden, lambda: bob.delete(added.id))
                    renamed = ana.update(added.id, name="Sales")   # its secret stays
                    self.assertEqual((renamed.name, store.get_secret(added.id)), ("Sales", SLACK))
                    ana.update(added.id, url=SLACK.replace("very", "other"))
                    self.assertIn("othersecret", store.get_secret(added.id))
                    ana.transfer(added.id, "bob")
                    self.assertEqual((store.get(added.id).owner, ana.summary(added.id).actions), ("bob", ("use",)))
                    self.assertTrue(bob.delete(added.id))
                    self.assertRaises(NotFound, lambda: store.get_secret(added.id))
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_what_a_folder_holds(self):
        with tempfile.TemporaryDirectory() as folder:
            store = FileSystemDestinationStore(folder, vault=Reversed())
            added = store.add("Sales", "slack", SLACK, owner="ana")
            text = (Path(folder) / added.id / "destination.json").read_text()
            self.assertNotIn("verysecret", text)
            self.assertEqual(json.loads(text)["contract"], 2)
            other = FileSystemDestinationStore(folder, vault=type("Broken", (Reversed,), {"open": lambda self, sealed: 1 / 0})())
            self.assertRaisesRegex(Invalid, "give it again", lambda: other.get_secret(added.id))
            self.assertRaisesRegex(TypeError, "FernetVault", lambda: FileSystemDestinationStore(folder, vault=None))

    def test_refused(self):
        class Company(Policy):
            def validate_destination(self, person, kind, url):
                if "/T0/" not in url:
                    raise Invalid("This webhook is not of our company")

            def may_add_destination(self, person):
                return person.user == "ana"

        store = MemoryDestinationStore()
        ana, bob = (DestinationAccess(Caller(rights=None, user=user, destinations=store, policy=Company())) for user in ("ana", "bob"))
        with self.assertRaisesRegex(Invalid, "not of our company") as refused:
            ana.add("X", "slack", SLACK.replace("T0", "T9"))
        self.assertNotIn("verysecret", str(refused.exception))
        for name, kind, url in (("X", "slack", "https://evil.example/hook"), ("X", "fax", SLACK), ("", "slack", SLACK), ("x" * 61, "slack", SLACK)):
            self.assertRaises(Invalid, lambda: ana.add(name, kind, url))
        self.assertRaises(Forbidden, lambda: bob.add("X", "slack", SLACK))
        self.assertEqual(store.list(), [])

    def test_the_channels_are_those_of_the_host(self):
        class TeamsOnly(Policy):
            given = ["teams"]

            def destination_kinds(self, person):
                return self.given

        store = MemoryDestinationStore()
        kept = store.add("Before", "slack", SLACK, owner="ana")
        access = DestinationAccess(Caller(rights=None, user="ana", destinations=store, policy=(policy := TeamsOnly())))
        self.assertEqual((access.kinds(), access.may_add()), (("teams",), True))
        with self.assertRaisesRegex(Invalid, "Slack is not one of your channels: "):
            access.add("X", "slack", SLACK)
        self.assertRaises(Invalid, lambda: access.update(kept.id, url=SLACK))
        self.assertEqual(access.update(kept.id, name="Renamed").name, "Renamed")
        policy.given = []
        self.assertFalse(access.may_add())
        for policy.given in ("teams", ["fax"]):
            self.assertRaisesRegex(ValueError, "destination_kinds", access.kinds)

    def test_the_sample_of_an_email_has_a_subject_and_a_text(self):
        from unittest import mock

        from bi_components.channels import SmtpEmail

        with mock.patch("smtplib.SMTP") as smtp:
            access = DestinationAccess(Caller(rights=None, user="ana@example.com", personal_destinations=[
                PersonalDestination("email", "My email", lambda: SmtpEmail("smtp.example.com", "bi@example.com", "ana@example.com"), kind="email")]))
            self.assertTrue(access.test("email").ok, access.test("email"))
        message = next(call.args[0] for call in smtp.mock_calls if call[0].endswith("send_message"))
        self.assertEqual((message["Subject"], message["To"]), ("Test", "ana@example.com"))
        self.assertIn("this destination works", message.as_string())

    def test_a_personal_destination_does_not_change(self):
        mine = Mine()
        access = DestinationAccess(Caller(rights=None, user="ana", personal_destinations=[
            PersonalDestination("me", "Me on Teams", mine), PersonalDestination("email", "My email", kind="email", off="Email is off")]))
        self.assertEqual([(one.id, one.kind, one.actions) for one in access.list()], [("me", "teams", ("use",)), ("email", "email", ("use",))])
        for change in (lambda: access.update("me", name="X"), lambda: access.share("me", "bob", "use"), lambda: access.delete("me"), lambda: access.add("X", "slack", SLACK)):
            self.assertRaises(Forbidden, change)
        self.assertTrue(access.test("me").ok)
        self.assertEqual(mine.sent[0].kind, "teams")
        self.assertEqual((access.test("email").ok, access.test("email").message), (False, "Email is off"))
        self.assertRaisesRegex(TypeError, "kind is one of", lambda: PersonalDestination("x", "X"))


@unittest.skipIf(duckdb is None, "duckdb is not installed")
class SendTest(unittest.TestCase):
    def setUp(self):
        self.artifacts, self.destinations, self.sends, self.mine = MemoryArtifactStore(), MemoryDestinationStore(), MemorySendLog(), Mine()
        self.saved = self.artifacts.save(Artifact(html=PAGE, title="Sales", author="ana"))

    def caller(self, user="ana", **more):
        return Caller(**{"rights": {"country": [user]}, "user": user, "artifacts": self.artifacts, "destinations": self.destinations, "sends": self.sends,
                         "personal_destinations": [PersonalDestination("me", "Me on Teams", self.mine)], **more})

    def test_sent_once_with_the_rights_of_the_person_and_logged(self):
        asked = []
        done = send_artifact(self.caller(), engine(asked), self.saved.id, [{"output": "card", "destination": "me"}])
        self.assertEqual([(one.ok, one.message, one.output, one.destination_name, one.person, one.rights_of, one.version) for one in done],
                         [(True, "Sent to me", "card", "Me on Teams", "ana", "ana", 1)], done)
        self.assertEqual(asked, [{"country": ["ana"]}])
        self.assertIn("12", json.dumps(self.mine.sent[0].payload))
        self.assertEqual(self.sends.list(self.saved.id), done)

    def test_refused_before_anything_is_rendered(self):
        private = self.destinations.add("Theirs", "slack", SLACK, owner="bob")
        asked = []

        class Few(Policy):
            def check_quota(self, person, action, count):
                raise QuotaExceeded(f"{count} {action} too many")

        for error, message, person, deliveries, options in (
            (Invalid, "has card, slack", self.caller(), [{"output": "email", "destination": "me"}], {}),
            (Invalid, "does not go to", self.caller(), [{"output": "slack", "destination": "me"}], {}),
            (NotFound, "", self.caller(), [{"output": "slack", "destination": private.id}], {}),
            (Invalid, "Choose", self.caller(), [], {}),
            (Invalid, "Choose", self.caller(), None, {}),
            (NotFound, "", self.caller("eve"), [{"output": "card", "destination": "me"}], {}),
            (QuotaExceeded, "1 send too many", self.caller(policy=Few()), [{"output": "card", "destination": "me"}], {}),
            (TypeError, "no test", self.caller(), [{"output": "card", "destination": "me"}], {"test": True}),
        ):
            with self.subTest(message=message, error=error.__name__), self.assertRaisesRegex(error, message):
                send_artifact(person, engine(asked), self.saved.id, deliveries, **options)
        self.assertEqual((asked, self.sends.records), ([], []))

    def test_a_message_says_who_sent_it_and_with_whose_rights(self):
        to = [{"output": "card", "destination": "me"}]
        first = lambda: self.mine.sent[-1].payload["attachments"][0]["content"]["body"][0]["text"]
        send_artifact(self.caller(), engine(), self.saved.id, to)
        self.assertEqual(first(), "Sent by ana")
        [record] = send_artifact(self.caller(rights_of="bob"), engine(), self.saved.id, to, lang="fr")
        self.assertEqual((first(), record.person, record.rights_of), ("Envoyé par ana, chiffres calculés avec les droits de bob", "ana", "bob"))
        send_artifact(self.caller(), engine(), self.saved.id, to, note="From Ana, of the sales team")
        self.assertEqual(first(), "From Ana, of the sales team")
        send_artifact(self.caller(), engine(), self.saved.id, to, note="")
        self.assertNotIn("ana", first())
        self.assertRaisesRegex(TypeError, "rights_of", lambda: self.caller(rights_of=3))

    def test_a_channel_that_fails_says_no_secret_and_is_logged(self):
        self.mine.fails = True
        record = send_artifact(self.caller(), engine(), self.saved.id, [{"output": "card", "destination": "me"}])[0]
        self.assertEqual((record.ok, record.message, record.action), (False, "Could not send (RuntimeError)", "send"))

    def test_a_query_that_fails_sends_nothing(self):
        failing = MeasuresEngine({"contract": 2, "table": "secret_detail", "measures": [{"name": "revenue", "sql": "sum(revenue)"}]}, duckdb.connect())
        with self.assertLogs("bi_components"):
            record = send_artifact(self.caller(), failing, self.saved.id, [{"output": "card", "destination": "me"}])[0]
        self.assertFalse(record.ok)
        self.assertNotIn("secret_detail", record.message)
        self.assertEqual(self.mine.sent, [])

    def test_the_log_in_a_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            log = FileSystemSendLog(folder)
            sent = [send_artifact(self.caller(sends=log), engine(), self.saved.id, [{"output": "card", "destination": "me"}])[0] for _ in range(2)]
            self.assertEqual(FileSystemSendLog(folder).list(self.saved.id), sent[::-1])
            self.assertEqual(len(log.list(self.saved.id, limit=1)), 1)
            self.assertEqual(log.list("other"), [])

    def test_send_is_offered_when_there_is_something_to_send_and_where(self):
        from bi_components import ArtifactAccess

        def actions(html, **more):
            saved = self.artifacts.save(Artifact(html=html, author="ana"))
            return ArtifactAccess(self.caller(**more)).summary(saved.id).actions

        self.assertIn("send", actions(PAGE))
        self.assertNotIn("send", actions("<score-card measure='revenue'></score-card>"))
        self.assertNotIn("send", actions(PAGE, destinations=None, personal_destinations=()))


try:
    from bi_components.chat import create_chat_app
    from test_chat import call
except ImportError:
    create_chat_app = None


@unittest.skipIf(create_chat_app is None or duckdb is None, "the chat extra or duckdb is not installed")
class RoutesTest(unittest.TestCase):
    def test_destinations_and_a_send(self):
        artifacts, store, mine, seen = MemoryArtifactStore(), MemoryDestinationStore(), Mine(), []
        saved = artifacts.save(Artifact(html=PAGE, title="Sales", author="ana"))
        who = {"user": "ana", "destinations": store, "personal_destinations": [PersonalDestination("me", "Me on Teams", mine)], "sends": MemorySendLog()}

        def caller(request):
            seen.append(getattr(request.state, "body", None))
            return Caller(rights=None, artifacts=artifacts, **who)

        app = create_chat_app(engine(), None, caller=caller, render_options=lambda person, artifact: {"link": f"https://example.com/{artifact.id}"})

        def ask(method, path, body=None, status=200):
            code, _, answer = call(app, method, path, body)
            self.assertEqual(code, status, answer)
            self.assertNotIn(b"verysecret", answer)
            return json.loads(answer)

        added = ask("POST", "/api/destinations", {"name": "Sales", "kind": "slack", "url": SLACK})
        self.assertEqual({key: added[key] for key in ("name", "label", "address", "outputs", "personal", "off")},
                         {"name": "Sales", "label": "Slack", "address": "hooks.slack.com/…cret", "outputs": ["slack"], "personal": False, "off": None})
        self.assertIn("hooks.slack.com", ask("POST", "/api/destinations", {"name": "X", "kind": "slack", "url": "https://evil.example/verysecret"}, 400)["detail"])
        listed = ask("GET", "/api/destinations")
        self.assertEqual(([one["name"] for one in listed["destinations"]], listed["may_add"], [one["id"] for one in listed["kinds"]]),
                         (["Me on Teams", "Sales"], True, ["teams", "slack", "google_chat"]))
        self.assertEqual(ask("PATCH", f"/api/destinations/{added['id']}", {"name": "Sales team"})["name"], "Sales team")
        ask("PATCH", f"/api/destinations/{added['id']}", {}, 400)
        self.assertEqual(ask("POST", "/api/destinations/me/test"), {"ok": True, "message": "Sent to me"})
        self.assertEqual(ask("POST", f"/api/destinations/{added['id']}/sharing", {"principal": "bob", "level": "use"})["shares"][0]["principal"], "bob")
        ask("DELETE", "/api/destinations/me", status=403)
        shown = ask("GET", f"/api/artifacts/{saved.id}/send")
        self.assertEqual((shown["outputs"], shown["person"], shown["sends"]), ([{"name": "card", "kind": "teams"}, {"name": "slack", "kind": "slack"}], "ana", []))
        body = {"version": 1, "deliveries": [{"output": "card", "destination": "me"}], "engine": "x"}
        done = ask("POST", f"/api/artifacts/{saved.id}/send", body)
        self.assertEqual((done["ok"], done["sends"][0]["message"], seen[-1]), (True, "Sent to me", body))
        self.assertIn(f"https://example.com/{saved.id}", json.dumps(mine.sent[-1].payload))
        self.assertEqual(len(ask("GET", f"/api/artifacts/{saved.id}/send")["sends"]), 1)
        who["user"] = "bob"
        self.assertEqual([one["actions"] for one in ask("GET", "/api/destinations")["destinations"]], [["use"], ["use"]])
        ask("GET", f"/api/artifacts/{saved.id}/send", status=404)
        who.update(user="ana", destinations=None, personal_destinations=[])
        self.assertEqual(ask("GET", "/api/destinations"), {"destinations": [], "may_add": False, "kinds": []})
        ask("POST", f"/api/artifacts/{saved.id}/send", body, 403)
