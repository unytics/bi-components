"""Channels (`bi_components.channels`): the webhooks of Slack, Teams and Google Chat, SendGrid and SMTP, and the
deliveries of one render. No network: the HTTP posts go to a fake opener, the SMTP server is a fake. The addresses
and keys are made up, and look it.

    python -m unittest python/tests/test_channels.py
"""

import base64
import io
import json
import smtplib
import sys
import unittest
import urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))

from bi_components import Artifact, Engine  # noqa: E402
from bi_components.channels import (  # noqa: E402
    ChannelError,
    Delivery,
    EmailChannel,
    GoogleChatBot,
    GoogleChatWebhook,
    SendGridEmail,
    SendResult,
    SlackBot,
    SlackWebhook,
    SmtpEmail,
    TeamsBot,
    TeamsWebhook,
    ChatWebhook,
)
from bi_components.outputs import Attachment, CardOutput, EmailOutput, Image, PngOutput, RenderResult, XlsxOutput  # noqa: E402
from bi_components.outputs._key import query_key  # noqa: E402
from bi_components.outputs._api import _renderer_command as renderer_command  # noqa: E402

SLACK = "https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken"
TEAMS = "https://prod-00.westeurope.logic.azure.com:443/workflows/fake/triggers/manual/paths/invoke?api-version=2016-06-01&sig=notarealsig"
POWER = "https://defaultfake.00.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/fake/triggers/manual/paths/invoke?sig=notarealsig"
CHAT = "https://chat.googleapis.com/v1/spaces/FAKE/messages?key=notarealkey&token=notarealtoken"
KEY = "SG.fake"
CARD = {"text": "Sales", "blocks": [{"type": "header", "text": {"type": "plain_text", "text": "Sales"}}]}
ROOT = HERE.parents[1]


class FakeResponse(io.BytesIO):
    def __init__(self, status, body):
        super().__init__(body.encode())
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    """What is posted, and the answer: (status, body), or an exception."""

    def __init__(self, answer=(200, "ok")):
        self.answer = answer
        self.requests = []

    def open(self, request, timeout=None):
        try:
            body = json.loads(request.data)
        except ValueError:
            body = request.data
        self.requests.append({"url": request.full_url, "body": body, "timeout": timeout, "headers": dict(request.header_items())})
        answer = self.answer(request.full_url) if callable(self.answer) else self.answer
        if isinstance(answer, Exception):
            raise answer
        status, body = answer
        if status >= 400:
            raise urllib.error.HTTPError(request.full_url, status, "refused", {}, io.BytesIO(body.encode()))
        return FakeResponse(status, body)


def email_output():
    return EmailOutput(
        name="email", subject="Weekly sales", preheader=None, html='<p>Sales</p><img src="cid:chart-1@bi-components">', text="Sales",
        images=[Image(filename="chart-1.png", data=b"\x89PNG one", alt="Revenue", content_id="chart-1@bi-components")],
        attachments=[Attachment(filename="sales.xlsx", type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data=b"PK sheet")],
        eml=b"Subject: Weekly sales\r\nContent-Type: text/plain\r\n\r\nSales\r\n",
    )


def card(kind="slack"):
    return CardOutput(name=kind, kind=kind, card={}, payload=CARD, size=100)


