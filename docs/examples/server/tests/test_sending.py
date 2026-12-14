"""Tests of sending.py and its routes: the schedules of the artifacts, POST /api/run-schedules and "Send now" of the
Schedule dialog (POST /api/artifacts/{id}/send), which goes through the same render and send. No network: the HTTP
post to a webhook is a fake opener, or a fake `send`.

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
from sending import PASTED, Destinations, SendError, check_deliveries, check_webhook, deliver, is_due, outputs_of, post_webhook, run_schedules, set_schedule, webhook_kind  # noqa: E402

# Made-up addresses of the shape each channel gives: no real secret
SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
TEAMS = "https://prod-00.westeurope.logic.azure.com:443/workflows/fake/triggers/manual/paths/invoke?api-version=2016-06-01&sig=notarealsig"
CHAT = "https://chat.googleapis.com/v1/spaces/FAKE/messages?key=notarealkey&token=notarealtoken"
CARD = {"text": "Sales", "blocks": [{"type": "header", "text": {"type": "plain_text", "text": "Sales"}}]}
TEAMS_CARD = {"type": "message", "attachments": []}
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


class Card:
    def __init__(self, payload):
        self.payload = payload


class FakeResult:
    """What render_with_engine gives, for the outputs a test needs: a card per channel, by its name."""

    def __init__(self, **cards):
        self.outputs = {kind: Card(payload) for kind, payload in cards.items()}
        for kind in ("email", "teams", "slack", "chat"):
            setattr(self, kind, self.outputs.get(kind))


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
        self.assertEqual(post_webhook("slack", SLACK, {"text": "x" * 110_000}, opener=FakeOpener()), {"ok": False, "message": "The card is over 100 KB"})

    def test_the_channel_of_a_pasted_address(self):
        self.assertEqual([webhook_kind(url) for url in (SLACK, TEAMS, CHAT)], ["slack", "teams", "chat"])
        for url in ("https://evil.example/services/TFAKE/BFAKE/notarealtoken", "http://hooks.slack.com/services/notarealtoken", None):
            with self.assertRaises(SendError) as caught:
                webhook_kind(url)
            self.assertNotIn("notarealtoken", str(caught.exception))

    def test_destinations_keep_their_address(self):
        destinations = Destinations({"sales": {"kind": "slack", "url": SLACK}, "ops": {"kind": "teams", "url": TEAMS}, "team": {"kind": "email", "to": "team@example.com"}})
        self.assertEqual(destinations.public(), [{"name": "sales", "kind": "slack", "channel": "Slack"}, {"name": "ops", "kind": "teams", "channel": "Teams"},
                                                 {"name": "team", "kind": "email", "channel": "Email"}])
        self.assertNotIn("notarealtoken", json.dumps(destinations.public()))
        self.assertNotIn("team@example.com", json.dumps(destinations.public()))
        with mock.patch.dict(os.environ, {"BIC_DESTINATIONS": json.dumps({"sales": {"kind": "slack", "url": SLACK}})}):
            self.assertEqual(Destinations().get("sales").url, SLACK)
        with self.assertRaises(SendError):
            Destinations({"bad": {"kind": "slack", "url": "https://evil.example/hook"}})
        with self.assertRaises(SendError):
            Destinations({"bad": {"kind": "email"}})
        with self.assertRaises(SendError):
            destinations.get("nobody")


DESTINATIONS = Destinations({"sales": {"kind": "slack", "url": SLACK}, "ops": {"kind": "teams", "url": TEAMS}, "team": {"kind": "email", "to": "team@example.com"}})


class DeliverTest(unittest.TestCase):
    """deliver: one render per run, then each output to its destination; one failure does not stop the others."""

    def test_the_outputs_a_dashboard_declares(self):
        self.assertEqual(outputs_of('<output-slack></output-slack><!-- <output-png></output-png> --><output-email></output-email><output-teams id="a"></output-teams>'),
                         ["email", "teams", "slack"])
        self.assertEqual(outputs_of("<h1>None</h1>"), [])

    def test_deliveries_are_checked(self):
        self.assertEqual([(output, target.name) for output, target in check_deliveries(
            [{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}, {"output": "xlsx", "destination": "team"}], DESTINATIONS)],
            [("slack", "sales"), ("teams", "ops"), ("xlsx", "team")])
        for deliveries in ([], None, [{"output": "slack", "destination": "ops"}], [{"output": "sms", "destination": "sales"}],
                           [{"output": "slack", "destination": "sales"}, {"output": "slack", "destination": "sales"}],
                           [{"output": "slack", "destination": "nobody"}], [{"output": "slack", "destination": PASTED, "url": SLACK}]):
            with self.assertRaises(SendError, msg=deliveries):
                check_deliveries(deliveries, DESTINATIONS)
        # A pasted address: Send now only, of the channel of its output
        [(output, target)] = check_deliveries([{"output": "slack", "destination": PASTED, "url": SLACK}], DESTINATIONS, pasted=True)
        self.assertEqual((output, target.kind, target.url), ("slack", "slack", SLACK))
        with self.assertRaises(SendError):
            check_deliveries([{"output": "teams", "destination": PASTED, "url": SLACK}], DESTINATIONS, pasted=True)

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
        deliveries = check_deliveries([{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"},
                                       {"output": "xlsx", "destination": "team"}], DESTINATIONS)
        status = deliver("<h1>x</h1>", {"profile": "global_hq"}, deliveries, render=render, send=send)
        self.assertEqual(renders, [("<h1>x</h1>", {"profile": "global_hq"})])  # once for every output
        self.assertEqual(status, {"slack": {"ok": True, "message": "Sent to sales"}, "teams": {"ok": False, "message": "Teams is down"},
                                  "xlsx": {"ok": False, "message": "This dashboard has no Excel output"}})
        self.assertEqual(sent, [("sales", "slack", CARD), ("ops", "teams", TEAMS_CARD)])

    def test_a_render_that_fails_fails_each_output_and_sends_nothing(self):
        def render(html, schedule):
            raise ValueError("The engine refused a query")
        send = mock.Mock()
        deliveries = check_deliveries([{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}], DESTINATIONS)
        self.assertEqual(deliver("<h1>x</h1>", {}, deliveries, render=render, send=send),
                         {"slack": {"ok": False, "message": "The engine refused a query"}, "teams": {"ok": False, "message": "The engine refused a query"}})
        send.assert_not_called()

    def test_the_default_send_posts_a_card_and_has_no_email_sender(self):
        opener = FakeOpener((200, "ok"))
        with mock.patch.object(sending, "OPENER", opener):
            self.assertEqual(sending.send_to(DESTINATIONS.get("sales"), "slack", Card(CARD)), {"ok": True, "message": "Sent to Slack"})
        self.assertEqual([(request["url"], request["body"]) for request in opener.requests], [(SLACK, CARD)])
        self.assertFalse(sending.send_to(DESTINATIONS.get("team"), "email", object())["ok"])


class ScheduleTest(unittest.TestCase):
    """A schedule in the metadata of an artifact; run_schedules renders those that are due and sends their outputs."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = FileSystemArtifactStore(folder.name)
        self.saved = self.store.save("<h1>Sales</h1>", title="Sales")

    def test_kept_in_the_metadata(self):
        deliveries = [{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}]
        schedule = set_schedule(self.store, self.saved.id, frequency="weekly", deliveries=deliveries, destinations=DESTINATIONS, profile="global_hq", engine="measures")
        self.assertEqual(schedule, {"frequency": "weekly", "profile": "global_hq", "engine": "measures", "deliveries": deliveries})
        self.assertEqual(self.store.list()[0].metadata["schedule"], schedule)
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="hourly", deliveries=deliveries, destinations=DESTINATIONS)
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="daily", deliveries=[{"output": "slack", "destination": "nobody"}], destinations=DESTINATIONS)
        # A pasted address is never kept
        with self.assertRaises(SendError):
            set_schedule(self.store, self.saved.id, frequency="daily", deliveries=[{"output": "slack", "destination": PASTED, "url": SLACK}], destinations=DESTINATIONS)
        self.assertNotIn("notarealtoken", json.dumps(self.store.get(self.saved.id).metadata))
        self.assertIsNone(set_schedule(self.store, self.saved.id, frequency=None, deliveries=None, destinations=DESTINATIONS))
        self.assertNotIn("schedule", self.store.get(self.saved.id).metadata)

    def test_due(self):
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)
        self.assertTrue(is_due({"frequency": "daily"}, now))
        self.assertTrue(is_due({"frequency": "daily", "last_run": "2026-12-13T08:30:00Z"}, now))   # an hour early is on time
        self.assertFalse(is_due({"frequency": "daily", "last_run": "2026-12-13T12:00:00Z"}, now))
        self.assertFalse(is_due({"frequency": "weekly", "last_run": "2026-12-10T08:00:00Z"}, now))
        self.assertTrue(is_due({"frequency": "monthly", "last_run": "2026-11-14T08:00:00Z"}, now))

    def test_runs_what_is_due_and_writes_it_back_per_output(self):
        set_schedule(self.store, self.saved.id, frequency="daily", destinations=DESTINATIONS,
                     deliveries=[{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}])
        other = self.store.save("<h1>Costs</h1>", title="Costs")
        set_schedule(self.store, other.id, frequency="daily", deliveries=[{"output": "slack", "destination": "sales"}], destinations=DESTINATIONS)
        self.store.save("<h1>Unscheduled</h1>", title="Unscheduled")
        sent = []
        rendered = []
        now = datetime.datetime(2026, 12, 14, 8, 0, tzinfo=datetime.timezone.utc)

        def render(html, schedule):
            rendered.append(html)
            if "Costs" in html:
                raise ValueError("No engine for this dashboard")
            return FakeResult(slack=CARD)

        runs = run_schedules(self.store, render=render, destinations=DESTINATIONS, now=now,
                             send=lambda target, output, card: sent.append((target.kind, target.url, card.payload)) or {"ok": True, "message": f"Sent to {target.name}"})
        self.assertEqual(sorted(rendered), ["<h1>Costs</h1>", "<h1>Sales</h1>"])  # once each
        self.assertEqual(sent, [("slack", SLACK, CARD)])
        self.assertEqual(sorted((run["id"], run["ok"]) for run in runs), sorted([(self.saved.id, False), (other.id, False)]))
        self.assertNotIn("notarealtoken", json.dumps(runs))
        schedule = self.store.get(self.saved.id).metadata["schedule"]
        self.assertEqual(schedule["last_run"], "2026-12-14T08:00:00Z")
        self.assertEqual(schedule["last_status"], {"slack": {"ok": True, "message": "Sent to sales"}, "teams": {"ok": False, "message": "This dashboard has no Teams output"}})
        self.assertEqual(self.store.get(other.id).metadata["schedule"]["last_status"], {"slack": {"ok": False, "message": "No engine for this dashboard"}})
        # Run again the same day: nothing is due
        self.assertEqual(run_schedules(self.store, render=render, destinations=DESTINATIONS, now=now, send=lambda *args: {"ok": True}), [])


