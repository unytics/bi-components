"""Tests of sending.py and its routes: "Send…" of the playground (POST /api/send), the schedules of the artifacts and
POST /api/run-schedules. No network: the HTTP post to a webhook is a fake opener, or a fake `send`.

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

from bi_components import FileSystemArtifactStore  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
import sending  # noqa: E402
from sending import Destinations, SendError, check_webhook, is_due, post_webhook, run_schedules, set_schedule  # noqa: E402

# Made-up addresses of the shape each channel gives: no real secret
SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
TEAMS = "https://prod-00.westeurope.logic.azure.com:443/workflows/fake/triggers/manual/paths/invoke?api-version=2016-06-01&sig=notarealsig"
CHAT = "https://chat.googleapis.com/v1/spaces/FAKE/messages?key=notarealkey&token=notarealtoken"
CARD = {"text": "Sales", "blocks": [{"type": "header", "text": {"type": "plain_text", "text": "Sales"}}]}
SEED = HERE.parent / "data" / "artifacts"
WITH_SLACK = "14dbc8054426ffeb"   # a recorded artifact with a Slack output


class FakeResponse(io.BytesIO):
    def __init__(self, status: int, body: str):
        super().__init__(body.encode())
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    """What the server posts, and the answer of the webhook: (status, body), or an exception."""

    def __init__(self, answer=(200, "ok")):
        self.answer = answer
        self.requests = []

    def open(self, request, timeout=None):
        self.requests.append({"url": request.full_url, "body": json.loads(request.data), "timeout": timeout, "headers": dict(request.header_items())})
        if isinstance(self.answer, Exception):
            raise self.answer
        status, body = self.answer
        if status >= 400:
            raise urllib.error.HTTPError(request.full_url, status, "refused", {}, io.BytesIO(body.encode()))
        return FakeResponse(status, body)


def has_renderer() -> bool:
    from bi_components.outputs._api import RenderError, renderer_command

    try:
        renderer_command()
        return True
    except RenderError:
        return False


class WebhookTest(unittest.TestCase):
    def test_the_hosts_of_each_channel_and_nothing_else(self):
        self.assertEqual(check_webhook("slack", f"  {SLACK} "), SLACK)
        self.assertEqual(check_webhook("teams", TEAMS), TEAMS)
        self.assertEqual(check_webhook("chat", CHAT), CHAT)
        refused = [
            ("slack", SLACK.replace("https:", "http:")), ("slack", SLACK.replace("hooks.slack.com", "hooks.slack.com.evil.example")),
            ("slack", SLACK.replace("https://", "https://hooks.slack.com@evil.example/")), ("slack", SLACK.replace("hooks.slack.com", "hooks.slack.com:8443")),
            ("slack", f"{SLACK}#x"), ("slack", CHAT), ("teams", SLACK), ("teams", "https://logic.azure.com.evil.example/workflows/x"),
            ("chat", "https://chat.googleapis.com.evil.example/v1/spaces/x/messages"), ("email", SLACK), ("slack", None), ("slack", f"{SLACK} x"),
        ]
        for kind, url in refused:
            with self.assertRaises(SendError, msg=f"{kind} {url}") as caught:
                check_webhook(kind, url)
            self.assertNotIn("notarealtoken", str(caught.exception))

    def test_a_post_with_a_timeout_and_the_channels_words(self):
        opener = FakeOpener((200, "ok"))
        self.assertEqual(post_webhook("slack", SLACK, CARD, opener=opener), {"ok": True, "message": "Sent to Slack"})
        self.assertEqual(opener.requests[0]["body"], CARD)
        self.assertEqual(opener.requests[0]["timeout"], sending.TIMEOUT)
        self.assertEqual(post_webhook("teams", TEAMS, {"type": "message"}, opener=FakeOpener((202, ""))), {"ok": True, "message": "Accepted by Teams"})
        self.assertEqual(post_webhook("slack", SLACK, CARD, opener=FakeOpener((400, "invalid_blocks"))),
                         {"ok": False, "message": "Slack refused the message: invalid_blocks (HTTP 400)"})
        self.assertEqual(post_webhook("chat", CHAT, {"text": "x"}, opener=FakeOpener((400, '{"error": {"code": 400, "message": "API key not valid."}}'))),
                         {"ok": False, "message": "Google Chat refused the message: API key not valid. (HTTP 400)"})
        # A redirect is not followed: refused as it is
        self.assertFalse(post_webhook("slack", SLACK, CARD, opener=FakeOpener((302, "")))["ok"])
        self.assertEqual(post_webhook("slack", SLACK, CARD, opener=FakeOpener(TimeoutError()))["message"], "No answer from Slack in 10 s")
        self.assertEqual(post_webhook("slack", SLACK, CARD, opener=FakeOpener(urllib.error.URLError("refused")))["message"], "Could not reach Slack")
        # An answer that echoes the address does not give it back
        echoed = post_webhook("slack", SLACK, CARD, opener=FakeOpener((404, f"no such hook {SLACK}")))
        self.assertNotIn("notarealtoken", echoed["message"])
        with self.assertRaises(SendError):
            post_webhook("slack", SLACK, {"text": "x" * 110_000}, opener=FakeOpener())

    def test_destinations_keep_their_address(self):
        destinations = Destinations({"sales": {"kind": "slack", "url": SLACK}, "ops": {"kind": "teams", "url": TEAMS}})
        self.assertEqual(destinations.public(), [{"name": "sales", "kind": "slack", "channel": "Slack"}, {"name": "ops", "kind": "teams", "channel": "Teams"}])
        self.assertNotIn("notarealtoken", json.dumps(destinations.public()))
        with mock.patch.dict(os.environ, {"BIC_DESTINATIONS": json.dumps({"sales": {"kind": "slack", "url": SLACK}})}):
            self.assertEqual(Destinations().get("sales").url, SLACK)
        with self.assertRaises(SendError):
            Destinations({"bad": {"kind": "slack", "url": "https://evil.example/hook"}})
        with self.assertRaises(SendError):
            destinations.get("nobody")


class SendRouteTest(unittest.TestCase):
    """POST /api/send: to a destination of the server, or to a pasted webhook; refused cleanly otherwise."""

    def setUp(self):
        self.opener = FakeOpener((200, "ok"))
        patcher = mock.patch.object(sending, "OPENER", self.opener)
        patcher.start()
        self.addCleanup(patcher.stop)
        destinations = mock.patch.object(server.playground, "destinations", Destinations({"sales": {"kind": "slack", "url": SLACK}}))
        destinations.start()
        self.addCleanup(destinations.stop)
        self.client = TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts,
                                                   identity=server.identity, playground=server.playground, playground_path=""))

    def test_a_pasted_webhook_and_a_destination(self):
        with self.assertLogs(level="DEBUG") as logs:
            answer = self.client.post("/api/send", json={"kind": "slack", "message": CARD, "url": SLACK}).json()
            logging.getLogger("test").debug("sent")
        self.assertFalse([line for line in logs.output if "notarealtoken" in line])  # the address is in no log
        self.assertEqual(answer, {"ok": True, "message": "Sent to Slack"})
        self.assertEqual(self.client.post("/api/send", json={"kind": "slack", "message": CARD, "destination": "sales"}).json()["ok"], True)
        self.assertEqual([request["url"] for request in self.opener.requests], [SLACK, SLACK])
        # The page is told the names of the destinations, never their address
        config = self.client.get("/api/config").text
        self.assertIn('"destinations": [{"name": "sales", "kind": "slack", "channel": "Slack"}]', config)
        self.assertNotIn("notarealtoken", config)

    def test_refused_cleanly(self):
        for body in (
            {"kind": "slack", "message": CARD, "url": "https://evil.example/services/TFAKE/BFAKE/notarealtoken"},
            {"kind": "slack", "message": CARD, "url": "https://hooks.slack.com.evil.example/x"},
            {"kind": "teams", "message": CARD, "destination": "sales"},
            {"kind": "slack", "message": CARD, "destination": "nobody"},
            {"kind": "email", "message": CARD, "url": SLACK},
            {"kind": "slack", "message": {"text": "x" * 110_000}, "url": SLACK},
        ):
            answer = self.client.post("/api/send", json=body)
            self.assertEqual(answer.status_code, 200)
            self.assertFalse(answer.json()["ok"], body)
            self.assertNotIn("notarealtoken", answer.text)
        self.assertEqual(self.opener.requests, [])
        self.assertEqual(self.client.post("/api/send", json={"kind": "slack", "message": "not an object", "url": SLACK}).status_code, 422)

    def test_ten_sends_a_minute(self):
        answers = [self.client.post("/api/send", json={"kind": "slack", "message": CARD, "url": SLACK}).json() for _ in range(11)]
        self.assertTrue(all(answer["ok"] for answer in answers[:10]))
        self.assertEqual(answers[10], {"ok": False, "message": "Too many sends: try again in a minute"})


class ScheduleTest(unittest.TestCase):
    """A schedule in the metadata of an artifact; POST /api/run-schedules renders those that are due and sends them."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = FileSystemArtifactStore(folder.name)
        self.destinations = Destinations({"sales": {"kind": "slack", "url": SLACK}})
        self.saved = self.store.save("<h1>Sales</h1>", title="Sales")

    def test_kept_in_the_metadata(self):
        schedule = set_schedule(self.store, self.saved.id, frequency="weekly", destination="sales", destinations=self.destinations, profile="global_hq", engine="measures")
        self.assertEqual(schedule, {"frequency": "weekly", "destination": "sales", "output": "slack", "profile": "global_hq", "engine": "measures"})
        self.assertEqual(self.store.list()[0].metadata["schedule"], schedule)
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="hourly", destination="sales", destinations=self.destinations)
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="daily", destination="nobody", destinations=self.destinations)
        self.assertIsNone(set_schedule(self.store, self.saved.id, frequency=None, destination=None, destinations=self.destinations))
        self.assertNotIn("schedule", self.store.get(self.saved.id).metadata)

    def test_due(self):
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)
        self.assertTrue(is_due({"frequency": "daily"}, now))
        self.assertTrue(is_due({"frequency": "daily", "last_run": "2026-12-13T08:30:00Z"}, now))   # an hour early is on time
        self.assertFalse(is_due({"frequency": "daily", "last_run": "2026-12-13T12:00:00Z"}, now))
        self.assertFalse(is_due({"frequency": "weekly", "last_run": "2026-12-10T08:00:00Z"}, now))
        self.assertTrue(is_due({"frequency": "monthly", "last_run": "2026-11-14T08:00:00Z"}, now))

    def test_runs_what_is_due_and_writes_it_back(self):
        set_schedule(self.store, self.saved.id, frequency="daily", destination="sales", destinations=self.destinations)
        other = self.store.save("<h1>Costs</h1>", title="Costs")
        set_schedule(self.store, other.id, frequency="daily", destination="sales", destinations=self.destinations)
        self.store.save("<h1>Unscheduled</h1>", title="Unscheduled")
        sent = []
        rendered = []
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)

        def render(html, schedule):
            rendered.append(html)
            if "Costs" in html:
                raise ValueError("This dashboard has no Slack output to send")
            return CARD

        runs = run_schedules(self.store, render=render, destinations=self.destinations, now=now,
                             send=lambda kind, url, message: sent.append((kind, url, message)) or {"ok": True, "message": "Sent to Slack"})
        self.assertEqual(sorted(rendered), ["<h1>Costs</h1>", "<h1>Sales</h1>"])
        self.assertEqual(sent, [("slack", SLACK, CARD)])
        self.assertEqual(sorted((run["id"], run["ok"]) for run in runs), sorted([(self.saved.id, True), (other.id, False)]))
        self.assertNotIn("notarealtoken", json.dumps(runs))
        schedule = self.store.get(self.saved.id).metadata["schedule"]
        self.assertEqual((schedule["last_run"], schedule["last_status"]), ("2026-12-14T08:00:00Z", {"ok": True, "message": "Sent to Slack"}))
        self.assertEqual(self.store.get(other.id).metadata["schedule"]["last_status"]["message"], "This dashboard has no Slack output to send")
        # Run again the same day: nothing is due
        self.assertEqual(run_schedules(self.store, render=render, destinations=self.destinations, now=now, send=lambda *args: {"ok": True}), [])


