"""Tests of the sign-in (auth.py), the spaces of the users and their destinations (accounts.py), the quotas and the logs
(usage.py), and settings.yaml. No network: the tokens are checked by a fake verifier, or signed here with a key made
for the test.

    python -m pytest docs/examples/server/tests/test_accounts.py
"""

from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from cryptography.fernet import Fernet  # noqa: E402

from bi_components import Artifact  # noqa: E402

import auth  # noqa: E402
from accounts import DestinationError, Spaces, Vault, masked  # noqa: E402
from auth import Auth, AuthError, User  # noqa: E402
from identity import DemoIdentity, load_settings  # noqa: E402
from usage import QuotaError, Usage  # noqa: E402

SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
ALICE = User(uid="alice-uid", email="alice@example.com", email_verified=True, name="Alice", provider="google.com")


def fake_verify(token: str) -> dict:
    """The claims of a token of the tests: `ok:<uid>:<email>[:unverified]`."""
    kind, uid, email, *rest = token.split(":")
    if kind != "ok":
        raise ValueError("forged")
    return {"sub": uid, "email": email, "email_verified": not rest, "firebase": {"sign_in_provider": "password"}}


class AuthTest(unittest.TestCase):
    def test_off_without_configuration(self):
        off = Auth.from_env({})
        self.assertFalse(off.configured)
        self.assertIsNone(off.config())
        with self.assertRaises(AuthError) as caught:
            off.user("Bearer x")
        self.assertEqual((caught.exception.status, str(caught.exception)), (503, "Sign-in is not configured on this server"))
        self.assertIsNone(off.optional_user("Bearer x"))

    def test_the_user_of_a_token(self):
        on = Auth("fake-project", "fake-api-key", "unytics.io", verify=fake_verify)
        self.assertEqual(on.config(), {"apiKey": "fake-api-key", "authDomain": "unytics.io", "projectId": "fake-project",
                                       "providers": ["email", "google"], "sdk": auth.FIREBASE_SDK})
        user = on.user("Bearer ok:u1:Bob@Example.com")
        self.assertEqual((user.uid, user.verified_email, user.provider), ("u1", "bob@example.com", "password"))
        self.assertIsNone(on.user("Bearer ok:u2:eve@example.com:unverified").verified_email)
        for header in (None, "", "Basic x", "Bearer ", "Bearer forged:u1:x@example.com", "Bearer " + "x" * 5000):
            with self.assertRaises(AuthError) as caught:
                on.user(header)
            self.assertEqual(caught.exception.status, 401)
        self.assertEqual(len(ALICE.key), 32)
        self.assertEqual(Auth.from_env({"FIREBASE_PROJECT_ID": "p", "FIREBASE_API_KEY": "k", "FIREBASE_PROVIDERS": "google, nope"}).providers, ("google",))
        self.assertEqual(Auth.from_env({"FIREBASE_PROJECT_ID": "p", "FIREBASE_API_KEY": "k", "FIREBASE_PROVIDERS": "email,google,github,microsoft"}).providers, ("email", "google", "github"))

    def test_a_real_token_is_checked_for_its_project(self):
        import jwt
        from cryptography.hazmat.primitives.asymmetric import rsa

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        now = int(time.time())
        claims = {"sub": "u1", "aud": "fake-project", "iss": "https://securetoken.google.com/fake-project", "iat": now, "exp": now + 600, "auth_time": now}

        class Keys:
            def __init__(self, *args, **kwargs):
                pass

            def get_signing_key_from_jwt(self, token):
                return mock.Mock(key=key.public_key())

        with mock.patch("jwt.PyJWKClient", Keys):
            verify = auth.firebase_verifier("fake-project")
        self.assertEqual(verify(jwt.encode(claims, key, algorithm="RS256"))["sub"], "u1")
        for wrong in ({"aud": "another"}, {"iss": "https://securetoken.google.com/another"}, {"exp": now - 600}, {"sub": ""}):
            with self.assertRaises(Exception):
                verify(jwt.encode({**claims, **wrong}, key, algorithm="RS256"))
        with self.assertRaises(Exception):
            verify(jwt.encode(claims, "a shared secret of the test, long enough", algorithm="HS256"))


class SpacesTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.spaces = Spaces(Path(self.folder.name), Vault(Fernet.generate_key()), max_destinations=2)

    def tearDown(self):
        self.folder.cleanup()

    def test_destinations_are_encrypted_and_never_shown(self):
        space = self.spaces.of(ALICE)
        added = space.add_destination("Sales", "slack", SLACK)
        self.assertEqual({key: added[key] for key in ("name", "kind", "channel", "address")},
                         {"name": "Sales", "kind": "slack", "channel": "Slack", "address": "hooks.slack.com/…oken"})
        stored = (space.root / "destinations.json").read_text()
        self.assertNotIn("notarealtoken", stored)
        self.assertNotIn("notarealtoken", json.dumps(space.destinations()))
        channel = space.channel(added["id"])
        self.assertEqual((channel.kind, channel.name, channel._url), ("slack", "Sales", SLACK))
        self.assertEqual(json.loads((space.root / "account.json").read_text()), {"email": "alice@example.com", "name": "Alice"})
        # Another key cannot read it
        other = Spaces(Path(self.folder.name), Vault(Fernet.generate_key())).of(ALICE)
        with self.assertRaises(DestinationError):
            other.channel(added["id"])
        self.assertTrue(space.delete_destination(added["id"]))
        self.assertFalse(space.delete_destination(added["id"]))

    def test_refusals(self):
        space = self.spaces.of(ALICE)
        for name, kind, url in (("", "slack", SLACK), ("Sales", "email", SLACK), ("Sales", "teams", SLACK), ("Sales", "slack", SLACK.replace("https", "http"))):
            with self.assertRaises(DestinationError) as caught:
                space.add_destination(name, kind, url)
            self.assertNotIn("notarealtoken", str(caught.exception))
        space.add_destination("One", "slack", SLACK)
        with self.assertRaises(DestinationError):
            space.add_destination("one", "slack", SLACK)
        space.add_destination("Two", "slack", SLACK)
        with self.assertRaises(DestinationError):
            space.add_destination("Three", "slack", SLACK)
        with self.assertRaises(DestinationError):
            Spaces(Path(self.folder.name)).of(ALICE).add_destination("Four", "slack", SLACK)

    def test_one_folder_per_user(self):
        bob = User(uid="bob", email=None, email_verified=False)
        self.spaces.of(ALICE).add_destination("Sales", "slack", SLACK)
        self.assertEqual(self.spaces.of(bob).destinations(), [])
        self.assertEqual(sorted(self.spaces.keys()), sorted([ALICE.key, bob.key]))
        with self.assertRaises(ValueError):
            self.spaces.by_key("../x")
        self.assertEqual(masked(SLACK), "hooks.slack.com/…oken")


class UsageTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.usage = Usage(Path(self.folder.name), limits={"questions_per_day": 2, "sends_per_day": 1, "daily_spend_usd": 1},
                           prices={"cost_per_call": 0.25, "usd_per_million_input_tokens": 3, "usd_per_million_output_tokens": 15})

    def tearDown(self):
        self.folder.cleanup()

    def test_quotas_of_a_user_and_the_spend_of_everyone(self):
        self.usage.check_question("a")
        self.usage.log_question(uid="a", user="a@example.com", calls=2, cost=0.1, ok=True)
        self.usage.log_question(uid="a", user="a@example.com", calls=2, cost=0.1, ok=True)
        with self.assertRaisesRegex(QuotaError, "2 questions of the day"):
            self.usage.check_question("a")
        self.usage.check_question("b")
        self.usage.log_question(uid="b", user="b@example.com", calls=9, cost=0.9, ok=True)
        with self.assertRaisesRegex(QuotaError, "budget"):
            self.usage.check_question("c")
        self.assertEqual(self.usage.remaining("a"), {"questions": 0, "sends": 1})
        self.usage.log_send(uid="a", user="a@example.com", artifact="x", title="Sales", output="slack", destination="Sales", kind="slack", ok=True, message="Sent to Slack")
        with self.assertRaises(QuotaError):
            self.usage.check_send("a")
        self.usage.log_send(uid="a", user="a@example.com", artifact="x", title="Sales", output="slack", destination="Sales", kind="slack", ok=True, message="Sent", scheduled=True)
        report = self.usage.report()
        self.assertEqual((report["today"]["questions"], report["today"]["sends"], report["today"]["spent_usd"]), (3, 2, 1.1))
        self.assertEqual(report["sends"][0]["scheduled"], True)

    def test_the_cost_of_a_reply(self):
        self.assertEqual(self.usage.cost_of({"text": "x"}), 0.25)
        self.assertEqual(self.usage.cost_of({"usage": {"cost_usd": 0.5}}), 0.5)
        self.assertAlmostEqual(self.usage.cost_of({"usage": {"input_tokens": 1_000_000, "output_tokens": 100_000}}), 4.5)
        import asyncio

        counted, meter = self.usage.metered(lambda **arguments: {"text": "x", "usage": {"cost_usd": 0.1}})
        asyncio.run(counted(system="", messages=[], tools=[]))
        self.assertEqual(meter, {"calls": 1, "cost": 0.1})