class WebhookTest(unittest.TestCase):
    def test_the_hosts_of_each_channel_and_nothing_else(self):
        self.assertEqual(SlackWebhook(f"  {SLACK} ")._url, SLACK)
        TeamsWebhook(TEAMS), TeamsWebhook(POWER), GoogleChatWebhook(CHAT)
        refused = [
            (SlackWebhook, SLACK.replace("https:", "http:")), (SlackWebhook, SLACK.replace("hooks.slack.com", "hooks.slack.com.evil.example")),
            (SlackWebhook, SLACK.replace("https://", "https://hooks.slack.com@evil.example/")), (SlackWebhook, SLACK.replace("hooks.slack.com", "hooks.slack.com:8443")),
            (SlackWebhook, f"{SLACK}#x"), (SlackWebhook, CHAT), (TeamsWebhook, SLACK), (TeamsWebhook, "https://logic.azure.com.evil.example/workflows/x"),
            (TeamsWebhook, "https://environment.api.powerplatform.com.evil.example/x"), (GoogleChatWebhook, "https://chat.googleapis.com.evil.example/v1/spaces/x"),
            (SlackWebhook, None), (SlackWebhook, f"{SLACK} x"), (SlackWebhook, "https://hooks.slack.com:99999/x"),
        ]
        for cls, url in refused:
            with self.assertRaises(ChannelError, msg=f"{cls.__name__} {url}") as caught:
                cls(url)
            self.assertNotIn("notarealtoken", str(caught.exception))
        self.assertIsInstance(ChatWebhook.of("google_chat", CHAT), GoogleChatWebhook)
        with self.assertRaises(ChannelError):
            ChatWebhook.of("email", SLACK)

    def test_never_shows_its_address(self):
        channel = SlackWebhook(SLACK, name="sales")
        self.assertEqual(repr(channel), "SlackWebhook(name='sales')")
        self.assertNotIn("notarealtoken", str(vars(channel).get("name")))

    def test_a_post_with_a_timeout_and_the_channels_words(self):
        opener = FakeOpener((200, "ok"))
        self.assertEqual(SlackWebhook(SLACK, opener=opener).send(card()), SendResult(True, "Sent to Slack"))
        self.assertEqual(opener.requests[0]["body"], CARD)
        self.assertEqual(opener.requests[0]["timeout"], 10)
        self.assertEqual(opener.requests[0]["headers"]["Content-type"], "application/json; charset=UTF-8")
        self.assertEqual(TeamsWebhook(POWER, opener=FakeOpener((202, ""))).send({"type": "message"}), SendResult(True, "Accepted by Teams"))
        self.assertEqual(SlackWebhook(SLACK, opener=FakeOpener((400, "invalid_blocks"))).send(CARD),
                         SendResult(False, "Slack refused the message: invalid_blocks (HTTP 400)"))
        self.assertEqual(GoogleChatWebhook(CHAT, opener=FakeOpener((400, '{"error": {"code": 400, "message": "API key not valid."}}'))).send({"text": "x"}),
                         SendResult(False, "Google Chat refused the message: API key not valid. (HTTP 400)"))
        # Slack answers 200 with an error in the body
        self.assertFalse(SlackWebhook(SLACK, opener=FakeOpener((200, "no_text"))).send(CARD).ok)
        # A redirect is not followed: refused as it is
        self.assertFalse(SlackWebhook(SLACK, opener=FakeOpener((302, ""))).send(CARD).ok)
        self.assertEqual(SlackWebhook(SLACK, opener=FakeOpener(TimeoutError())).send(CARD).message, "No answer from Slack in 10 s")
        self.assertEqual(SlackWebhook(SLACK, opener=FakeOpener(urllib.error.URLError("refused"))).send(CARD).message, "Could not reach Slack")
        # An answer that echoes the address does not give it back
        echoed = SlackWebhook(SLACK, opener=FakeOpener((404, f"no such hook {SLACK} /services/TFAKE/BFAKE/notarealtoken"))).send(CARD)
        self.assertNotIn("notarealtoken", echoed.message)
        self.assertLessEqual(len(SlackWebhook(SLACK, opener=FakeOpener((500, "x " * 2000))).send(CARD).message), 260)

    def test_the_card_of_its_kind_and_size(self):
        opener = FakeOpener()
        self.assertEqual(SlackWebhook(SLACK, opener=opener).send(card("teams")).message, "Slack takes a Slack card, not the teams output")
        self.assertFalse(SlackWebhook(SLACK, opener=opener).send({"text": "x" * 110_000}).ok)
        self.assertFalse(SlackWebhook(SLACK, opener=opener).send("text").ok)
        self.assertEqual(opener.requests, [])

    def test_the_redirect_handler_follows_nothing(self):
        from bi_components.channels import _NoRedirect

        self.assertIsNone(_NoRedirect().redirect_request(None, None, 302, "Found", {}, "https://evil.example/"))


