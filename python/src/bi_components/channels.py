"""Channels: an optional brick that sends the outputs ``bi_components.outputs`` renders. Rendering never touches the
network; these classes do, on your server, with your secrets. Stateless: no queue, no retry, no scheduling (when to
send is the host's).

    from bi_components import Artifact
    from bi_components.channels import Delivery, SendGridEmail, SlackWebhook

    deliveries = [
        Delivery("slack", SlackWebhook(os.environ["SLACK_WEBHOOK"], name="sales-slack")),
        Delivery("email", SendGridEmail(os.environ["SENDGRID_API_KEY"], "reports@example.com", to=["team@example.com"])),
    ]
    result = Artifact(html=html).render(engine, rights=rights, today="2026-12-14")
    for done in result.send(deliveries):
        print(done.output, done.channel, done.ok, done.message)

A channel is a destination: its address, its key, its recipients are given once, when it is made, and never come
back out. ``send(output)`` answers a ``SendResult(ok, message)`` whose message is written for a person (the channel's
own words when it refuses), without the address, the key or the recipients. Nothing is logged.

- The card of an output (``CardOutput``: Slack blocks, an Adaptive Card, a Google Chat card) is the format; a
  ``ChatChannel`` is the transport. ``SlackWebhook``, ``TeamsWebhook``, ``GoogleChatWebhook`` post it to a webhook:
  https, the hosts of the channel only, a timeout, no redirect, 100 KB at most. ``SlackBot`` posts it with the Web
  API of Slack, to any channel the bot is in, and uploads PNG images and Excel files; ``TeamsBot`` with the Bot
  Framework, ``GoogleChatBot`` with the Chat API and a service account.
- ``SendGridEmail`` sends the email (``EmailOutput``) with the v3 HTTP API of SendGrid: HTML and text, the images
  of the charts inline by Content-ID, the attachments. ``SmtpEmail`` hands the MIME message to an SMTP server.
  Subclass ``EmailChannel`` (``deliver``) for another provider.
- ``RenderResult.send(deliveries)`` sends the outputs of one render, each to its channel: one result per
  delivery, and one that is missing or fails does not stop the others. ``ChatWebhook.of(kind, url)`` makes the webhook channel of a kind; ``TeamsBot.conversation_of(activity)``
  reads where a Teams bot posts.

No dependency: urllib and smtplib of the standard library; ``GoogleChatBot`` signs its token with ``cryptography``
(``bi-components[google]``).
"""

from __future__ import annotations

import base64
import json
import re
import smtplib
import ssl
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr
from typing import Any, Callable, Iterable
from urllib.parse import quote, urlencode, urlsplit

from .outputs import Attachment, CardOutput, EmailOutput, PngOutput, RenderResult, XlsxOutput

__all__ = [
        "Channel",
    "ChannelError",
    "ChatChannel",
    "ChatWebhook",
    "Delivery",
    "DeliveryResult",
    "EmailChannel",
    "GoogleChatBot",
    "GoogleChatWebhook",
    "SendGridEmail",
    "SendResult",
    "SlackBot",
    "SlackWebhook",
    "SmtpEmail",
    "TeamsBot",
    "TeamsWebhook",
]

TIMEOUT = 10                       # seconds, for one request
MAX_CARD = 100 * 1024              # bytes of the JSON of a card
MAX_EMAIL = 25 * 1024 * 1024       # bytes of an email and its attachments (SendGrid takes 30 MB, many servers 25)
MAX_RECIPIENTS = 50
_ADDRESS = re.compile(r"^[^@\s<>,;:\"'()\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$")


class ChannelError(ValueError):
    """A channel refused before anything was sent: a wrong address, a wrong output. Its message never holds the
    address, the key or the recipients."""


@dataclass(frozen=True)
class SendResult:
    """What a send gives: ``ok``, and a message for a person (``Sent to Slack``, ``Slack refused the message: …``).
    Extension points: none (a value)."""

    ok: bool
    message: str

    def to_dict(self) -> dict:
        return {"ok": self.ok, "message": self.message}


def _clean(text: Any, secrets: Iterable[str] = (), limit: int = 200) -> str:
    """A message of a channel, safe to show: the secrets removed, on one line, ``limit`` characters at most."""
    text = str(text or "")
    for secret in sorted((value for value in secrets if value and len(value) >= 4), key=len, reverse=True):
        text = text.replace(secret, "…")
    return " ".join(text.split())[:limit]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A channel answers; it does not send the message elsewhere."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _opener() -> Any:
    return urllib.request.build_opener(_NoRedirect)


def _post(url: str, body: bytes, headers: dict, *, opener: Any, timeout: float) -> tuple[int | None, str]:
    """POST ``body`` to ``url``: (status, the first 2,000 characters of the answer), or (None, why) when there is no
    answer (``timeout`` or ``unreachable``)."""
    request = urllib.request.Request(url, data=body, method="POST", headers={"User-Agent": "bi-components", **headers})
    try:
        with (opener or _opener()).open(request, timeout=timeout) as response:
            return response.status, response.read(2000).decode("utf-8", "replace").strip()
    except urllib.error.HTTPError as error:
        return error.code, (error.read(2000) or b"").decode("utf-8", "replace").strip()
    except (TimeoutError, urllib.error.URLError, OSError) as error:
        late = isinstance(error, TimeoutError) or isinstance(getattr(error, "reason", None), TimeoutError)
        return None, "timeout" if late else "unreachable"