class RouteTest(unittest.TestCase):
    """The routes, on the server's playground, with its seeded artifacts in a store of the test."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        store = FileSystemArtifactStore(folder.name)
        store.save(json.loads((SEED / WITH_SLACK / "1.json").read_text())["html"], title="With Slack", artifact_id=WITH_SLACK)
        self.store = store
        self.sent = []
        for target, name, value in ((server.playground.agent, "artifacts", store), (server.playground, "destinations", DESTINATIONS)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.fake_send = lambda target, output, rendered: self.sent.append((output, target.url, rendered.payload)) or {"ok": True, "message": f"Sent to {OUTPUT_NAMES[output]}"}  # noqa: E731
        self.client = self.app()

    def app(self, **more):
        return TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts, identity=server.identity,
                                            playground=server.playground, playground_path="", **{"send": self.fake_send, **more}))

    def test_schedule_routes(self):
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule").json(), {"schedule": None, "outputs": ["email", "teams", "slack", "chat"]})
        deliveries = [{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}]
        answer = self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "weekly", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        self.assertEqual(answer.json()["schedule"]["deliveries"], deliveries)
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedule").json()["schedule"]["frequency"], "weekly")
        self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "weekly", "deliveries": [{"output": "slack", "destination": "nobody"}]}).status_code, 422)
        self.assertEqual(self.client.post("/api/artifacts/0000000000000000/schedule", json={"frequency": "weekly", "deliveries": deliveries}).status_code, 404)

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
        deliveries = [{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}]
        client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "daily", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        with mock.patch.object(sending, "deliver", wraps=sending.deliver) as through:
            now = client.post(f"/api/artifacts/{WITH_SLACK}/send", json={"deliveries": [{"output": "slack", "destination": PASTED, "url": SLACK},
                                                                                       {"output": "teams", "destination": "ops"}],
                                                                        "profile": "western_europe", "engine": "measures"}).json()
            with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
                runs = client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]
        self.assertEqual(now, {"ok": True, "outputs": {"slack": {"ok": True, "message": "Sent to Slack"}, "teams": {"ok": True, "message": "Sent to Teams"}}})
        self.assertEqual([(run["ok"], sorted(run["outputs"])) for run in runs], [(True, ["slack", "teams"])])
        # The same function, with the same render and send, for both; one render per run
        [(now_args, now_kwargs), (run_args, run_kwargs)] = [(call.args, call.kwargs) for call in through.call_args_list]
        self.assertEqual((now_kwargs["render"], now_kwargs["send"]), (render, self.fake_send))
        self.assertEqual((run_kwargs["render"], run_kwargs["send"]), (render, self.fake_send))
        self.assertEqual(now_args[0], run_args[0])  # the HTML of the artifact
        self.assertEqual(render.call_count, 2)
        self.assertEqual([call.args[1]["profile"] for call in render.call_args_list], ["western_europe", "western_europe"])
        self.assertEqual(self.sent, [("slack", SLACK, CARD), ("teams", TEAMS, TEAMS_CARD), ("slack", SLACK, CARD), ("teams", TEAMS, TEAMS_CARD)])

    def test_send_now_is_refused_cleanly_and_never_says_the_address(self):
        render = mock.Mock(return_value=FakeResult(slack=CARD))
        client = self.app(render=render)
        with self.assertLogs(level="DEBUG") as logs:
            answers = [client.post(f"/api/artifacts/{WITH_SLACK}/send", json={"deliveries": deliveries}) for deliveries in (
                [{"output": "slack", "destination": PASTED, "url": "https://evil.example/services/TFAKE/BFAKE/notarealtoken"}],
                [{"output": "slack", "destination": PASTED, "url": "https://hooks.slack.com.evil.example/services/notarealtoken"}],
                [{"output": "teams", "destination": PASTED, "url": SLACK}],
                [{"output": "slack", "destination": PASTED}],
                [{"output": "slack", "destination": "nobody"}],
                [],
            )]
            logging.getLogger("test").debug("sent")
        for answer in answers:
            self.assertEqual(answer.status_code, 200)
            self.assertFalse(answer.json()["ok"])
            self.assertNotIn("notarealtoken", answer.text)
        self.assertFalse([line for line in logs.output if "notarealtoken" in line])
        render.assert_not_called()  # refused before anything is rendered
        self.assertEqual(self.sent, [])
        self.assertEqual(client.post("/api/artifacts/0000000000000000/send", json={"deliveries": []}).status_code, 404)
        # The page is told the names of the destinations, never their address
        config = client.get("/api/config").text
        self.assertIn('"destinations": [{"name": "sales", "kind": "slack", "channel": "Slack"}', config)
        self.assertNotIn("notarealtoken", config)

    def test_send_now_with_the_http_post_mocked(self):
        # The real send, its HTTP request a fake: what the webhook refuses is said per output, without the address
        opener = FakeOpener((403, "invalid_token"))
        with mock.patch.object(sending, "OPENER", opener):
            client = self.app(render=lambda html, schedule: FakeResult(slack=CARD), send=sending.send_to)
            answer = client.post(f"/api/artifacts/{WITH_SLACK}/send", json={"deliveries": [{"output": "slack", "destination": PASTED, "url": SLACK},
                                                                                          {"output": "chat", "destination": PASTED, "url": CHAT}]}).json()
        self.assertEqual(answer, {"ok": False, "outputs": {"slack": {"ok": False, "message": "Slack refused the message: invalid_token (HTTP 403)"},
                                                           "chat": {"ok": False, "message": "This dashboard has no Google Chat output"}}})
        self.assertEqual([(request["url"], request["body"]) for request in opener.requests], [(SLACK, CARD)])

    def test_ten_sends_a_minute(self):
        client = self.app(render=lambda html, schedule: FakeResult(slack=CARD))
        answers = [client.post(f"/api/artifacts/{WITH_SLACK}/send", json={"deliveries": [{"output": "slack", "destination": "sales"}]}).json() for _ in range(11)]
        self.assertTrue(all(answer["ok"] for answer in answers[:10]))
        self.assertEqual(answers[10], {"ok": False, "message": "Too many sends: try again in a minute", "outputs": {}})

    @unittest.skipUnless(has_renderer(), "needs the renderer of the package (Node.js and a build, or a platform wheel)")
    def test_a_run_renders_with_the_package_once_and_sends_each_output(self):
        deliveries = [{"output": "slack", "destination": "sales"}, {"output": "teams", "destination": "ops"}]
        self.client.post(f"/api/artifacts/{WITH_SLACK}/schedule", json={"frequency": "daily", "deliveries": deliveries, "profile": "western_europe", "engine": "measures"})
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            runs = self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]
        self.assertEqual([(run["id"], run["ok"]) for run in runs], [(WITH_SLACK, True)], runs)
        now = self.client.post(f"/api/artifacts/{WITH_SLACK}/send", json={"deliveries": [{"output": "slack", "destination": PASTED, "url": SLACK}],
                                                                           "profile": "western_europe", "engine": "measures"}).json()
        self.assertEqual(now["outputs"], {"slack": {"ok": True, "message": "Sent to Slack"}})
        self.assertEqual([(output, url) for output, url, _ in self.sent], [("slack", SLACK), ("teams", TEAMS), ("slack", SLACK)])
        self.assertIsInstance(self.sent[0][2]["blocks"], list)
        self.assertEqual(self.store.get(WITH_SLACK).metadata["schedule"]["last_status"]["teams"]["ok"], True)


OUTPUT_NAMES = sending.OUTPUTS


if __name__ == "__main__":
    unittest.main()