BOT_TOKEN = "xoxb-fake-notarealtoken"


class SlackBotTest(unittest.TestCase):
    def answers(self, url):
        if url.endswith("chat.postMessage") or url.endswith("files.completeUploadExternal"):
            return (200, '{"ok": true}')
        if url.endswith("files.getUploadURLExternal"):
            return (200, json.dumps({"ok": True, "upload_url": f"https://files.slack.com/upload/v1/fake{len(self.opener.requests)}", "file_id": f"F{len(self.opener.requests)}"}))
        return (200, "OK - 8")

    def setUp(self):
        self.opener = FakeOpener(self.answers)

    def test_a_card_with_post_message(self):
        bot = SlackBot(BOT_TOKEN, "C0FAKE123", thread_ts="1700000000.000100", name="sales", opener=self.opener)
        self.assertEqual(bot.send(card()), SendResult(True, "Sent to Slack"))
        request = self.opener.requests[0]
        self.assertEqual(request["url"], "https://slack.com/api/chat.postMessage")
        self.assertEqual(request["headers"]["Authorization"], f"Bearer {BOT_TOKEN}")
        self.assertEqual(request["body"], {"channel": "C0FAKE123", "text": "Sales", "blocks": CARD["blocks"], "thread_ts": "1700000000.000100"})
        self.assertNotIn("notarealtoken", repr(bot))

    def test_slack_says_no_with_200(self):
        refused = SlackBot(BOT_TOKEN, "C0FAKE123", opener=FakeOpener((200, '{"ok": false, "error": "not_in_channel"}'))).send(card())
        self.assertEqual(refused, SendResult(False, "Slack refused the message: not_in_channel"))
        echoed = SlackBot(BOT_TOKEN, "C0FAKE123", opener=FakeOpener((401, f'{{"ok": false, "error": "invalid_auth {BOT_TOKEN}"}}'))).send(card())
        self.assertNotIn("notarealtoken", echoed.message)
        for token, channel in (("", "C0FAKE123"), (BOT_TOKEN, "#general")):
            with self.assertRaises(ChannelError):
                SlackBot(token, channel)

    def test_images_are_uploaded_not_linked(self):
        images = PngOutput(name="chart", images=[Image(filename="countries.png", data=b"\x89PNG one", alt=""), Image(filename="daily.png", data=b"\x89PNG two", alt="")])
        self.assertEqual(SlackBot(BOT_TOKEN, "C0FAKE123", opener=self.opener).send(images), SendResult(True, "2 files sent to Slack"))
        urls = [request["url"] for request in self.opener.requests]
        self.assertEqual(urls, ["https://slack.com/api/files.getUploadURLExternal", "https://files.slack.com/upload/v1/fake1",
                                "https://slack.com/api/files.getUploadURLExternal", "https://files.slack.com/upload/v1/fake3",
                                "https://slack.com/api/files.completeUploadExternal"])
        self.assertEqual(self.opener.requests[1]["body"], b"\x89PNG one")
        self.assertIn(b"filename=countries.png&length=8", self.opener.requests[0]["body"])
        done = dict(item.split("=", 1) for item in self.opener.requests[-1]["body"].decode().split("&"))
        self.assertEqual(done["channel_id"], "C0FAKE123")

    def test_an_upload_address_elsewhere_is_refused(self):
        elsewhere = FakeOpener(lambda url: (200, json.dumps({"ok": True, "upload_url": "https://evil.example/x", "file_id": "F1"})))
        sheet = XlsxOutput(name="data", filename="sales.xlsx", data=b"PK sheet")
        self.assertEqual(SlackBot(BOT_TOKEN, "C0FAKE123", opener=elsewhere).send(sheet), SendResult(False, "Slack gave no upload address"))
        self.assertEqual(len(elsewhere.requests), 1)


TEAMS_CARD = {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "content": {"type": "AdaptiveCard", "version": "1.5", "body": []}}]}
SERVICE = "https://smba.trafficmanager.net/emea/"