def _error_of(body: str) -> str:
    """The words of a JSON error (``{"error": {"message"}}``, ``{"errors": [{"message"}]}``, ``{"message"}``), or the
    body as it is."""
    try:
        detail = json.loads(body)
    except ValueError:
        return body
    if not isinstance(detail, dict):
        return body
    error = detail.get("error")
    if isinstance(error, dict):
        error = error.get("message")
    errors = detail.get("errors")
    if not error and isinstance(errors, list):
        error = "; ".join(str(item.get("message")) for item in errors if isinstance(item, dict) and item.get("message"))
    return str(error or detail.get("message") or body)


# ---------------------------------------------------------------------------------------------------- Channel


class Channel:
    """A destination of the outputs. ``name`` is what a person sees (``sales-slack``), ``kind`` the kind of output it
    takes (``slack``, ``teams``, ``google_chat``, ``email``), ``label`` the name of the channel (``Slack``). ``send(output)``
    answers a ``SendResult`` and raises nothing for a refusal of the channel.
    Extension points: ``send``, ``kind``, ``label``; prefer ``ChatChannel`` or ``EmailChannel``."""

    kind: str = ""
    label: str = ""

    def __init__(self, *, name: str | None = None):
        self.name = name or self.label or self.kind

    def send(self, output: Any) -> SendResult:
        raise NotImplementedError

    def __repr__(self) -> str:   # never the address, the key or the recipients
        return f"{type(self).__name__}(name={self.name!r})"


# ---------------------------------------------------------------------------------------------------- Cards
#
# The format and the transport are two things. The renderer writes the card of each channel (``CardOutput``: the
# blocks of Slack, an Adaptive Card for Teams, a card of Google Chat), the same whoever delivers it. A ``ChatChannel``
# is a transport: a webhook (one channel, nothing to install, no files) or a bot (any channel it was added to,
# threads, files, edits; an app to install and a token).


class ChatChannel(Channel):
    """The base of the channels that deliver a card of ``kind`` (``slack``, ``teams``, ``google_chat``). ``send(output)``
    takes the card of a render (``CardOutput``) or its payload as a dict, checks its kind and size, then calls
    ``post_card(payload)``; other outputs (PNG images, an Excel file) go to ``post_files(output)``, which a channel
    that cannot send files leaves refusing.
    Extension points: ``post_card``, ``post_files``, ``secrets`` (what a message must never show)."""

    def _payload(self, output: Any) -> dict:
        """The JSON of the card: the ``payload`` of a card of this kind, or a payload given as a dict."""
        if isinstance(output, CardOutput):
            if output.kind != self.kind:
                raise ChannelError(f"{self.name} takes a {self.label} card, not the {output.kind} output")
            output = output.payload
        if not isinstance(output, dict):
            raise ChannelError(f"{self.name} takes a {self.label} card")
        if len(json.dumps(output).encode()) > MAX_CARD:
            raise ChannelError(f"The card is over {MAX_CARD // 1024} KB")
        return output

    def send(self, output: Any) -> SendResult:
        try:
            if isinstance(output, (PngOutput, XlsxOutput)):
                return self.post_files(output)
            return self.post_card(self._payload(output))
        except ChannelError as error:
            return SendResult(False, _clean(error, self.secrets))

    @property
    def secrets(self) -> list[str]:
        """What a message of this channel must never show (its address, its token)."""
        return []

    def post_card(self, payload: dict) -> SendResult:
        raise NotImplementedError

    def post_files(self, output: PngOutput | XlsxOutput) -> SendResult:
        raise ChannelError(f"{self.name} sends cards, not files: send the {output.name} output by email, or with a bot")


def _unanswered(label: str, answer: str, timeout: float) -> SendResult:
    return SendResult(False, f"No answer from {label} in {timeout:g} s" if answer == "timeout" else f"Could not reach {label}")


# --- webhooks ---