class AccountRouteTest(unittest.TestCase):
    """The routes of account_api.py on a small app: who they are, their destinations (never an address back), their
    conversations, the Admin view."""

    def setUp(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient

        from account_api import account_router
        from bi_components.channels import SendResult

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        self.usage = Usage(root / "admin", limits={"sends_per_day": 3})
        self.tested = []
        app = FastAPI()
        self.spaces = Spaces(root / "users", Vault(Fernet.generate_key()))
        app.include_router(account_router(auth=Auth("fake-project", "fake-key", verify=fake_verify), spaces=self.spaces,
                                          usage=self.usage, identity=DemoIdentity(admins=["alice@example.com"]), email=True,
                                          send_test=lambda channel, card: self.tested.append((channel.kind, card.payload["text"][:6])) or SendResult(True, f"Sent to {channel.label}")))
        self.client = TestClient(app)

    def test_me_and_my_destinations(self):
        alice, bob = {"Authorization": "Bearer ok:a1:alice@example.com"}, {"Authorization": "Bearer ok:b1:bob@example.com:unverified"}
        self.assertEqual(self.client.get("/api/me").status_code, 401)
        me = self.client.get("/api/me", headers=alice).json()
        self.assertEqual((me["email"], me["admin"], [item["id"] for item in me["destinations"]]), ("alice@example.com", True, ["email"]))
        self.assertNotIn("off", me["destinations"][0])   # the server sends email (email=True), her address is verified
        added = self.client.post("/api/me/destinations", headers=alice, json={"name": "Sales", "kind": "slack", "url": SLACK}).json()
        self.assertEqual([item["name"] for item in added["destinations"]], ["My email", "Sales"])
        self.assertNotIn("notarealtoken", json.dumps(added))
        self.assertEqual(self.client.post("/api/me/destinations", headers=alice, json={"name": "X", "kind": "slack", "url": "https://evil.example/x"}).status_code, 422)
        destination = added["destination"]["id"]
        self.assertEqual(self.client.post(f"/api/me/destinations/{destination}/test", headers=alice).json(), {"ok": True, "message": "Sent to Slack"})
        self.assertEqual(self.tested, [("slack", "A test")])
        # Bob: not an admin, his address unverified, none of Alice's destinations
        me = self.client.get("/api/me", headers=bob).json()
        self.assertEqual((me["admin"], me["destinations"][0]["off"][:30]), (False, "Your sign-in address is not ve"))
        self.assertEqual(self.client.post(f"/api/me/destinations/{destination}/test", headers=bob).status_code, 422)
        self.assertEqual(self.client.delete(f"/api/me/destinations/{destination}", headers=bob).status_code, 404)
        self.assertEqual(self.client.get("/api/admin", headers=bob).status_code, 403)
        report = self.client.get("/api/admin", headers=alice).json()
        self.assertEqual([(item["user"], item["destination"], item["ok"]) for item in report["sends"]], [("alice@example.com", "Sales", True)])
        self.assertNotIn("a1", [item.get("uid") for item in report["sends"]])
        self.assertEqual(self.client.delete(f"/api/me/destinations/{destination}", headers=alice).json()["destinations"][-1]["id"], "email")

    def test_my_conversations(self):
        alice, bob = {"Authorization": "Bearer ok:a1:alice@example.com"}, {"Authorization": "Bearer ok:b1:bob@example.com"}
        kept = {"title": "Revenue", "messages": [{"role": "user", "text": "Revenue?"}], "history": [{"role": "user", "content": "Revenue?"}], "engine": "measures"}
        self.assertEqual(self.client.put("/api/me/conversations/c-1", headers=alice, json=kept).status_code, 200)
        self.assertEqual([item["id"] for item in self.client.get("/api/me/conversations", headers=alice).json()["conversations"]], ["c-1"])
        self.assertEqual(self.client.get("/api/me/conversations", headers=bob).json()["conversations"], [])
        opened = self.client.get("/api/me/conversations/c-1", headers=alice).json()
        self.assertEqual((opened["title"], opened["messages"], opened["history"], opened["engine"]), ("Revenue", kept["messages"], kept["history"], "measures"))
        self.assertEqual(self.client.get("/api/me/conversations/c-1", headers=bob).status_code, 404)
        # One saved by another version of BI Components (no contract): refused with what to do, never read as missing
        path = self.spaces.by_key(User(uid="a1", email="alice@example.com", email_verified=True).key).conversations.root / "c-1.json"
        saved = json.loads(path.read_text())
        path.write_text(json.dumps({key: value for key, value in saved.items() if key != "contract"}))
        refused = self.client.get("/api/me/conversations/c-1", headers=alice)
        self.assertEqual(refused.status_code, 409)
        self.assertIn("saved with contract none: this version of BI Components reads contract 2", refused.json()["detail"])
        path.write_text(json.dumps(saved))
        self.assertEqual(self.client.put("/api/me/conversations/..x", headers=alice, json=kept).status_code, 422)
        self.assertEqual(self.client.put("/api/me/conversations/c-2", headers=alice, json={**kept, "history": ["x" * 3_000_000]}).status_code, 413)
        self.assertEqual(self.client.delete("/api/me/conversations/c-1", headers=alice).json(), {"deleted": True})
        self.assertEqual(self.client.delete("/api/me/conversations/c-1", headers=alice).status_code, 404)

    def test_a_conversation_is_kept_once_under_its_id_renamed_and_deleted(self):
        alice, bob = {"Authorization": "Bearer ok:a1:alice@example.com"}, {"Authorization": "Bearer ok:b1:bob@example.com"}
        first = {"title": "Revenue by country", "messages": [{"role": "user", "text": "Revenue?"}], "history": [], "source": "Sales overview"}
        self.assertEqual(self.client.put("/api/me/conversations/c-9", headers=alice, json=first).status_code, 200)
        # The next answers, a retry, the one resumed after signing in: the same id again replaces it, never a copy
        later = {**first, "messages": [*first["messages"], {"role": "user", "text": "And orders?"}], "source": "Another"}
        self.assertEqual(self.client.put("/api/me/conversations/c-9", headers=alice, json=later).status_code, 200)
        listed = self.client.get("/api/me/conversations", headers=alice).json()["conversations"]
        self.assertEqual([(item["id"], item["title"], item["source"], item["message_count"]) for item in listed], [("c-9", "Revenue by country", "Sales overview", 2)])
        self.assertEqual(self.client.get("/api/me/conversations/c-9", headers=alice).json()["source"], "Sales overview")
        # Renamed: the title only, the messages stay
        renamed = self.client.patch("/api/me/conversations/c-9", headers=alice, json={"title": "  Orders   by month "})
        self.assertEqual(renamed.json(), {"id": "c-9", "title": "Orders by month"})
        opened = self.client.get("/api/me/conversations/c-9", headers=alice).json()
        self.assertEqual((opened["title"], len(opened["messages"])), ("Orders by month", 2))
        self.assertEqual(self.client.patch("/api/me/conversations/c-9", headers=alice, json={"title": "  "}).status_code, 422)
        self.assertEqual(self.client.patch("/api/me/conversations/c-9", headers=bob, json={"title": "Mine"}).status_code, 404)
        self.assertEqual(self.client.patch("/api/me/conversations/c-9", json={"title": "Mine"}).status_code, 401)
        # Deleted: its example is forgotten too
        self.assertEqual(self.client.delete("/api/me/conversations/c-9", headers=alice).json(), {"deleted": True})
        self.assertEqual(self.client.get("/api/me/conversations", headers=alice).json()["conversations"], [])
        self.assertEqual(self.client.put("/api/me/conversations/c-9", headers=alice, json={**first, "source": None}).status_code, 200)
        self.assertIsNone(self.client.get("/api/me/conversations", headers=alice).json()["conversations"][0]["source"])

    def test_my_artifacts_with_the_conversation_each_comes_from(self):
        """GET api/me/artifacts: the dashboards of the user, each with the conversation of theirs it comes from and its
        outline, read from the lists of their two stores; nothing of anyone else."""
        alice, bob = {"Authorization": "Bearer ok:a1:alice@example.com"}, {"Authorization": "Bearer ok:b1:bob@example.com"}
        self.assertEqual(self.client.get("/api/me/artifacts").status_code, 401)
        space = self.spaces.by_key(auth.User(uid="a1", email="alice@example.com", email_verified=True, name="", provider="password").key)
        html = '<score-card measure="revenue"></score-card><score-card measure="orders"></score-card><bi-row><line-chart measure="revenue" time="month"></line-chart><bar-chart measure="revenue" by="country"></bar-chart></bi-row>'
        output = lambda kind: f"<output-{kind}></output-{kind}>"   # written so: this file is no dashboard (validate_examples)
        first = space.artifacts.save(Artifact(html=html, title="Revenue", author="alice@example.com"))
        second = space.artifacts.save(Artifact(html=html + '<data-table by="country" measure="revenue"></data-table>' + output("xlsx") + output("email"), title="Revenue", id=first.id, author="alice@example.com"))
        alone = space.artifacts.save(Artifact(html="<bar-chart measure=\"orders\" by=\"channel\"></bar-chart>", title="Orders", author="alice@example.com"))
        part = lambda saved: {"type": "artifact", "id": saved.id, "version": saved.version, "title": saved.title, "html": saved.html}
        kept = {"title": "Revenue by country", "messages": [{"role": "user", "text": "Revenue?"}, {"role": "assistant", "parts": [{"type": "text", "text": "Here."}, part(first)]},
                                                           {"role": "assistant", "parts": [part(second)]}], "history": []}
        self.assertEqual(self.client.put("/api/me/conversations/c-1", headers=alice, json=kept).status_code, 200)
        listed = self.client.get("/api/me/artifacts", headers=alice).json()["artifacts"]
        self.assertEqual([(item["id"], item["title"], item["version"], item["conversation"]) for item in listed],
                         [(alone.id, "Orders", 1, None), (first.id, "Revenue", 2, {"id": "c-1", "title": "Revenue by country"})])
        self.assertEqual(listed[1]["outline"], [["kpi", "kpi"], ["line", "bar"], ["table"]])
        # The kinds of its outputs, those of its latest version, in the order of the filter; none: the web only
        self.assertEqual(listed[1]["outputs"], ["email", "xlsx"])
        self.assertEqual(listed[0]["outputs"], [])
        self.assertNotIn("html", listed[0])
        # Renamed, the conversation keeps its dashboards; Bob sees none of them
        self.client.patch("/api/me/conversations/c-1", headers=alice, json={"title": "Countries"})
        self.assertEqual(self.client.get("/api/me/artifacts", headers=alice).json()["artifacts"][1]["conversation"]["title"], "Countries")
        self.assertEqual(self.client.get("/api/me/artifacts", headers=bob).json(), {"artifacts": []})


class OutlineTest(unittest.TestCase):
    def test_the_rows_of_a_dashboard(self):
        from stores import outline

        kpi = '<score-card measure="revenue"></score-card>'
        html = f"""<period-filter></period-filter>{kpi}{kpi}{kpi}
        <tab-group id="detail"><section><h2>A</h2><bar-chart measure="revenue" by="country"></bar-chart></section><section><h2>B</h2><pie-chart measure="revenue" by="channel"></pie-chart></section></tab-group>
        <bi-row><line-chart measure="revenue" time="month"></line-chart><data-table by="country" measure="revenue"></data-table></bi-row>"""
        self.assertEqual(outline(html), [["kpi", "kpi", "kpi"], ["bar"], ["line", "table"]])
        self.assertEqual(outline(f"{kpi}<p>x</p>{kpi}"), [["kpi"], ["kpi"]])
        self.assertEqual(outline("no tags <"), [])
        self.assertEqual(len(outline('<bar-chart measure="revenue" by="country"></bar-chart>' * 9)), 4)

    def test_the_kinds_of_the_outputs_of_a_dashboard(self):
        """The filter of the Artifacts view: each kind once, in the order of the tabs, whatever the order of the page."""
        from stores import output_kinds

        chart = '<bar-chart measure="revenue" by="country"></bar-chart>'
        output = lambda tag, attrs="": "<output-" + tag + attrs + "></output-" + tag + ">"   # written so: this file is no dashboard (validate_examples)
        self.assertEqual(output_kinds(chart + output("png", ' id="a"') + output("google-chat") + output("png", ' id="b"') + output("email")),
                         ["email", "google_chat", "png"])
        self.assertEqual(output_kinds(chart), [])
        self.assertEqual(output_kinds(""), [])


class SettingsTest(unittest.TestCase):
    def test_the_file_and_the_environment(self):
        settings = load_settings(environ={"BIC_QUESTIONS_PER_DAY": "5", "BIC_DAILY_SPEND_USD": "2.5"})
        self.assertEqual((settings["quotas"]["questions_per_day"], settings["quotas"]["daily_spend_usd"]), (5, 2.5))
        self.assertIn("global_hq", settings["profiles"])
        identity = DemoIdentity(admins=["admin@example.com"])
        self.assertTrue(identity.is_admin(User(uid="x", email="admin@example.com", email_verified=True)))
        self.assertFalse(identity.is_admin(User(uid="x", email="admin@example.com", email_verified=False)))
        self.assertFalse(identity.is_admin(None))


if __name__ == "__main__":
    unittest.main()