class TeamsBotTest(unittest.TestCase):
    def answers(self, url):
        if url.startswith("https://login.microsoftonline.com/"):
            return (200, json.dumps({"access_token": "fake-bot-access-token", "expires_in": 3599, "token_type": "Bearer"}))
        return (201, '{"id": "1700000000000"}')

    def bot(self, opener):
        return TeamsBot("fake-app-id", "notarealsecret", "fake-tenant", "19:fake@thread.tacv2", service_url=SERVICE, name="ops", opener=opener)

    def test_a_token_then_the_card_in_the_conversation(self):
        opener = FakeOpener(self.answers)
        bot = self.bot(opener)
        card_output = CardOutput(name="teams", kind="teams", card={}, payload=TEAMS_CARD, size=0)
        self.assertEqual(bot.send(card_output), SendResult(True, "Sent to Teams"))
        self.assertEqual(bot.send(card_output), SendResult(True, "Sent to Teams"))
        token, first, second = opener.requests
        self.assertEqual(token["url"], "https://login.microsoftonline.com/fake-tenant/oauth2/v2.0/token")
        form = dict(item.split("=", 1) for item in token["body"].decode().split("&"))
        self.assertEqual((form["grant_type"], form["client_id"], form["scope"]), ("client_credentials", "fake-app-id", "https%3A%2F%2Fapi.botframework.com%2F.default"))
        self.assertEqual(first["url"], "https://smba.trafficmanager.net/emea/v3/conversations/19:fake@thread.tacv2/activities")
        self.assertEqual(first["headers"]["Authorization"], "Bearer fake-bot-access-token")
        self.assertEqual(first["body"], {"type": "message", "attachments": TEAMS_CARD["attachments"]})
        self.assertEqual(second["url"], first["url"])   # the token is kept

    def test_refusals_without_secrets(self):
        refused = self.bot(FakeOpener((401, '{"error": "unauthorized_client", "error_description": "AADSTS700016: Application not found notarealsecret. Trace ID: x"}')))
        sent = refused.send(TEAMS_CARD)
        self.assertFalse(sent.ok)
        self.assertTrue(sent.message.startswith("Microsoft refused the app of the bot: AADSTS700016"))
        self.assertNotIn("notarealsecret", sent.message)
        not_installed = self.bot(FakeOpener(lambda url: self.answers(url) if "login" in url else (403, '{"error": {"code": "BotNotInConversationRoster"}}')))
        self.assertEqual(not_installed.send(TEAMS_CARD).message, "Teams refused the bot: is it installed in this team or chat? (HTTP 403)")
        for service in ("http://smba.trafficmanager.net/emea/", "https://evil.example/"):
            with self.assertRaises(ChannelError):
                TeamsBot("fake-app-id", "notarealsecret", "fake-tenant", "19:fake", service_url=service)
        self.assertFalse(self.bot(FakeOpener()).send(XlsxOutput(name="data", filename="x.xlsx", data=b"")).ok)

    def test_the_conversation_of_an_activity(self):
        activity = {"type": "conversationUpdate", "serviceUrl": SERVICE, "conversation": {"id": "19:general@thread.tacv2", "tenantId": "fake-tenant"},
                    "channelData": {"team": {"id": "19:team@thread.tacv2"}, "channel": {"id": "19:sales@thread.tacv2"}, "tenant": {"id": "fake-tenant"}}}
        self.assertEqual(TeamsBot.conversation_of(activity), {"conversation_id": "19:sales@thread.tacv2", "service_url": SERVICE, "tenant_id": "fake-tenant",
                                                        "channel_id": "19:sales@thread.tacv2", "team_id": "19:team@thread.tacv2"})


def service_account():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    return key, {"type": "service_account", "client_email": "reports@fake-project.iam.gserviceaccount.com", "private_key": pem,
                 "private_key_id": "fake-key-id", "token_uri": "https://oauth2.googleapis.com/token"}


def _installed(*modules: str) -> bool:
    import importlib.util

    return all(importlib.util.find_spec(module) is not None for module in modules)