class ChatWebhook(ChatChannel):
    """A card posted to a webhook. A subclass names the channel (``kind``, ``label``) and the hosts of its webhooks
    (``hosts``: a host, or ``.suffix`` for its subdomains); ``accepted(status, body)`` says whether an answer means
    the card was taken. The address is checked when the channel is made: https, port 443, no user, no fragment, a
    host of the channel.
    Extension points: ``kind``, ``label``, ``hosts``, ``accepted(status, body)``, ``secrets``."""

    hosts: tuple[str, ...] = ()
    example: str = ""

    def __init__(self, url: str, *, name: str | None = None, timeout: float = TIMEOUT, opener: Any = None):
        super().__init__(name=name)
        self._url = self._check(url)
        self.timeout = timeout
        self._opener = opener

    @classmethod
    def _allows(cls, host: str) -> bool:
        host = host.lower().rstrip(".")
        return any(host == allowed or (allowed.startswith(".") and host.endswith(allowed)) for allowed in cls.hosts)

    @classmethod
    def _check(cls, url: Any) -> str:
        """``url`` when it is the address of a webhook of this channel; ChannelError otherwise, without the address."""
        if not isinstance(url, str) or not url.strip() or len(url) > 2048 or any(char.isspace() for char in url.strip()):
            raise ChannelError(f"Not the address of a {cls.label} webhook")
        url = url.strip()
        try:
            parts = urlsplit(url)
            port = parts.port
        except ValueError:
            raise ChannelError(f"Not the address of a {cls.label} webhook") from None
        if parts.scheme != "https" or port not in (None, 443) or parts.username or parts.password or parts.fragment or not cls._allows(parts.hostname or ""):
            hosts = ", ".join(f"*{host}" if host.startswith(".") else host for host in cls.hosts)
            raise ChannelError(f"Not the address of a {cls.label} webhook (https://{hosts}/…)")
        return url

    @property
    def secrets(self) -> list[str]:
        parts = urlsplit(self._url)
        return [self._url, parts.path, parts.query]

    def accepted(self, status: int, body: str) -> bool:
        return 200 <= status < 300

    @staticmethod
    def of(kind: str, url: str, **options: Any) -> ChatWebhook:
        """The webhook channel of ``kind`` (``slack``, ``teams``, ``google_chat``) at ``url``: ``SlackWebhook``,
        ``TeamsWebhook`` or ``GoogleChatWebhook`` (``WEBHOOKS``, by kind). Raises ``ChannelError`` for an address
        that is not one of its webhooks."""
        if kind not in WEBHOOKS:
            raise ChannelError(f"No webhook for {kind!r}: one of {', '.join(WEBHOOKS)}")
        return WEBHOOKS[kind](url, **options)

    def post_card(self, payload: dict) -> SendResult:
        status, answer = _post(self._url, json.dumps(payload).encode(), {"Content-Type": "application/json; charset=UTF-8"}, opener=self._opener, timeout=self.timeout)
        if status is None:
            return _unanswered(self.label, answer, self.timeout)
        if self.accepted(status, answer):
            return SendResult(True, f"Accepted by {self.label}" if status == 202 else f"Sent to {self.label}")
        error = _clean(_error_of(answer), self.secrets) or f"HTTP {status}"
        return SendResult(False, f"{self.label} refused the message: {error} (HTTP {status})")


class SlackWebhook(ChatWebhook):
    """An incoming webhook of Slack (``https://hooks.slack.com/services/…``): the Slack card, to its one channel.
    Extension points: those of ``ChatChannel``."""

    kind, label = "slack", "Slack"
    hosts = ("hooks.slack.com",)
    example = "https://hooks.slack.com/services/…"

    def accepted(self, status: int, body: str) -> bool:
        return 200 <= status < 300 and body in ("", "ok")


class TeamsWebhook(ChatWebhook):
    """A workflow of Teams that takes a card: Power Automate (``….environment.api.powerplatform.com``) or Azure Logic
    Apps (``….logic.azure.com``). The workflow answers 202: the card is accepted, then posted.
    Extension points: those of ``ChatChannel``."""

    kind, label = "teams", "Teams"
    hosts = (".logic.azure.com", ".environment.api.powerplatform.com")
    example = "https://….environment.api.powerplatform.com/powerautomate/automations/direct/workflows/…"


class GoogleChatWebhook(ChatWebhook):
    """A webhook of a Google Chat space (``https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…``).
    Extension points: those of ``ChatChannel``."""

    kind, label = "google_chat", "Google Chat"
    hosts = ("chat.googleapis.com",)
    example = "https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…"


# The webhook channel of each kind: ChatWebhook.of(kind, url) makes one, `label` names it for a person
WEBHOOKS: dict[str, type[ChatWebhook]] = {cls.kind: cls for cls in (TeamsWebhook, SlackWebhook, GoogleChatWebhook)}




# --- bots ---


