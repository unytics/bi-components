"""Tests of sending.py and its routes: the schedules of a user, POST /api/run-schedules, and "Send now" of the
Schedule dialog (POST /api/artifacts/{id}/send), which goes through the same render and send. A user sends only to
themselves: their verified address, and the webhooks of « Destinations ». No network: the tokens are checked by a
fake verifier, the HTTP post to a webhook is a fake opener, or `send` is a fake.

    python -m pytest docs/examples/server/tests/test_sending.py
"""

from __future__ import annotations

import datetime
import io
import json
import logging
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from bi_components import Artifact, FileSystemArtifactStore  # noqa: E402
from bi_components.channels import CardOutput, ChatWebhook  # noqa: E402
from cryptography.fernet import Fernet  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
import sending  # noqa: E402
from accounts import Spaces, Vault  # noqa: E402
from auth import Auth  # noqa: E402
from sending import Destination, SendError, UserDestinations, check_deliveries, deliver, destinations_of, email_sender, is_due, outputs_of, run_schedules, set_schedule  # noqa: E402
from usage import Usage  # noqa: E402

# Made-up addresses of the shape each channel gives: no real secret
SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
TEAMS = "https://prod-00.westeurope.logic.azure.com:443/workflows/fake/triggers/manual/paths/invoke?api-version=2016-06-01&sig=notarealsig"
CARD = {"text": "Sales", "blocks": [{"type": "header", "text": {"type": "plain_text", "text": "Sales"}}]}
TEAMS_CARD = {"type": "message", "attachments": []}
SEED = HERE.parent / "data" / "artifacts"
WITH_SLACK = "14dbc8054426ffeb"   # a recorded artifact with a Slack output
ANA = {"Authorization": "Bearer ok:ana-uid:ana@example.com"}
BOB = {"Authorization": "Bearer ok:bob-uid:bob@example.com"}


def fake_verify(token: str) -> dict:
    """The claims of a token of the tests: "ok:" then the uid, ":", the address, and ":unverified" or nothing."""
    kind, uid, email, *rest = token.split(":")
    if kind != "ok":
        raise ValueError("forged")
    return {"sub": uid, "email": email, "email_verified": not rest, "firebase": {"sign_in_provider": "google.com"}}


class FakeResponse(io.BytesIO):
    def __init__(self, status: int, body: str):
        super().__init__(body.encode())
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    """What the server posts, and the answer of the webhook: (status, body)."""

    def __init__(self, answer=(200, "ok")):
        self.answer = answer
        self.requests = []

    def open(self, request, timeout=None):
        self.requests.append({"url": request.full_url, "body": json.loads(request.data), "timeout": timeout})
        status, body = self.answer
        if status >= 400:
            raise urllib.error.HTTPError(request.full_url, status, "refused", {}, io.BytesIO(body.encode()))
        return FakeResponse(status, body)


class FakeResult:
    """What Artifact.render gives, for the outputs a test needs: a card per channel, by its name."""

    def __init__(self, **cards):
        self.outputs = {kind: CardOutput(name=kind, kind=kind, card={}, payload=payload, size=0) for kind, payload in cards.items()}
        for kind in ("email", "teams", "slack", "google_chat"):
            setattr(self, kind, self.outputs.get(kind))


class FakeChannel:
    def __init__(self, name, kind, url):
        self.name, self.kind, self.url = name, kind, url


def fake_destinations():
    return UserDestinations([
        Destination("email", "My email", "email", lambda: FakeChannel("My email", "email", "ana@example.com")),
        Destination("d-sales", "Sales", "slack", lambda: FakeChannel("Sales", "slack", SLACK)),
        Destination("d-ops", "Ops", "teams", lambda: FakeChannel("Ops", "teams", TEAMS)),
        Destination("d-off", "Off", "google_chat", None, "Email is off"),
    ])


def has_renderer() -> bool:
    from bi_components.errors import RenderError
    from bi_components.outputs._api import _renderer_command

    try:
        _renderer_command()
        return True
    except RenderError:
        return False