@unittest.skipUnless(_installed("cryptography", "jwt"), "needs cryptography and PyJWT (the extra google, and PyJWT to read the token)")
class GoogleChatBotTest(unittest.TestCase):
    def answers(self, url):
        if url == "https://oauth2.googleapis.com/token":
            return (200, json.dumps({"access_token": "fake-google-access-token", "expires_in": 3599}))
        return (200, '{"name": "spaces/FAKE/messages/1"}')

    def test_a_signed_token_then_the_card(self):
        import jwt

        key, info = service_account()
        opener = FakeOpener(self.answers)
        app = GoogleChatBot(info, "spaces/FAKE", thread_key="weekly", opener=opener)
        payload = {"text": "Sales", "cardsV2": [{"cardId": "x", "card": {}}]}
        self.assertEqual(app.send(CardOutput(name="google_chat", kind="google_chat", card={}, payload=payload, size=0)), SendResult(True, "Sent to Google Chat"))
        token, message = opener.requests
        form = dict(item.split("=", 1) for item in token["body"].decode().split("&"))
        claims = jwt.decode(form["assertion"], key.public_key(), algorithms=["RS256"], audience="https://oauth2.googleapis.com/token")
        self.assertEqual((claims["iss"], claims["scope"]), (info["client_email"], "https://www.googleapis.com/auth/chat.bot"))
        self.assertEqual(message["url"], "https://chat.googleapis.com/v1/spaces/FAKE/messages?threadKey=weekly&messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD")
        self.assertEqual(message["headers"]["Authorization"], "Bearer fake-google-access-token")
        self.assertEqual(message["body"], payload)

    def test_a_token_of_your_own_and_refusals(self):
        opener = FakeOpener((403, '{"error": {"code": 403, "message": "This Chat app is not a member of this space."}}'))
        app = GoogleChatBot(None, "spaces/FAKE", token=lambda: "fake-google-access-token", opener=opener)
        self.assertEqual(app.send({"text": "x"}), SendResult(False, "Google Chat refused the message: This Chat app is not a member of this space. (HTTP 403)"))
        for info, space in (({}, "spaces/FAKE"), (service_account()[1], "FAKE")):
            with self.assertRaises(ChannelError):
                GoogleChatBot(info, space)


class SendGridTest(unittest.TestCase):
    def test_the_email_with_its_images_inline_and_its_attachments(self):
        opener = FakeOpener((202, ""))
        channel = SendGridEmail(KEY, "reports@example.com", ["someone@example.com"], sender_name="Reports", opener=opener)
        self.assertEqual(channel.send(email_output()), SendResult(True, "Sent by email to 1 recipient"))
        request = opener.requests[0]
        self.assertEqual(request["url"], "https://api.sendgrid.com/v3/mail/send")
        self.assertEqual(request["headers"]["Authorization"], "Bearer SG.fake")
        body = request["body"]
        self.assertEqual(body["personalizations"], [{"to": [{"email": "someone@example.com"}]}])
        self.assertEqual(body["from"], {"email": "reports@example.com", "name": "Reports"})
        self.assertEqual(body["subject"], "Weekly sales")
        self.assertEqual([part["type"] for part in body["content"]], ["text/plain", "text/html"])
        image, sheet = body["attachments"]
        self.assertEqual((image["disposition"], image["content_id"], image["type"]), ("inline", "chart-1@bi-components", "image/png"))
        self.assertEqual(base64.b64decode(image["content"]), b"\x89PNG one")
        self.assertEqual((sheet["disposition"], sheet["filename"]), ("attachment", "sales.xlsx"))
        self.assertNotIn("content_id", sheet)

    def test_a_refusal_without_the_key_nor_the_addresses(self):
        answer = '{"errors": [{"message": "The from address does not match a verified Sender Identity: reports@example.com (SG.fake)", "field": "from"}]}'
        sent = SendGridEmail(KEY, "reports@example.com", "someone@example.com", opener=FakeOpener((403, answer))).send(email_output())
        self.assertFalse(sent.ok)
        self.assertTrue(sent.message.startswith("SendGrid refused the email: The from address does not match a verified Sender Identity"))
        for secret in ("SG.fake", "reports@example.com", "someone@example.com"):
            self.assertNotIn(secret, sent.message)
        self.assertEqual(SendGridEmail(KEY, "reports@example.com", "a@example.com", opener=FakeOpener(TimeoutError())).send(email_output()).message,
                         "No answer from SendGrid in 10 s")
        self.assertNotIn("SG.fake", repr(SendGridEmail(KEY, "reports@example.com", "a@example.com")))

    def test_recipients_are_checked(self):
        for to in ([], "not an address", ["a@example.com\r\nBcc: b@example.com"], ["x@example.com"] * 51):
            with self.assertRaises(ChannelError):
                SendGridEmail(KEY, "reports@example.com", to)
        with self.assertRaises(ChannelError):
            SendGridEmail("", "reports@example.com", "a@example.com")

    def test_an_excel_file_as_an_attachment(self):
        opener = FakeOpener((202, ""))
        sheet = XlsxOutput(name="data", filename="sales.xlsx", data=b"PK sheet")
        self.assertTrue(SendGridEmail(KEY, "reports@example.com", "a@example.com", subject="Sales", opener=opener).send(sheet).ok)
        body = opener.requests[0]["body"]
        self.assertEqual(body["subject"], "Sales")
        self.assertEqual([item["filename"] for item in body["attachments"]], ["sales.xlsx"])
        self.assertFalse(SendGridEmail(KEY, "reports@example.com", "a@example.com", opener=opener).send(card()).ok)