class SlackBot(ChatChannel):
    """A Slack app with a bot token (``xoxb-…``, the scopes ``chat:write`` and, for files, ``files:write``), posting
    to ``channel`` (an id, ``C0123…``; the bot must be in it), in the thread ``thread_ts`` when given. A card goes
    with ``chat.postMessage`` (its blocks, its text as the fallback of notifications); PNG images or an Excel file
    are uploaded (``files.getUploadURLExternal``, the bytes, ``files.completeUploadExternal``), not linked.
    Extension points: those of ``ChatChannel``."""

    kind, label = "slack", "Slack"
    API = "https://slack.com/api/"

    def __init__(self, token: str, channel: str, *, thread_ts: str | None = None, name: str | None = None, timeout: float = TIMEOUT, opener: Any = None):
        super().__init__(name=name)
        if not isinstance(token, str) or not token.strip():
            raise ChannelError("A Slack bot needs its token")
        if not isinstance(channel, str) or not re.fullmatch(r"[A-Z0-9]{6,20}", channel.strip()):
            raise ChannelError("A Slack bot posts to a channel id (C0123…)")
        self._token = token.strip()
        self.channel = channel.strip()
        self.thread_ts = thread_ts
        self.timeout = timeout
        self._opener = opener

    @property
    def secrets(self) -> list[str]:
        return [self._token]

    def _call(self, method: str, body: bytes, content_type: str) -> dict:
        """A method of the Web API: its answer when ``ok``; ChannelError with Slack's error otherwise."""
        status, answer = _post(self.API + method, body, {"Content-Type": content_type, "Authorization": f"Bearer {self._token}"},
                               opener=self._opener, timeout=self.timeout)
        if status is None:
            raise ChannelError(_unanswered(self.label, answer, self.timeout).message)
        try:
            detail = json.loads(answer)
        except ValueError:
            detail = {}
        if status >= 300 or not isinstance(detail, dict) or detail.get("ok") is not True:
            error = detail.get("error") if isinstance(detail, dict) else None
            raise ChannelError(f"Slack refused the message: {_clean(error or answer, self.secrets) or f'HTTP {status}'}")
        return detail

    def _json(self, method: str, data: dict) -> dict:
        return self._call(method, json.dumps(data).encode(), "application/json; charset=utf-8")

    def _form(self, method: str, data: dict) -> dict:
        return self._call(method, urlencode(data).encode(), "application/x-www-form-urlencoded")

    def post_card(self, payload: dict) -> SendResult:
        message = {"channel": self.channel, "text": payload.get("text") or "", "blocks": payload.get("blocks") or [],
                   **({"thread_ts": self.thread_ts} if self.thread_ts else {})}
        self._json("chat.postMessage", message)
        return SendResult(True, "Sent to Slack")

    def post_files(self, output: PngOutput | XlsxOutput) -> SendResult:
        if isinstance(output, XlsxOutput):
            files = [(output.filename, output.data)]
        else:
            files = [(image.filename, image.data) for image in output.images]
        uploaded = []
        for filename, data in files:
            ticket = self._form("files.getUploadURLExternal", {"filename": filename, "length": len(data)})
            url = ticket.get("upload_url")
            parts = urlsplit(url or "")
            if parts.scheme != "https" or not (parts.hostname or "").endswith(".slack.com"):
                raise ChannelError("Slack gave no upload address")
            status, _ = _post(url, data, {"Content-Type": "application/octet-stream"}, opener=self._opener, timeout=self.timeout)
            if status is None or not 200 <= status < 300:
                raise ChannelError(f"Slack refused the file {filename}" + (f" (HTTP {status})" if status else ""))
            uploaded.append({"id": ticket["file_id"], "title": filename})
        done = {"files": json.dumps(uploaded), "channel_id": self.channel, **({"thread_ts": self.thread_ts} if self.thread_ts else {})}
        self._form("files.completeUploadExternal", done)
        return SendResult(True, f"{len(uploaded)} file{'s' if len(uploaded) > 1 else ''} sent to Slack")


class _TokenCache:
    """An access token and when it expires: asked again a minute before."""

    def __init__(self) -> None:
        self.token: str | None = None
        self.until = 0.0

    def get(self, fetch: Callable[[], tuple[str, float]]) -> str:
        if self.token is None or time.time() > self.until - 60:
            self.token, lifetime = fetch()
            self.until = time.time() + lifetime
        return self.token


def _json_answer(status: int | None, answer: str, label: str, timeout: float, secrets: Iterable[str]) -> dict:
    """The JSON of a 2xx answer; ChannelError with the words of the service otherwise."""
    if status is None:
        raise ChannelError(_unanswered(label, answer, timeout).message)
    if not 200 <= status < 300:
        raise ChannelError(f"{label} refused the message: {_clean(_error_of(answer), secrets) or 'no reason given'} (HTTP {status})")
    try:
        detail = json.loads(answer) if answer else {}
    except ValueError:
        detail = {}
    return detail if isinstance(detail, dict) else {}


TEAMS_SERVICE_HOSTS = ("smba.trafficmanager.net", ".botframework.com", ".teams.microsoft.com", ".teams.microsoft.us")