class DeliverTest(unittest.TestCase):
    """deliver: one render per run, then each output to its destination; one failure does not stop the others."""

    def test_the_outputs_a_dashboard_declares(self):
        self.assertEqual(outputs_of('<output-slack></output-slack><!-- <output-png></output-png> --><output-email></output-email><output-teams id="a"></output-teams>'),
                         ["email", "teams", "slack"])
        self.assertEqual(outputs_of("<h1>None</h1>"), [])

    def test_deliveries_are_checked(self):
        mine = fake_destinations()
        self.assertEqual([(output, target.name) for output, target in check_deliveries(
            [{"output": "slack", "destination": "d-sales"}, {"output": "teams", "destination": "d-ops"}, {"output": "xlsx", "destination": "email"}], mine)],
            [("slack", "Sales"), ("teams", "Ops"), ("xlsx", "My email")])
        for deliveries in ([], None, [{"output": "slack", "destination": "d-ops"}], [{"output": "sms", "destination": "d-sales"}],
                           [{"output": "slack", "destination": "d-sales"}, {"output": "slack", "destination": "d-sales"}],
                           [{"output": "slack", "destination": "nobody"}], [{"output": "google_chat", "destination": "d-off"}],
                           [{"output": "slack", "destination": "d-sales"}, {"output": "teams", "url": TEAMS}]):
            with self.assertRaises(SendError, msg=deliveries):
                check_deliveries(deliveries, mine)

    def test_several_outputs_one_render_a_missing_output_and_a_partial_failure(self):
        renders = []

        def render(html, schedule):
            renders.append((html, schedule))
            return FakeResult(slack=CARD, teams=TEAMS_CARD)
        sent = []

        def send(target, output, rendered):
            sent.append((target.name, output, rendered.payload))
            if output == "teams":
                raise RuntimeError("Teams is down")
            return {"ok": True, "message": f"Sent to {target.name}"}
        logged = []
        deliveries = check_deliveries([{"output": "slack", "destination": "d-sales"}, {"output": "teams", "destination": "d-ops"},
                                       {"output": "xlsx", "destination": "email"}], fake_destinations())
        status = deliver("<h1>x</h1>", {"profile": "global_hq"}, deliveries, render=render, send=send,
                         log=lambda output, target, one: logged.append((output, target.name, one["ok"])))
        self.assertEqual(renders, [("<h1>x</h1>", {"profile": "global_hq"})])  # once for every output
        self.assertEqual(status, {"slack": {"ok": True, "message": "Sent to Sales"}, "teams": {"ok": False, "message": "Could not send (RuntimeError)"},
                                  "xlsx": {"ok": False, "message": "This dashboard has no Excel output"}})
        self.assertEqual(sent, [("Sales", "slack", CARD), ("Ops", "teams", TEAMS_CARD)])
        self.assertEqual(logged, [("slack", "Sales", True), ("teams", "Ops", False), ("xlsx", "My email", False)])

    def test_a_render_that_fails_fails_each_output_and_sends_nothing(self):
        def render(html, schedule):
            raise ValueError("The engine refused a query")
        send = mock.Mock()
        deliveries = check_deliveries([{"output": "slack", "destination": "d-sales"}, {"output": "teams", "destination": "d-ops"}], fake_destinations())
        self.assertEqual(deliver("<h1>x</h1>", {}, deliveries, render=render, send=send),
                         {"slack": {"ok": False, "message": "The engine refused a query"}, "teams": {"ok": False, "message": "The engine refused a query"}})
        send.assert_not_called()

    def test_the_email_of_the_user_and_their_webhooks(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        spaces = Spaces(Path(folder.name), Vault(Fernet.generate_key()))
        space = spaces.by_key("0" * 32)
        added = space.add_destination("Sales", "slack", SLACK)
        self.assertIsNone(email_sender({}))
        self.assertIsNone(email_sender({"SENDGRID_API_KEY": "SG.fake"}))
        make = email_sender({"SENDGRID_API_KEY": "SG.fake", "SENDGRID_FROM": "reports@example.com"})
        mine = destinations_of(space, "ana@example.com", make)
        self.assertEqual([(item.id, item.name, item.kind) for item in mine.entries.values()], [("email", "My email", "email"), (added["id"], "Sales", "slack")])
        self.assertEqual(type(mine.get("email").channel()).__name__, "SendGridEmail")
        self.assertEqual(type(mine.get(added["id"]).channel()).__name__, "SlackWebhook")
        # No SendGrid on the server: « My email » is there, off
        with self.assertRaisesRegex(SendError, "Email is off"):
            destinations_of(space, "ana@example.com", None).get("email")
        # An unverified address: no « My email »
        self.assertNotIn("email", destinations_of(space, None, make).entries)

    def test_the_default_send_posts_a_card_and_never_says_the_address(self):
        opener = FakeOpener((403, "invalid_token"))
        target = Destination("d-sales", "Sales", "slack", lambda: ChatWebhook.of("slack", SLACK, name="Sales"))
        with mock.patch("bi_components.channels._opener", return_value=opener):
            answer = sending.send_to(target, "slack", CardOutput(name="slack", kind="slack", card={}, payload=CARD, size=0))
        self.assertEqual(answer, {"ok": False, "message": "Slack refused the message: invalid_token (HTTP 403)"})
        self.assertEqual([(request["url"], request["body"]) for request in opener.requests], [(SLACK, CARD)])


class ScheduleTest(unittest.TestCase):
    """A schedule in the metadata of an artifact of a user; run_schedules renders those that are due and sends them."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.spaces = Spaces(Path(folder.name), Vault(Fernet.generate_key()))
        self.space = self.spaces.by_key("a" * 32)
        self.store = self.space.artifacts
        self.saved = self.store.save(Artifact(html="<h1>Sales</h1>", title="Sales"))

    def test_kept_in_the_metadata(self):
        deliveries = [{"output": "slack", "destination": "d-sales"}, {"output": "teams", "destination": "d-ops"}]
        schedule = set_schedule(self.store, self.saved.id, frequency="weekly", deliveries=deliveries, destinations=fake_destinations(), profile="global_hq", engine="measures")
        self.assertEqual(schedule, {"frequency": "weekly", "profile": "global_hq", "engine": "measures", "deliveries": [
            {"output": "slack", "destination": "d-sales", "name": "Sales"}, {"output": "teams", "destination": "d-ops", "name": "Ops"}]})
        self.assertEqual(self.store.list()[0].metadata["schedule"], schedule)
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="hourly", deliveries=deliveries, destinations=fake_destinations())
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="daily", deliveries=[{"output": "slack", "destination": "nobody"}], destinations=fake_destinations())
        self.assertNotIn("notarealtoken", json.dumps(dict(self.store.get(self.saved.id).metadata)))
        self.assertIsNone(set_schedule(self.store, self.saved.id, frequency=None, deliveries=None, destinations=fake_destinations()))
        self.assertFalse(self.store.get(self.saved.id).metadata.get("schedule"))

    def test_due(self):
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)
        self.assertTrue(is_due({"frequency": "daily"}, now))
        self.assertTrue(is_due({"frequency": "daily", "last_run": "2026-12-13T08:30:00Z"}, now))   # an hour early is on time
        self.assertFalse(is_due({"frequency": "daily", "last_run": "2026-12-13T12:00:00Z"}, now))
        self.assertFalse(is_due({"frequency": "weekly", "last_run": "2026-12-10T08:00:00Z"}, now))
        self.assertTrue(is_due({"frequency": "monthly", "last_run": "2026-11-14T08:00:00Z"}, now))

    def test_runs_what_is_due_of_every_user_and_writes_it_back_per_output(self):
        set_schedule(self.store, self.saved.id, frequency="daily", destinations=fake_destinations(),
                     deliveries=[{"output": "slack", "destination": "d-sales"}, {"output": "teams", "destination": "d-ops"}])
        other_space = self.spaces.by_key("b" * 32)
        other = other_space.artifacts.save(Artifact(html="<h1>Costs</h1>", title="Costs"))
        set_schedule(other_space.artifacts, other.id, frequency="daily", deliveries=[{"output": "slack", "destination": "d-sales"}], destinations=fake_destinations())
        self.store.save(Artifact(html="<h1>Unscheduled</h1>", title="Unscheduled"))
        sent, rendered, logged = [], [], []
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)

        def render(html, schedule):
            rendered.append(html)
            if "Costs" in html:
                raise ValueError("No engine for this dashboard")
            return FakeResult(slack=CARD)

        def send(target, output, card):
            sent.append((target.channel().url, card.payload))
            return {"ok": True, "message": f"Sent to {target.name}"}

        runs = run_schedules(self.spaces, render=render, destinations=lambda space: fake_destinations(), now=now, send=send,
                             log=lambda space, saved, output, target, status: logged.append((space.root.name[0], saved.title, output, status["ok"])))
        self.assertEqual(sorted(rendered), ["<h1>Costs</h1>", "<h1>Sales</h1>"])  # once each
        self.assertEqual(sent, [(SLACK, CARD)])
        self.assertEqual(sorted((run["id"], run["ok"]) for run in runs), sorted([(self.saved.id, False), (other.id, False)]))
        self.assertNotIn("notarealtoken", json.dumps(runs))
        schedule = self.store.get(self.saved.id).metadata["schedule"]
        self.assertEqual(schedule["last_run"], "2026-12-14T08:00:00Z")
        self.assertEqual(schedule["last_status"], {"slack": {"ok": True, "message": "Sent to Sales"}, "teams": {"ok": False, "message": "This dashboard has no Teams output"}})
        self.assertEqual(other_space.artifacts.get(other.id).metadata["schedule"]["last_status"], {"slack": {"ok": False, "message": "No engine for this dashboard"}})
        self.assertEqual(sorted(logged), [("a", "Sales", "slack", True), ("a", "Sales", "teams", False), ("b", "Costs", "slack", False)])
        # Run again the same day: nothing is due
        self.assertEqual(run_schedules(self.spaces, render=render, destinations=lambda space: fake_destinations(), now=now, send=send), [])


class RouteTest(unittest.TestCase):
    """The routes, on the server's playground with sign-in (a fake verifier), the recorded artifacts in a store of the
    test, the users' spaces and the logs in a folder of the test."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        store = FileSystemArtifactStore(root / "shared")
        store.save(Artifact(html=json.loads((SEED / WITH_SLACK / "1.json").read_text())["html"], title="With Slack", id=WITH_SLACK))
        self.store = store
        self.spaces = Spaces(root / "users", Vault(Fernet.generate_key()))
        self.usage = Usage(root / "admin", limits={"sends_per_day": 5, "schedules_per_user": 2})
        self.sent = []
        for target, name, value in ((server.playground.agent, "artifacts", store),
                                    (server.playground, "auth", Auth("fake-project", "fake-key", "127.0.0.1", verify=fake_verify)),
                                    (server.playground, "spaces", self.spaces), (server.playground, "usage", self.usage),
                                    (server.playground, "email", None)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.fake_send = lambda target, output, rendered: self.sent.append((output, target.name, rendered.payload)) or {"ok": True, "message": f"Sent to {target.name}"}  # noqa: E731
        self.client = self.app()
        self.sales = self.client.post("/api/me/destinations", headers=ANA, json={"name": "Sales", "kind": "slack", "url": SLACK}).json()["destination"]["id"]
        self.ops = self.client.post("/api/me/destinations", headers=ANA, json={"name": "Ops", "kind": "teams", "url": TEAMS}).json()["destination"]["id"]

    def app(self, **more):
        return TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts, identity=server.identity,
                                            playground=server.playground, playground_path="", **{"send": self.fake_send, **more}))

    def test_sending_needs_an_account(self):
        with mock.patch.object(server.playground, "auth", Auth()):
            client = self.app()  # the routes read the sign-in of the playground when the app is made
            for method, path in (("get", f"/api/artifacts/{WITH_SLACK}/schedule"), ("post", f"/api/artifacts/{WITH_SLACK}/schedule"),
                                 ("post", f"/api/artifacts/{WITH_SLACK}/send"), ("post", "/api/ask"), ("get", "/api/me")):
                answer = client.post(path, headers=ANA, json={}) if method == "post" else client.get(path, headers=ANA)
                self.assertEqual((answer.status_code, answer.json()["detail"]), (503, "Sign-in is not configured on this server"), path)
        for headers in ({}, {"Authorization": "Bearer forged:x:y@example.com"}):
            self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=headers, json={"deliveries": []}).status_code, 401)
        self.assertEqual(self.sent, [])

    def test_schedule_routes(self):
        answer = self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA).json()
        self.assertEqual((answer["schedule"], answer["outputs"]), (None, ["email", "teams", "slack", "google_chat"]))
        self.assertEqual([(item["name"], item["kind"], item.get("off", "")[:12]) for item in answer["destinations"]],
                         [("My email", "email", "Email is off"), ("Sales", "slack", ""), ("Ops", "teams", "")])
        self.assertNotIn("notarealtoken", json.dumps(answer))
        deliveries = [{"output": "slack", "destination": self.sales}, {"output": "teams", "destination": self.ops}]
        answer = self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA, json={"frequency": "weekly", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        self.assertEqual([item["name"] for item in answer.json()["schedule"]["deliveries"]], ["Sales", "Ops"])
        # Kept on Ana's copy: the recorded one is untouched, Bob sees no schedule
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA).json()["schedule"]["frequency"], "weekly")
        self.assertFalse(self.store.get(WITH_SLACK).metadata.get("schedule"))
        self.assertIsNone(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule", headers=BOB).json()["schedule"])
        # Bob cannot send to Ana's destinations
        self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", headers=BOB, json={"frequency": "weekly", "deliveries": deliveries}).status_code, 422)
        self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA, json={"frequency": "weekly", "deliveries": [{"output": "google_chat", "destination": "email"}]}).status_code, 422)
        self.assertEqual(self.client.post("/api/artifacts/0000000000000000/schedule", headers=ANA, json={"frequency": "weekly", "deliveries": deliveries}).status_code, 404)

    def test_run_schedules_needs_the_shared_token(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SCHEDULE_TOKEN", None)
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 503)
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "wrong"}).status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json(), {"runs": []})
        self.assertEqual(self.sent, [])

    def test_send_now_and_a_scheduled_run_go_through_the_same_render_and_send(self):
        render = mock.Mock(return_value=FakeResult(slack=CARD, teams=TEAMS_CARD))
        client = self.app(render=render)
        deliveries = [{"output": "slack", "destination": self.sales}, {"output": "teams", "destination": self.ops}]
        client.post(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA, json={"frequency": "daily", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        with mock.patch.object(sending, "deliver", wraps=sending.deliver) as through, mock.patch.object(server, "deliver", through):
            now = client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA, json={"deliveries": deliveries, "profile": "western_europe", "engine": "measures"}).json()
            with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
                runs = client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]
        self.assertEqual(now, {"ok": True, "outputs": {"slack": {"ok": True, "message": "Sent to Sales"}, "teams": {"ok": True, "message": "Sent to Ops"}}})
        self.assertEqual([(run["ok"], sorted(run["outputs"])) for run in runs], [(True, ["slack", "teams"])])
        [(now_args, now_kwargs), (run_args, run_kwargs)] = [(call.args, call.kwargs) for call in through.call_args_list]
        self.assertEqual((now_kwargs["render"], now_kwargs["send"]), (render, self.fake_send))
        self.assertEqual((run_kwargs["render"], run_kwargs["send"]), (render, self.fake_send))
        self.assertEqual(now_args[0], run_args[0])  # the HTML of the artifact
        self.assertEqual([call.args[1]["profile"] for call in render.call_args_list], ["western_europe", "western_europe"])
        self.assertEqual([(output, name) for output, name, _ in self.sent], [("slack", "Sales"), ("teams", "Ops")] * 2)
        # Logged for the Admin view: who, what, where (a name), never an address
        report = self.usage.report()
        self.assertEqual([(item["user"], item["destination"], item["scheduled"]) for item in report["sends"]][3::-1],
                         [("ana@example.com", "Sales", False), ("ana@example.com", "Ops", False), ("ana@example.com", "Sales", True), ("ana@example.com", "Ops", True)])
        self.assertNotIn("notarealtoken", json.dumps(report))
        self.assertNotIn("ana-uid", json.dumps(report))

    def test_send_now_is_refused_cleanly_and_never_says_the_address(self):
        render = mock.Mock(return_value=FakeResult(slack=CARD))
        client = self.app(render=render)
        with self.assertLogs(level="DEBUG") as logs:
            answers = [client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA, json={"deliveries": deliveries}) for deliveries in (
                [{"output": "slack", "destination": "@webhook", "url": SLACK}],
                [{"output": "teams", "destination": self.sales}],
                [{"output": "slack", "destination": "nobody"}],
                [{"output": "email", "destination": "email"}],
                [],
            )] + [client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=BOB, json={"deliveries": [{"output": "slack", "destination": self.sales}]})]
            logging.getLogger("test").debug("sent")
        for answer in answers:
            self.assertEqual(answer.status_code, 200)
            self.assertFalse(answer.json()["ok"])
            self.assertNotIn("notarealtoken", answer.text)
        self.assertFalse([line for line in logs.output if "notarealtoken" in line])
        render.assert_not_called()  # refused before anything is rendered
        self.assertEqual(self.sent, [])
        self.assertEqual(client.post("/api/artifacts/0000000000000000/send", headers=ANA, json={"deliveries": []}).status_code, 404)
        config = client.get("/api/config").json()
        self.assertNotIn("destinations", config)
        self.assertEqual(config["auth"]["projectId"], "fake-project")
        self.assertIs(config["email"], False)

    def test_the_quota_of_sends(self):
        client = self.app(render=lambda html, schedule: FakeResult(slack=CARD))
        answers = [client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA, json={"deliveries": [{"output": "slack", "destination": self.sales}]}).json() for _ in range(6)]
        self.assertTrue(all(answer["ok"] for answer in answers[:5]))
        self.assertFalse(answers[5]["ok"])
        self.assertRegex(answers[5]["message"], r"^You sent 5 of your 5 sends of the day")

    def test_send_now_with_the_http_post_mocked(self):
        # The real send, its HTTP request a fake: what the webhook refuses is said per output, without the address
        opener = FakeOpener((403, "invalid_token"))
        with mock.patch("bi_components.channels._opener", return_value=opener):
            client = self.app(render=lambda html, schedule: FakeResult(slack=CARD), send=sending.send_to)
            answer = client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA, json={"deliveries": [{"output": "slack", "destination": self.sales},
                                                                                                       {"output": "teams", "destination": self.ops}]}).json()
        self.assertEqual(answer, {"ok": False, "outputs": {"slack": {"ok": False, "message": "Slack refused the message: invalid_token (HTTP 403)"},
                                                           "teams": {"ok": False, "message": "This dashboard has no Teams output"}}})
        self.assertEqual([(request["url"], request["body"]) for request in opener.requests], [(SLACK, CARD)])

    @unittest.skipUnless(has_renderer(), "needs the renderer of the package (Node.js and a build, or a platform wheel)")
    def test_a_run_renders_with_the_package_once_and_sends_each_output(self):
        deliveries = [{"output": "slack", "destination": self.sales}, {"output": "teams", "destination": self.ops}]
        self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", headers=ANA, json={"frequency": "daily", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            runs = self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]
        self.assertEqual([(run["id"], run["ok"]) for run in runs], [(WITH_SLACK, True)], runs)
        self.assertEqual([(output, name) for output, name, _ in self.sent], [("slack", "Sales"), ("teams", "Ops")])
        self.assertIsInstance(self.sent[0][2]["blocks"], list)


if __name__ == "__main__":
    unittest.main()