class RunSchedulesRouteTest(unittest.TestCase):
    """The routes, on the server's playground, with its seeded artifacts in a store of the test."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        store = FileSystemArtifactStore(folder.name)
        store.save(json.loads((SEED / WITH_SLACK / "1.json").read_text())["html"], title="With Slack", artifact_id=WITH_SLACK)
        self.store = store
        self.sent = []
        for target, value in ((server.playground.agent, store), (server.playground, Destinations({"sales": {"kind": "slack", "url": SLACK}}))):
            name = "artifacts" if target is server.playground.agent else "destinations"
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        fake_send = lambda kind, url, message: self.sent.append((kind, url, message)) or {"ok": True, "message": "Sent to Slack"}  # noqa: E731
        self.client = TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts,
                                                   identity=server.identity, playground=server.playground, playground_path="", send=fake_send))

    def test_schedule_routes(self):
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule").json(), {"schedule": None})
        answer = self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "weekly", "destination": "sales", "profile": "western_europe", "engine": "measures"})
        self.assertEqual(answer.json()["schedule"]["destination"], "sales")
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule").json()["schedule"]["frequency"], "weekly")
        self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "weekly", "destination": "nobody"}).status_code, 422)
        self.assertEqual(self.client.post("/api/artifacts/0000000000000000/schedule", json={"frequency": "weekly", "destination": "sales"}).status_code, 404)

    def test_run_schedules_needs_the_shared_token(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SCHEDULE_TOKEN", None)
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 503)
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "wrong"}).status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json(), {"runs": []})
        self.assertEqual(self.sent, [])

    @unittest.skipUnless(has_renderer(), "needs the renderer of the package (Node.js and a build, or a platform wheel)")
    def test_run_schedules_renders_with_the_package_and_sends(self):
        self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "daily", "destination": "sales", "profile": "western_europe", "engine": "measures"})
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            runs = self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]
        self.assertEqual([(run["id"], run["ok"]) for run in runs], [(WITH_SLACK, True)], runs)
        [(kind, url, message)] = self.sent
        self.assertEqual((kind, url), ("slack", SLACK))
        self.assertIsInstance(message["blocks"], list)
        self.assertEqual(self.store.get(WITH_SLACK).metadata["schedule"]["last_status"]["ok"], True)


if __name__ == "__main__":
    unittest.main()