class TeamsBot(ChatChannel):
    """A bot of Teams (Azure Bot Service, the Bot Framework), posting the Adaptive Card of the output to a
    conversation it was added to: a channel of a team, a group chat, a personal chat. ``app_id`` and ``app_secret``
    are those of its app registration (single tenant: ``tenant_id``, the directory of the app); ``conversation_id`` and
    ``service_url`` say where (``TeamsBot.conversation_of(activity)`` reads them from what Teams sends the bot; for a channel,
    the id is in its link, ``19:…@thread.tacv2``). A token from login.microsoftonline.com (client credentials, the
    scope of the Bot Framework), kept until it expires, then ``POST {service_url}/v3/conversations/{id}/activities``.
    Files are not sent: a bot shares a file in a personal chat only, after the user agrees.
    Extension points: those of ``ChatChannel``."""

    kind, label = "teams", "Teams"
    SCOPE = "https://api.botframework.com/.default"

    def __init__(self, app_id: str, app_secret: str, tenant_id: str, conversation_id: str, *, service_url: str = "https://smba.trafficmanager.net/teams/",
                 name: str | None = None, timeout: float = TIMEOUT, opener: Any = None):
        super().__init__(name=name)
        for value, what in ((app_id, "the id of its app"), (app_secret, "the secret of its app"), (tenant_id, "the id of its tenant"), (conversation_id, "a conversation id")):
            if not isinstance(value, str) or not value.strip():
                raise ChannelError(f"A Teams bot needs {what}")
        if not re.fullmatch(r"[0-9A-Za-z.-]{1,64}", tenant_id.strip()):
            raise ChannelError("Not the id of a tenant")
        parts = urlsplit(service_url if isinstance(service_url, str) else "")
        host = (parts.hostname or "").lower()
        if parts.scheme != "https" or parts.username or not any(host == item or (item.startswith(".") and host.endswith(item)) for item in TEAMS_SERVICE_HOSTS):
            raise ChannelError("Not the service URL of Teams (https://smba.trafficmanager.net/…)")
        self._app_id, self._app_secret, self.tenant_id = app_id.strip(), app_secret.strip(), tenant_id.strip()
        self.conversation_id = conversation_id.strip()
        self.service_url = service_url.rstrip("/") + "/"
        self.timeout = timeout
        self._opener = opener
        self._token = _TokenCache()

    @property
    def secrets(self) -> list[str]:
        return [self._app_secret, self._token.token or ""]

    @staticmethod
    def conversation_of(activity: dict) -> dict:
        """Where a Teams bot posts, from an activity Teams sent it (``conversationUpdate`` when it is installed, or a
        message): ``{"conversation_id", "service_url", "tenant_id", "channel_id", "team_id"}``. Keep them on your
        server with the destination. Check the token of the request first (the Bot Framework signs it)."""
        return _teams_conversation(activity)

    def _fetch_token(self) -> tuple[str, float]:
        body = urlencode({"grant_type": "client_credentials", "client_id": self._app_id, "client_secret": self._app_secret, "scope": self.SCOPE}).encode()
        status, answer = _post(f"https://login.microsoftonline.com/{self.tenant_id}/oauth2/v2.0/token", body,
                               {"Content-Type": "application/x-www-form-urlencoded"}, opener=self._opener, timeout=self.timeout)
        if status is not None and not 200 <= status < 300:
            try:
                detail = json.loads(answer)
                words = detail.get("error_description") or detail.get("error") if isinstance(detail, dict) else answer
            except ValueError:
                words = answer
            words = _clean(str(words).split(" Trace ID")[0], self.secrets)
            raise ChannelError(f"Microsoft refused the app of the bot: {words or 'no reason given'} (HTTP {status})")
        detail = _json_answer(status, answer, "Microsoft", self.timeout, self.secrets)
        if not isinstance(detail.get("access_token"), str):
            raise ChannelError("Microsoft gave no token")
        return detail["access_token"], float(detail.get("expires_in") or 3600)

    def post_card(self, payload: dict) -> SendResult:
        attachments = payload.get("attachments") if isinstance(payload.get("attachments"), list) else None
        if attachments is None:   # an Adaptive Card alone
            attachments = [{"contentType": "application/vnd.microsoft.card.adaptive", "content": payload}]
        token = self._token.get(self._fetch_token)
        activity = {"type": "message", "attachments": attachments, **({"summary": payload["summary"]} if isinstance(payload.get("summary"), str) else {})}
        url = f"{self.service_url}v3/conversations/{quote(self.conversation_id, safe=':@.;=-_')}/activities"
        status, answer = _post(url, json.dumps(activity).encode(), {"Content-Type": "application/json; charset=utf-8", "Authorization": f"Bearer {token}"},
                               opener=self._opener, timeout=self.timeout)
        if status in (401, 403):
            self._token.token = None
            if status == 403:
                return SendResult(False, "Teams refused the bot: is it installed in this team or chat? (HTTP 403)")
        _json_answer(status, answer, "Teams", self.timeout, self.secrets)
        return SendResult(True, "Sent to Teams")


def _teams_conversation(activity: dict) -> dict:
    """Where a Teams bot posts, from an activity Teams sent it (``conversationUpdate`` when it is installed, or a
    message): ``{"conversation_id", "service_url", "tenant_id", "channel_id", "team_id"}``. Keep them on your server
    with the destination. Check the token of the request first (the Bot Framework signs it), as any bot endpoint."""
    channel_data = activity.get("channelData") if isinstance(activity.get("channelData"), dict) else {}
    conversation = activity.get("conversation") if isinstance(activity.get("conversation"), dict) else {}
    channel = channel_data.get("channel") if isinstance(channel_data.get("channel"), dict) else {}
    team = channel_data.get("team") if isinstance(channel_data.get("team"), dict) else {}
    tenant = channel_data.get("tenant") if isinstance(channel_data.get("tenant"), dict) else {}
    return {
        "conversation_id": channel.get("id") or conversation.get("id"),
        "service_url": activity.get("serviceUrl"),
        "tenant_id": tenant.get("id") or conversation.get("tenantId"),
        "channel_id": channel.get("id"),
        "team_id": team.get("id"),
    }


def _base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


