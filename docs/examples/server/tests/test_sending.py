"""Tests of what a user of the playground sends (sending.py): Send, their destinations and their schedules, on the routes
of the chat kit, and POST /api/run-schedules. A user sends only to themselves: their verified address, and the webhooks
of « Destinations ». No network: the tokens are checked by a fake verifier, the HTTP post to a webhook is a fake opener.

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

from bi_components import Artifact, FernetVault, FileSystemArtifactStore  # noqa: E402
from bi_components.channels import CardOutput  # noqa: E402
from cryptography.fernet import Fernet  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
from accounts import Spaces  # noqa: E402
from auth import Auth  # noqa: E402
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
        self.report = {}
        self.outputs = {kind: CardOutput(name=kind, kind=kind, card={}, payload=payload, size=0) for kind, payload in cards.items()}
        for kind in ("email", "teams", "slack", "google_chat"):
            setattr(self, kind, self.outputs.get(kind))


def has_renderer() -> bool:
    from bi_components.errors import RenderError
    from bi_components.outputs._api import _renderer_command

    try:
        _renderer_command()
        return True
    except RenderError:
        return False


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
        self.spaces = Spaces(root / "users", FernetVault(Fernet.generate_key()))
        self.usage = Usage(root / "admin", limits={"sends_per_day": 5})
        for target, name, value in ((server.playground.agent, "artifacts", store),
                                    (server.playground, "auth", Auth("fake-project", "fake-key", "127.0.0.1", verify=fake_verify)),
                                    (server.playground, "spaces", self.spaces), (server.playground, "usage", self.usage),
                                    (server.playground, "email", None), (server.playground, "max_schedules", 2)):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = self.app()
        self.sales = self.client.post("/api/destinations", headers=ANA, json={"name": "Sales", "kind": "slack", "url": SLACK}).json()["id"]
        self.ops = self.client.post("/api/destinations", headers=ANA, json={"name": "Ops", "kind": "teams", "url": TEAMS}).json()["id"]

    def app(self):
        return TestClient(server.create_app(engine=server.engine, results=server.results, artifacts=server.artifacts, identity=server.identity,
                                            playground=server.playground, playground_path=""))

    def test_sending_needs_an_account(self):
        with mock.patch.object(server.playground, "auth", Auth()):
            client = self.app()  # the routes read the sign-in of the playground when the app is made
            for method, path in (("post", "/api/ask"), ("get", "/api/me")):
                answer = client.post(path, headers=ANA, json={}) if method == "post" else client.get(path, headers=ANA)
                self.assertEqual((answer.status_code, answer.json()["detail"]), (503, "Sign-in is not configured on this server"), path)
        for headers in ({}, {"Authorization": "Bearer forged:x:y@example.com"}):
            self.assertIn(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedules", headers=headers).status_code, (403, 404))
            # The routes of the kit: signed out, the dashboard is there to read, not to send
            self.assertEqual(self.client.post(f"/api/artifacts/{WITH_SLACK}/send", headers=headers, json={"deliveries": []}).status_code, 403)
            self.assertEqual(self.client.get("/api/destinations", headers=headers).json()["destinations"], [])
            self.assertEqual(self.client.post("/api/destinations", headers=headers, json={"name": "X", "kind": "slack", "url": SLACK}).status_code, 404)

    def schedule(self, headers=ANA, **changes):
        body = {"version": 1, "every": "day", "time": "08:00", "timezone": "UTC", "profile": "western_europe", "engine": "measures",
                "deliveries": [{"output": "slack", "destination": self.sales}, {"output": "teams", "destination": self.ops}], **changes}
        return self.client.post(f"/api/artifacts/{WITH_SLACK}/schedules", headers=headers, json=body)

    def run_at(self, day):
        """The scheduler calls on that day of December 2026, at 09:10."""
        class Then(datetime.datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2026, 12, day, 9, 10, tzinfo=tz)

        fake = mock.Mock(wraps=datetime, datetime=Then)
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}), mock.patch("bi_components.schedules.datetime", fake):
            return self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json()["runs"]

    def test_schedules_are_those_of_the_kit_on_a_recorded_dashboard(self):
        saved = self.schedule().json()
        self.assertEqual(([one["name"] for one in saved["deliveries"]], saved["author"]), (["Sales", "Ops"], "ana@example.com"))
        listed = self.client.get(f"/api/artifacts/{WITH_SLACK}/schedules", headers=ANA)
        self.assertEqual([one["id"] for one in listed.json()["schedules"]], [saved["id"]])
        self.assertNotIn("notarealtoken", listed.text)
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/schedules", headers=BOB).json()["schedules"], [])   # Ana's are hers
        self.assertEqual(self.schedule(headers=BOB).status_code, 404)                                                # her destinations too
        self.assertEqual(self.schedule().status_code, 200)
        refused = self.schedule()
        self.assertEqual((refused.status_code, refused.json()["detail"]), (429, "2 schedules at most: delete one first"))
        self.assertEqual(self.client.delete(f"/api/schedules/{saved['id']}", headers=ANA).status_code, 200)

    def test_run_schedules_needs_the_shared_token(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("SCHEDULE_TOKEN", None)
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 503)
        with mock.patch.dict(os.environ, {"SCHEDULE_TOKEN": "test-token"}):
            self.assertEqual(self.client.post("/api/run-schedules").status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "wrong"}).status_code, 401)
            self.assertEqual(self.client.post("/api/run-schedules", headers={"X-Schedule-Token": "test-token"}).json(), {"runs": []})

    def test_a_run_is_that_of_its_viewer_once_and_logged(self):
        saved = self.schedule().json()
        # Suspended and enabled again from a page that shows another viewer: still the one it was saved for
        for on in (False, True):
            self.client.patch(f"/api/schedules/{saved['id']}", headers=ANA, json={"on": on, "profile": "global_hq", "engine": "measures"})
        rendered = mock.Mock(return_value=FakeResult(slack=CARD, teams=TEAMS_CARD))
        self.spaces.of(self.ana()).documents.write("schedules", {name: {**entry, "since": ""} for name, entry in
                                                                 self.spaces.of(self.ana()).documents.read("schedules", {}).items()})
        with mock.patch.object(Artifact, "render", rendered), mock.patch("bi_components.channels._opener", return_value=FakeOpener()):
            runs = [self.run_at(22), self.run_at(22), self.run_at(23)]
        self.assertEqual([[(run["ok"], [one["output"] for one in run["sends"]]) for run in one] for one in runs], [[(True, ["slack", "teams"])], [], [(True, ["slack", "teams"])]], runs)
        self.assertEqual([call.kwargs["rights"].rights for call in rendered.call_args_list], [server.identity.rights("western_europe")] * 2)
        # Logged for the Admin view: who, what, where (a name), never an address; and not counted in the quota
        report = self.usage.report()
        self.assertEqual({(item["user"], item["destination"], item["scheduled"]) for item in report["sends"]}, {("ana@example.com", "Sales", True), ("ana@example.com", "Ops", True)})
        self.assertNotIn("notarealtoken", json.dumps(report))
        self.assertNotIn("ana-uid", json.dumps(report))
        self.assertEqual(self.usage.remaining("ana-uid")["sends"], 5)

    def ana(self):
        return server.playground.auth.optional_user(ANA["Authorization"])

    def send(self, output, destination, headers=ANA, artifact=WITH_SLACK):
        return self.client.post(f"/api/artifacts/{artifact}/send", headers=headers, json={"deliveries": [{"output": output, "destination": destination}], "profile": "western_europe", "engine": "measures"})

    def test_a_send_is_refused_cleanly_and_never_says_the_address(self):
        names = [one["name"] for one in self.client.get(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA).json()["outputs"]]
        with self.assertLogs(level="DEBUG") as logs, mock.patch.object(Artifact, "render", side_effect=AssertionError("rendered")):
            answers = [self.send("teams", self.sales), self.send("slack", "nobody"), self.send("email", "email"), self.send("slack", self.sales, headers=BOB),
                       self.send("slack", self.sales, artifact="0000000000000000")]
            logging.getLogger("test").debug("sent")
        self.assertEqual(([answer.status_code for answer in answers], names), ([400, 404, 400, 404, 404], ["email", "teams", "slack", "google_chat"]))
        self.assertIn("Email is off", answers[2].json()["detail"])
        self.assertNotIn("notarealtoken", "".join([*logs.output, *(answer.text for answer in answers)]))
        config = self.client.get("/api/config").json()
        self.assertNotIn("destinations", config)
        self.assertEqual(config["auth"]["projectId"], "fake-project")
        self.assertIs(config["email"], False)

    def test_the_quotas(self):
        with mock.patch("bi_components.channels._opener", return_value=FakeOpener()):
            answers = [self.client.post(f"/api/destinations/{self.sales}/test", headers=ANA) for _ in range(6)]
        self.assertEqual([answer.status_code for answer in answers], [200] * 5 + [429])
        self.assertRegex(answers[5].json()["detail"], r"^You sent 5 of your 5 sends of the day")
        with mock.patch.object(server.playground, "max_destinations", 2):
            refused = self.client.post("/api/destinations", headers=ANA, json={"name": "Three", "kind": "slack", "url": SLACK})
        self.assertEqual((refused.status_code, refused.json()["detail"]), (400, "2 destinations at most: delete one first"))

    @unittest.skipUnless(has_renderer(), "needs the renderer of the package (Node.js and a build, or a platform wheel)")
    def test_a_send_with_the_http_post_mocked(self):
        # The send of the kit, its HTTP request a fake: what the webhook refuses is said, without the address, and kept
        opener = FakeOpener((403, "invalid_token"))
        with mock.patch("bi_components.channels._opener", return_value=opener):
            answer = self.send("slack", self.sales).json()
        self.assertEqual((answer["ok"], answer["sends"][0]["message"]), (False, "Slack refused the message: invalid_token (HTTP 403)"))
        self.assertEqual([request["url"] for request in opener.requests], [SLACK])
        self.assertIsInstance(opener.requests[0]["body"]["blocks"], list)
        kept = self.client.get(f"/api/artifacts/{WITH_SLACK}/send", headers=ANA)
        self.assertEqual([(one["destination_name"], one["version"], one["ok"]) for one in kept.json()["sends"]], [("Sales", 1, False)])
        self.assertNotIn("notarealtoken", kept.text)
        self.assertEqual(self.client.get(f"/api/artifacts/{WITH_SLACK}/send", headers=BOB).json()["sends"], [])   # Ana's are hers
        self.assertEqual(self.usage.report()["sends"][0]["destination"], "Sales")


if __name__ == "__main__":
    unittest.main()