class FakeSMTP:
    instances = []

    def __init__(self, host, port, timeout=None, **options):
        self.host, self.port, self.timeout = host, port, timeout
        self.calls = []
        self.sent = None
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def starttls(self, context=None):
        self.calls.append("starttls")

    def login(self, username, password):
        self.calls.append("login")
        if password == "wrong":
            raise smtplib.SMTPAuthenticationError(535, b"Authentication failed for user")

    def send_message(self, message, from_addr=None, to_addrs=None):
        self.sent = (message, from_addr, to_addrs)
        return {}


class SmtpTest(unittest.TestCase):
    def test_the_mime_message_as_it_is(self):
        FakeSMTP.instances.clear()
        channel = SmtpEmail("smtp.example.com", "reports@example.com", ["a@example.com", "b@example.com"], username="user", password="notarealpassword", smtp=FakeSMTP)
        self.assertEqual(channel.send(email_output()), SendResult(True, "Sent by email to 2 recipients"))
        server = FakeSMTP.instances[0]
        self.assertEqual((server.host, server.port, server.calls), ("smtp.example.com", 587, ["starttls", "login"]))
        message, sender, to = server.sent
        self.assertEqual((message["From"], message["To"], message["Subject"]), ("reports@example.com", "a@example.com, b@example.com", "Weekly sales"))
        self.assertEqual((sender, to), ("reports@example.com", ["a@example.com", "b@example.com"]))

    def test_refusals(self):
        sent = SmtpEmail("smtp.example.com", "reports@example.com", "a@example.com", username="user", password="wrong", smtp=FakeSMTP).send(email_output())
        self.assertEqual(sent, SendResult(False, "The SMTP server refused the login"))

        def unreachable(*args, **kwargs):
            raise ConnectionRefusedError("refused")

        self.assertEqual(SmtpEmail("smtp.example.com", "reports@example.com", "a@example.com", smtp=unreachable).send(email_output()).message, "Could not reach the SMTP server")

    def test_another_provider_subclasses_email_channel(self):
        class Outbox(EmailChannel):
            def __init__(self, to):
                super().__init__(to, name="outbox")
                self.sent = []

            def deliver(self, email, to):
                self.sent.append((email.subject, to))
                return SendResult(True, f"Queued for {to[0]}")

        outbox = Outbox("a@example.com")
        self.assertEqual(outbox.send(email_output()), SendResult(True, "Queued for …"))
        self.assertEqual(outbox.sent, [("Weekly sales", ["a@example.com"])])