class GoogleChatBot(ChatChannel):
    """A Chat app of Google Workspace, posting the card of the output (``cardsV2``) in ``space`` (``spaces/AAAA…``),
    in the thread ``thread_key`` when given. Its service account signs a token (the scope ``chat.bot``):
    ``service_account_info`` is the JSON key of that account, read from your secrets. Signing needs ``cryptography``
    (``pip install "bi-components[google]"``); or give ``token``, a function that returns an access token (google-auth,
    workload identity). Files are not sent: an app uploads a file with the rights of a user only.
    Extension points: those of ``ChatChannel``."""

    kind, label = "google_chat", "Google Chat"
    SCOPE = "https://www.googleapis.com/auth/chat.bot"
    API = "https://chat.googleapis.com/v1/"

    def __init__(self, service_account_info: dict | None, space: str, *, thread_key: str | None = None, token: Callable[[], str] | None = None,
                 name: str | None = None, timeout: float = TIMEOUT, opener: Any = None):
        super().__init__(name=name)
        if not isinstance(space, str) or not re.fullmatch(r"spaces/[A-Za-z0-9_-]{1,64}", space.strip()):
            raise ChannelError("A Chat app posts to a space: spaces/AAAA…")
        if token is None:
            info = service_account_info if isinstance(service_account_info, dict) else {}
            if not all(isinstance(info.get(key), str) and info.get(key) for key in ("client_email", "private_key")):
                raise ChannelError("A Chat app needs the JSON key of its service account (client_email, private_key)")
            try:  # said when the channel is made, not at the first message
                import cryptography  # noqa: F401
            except ImportError:
                raise ImportError('GoogleChatBot signs its token with cryptography: pip install "bi-components[google]"') from None
        self._info = service_account_info or {}
        self._token_function = token
        self.space = space.strip()
        self.thread_key = thread_key
        self.timeout = timeout
        self._opener = opener
        self._token = _TokenCache()

    @property
    def secrets(self) -> list[str]:
        return [str(self._info.get("private_key") or ""), self._token.token or ""]

    def _assertion(self) -> str:
        try:
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding
        except ImportError:
            raise ChannelError('Signing the token of a Chat app needs cryptography: pip install "bi-components[google]"') from None
        now = int(time.time())
        uri = self._info.get("token_uri") or "https://oauth2.googleapis.com/token"
        header = {"alg": "RS256", "typ": "JWT", **({"kid": self._info["private_key_id"]} if self._info.get("private_key_id") else {})}
        claims = {"iss": self._info["client_email"], "scope": self.SCOPE, "aud": uri, "iat": now, "exp": now + 3600}
        signed = f"{_base64url(json.dumps(header).encode())}.{_base64url(json.dumps(claims).encode())}"
        try:
            key = serialization.load_pem_private_key(self._info["private_key"].encode(), password=None)
        except ValueError:
            raise ChannelError("The private key of the service account cannot be read") from None
        signature = key.sign(signed.encode(), padding.PKCS1v15(), hashes.SHA256())
        return f"{signed}.{_base64url(signature)}"

    def _fetch_token(self) -> tuple[str, float]:
        if self._token_function is not None:
            return self._token_function(), 300
        uri = self._info.get("token_uri") or "https://oauth2.googleapis.com/token"
        if urlsplit(uri).scheme != "https" or not (urlsplit(uri).hostname or "").endswith(".googleapis.com"):
            raise ChannelError("Not the token address of Google")
        body = urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": self._assertion()}).encode()
        status, answer = _post(uri, body, {"Content-Type": "application/x-www-form-urlencoded"}, opener=self._opener, timeout=self.timeout)
        if status is not None and not 200 <= status < 300:
            try:
                detail = json.loads(answer)
                words = (detail.get("error_description") or detail.get("error")) if isinstance(detail, dict) else answer
            except ValueError:
                words = answer
            raise ChannelError(f"Google refused the service account: {_clean(words, self.secrets) or 'no reason given'} (HTTP {status})")
        detail = _json_answer(status, answer, "Google", self.timeout, self.secrets)
        if not isinstance(detail.get("access_token"), str):
            raise ChannelError("Google gave no token")
        return detail["access_token"], float(detail.get("expires_in") or 3600)

    def post_card(self, payload: dict) -> SendResult:
        token = self._token.get(self._fetch_token)
        url = f"{self.API}{self.space}/messages"
        if self.thread_key:
            url += "?" + urlencode({"threadKey": self.thread_key, "messageReplyOption": "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD"})
        status, answer = _post(url, json.dumps(payload).encode(), {"Content-Type": "application/json; charset=utf-8", "Authorization": f"Bearer {token}"},
                               opener=self._opener, timeout=self.timeout)
        if status in (401, 403):
            self._token.token = None
        _json_answer(status, answer, "Google Chat", self.timeout, self.secrets)
        return SendResult(True, "Sent to Google Chat")


# ---------------------------------------------------------------------------------------------------- Email


def _recipients(value: str | Iterable[str]) -> list[str]:
    found = [value] if isinstance(value, str) else list(value or [])
    if not found:
        raise ChannelError("An email needs at least one recipient")
    if len(found) > MAX_RECIPIENTS:
        raise ChannelError(f"{MAX_RECIPIENTS} recipients at most")
    for address in found:
        if not isinstance(address, str) or len(address) > 254 or not _ADDRESS.match(address):
            raise ChannelError("Not an email address")
    return found


def _file_email(output: XlsxOutput | PngOutput, subject: str | None) -> EmailOutput:
    """An Excel file or PNG images as an email: a line of text, the files attached."""
    if isinstance(output, XlsxOutput):
        files = [Attachment(filename=output.filename, type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data=output.data)]
    else:
        files = [Attachment(filename=image.filename, type="image/png", data=image.data) for image in output.images]
    subject = subject or (files[0].filename if files else output.name)
    text = "Attached: " + ", ".join(file.filename for file in files)
    message = EmailMessage()
    message["Subject"] = subject
    message.set_content(text)
    for file in files:
        maintype, subtype = file.type.split("/", 1)
        message.add_attachment(file.data, maintype=maintype, subtype=subtype, filename=file.filename)
    return EmailOutput(name=output.name, subject=subject, preheader=None, html="", text=text, images=[], attachments=files, eml=bytes(message))


