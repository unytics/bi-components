# Outputs and channels

`bi_components.outputs` and `bi_components.channels`: render the outputs of a dashboard on your server, then send them. Guides: [One dashboard, every output](../../guides/outputs.md), [Email](../../guides/outputs-email.md), [Slack](../../guides/outputs-slack.md), [Teams](../../guides/outputs-teams.md), [Google Chat](../../guides/outputs-google-chat.md). The other pages of the [Python library](index.md): its layers, its objects and the [rights](index.md#rights) every path takes.

## Send a dashboard: email, Teams, Slack, Google Chat, Excel, PNG { #outputs }
`bi_components.outputs` renders the [output tags](../../guides/outputs.md) of a page on your server: the queries with the filters frozen at their defaults, the answers of your engine, then the files of each output. Rendering never touches the network. `bi_components.channels` is an optional brick that sends a render: stateless, no scheduling; your own scheduler decides when.

<figure class="dg-figure">
--8<-- "docs/assets/diagrams/py-send.svg"
<figcaption>The library renders: no network, no secret. Your server sends, with the channels it made from its own keys.</figcaption>
</figure>

```python
from bi_components import Artifact

result = Artifact(html=html).render(engine, rights={"store": ["M001"]}, today="2026-12-14", timezone="Europe/Paris")
result.write("out/")                       # email.eml, teams.json, slack.json, google_chat.json, *.xlsx, *.png
message = result.email.to_mime(sender="reports@example.com", to=["team@example.com"])
```

### Plan, RenderResult { #plan }

``` python
# bi_components.outputs
class Plan:
    queries: list[Query]; selection: list; outputs: list
    def answers(self, engine, *, rights, frozen_by=None, computed_at=None) -> dict
    def answers_from(self, run, *, frozen_by=None, computed_at=None) -> dict
    def answers_from_results(self, results, *, errors=None, frozen_by=None, computed_at=None) -> dict
    def render(self, answers, *, outputs=None, link=None, link_hosts=None, allow_errors=False,
               today=None, timezone=None, lang=None, now=None) -> RenderResult
class RenderResult:
    ok: bool; files: list[File]; report: dict
    query_errors: dict[str, Exception]  # Artifact.render: each failed query, for the host
    email, teams, slack, google_chat, messages  # by name
    def write(self, folder) -> list[Path]
    def send(self, deliveries) -> list[DeliveryResult]
```

``` python
plan = Artifact(html=html).plan(today="2026-12-14", timezone="Europe/Paris")
result = plan.render(plan.answers(engine, rights=rights))
```

<div class="py-sig" markdown>

| | |
|---|---|
| `artifact.plan(*, outputs=None, today=None, timezone=None)` | A `Plan`: the queries of the outputs (all, or those named in `outputs`) and the frozen selection. |
| `plan.answers(engine, *, rights)` | The answers file. `plan.answers_from(run)`: from your function `run(spec)`; `plan.answers_from_results(results, errors=...)`: from your own results by key. A query that fails is written "Query failed" (what the outputs show); the exception goes to the log. |
| `plan.render(answers, *, outputs=None, ...)` | `RenderResult`: `ok`, `files`, `report`, `messages`, and `email`, `teams`, `slack`, `google_chat` by name; `send(deliveries)`. |
| `artifact.render(engine, *, rights, outputs=None, ...)` | Plan, answer with the engine and `rights` (those of whoever the output is for; see [Rights](index.md#rights)), and render. The outputs say "Query failed"; `result.query_errors` gives the host each exception, by query key. `artifact.outputs` lists the outputs a dashboard declares. |
| `result.email` | `to_mime(...)` (an `EmailMessage` for `smtplib`), `to_eml(...)`, `to_graph_message(...)` (Microsoft Graph `sendMail`). |
| `python -m bi_components render` | The command line of `bi-components render`, with the same arguments. |

</div>

The render runs a small renderer: a wheel of your platform (Linux x64 and arm64, macOS, Windows) carries it as one executable, so there is no Node to install; the pure wheel uses the system's `node` (18 or later), and `BIC_RENDER_BIN` names one of your own. Each call starts it and waits for it to exit. Every argument, every class: [Outputs, Python](../outputs.md#python). An example host: [`render.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/outputs/render.py).

## Send them: channels { #channels }

`bi_components.channels` is an optional brick, on your server: stateless, no scheduling. A channel is a destination, made once with its address, its key or its recipients, and `send(output)` answers `SendResult(ok, message)`. The message is written for a person, in the channel's own words when it refuses, and never holds the address, the key or the recipients. Nothing is logged. No dependency: `urllib` and `smtplib`.

``` python
# bi_components.channels
class Channel:
    def send(self, output) -> SendResult               # ok, message
Delivery(output, channel)
SlackWebhook(url), TeamsWebhook(url), GoogleChatWebhook(url)
SlackBot(token, channel)
TeamsBot(app_id, app_secret, tenant_id, conversation_id, service_url=)
GoogleChatBot(service_account_info, space)
SendGridEmail(api_key, sender, to, *, sender_name=None), SmtpEmail(host, sender, to, ...)
```

```python
from bi_components import Artifact
from bi_components.channels import Delivery, SendGridEmail, SlackWebhook

deliveries = [
    Delivery("slack", SlackWebhook(os.environ["SLACK_WEBHOOK"], name="sales-slack")),
    Delivery("email", SendGridEmail(os.environ["SENDGRID_API_KEY"], "reports@example.com", to=["team@example.com"])),
]
result = Artifact(html=html).render(engine, rights=rights, today="2026-12-14")
for done in result.send(deliveries):
    print(done.output, done.channel, done.ok, done.message)
```

<div class="py-sig" markdown>

| | |
|---|---|
| `SlackWebhook(url)`, `TeamsWebhook(url)`, `GoogleChatWebhook(url)` | Post a card (`result.slack`, `teams`, `google_chat`) to a webhook: `hooks.slack.com`; the workflows of Teams on `*.environment.api.powerplatform.com` (Power Automate) or `*.logic.azure.com` (Logic Apps); `chat.googleapis.com`. https only, the address checked when the channel is made, 10 s, no redirect, 100 KB at most. `ChatWebhook.of(kind, url)` picks the class. |
| `SlackBot(token, channel, thread_ts=None)` | The same card with the Web API of Slack (`chat.postMessage`), to any channel the bot is in; PNG images and Excel files are uploaded (`files.getUploadURLExternal`, `files.completeUploadExternal`), not linked. |
| `TeamsBot(app_id, app_secret, tenant_id, conversation_id, service_url=)` | The Adaptive Card as a proactive message of a bot of Teams (Bot Framework), with a token of `login.microsoftonline.com`; `TeamsBot.conversation_of(activity)` reads where to post from what Teams sends the bot. |
| `GoogleChatBot(service_account_info, space)` | The card with the Chat API (`spaces.messages.create`), as a Chat app, its token signed with the key of its service account (`pip install "bi-components[google]"`). Subclass `ChatChannel` (`post_card`, `post_files`) for another transport. |
| `SendGridEmail(api_key, sender, to, *, sender_name=None)` | The email with the v3 HTTP API of SendGrid: HTML and text, the images of the charts inline by Content-ID, the attachments. `sender` is a verified sender of the account. |
| `SmtpEmail(host, sender, to, username=, password=)` | The MIME message as rendered (`to_mime`), STARTTLS on 587, or `tls="ssl"` on 465. |
| `EmailChannel(to)` | The base of an email channel: implement `deliver(email, to)` for another provider. An email channel also takes an Excel or PNG output, sent as attachments. |
| `result.send(deliveries)` | Sends the outputs of one render (a `RenderResult`), each to its channel: one `DeliveryResult` (`output`, `channel`, `kind`, `ok`, `message`) per delivery; an output that is missing or a channel that fails does not stop the others. |

</div>

The card is the format, the same for every transport: a webhook or a bot delivers it.

| | Webhook | Bot |
|---|---|---|
| Where | The one channel of its address | Any channel or conversation the bot was added to |
| Setup | None: an address made in the channel | An app to install, and its token or secret |
| Files, threads, edits | No | Uploads, threads, edit and delete |

The playground's server sends with these classes ([`sending.py`](https://github.com/unytics/bi-components/blob/main/docs/examples/server/sending.py)).