class FailingChannel(SlackWebhook):
    def send(self, output):
        raise RuntimeError("boom with https://hooks.slack.com/services/TFAKE/BFAKE/notarealtoken")


class DeliveriesTest(unittest.TestCase):
    def result(self):
        report = {"outputs": [{"id": "teams", "kind": "teams", "ok": False, "messages": [{"message": "A query failed"}]}]}
        return RenderResult(ok=False, files=[], report=report, outputs={"slack": card("slack"), "email": email_output()})

    def test_each_output_to_its_channel_and_one_failure_does_not_stop_the_others(self):
        slack = FakeOpener((200, "ok"))
        mail = FakeOpener((202, ""))
        done = self.result().send([
            Delivery("slack", FailingChannel(SLACK, name="broken")),
            ("teams", TeamsWebhook(TEAMS, name="ops")),
            {"output": "google_chat", "channel": GoogleChatWebhook(CHAT)},
            Delivery("slack", SlackWebhook(SLACK, name="sales", opener=slack)),
            Delivery("email", SendGridEmail(KEY, "reports@example.com", "a@example.com", name="me", opener=mail)),
        ])
        self.assertEqual([item.to_dict() for item in done], [
            {"output": "slack", "channel": "broken", "kind": "slack", "ok": False, "message": "Could not send (RuntimeError)"},
            {"output": "teams", "channel": "ops", "kind": "teams", "ok": False, "message": "The teams output was not rendered: A query failed"},
            {"output": "google_chat", "channel": "Google Chat", "kind": "google_chat", "ok": False, "message": "This dashboard has no google_chat output"},
            {"output": "slack", "channel": "sales", "kind": "slack", "ok": True, "message": "Sent to Slack"},
            {"output": "email", "channel": "me", "kind": "email", "ok": True, "message": "Sent by email to 1 recipient"},
        ])
        self.assertNotIn("notarealtoken", json.dumps([item.to_dict() for item in done]))


def has_renderer():
    try:
        renderer_command()
        return True
    except Exception:  # noqa: BLE001
        return False


class Answers(Engine):
    """An engine of the test: each query answered by `answer(spec)`."""

    def __init__(self, answer):
        self.answer_of = answer

    def capabilities(self):
        return {"contract": "1", "modes": ["semantic"]}

    def query(self, spec, *, rights, options=None):
        return self.answer_of(spec)


@unittest.skipUnless(has_renderer(), "no renderer (npm run build, node)")
class RenderAndSendTest(unittest.TestCase):
    def test_one_render_then_each_send(self):
        html = (ROOT / "tests" / "fixtures" / "outputs" / "weekly.html").read_text(encoding="utf-8")
        answers = json.loads((ROOT / "tests" / "fixtures" / "outputs" / "weekly.answers.json").read_text(encoding="utf-8"))
        rows = answers["answers"]

        slack, mail = FakeOpener((200, "ok")), FakeOpener((202, ""))
        result = Artifact(html=html).render(Answers(lambda spec: rows[query_key(spec)]), rights=None, today=answers["as_of"], timezone="UTC")
        done = result.send([
            Delivery("slack", SlackWebhook(SLACK, opener=slack)),
            Delivery("missing", SlackWebhook(SLACK, opener=slack)),  # the page has no such output: the others are sent
            Delivery("email", SendGridEmail(KEY, "reports@example.com", "a@example.com", opener=mail)),
        ])
        self.assertEqual([(item.output, item.ok) for item in done], [("slack", True), ("missing", False), ("email", True)])
        self.assertEqual(len(slack.requests), 1)
        self.assertIn("blocks", slack.requests[0]["body"])
        inline = [item for item in mail.requests[0]["body"]["attachments"] if item["disposition"] == "inline"]
        self.assertTrue(inline and all(f'cid:{item["content_id"]}' in mail.requests[0]["body"]["content"][1]["value"] for item in inline))

    def test_artifact_has_a_single_path_render_then_send(self):
        self.assertFalse(hasattr(Artifact, "send"))


if __name__ == "__main__":
    unittest.main()