class EmailChannel(Channel):
    """An email to ``to`` (one address or a list). ``send`` takes the email of a render (``EmailOutput``: subject,
    HTML, text, the images by Content-ID, the attachments), or an Excel or PNG output, sent as attachments under
    ``subject``. A subclass implements ``deliver(email, to)`` for its provider.
    Extension points: ``deliver``, ``secrets`` (add the key of the provider)."""

    kind, label = "email", "Email"

    def __init__(self, to: str | Iterable[str], *, name: str | None = None, subject: str | None = None):
        super().__init__(name=name)
        self._to = _recipients(to)
        self.subject = subject

    @property
    def secrets(self) -> list[str]:
        """What a message of this channel must never show: the recipients, and a subclass adds its own."""
        return list(self._to)

    def _email(self, output: Any) -> EmailOutput:
        if isinstance(output, EmailOutput):
            return output
        if isinstance(output, (XlsxOutput, PngOutput)):
            return _file_email(output, self.subject)
        raise ChannelError(f"{self.name} takes an email, an Excel file or PNG images, not {getattr(output, 'kind', type(output).__name__)}")

    def send(self, output: Any) -> SendResult:
        try:
            email = self._email(output)
            size = len(email.html.encode()) + len(email.text.encode()) + sum(len(file.data) for file in [*email.images, *email.attachments])
            if size > MAX_EMAIL:
                raise ChannelError(f"The email is over {MAX_EMAIL // (1024 * 1024)} MB")
            result = self.deliver(email, list(self._to))
        except ChannelError as error:
            return SendResult(False, _clean(error, self.secrets))
        return SendResult(result.ok, _clean(result.message, self.secrets))

    def deliver(self, email: EmailOutput, to: list[str]) -> SendResult:
        raise NotImplementedError

    def _recipients_text(self) -> str:
        count = len(self._to)
        return f"{count} recipient{'s' if count > 1 else ''}"


class SendGridEmail(EmailChannel):
    """An email sent with the v3 HTTP API of SendGrid (``POST /v3/mail/send``), from ``sender`` (a verified
    sender of the account) with ``api_key`` (a key with the Mail Send permission). HTML and text, the images of the
    charts inline (``disposition: inline`` and their Content-ID, which the HTML names as ``cid:``), the attachments.
    No SDK: urllib.
    Extension points: those of ``EmailChannel``."""

    URL = "https://api.sendgrid.com/v3/mail/send"

    def __init__(self, api_key: str, sender: str, to: str | Iterable[str], *, sender_name: str | None = None, name: str | None = None,
                 subject: str | None = None, timeout: float = TIMEOUT, opener: Any = None):
        super().__init__(to, name=name, subject=subject)
        if not isinstance(api_key, str) or not api_key.strip():
            raise ChannelError("SendGrid needs an API key")
        self._api_key = api_key.strip()
        self._from = _recipients(sender)[0]
        self.sender_name = sender_name
        self.timeout = timeout
        self._opener = opener

    @property
    def secrets(self) -> list[str]:
        return [*super().secrets, self._api_key, self._from]

    def _message(self, email: EmailOutput, to: list[str]) -> dict:
        """The JSON body of ``/v3/mail/send``."""
        content = [{"type": "text/plain", "value": email.text}] if email.text else []
        if email.html:
            content.append({"type": "text/html", "value": email.html})
        attachments = [
            {"content": base64.b64encode(image.data).decode("ascii"), "type": "image/png", "filename": image.filename,
             "disposition": "inline", "content_id": image.content_id or image.filename}
            for image in email.images
        ] + [
            {"content": base64.b64encode(file.data).decode("ascii"), "type": file.type, "filename": file.filename, "disposition": "attachment"}
            for file in email.attachments
        ]
        sender = {"email": self._from, **({"name": self.sender_name} if self.sender_name else {})}
        body: dict[str, Any] = {
            "personalizations": [{"to": [{"email": address} for address in to]}],
            "from": sender,
            "subject": self.subject or email.subject or "Dashboard",
            "content": content or [{"type": "text/plain", "value": " "}],
        }
        if attachments:
            body["attachments"] = attachments
        return body

    def deliver(self, email: EmailOutput, to: list[str]) -> SendResult:
        body = json.dumps(self._message(email, to)).encode()
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self._api_key}"}
        status, answer = _post(self.URL, body, headers, opener=self._opener, timeout=self.timeout)
        if status is None:
            return SendResult(False, f"No answer from SendGrid in {self.timeout:g} s" if answer == "timeout" else "Could not reach SendGrid")
        if 200 <= status < 300:
            return SendResult(True, f"Sent by email to {self._recipients_text()}")
        return SendResult(False, f"SendGrid refused the email: {_clean(_error_of(answer), self.secrets) or 'no reason given'} (HTTP {status})")


class SmtpEmail(EmailChannel):
    """An email handed to an SMTP server as it was rendered (the MIME message, ``EmailOutput.to_mime``), from
    ``sender``: STARTTLS on port 587 by default, TLS from the start with ``tls="ssl"`` (port 465), and a login
    when ``username`` is given.
    Extension points: those of ``EmailChannel``."""

    def __init__(self, host: str, sender: str, to: str | Iterable[str], *, port: int | None = None, username: str | None = None,
                 password: str | None = None, tls: str = "starttls", name: str | None = None, subject: str | None = None,
                 sender_name: str | None = None, timeout: float = TIMEOUT, smtp: Callable[..., Any] | None = None):
        super().__init__(to, name=name, subject=subject)
        if tls not in ("starttls", "ssl", "none"):
            raise ChannelError("tls is starttls, ssl or none")
        self.host = host
        self.port = port or (465 if tls == "ssl" else 587)
        self.tls = tls
        self._username, self._password = username, password
        self._from = _recipients(sender)[0]
        self.sender_name = sender_name
        self.timeout = timeout
        self._smtp = smtp

    @property
    def secrets(self) -> list[str]:
        return [*super().secrets, self._from, self._username or "", self._password or ""]

    def deliver(self, email: EmailOutput, to: list[str]) -> SendResult:
        message = email.to_mime(sender=formataddr((self.sender_name, self._from)) if self.sender_name else self._from, to=to)
        if self.subject:
            del message["Subject"]
            message["Subject"] = self.subject
        context = ssl.create_default_context()
        factory = self._smtp or (smtplib.SMTP_SSL if self.tls == "ssl" else smtplib.SMTP)
        options = {"context": context} if self.tls == "ssl" and self._smtp is None else {}
        try:
            with factory(self.host, self.port, timeout=self.timeout, **options) as server:
                if self.tls == "starttls":
                    server.starttls(context=context)
                if self._username:
                    server.login(self._username, self._password or "")
                refused = server.send_message(message, from_addr=self._from, to_addrs=to)
        except smtplib.SMTPAuthenticationError:
            return SendResult(False, "The SMTP server refused the login")
        except smtplib.SMTPRecipientsRefused:
            return SendResult(False, "The SMTP server refused every recipient")
        except smtplib.SMTPResponseException as error:
            detail = error.smtp_error.decode("utf-8", "replace") if isinstance(error.smtp_error, bytes) else str(error.smtp_error)
            return SendResult(False, f"The SMTP server refused the email: {_clean(detail, self.secrets)} ({error.smtp_code})")
        except (smtplib.SMTPException, OSError) as error:
            late = isinstance(error, TimeoutError)
            return SendResult(False, f"No answer from the SMTP server in {self.timeout:g} s" if late else "Could not reach the SMTP server")
        if refused:
            return SendResult(True, f"Sent by email; {len(refused)} of {len(to)} recipients refused")
        return SendResult(True, f"Sent by email to {self._recipients_text()}")


# ---------------------------------------------------------------------------------------------------- Deliveries


@dataclass(frozen=True)
class Delivery:
    """An output of the dashboard (its name, ``slack``, or an id of its output tags) and the channel it goes to.
    Extension points: none (a value)."""

    output: str
    channel: Channel


@dataclass(frozen=True)
class DeliveryResult:
    """What became of a delivery: the output, the name of the channel, its kind, ``ok`` and the message.
    Extension points: none (a value)."""

    output: str
    channel: str
    kind: str
    ok: bool
    message: str

    def to_dict(self) -> dict:
        return {"output": self.output, "channel": self.channel, "kind": self.kind, "ok": self.ok, "message": self.message}


def _delivery(item: Any) -> Delivery:
    if isinstance(item, Delivery):
        return item
    if isinstance(item, dict):
        return Delivery(item["output"], item["channel"])
    output, channel = item
    return Delivery(output, channel)


def _find(result: RenderResult, name: str) -> Any:
    if name in result.outputs:
        return result.outputs[name]
    return result._kind(name)


def _not_rendered(result: RenderResult, name: str) -> str:
    for entry in result.report.get("outputs", []) or []:
        if name in (entry.get("id"), entry.get("name"), entry.get("kind")) and not entry.get("ok", True):
            words = [message.get("message") for message in entry.get("messages", []) if isinstance(message, dict) and message.get("message")]
            return f"The {name} output was not rendered" + (f": {_clean(words[0])}" if words else "")
    return f"This dashboard has no {name} output"


def _send_outputs(result: RenderResult, deliveries: Iterable[Delivery | tuple | dict]) -> list[DeliveryResult]:
    """Sends the outputs of one render, each to its channel (``Delivery(output, channel)``, a pair, or
    ``{"output", "channel"}``), in order. One result per delivery; an output that is missing or a channel that fails
    does not stop the others."""
    done = []
    for item in deliveries:
        delivery = _delivery(item)
        channel = delivery.channel
        output = _find(result, delivery.output)
        if output is None:
            sent = SendResult(False, _not_rendered(result, delivery.output))
        else:
            try:
                sent = channel.send(output)
            except Exception as error:  # noqa: BLE001 - a channel that fails does not stop the others
                sent = SendResult(False, f"Could not send ({type(error).__name__})")
        done.append(DeliveryResult(delivery.output, channel.name, channel.kind, sent.ok, sent.message))
    return done
